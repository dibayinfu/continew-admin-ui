// Only the tab opened for this request may supply data. Bind the recipient to a
// document as well as a tab so reloading or navigating cannot redirect results.
const portal = 'https://www.ykccn.com'
const origins = ['https://longan.mozi365.com', ...['localhost', '127.0.0.1'].flatMap(host =>
  [5173, 5174, 5050].map(port => 'http://' + host + ':' + port))]
// Only a user click on an approved app tab can reattach the client.
chrome.action.onClicked.addListener(async tab => {
  if (!tab.url || !origins.includes(new URL(tab.url).origin)) return
  const tabId = tab.id
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['client.js'] })
    await chrome.action.setBadgeText({ tabId, text: 'OK' })
  } catch {
    await chrome.action.setBadgeText({ tabId, text: '!' })
  }
})
// Verified Longan detail links only. Always read the live name and validate the station and code.
const knownPileIds = { '32010601351287': 4303286 }
const storage = chrome.storage.session
const key = tab => 'sync:' + tab
async function lookup(tab) {
  return (await storage.get(key(tab)))[key(tab)]
}
async function notify(job, data) {
  const delivered = await chrome.tabs.sendMessage(job.client, { id: job.id, ...data }, { documentId: job.document })
  if (!delivered) throw new Error('原页面已关闭')
}
async function finish(job) {
  await storage.remove(key(job.tab))
  await chrome.tabs.remove(job.tab).catch(() => {})
}
function target(job) {
  if (job.phase === 'names') {
    const id = job.pileIds?.[job.pending]
    const path = id ? 'PileRegulatoryInfoEdit?param=' + encodeURIComponent(encodeURIComponent(JSON.stringify({ id })))
      : 'PileRegulatoryInfoList'
    return portal + '/OMP/' + path + '#longan-pile-sync'
  }
  const guns = job.phase === 'guns'
  const params = guns ? { stationId: 521520 } : { tradeStartTime: job.from + ' 00:00:00', tradeEndTime: job.to + ' 23:59:59' }
  const path = guns ? 'PileList' : 'OperatorHistoricalOrderList'
  return portal + '/OMP/' + path + '?param=' + encodeURIComponent(encodeURIComponent(JSON.stringify(params))) + (guns ? '' : '&isOpen=1')
}
// Reuse explicitly remembered 1.2/1.3 names only when the current lookup failed.
async function resolveNames(rows) {
  const pending = rows.filter(row => row.name_issue && /^\d{14}$/.test(row.pile))
  if (!pending.length) return
  const cacheKey = row => 'longan:521520:pile:' + row.pile
  const empty = pending.filter(row => row.name_issue === '设备器具名称为空')
  if (empty.length) await chrome.storage.local.remove(empty.map(cacheKey))
  const saved = await chrome.storage.local.get([...new Set(pending.map(cacheKey))])
  for (const row of pending) {
    if (row.name_issue === '设备器具名称为空' || row.name_issue.includes('不匹配')) continue
    const name = saved[cacheKey(row)]
    if (typeof name !== 'string' || !name.trim() || name.trim() === row.pile) continue
    row.pile_name = name.trim()
    row.name_cached = true
  }
}

async function route(data, sender) {
  if (!sender.tab || sender.frameId !== 0 || !sender.documentId) return
  const url = new URL(sender.url)
  const tab = sender.tab.id
  if (origins.includes(url.origin)) {
    const { id, from, to, action } = data
    if (action === 'cancel') {
      for (const job of Object.values(await storage.get(null))) {
        if (job.document === sender.documentId && job.id === id) await finish(job)
      }
      return {}
    }
    if (action !== 'start' || ![from, to].every(v => /^\d{4}-\d\d-\d\d$/.test(v)) ||
        !(Date.parse(to) - Date.parse(from) <= 30 * 86400000 && from <= to)) return { error: '请选择有效的结算日期，最多 31 天' }
    const popup = await chrome.windows.create({ type: 'popup', url: 'about:blank', width: 1260, height: 850 })
    const child = popup.tabs?.[0]?.id ?? (await chrome.tabs.query({ windowId: popup.id }))[0].id
    const job = { id, from, to, client: tab, document: sender.documentId, origin: url.origin, tab: child, phase: 'login', expires: Date.now() + 300000 }
    try {
      await storage.set({ [key(child)]: job })
      await chrome.tabs.update(child, { url: portal + '/OMP/' })
      return { ok: true }
    } catch (e) {
      await finish(job)
      throw e
    }
  }
  if (url.origin !== portal || !url.pathname.startsWith('/OMP/')) return { error: '该地址未授权，请用犀重正式站或本机 5173、5174、5050 端口' }
  const job = await lookup(tab)
  if (!job) return
  if (Date.now() > job.expires) {
    await finish(job)
    return
  }
  if (data.action === 'hello') {
    await notify(job, { phase: 'opened', page: job.phase })
    return { phase: job.phase, missing: job.missing, pending: job.pending, pileId: job.pileIds?.[job.pending], done: job.done, origin: job.origin, from: job.from, to: job.to }
  }
  if (data.phase !== job.phase) return
  try {
    if (data.action === 'error') {
      await notify(job, { error: data.message || '同步失败' })
      return await finish(job)
    }
    if (job.phase === 'names') {
      if (data.action === 'open-pile') {
        if (url.pathname !== '/OMP/PileRegulatoryInfoList' || !job.missing.includes(data.pile)
          || job.done.includes(data.pile) || job.pending) return
        job.pending = data.pile
        await storage.set({ [key(tab)]: job })
        return { ok: true }
      }
      if (data.action !== 'read-names') return
      if (!job.pending && url.pathname === '/OMP/PileRegulatoryInfoList' && data.pileIds) {
        for (const code of job.missing) {
          const id = data.pileIds[code]
          if (Number.isSafeInteger(id) && id > 0) job.pileIds[code] = id
        }
      }
      if (data.finish && !job.pending && url.pathname === '/OMP/PileRegulatoryInfoList') {
        job.listFinished = true
        for (const code of job.missing) job.pileIds[code] ??= knownPileIds[code]
      }
      const values = {}
      for (const id of job.missing) {
        if (job.pending ? id !== job.pending : url.pathname !== '/OMP/PileRegulatoryInfoList') continue
        const value = data.names?.[id]
        if (typeof value !== 'string' || !value.trim() || value.trim() === id || value.length > 100) continue
        values[id] = value.trim()
        if (!job.done.includes(id)) job.done.push(id)
      }
      if (job.pending && !job.done.includes(job.pending)) job.done.push(job.pending)
      for (const row of job.rows) {
        if (values[row.pile]) {
          row.pile_name = values[row.pile]
          delete row.name_issue
        }
        else if ((!row.pile_name || row.pile_name === row.pile) && (job.pending === row.pile || (data.finish && !job.pileIds[row.pile])) && !row.name_issue)
          row.name_issue = data.reason || '未获取设备器具名称'
      }
      job.pending = job.missing.find(code => job.pileIds[code] && !job.done.includes(code))
      if (job.pending || (!job.listFinished && !data.finish && job.done.length < job.missing.length)) {
        await storage.set({ [key(tab)]: job })
        if (job.pending || data.back) await chrome.tabs.update(tab, { url: target(job) })
        return { ok: true }
      }
      await resolveNames(job.rows).catch(() => {})
      delete job.listFinished
      delete job.pileIds
      delete job.done
      await notify(job, { phase: 'guns', rows: job.rows })
      delete job.rows
      delete job.missing
      job.phase = 'orders'
    } else if (data.action === 'continue') {
      if (job.phase === 'login') job.phase = 'guns'
      await notify(job, { phase: 'logged-in' })
    } else if (data.action === 'rows') {
      const expected = job.phase === 'guns' ? '/OMP/PileList' : '/OMP/OperatorHistoricalOrderList'
      if (job.phase === 'login' || url.pathname !== expected || !Array.isArray(data.rows)) return
      const missing = job.phase === 'guns' ? [...new Set(data.rows
        .filter(row => /^\d{14}$/.test(row.pile) && (!row.pile_name?.trim() || row.pile_name === row.pile))
        .map(row => row.pile))] : []
      if (missing.length) {
        job.phase = 'names'
        job.pileIds = {}
        job.done = []
        job.missing = missing
        job.rows = data.rows
        job.expires = Date.now() + 750000
        await notify(job, { phase: 'names', count: missing.length })
      } else {
        await notify(job, { phase: job.phase, rows: data.rows })
        if (job.phase === 'orders') return await finish(job)
        job.phase = 'orders'
      }
    } else return
    await storage.set({ [key(tab)]: job })
    await chrome.tabs.update(tab, { url: target(job) })
  } catch {
    await notify(job, { error: '无法打开云快充列表，请重新同步' }).catch(() => {})
    await finish(job)
  }
}
chrome.runtime.onMessage.addListener((data, sender, respond) => {
  route(data, sender).then(result => respond(result || null), () => respond({ error: '扩展未能打开登录窗口，请重新加载扩展' }))
  return true
})
chrome.tabs.onRemoved.addListener(async tab => {
  const job = await lookup(tab)
  if (!job) return
  await storage.remove(key(tab))
  await notify(job, { error: '云快充窗口已关闭，未完成同步' }).catch(() => {})
})
