const stationName = '河南龙淼钧泽环卫充电站'
const cleanLabel = text => text.replace(/[\s:：*]/g, '')
const nameLabels = ['设备器具名称', '电桩名称', '充电设备名称', '充电桩名称']

function readPileNames(root, allowed, detailOnly = false) {
  const names = new Map()
  // 云快充电桩信息表单。按名称所在表单查找编码，不能从整页取第一个编号。
  for (const label of root.querySelectorAll('label, .el-form-item__label, .ant-form-item-label, .ivu-form-item-label, span')) {
    if (!nameLabels.includes(cleanLabel(label.textContent || label.innerText)) || !label.offsetHeight) continue
    const field = label.closest('.el-form-item') || label.closest('.ant-form-item, .ivu-form-item, tr') || label.parentElement
    const input = field?.querySelector('input[type="text"],input:not([type]),textarea')
    if (!input?.offsetHeight) continue
    let form = label.closest('form, .el-form, .el-dialog, .el-drawer, [role="dialog"]') || field
    while (form && form !== root.body) {
      const text = form.innerText.replace(/\s+/g, '')
      const codes = [...text.matchAll(/(?:电桩编号|电桩编码)[:：]?(\d{14})(?!\d)/g)]
      if (codes.length) {
        const id = codes[0][1]
        if (codes.length === 1 && (text.includes(stationName) || (allowed?.includes(id) && !text.includes('电站名称'))))
          names.set(id, input.value.trim())
        break
      }
      form = form.parentElement
    }
  }
  if (names.size || detailOnly) return names
  // Element UI renders headers and rows in separate tables.
  for (const table of root.querySelectorAll('.el-table, table')) {
    if (!table.offsetHeight) continue
    const headers = [...table.querySelectorAll('thead tr:first-child th')].map(th => cleanLabel(th.innerText))
    const name = headers.findIndex(h => nameLabels.includes(h))
    const code = headers.findIndex(h => ['电桩编号', '电桩编码'].includes(h))
    const station = headers.findIndex(h => ['电站名称', '归属电站', '电站ID'].includes(h))
    if (name < 0 || code < 0 || (station < 0 && !allowed)) continue
    for (const tr of table.querySelectorAll('tbody tr')) {
      if (!tr.offsetHeight) continue
      const cells = [...tr.cells].map(cell => cell.innerText.trim())
      if (station < 0 ? !allowed.includes(cells[code]) : ![stationName, '521520'].includes(cells[station])) continue
      const value = tr.cells[name]?.querySelector?.('input[type="text"],input:not([type])')?.value.trim() || cells[name]
      if (/^\d{14}$/.test(cells[code]) && value && !/^[-—]+$/.test(value)) names.set(cells[code], value)
    }
  }
  return names
}

// Only open a known pile in the regulatory list. Never submit the detail form.
function pileAction(row, id) {
  const controls = [...row.querySelectorAll('button, a, [role="button"], .el-link, .el-button, [title], span, div, [aria-label]')]
    .filter(el => el.offsetHeight && !el.disabled && !el.closest('[disabled], .is-disabled, [target="_blank"]'))
  // Prefer the innermost control, not a wrapping .cell with the same text.
  controls.reverse()
  for (const label of ['详情', '查看', '查看详情', '电桩详情', '编辑', '修改', '信息登记', '登记编辑', '信息录入', '信息填写', '完善信息', '信息维护', '编辑信息', '电桩信息', id]) {
    const control = controls.find(el => [el.innerText, el.title, el.getAttribute?.('aria-label')].some(text => text && cleanLabel(text).replace(/[\ue000-\uf8ff]/g, '') === label)
      && (label !== id || el.matches('a,button,[role="button"],.el-link,.el-button') || getComputedStyle(el).cursor === 'pointer'))
    if (control) return control
  }
}

function responsePiles(ids) {
  const result = new Map()
  if (!document.addEventListener) return result
  const receive = event => {
    try {
      for (const row of JSON.parse(event.detail)) {
        if (ids.includes(row.code) && Number.isSafeInteger(row.id) && row.id > 0 && typeof row.name === 'string')
          result.set(row.code, row)
      }
    } catch { /* The visible form remains available. */ }
  }
  document.addEventListener('longan-pile-data', receive)
  document.dispatchEvent(new CustomEvent('longan-pile-query'))
  document.removeEventListener('longan-pile-data', receive)
  return result
}

async function autoPileNames(job, send, report) {
  const ids = job.missing
  const done = new Set(job.done)
  const sleep = () => new Promise(resolve => setTimeout(resolve, 200))
  const loading = () => [...document.querySelectorAll('.el-loading-mask, .ant-spin-spinning')].some(el => el.offsetHeight)
  const finish = reason => send({ action: 'read-names', finish: true, reason })
  let reason = '电桩信息列表未加载，请检查网络或访问权限'
  async function detail(id) {
    report('正在读取电桩名称 ' + (done.size + 1) + '/' + ids.length + ' · ' + id)
    let last
    let failure = '未打开对应的电桩详情'
    for (let n = 0; n < 100; n++) {
      await sleep()
      if (loading()) { last = undefined; continue }
      const record = responsePiles([id]).get(id)
      if (record?.name && (!job.pileId || job.pileId === record.id)) {
        await send({ action: 'read-names', names: { [id]: record.name }, back: true })
        return
      }
      const field = document.querySelector?.('label[for="instrumentName"]')?.closest('.el-form-item')
      const form = field?.closest('.form-operate')
      let value
      if (form) {
        const fields = [...form.querySelectorAll('.el-form-item')]
        const content = label => fields.find(item => cleanLabel(item.querySelector('label')?.innerText || '') === label)
          ?.querySelector('.el-form-item__content')?.innerText.trim()
        const code = content('电桩编号')
        const station = content('电站名称')
        if (code === id && station === stationName) {
          value = field.querySelector('input')?.value.trim()
          failure = value === '' ? '设备器具名称为空' : '未读取到设备器具名称'
        } else {
          failure = code && station ? '详情的电桩编号或电站不匹配' : '详情已打开，云快充未加载编号或电站'
        }
      } else {
        value = readPileNames(document, [id], true).get(id)
        if (value === '') failure = '设备器具名称为空'
      }
      if (value && value === last) {
        await send({ action: 'read-names', names: { [id]: value }, back: true })
        return
      }
      last = value
    }
    await send({ action: 'read-names', back: true, reason: failure })
  }
  // The worker retains the selected ID across full-page detail navigation.
  if (job.pending) return detail(job.pending)
  if (location.pathname !== '/OMP/PileRegulatoryInfoList') return finish('未进入电桩信息列表，请检查登录状态')
  report('正在查找电桩名称 ' + done.size + '/' + ids.length)
  let previous = ''
  for (let page = 0; page < 30; page++) {
    let rows
    for (let n = 0; n < 100; n++) {
      await sleep()
      if (loading()) continue
      const records = [...responsePiles(ids).values()].filter(r => !done.has(r.code))
      if (records.length) {
        await send({ action: 'read-names', back: true,
          pileIds: Object.fromEntries(records.map(r => [r.code, r.id])),
          names: Object.fromEntries(records.map(r => [r.code, r.name])),
        })
        return
      }
      const list = [...document.querySelectorAll('tbody tr')].filter(row => row.offsetHeight && /\b\d{14}\b/.test(row.innerText))
      const signature = list.map(row => row.innerText.match(/\b\d{14}\b/)[0]).join(',')
      if (!signature || signature === previous) continue
      previous = signature
      rows = list
      break
    }
    if (!rows) break
    reason = '列表中未匹配到电桩编号'
    const names = {}
    for (const [id, name] of readPileNames(document, ids)) {
      if (!ids.includes(id) || done.has(id) || !name || name === id) continue
      names[id] = name
      done.add(id)
    }
    if (Object.keys(names).length) {
      const reply = await send({ action: 'read-names', names })
      if (done.size === ids.length || !reply?.ok) return
    }
    for (const row of rows) {
      const cells = [...row.cells].map(cell => cell.innerText.trim())
      const id = ids.find(code => !done.has(code) && cells.includes(code))
      const headers = row.closest?.('.el-table, table:not(.el-table__body)')?.querySelectorAll('thead tr:first-child th')
      if (headers) {
        const station = [...headers].findIndex(h => ['电站名称', '归属电站', '电站ID'].includes(cleanLabel(h.innerText)))
        if (station >= 0 && ![stationName, '521520'].includes(cells[station])) continue
      }
      if (!id) continue
      const action = pileAction(row, id)
      if (!action) {
        reason = '已匹配电桩编号，未识别到详情入口'
        continue
      }
      const reply = await send({ action: 'open-pile', pile: id })
      if (!reply?.ok) return
      action.click()
      return detail(id)
    }
    const next = [...document.querySelectorAll('.el-pagination .btn-next, .ant-pagination-next button')]
      .find(el => el.offsetHeight && !el.disabled && el.getAttribute('aria-disabled') !== 'true')
    if (!next) break
    next.click()
  }
  return finish(reason)
}
