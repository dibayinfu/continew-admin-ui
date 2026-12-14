// Only the tab opened for this request may supply data. Bind the recipient to a
// document as well as a tab so reloading or navigating cannot redirect results.
const portal = 'https://www.ykccn.com'
const origins = ['https://longan.mozi365.com', ...['localhost', '127.0.0.1'].flatMap(host =>
  [5173, 5174, 5050].map(port => 'http://' + host + ':' + port))]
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
  const guns = job.phase === 'guns'
  const params = guns ? { stationId: 521520 } : { tradeStartTime: job.from + ' 00:00:00', tradeEndTime: job.to + ' 23:59:59' }
  const path = guns ? 'PileList' : 'OperatorHistoricalOrderList'
  return portal + '/OMP/' + path + '?param=' + encodeURIComponent(encodeURIComponent(JSON.stringify(params))) + (guns ? '' : '&isOpen=1')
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
    return { phase: job.phase, origin: job.origin, from: job.from, to: job.to }
  }
  if (data.phase !== job.phase) return
  try {
    if (data.action === 'error') {
      await notify(job, { error: data.message || '同步失败' })
      return await finish(job)
    }
    if (data.action === 'continue') {
      if (job.phase === 'login') job.phase = 'guns'
      await notify(job, { phase: 'logged-in' })
    } else if (data.action === 'rows') {
      const expected = job.phase === 'guns' ? '/OMP/PileList' : '/OMP/OperatorHistoricalOrderList'
      if (job.phase === 'login' || url.pathname !== expected || !Array.isArray(data.rows)) return
      await notify(job, { phase: job.phase, rows: data.rows })
      if (job.phase === 'orders') return await finish(job)
      job.phase = 'orders'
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
