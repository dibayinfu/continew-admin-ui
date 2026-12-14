// Only read rendered business fields. No cookies, credentials, or account data.
async function collectCharging(kind) {
  const wait = async (read) => {
    for (let attempt = 0; attempt < 120; attempt++) {
      const result = read()
      if (result) return result
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    throw new Error('列表加载超时，请检查登录状态、弹窗和站点权限')
  }
  const station = '河南龙淼钧泽环卫充电站'
  const states = { 离线: 0, 空闲: 1, 占用: 2, 已占用: 2, 充电中: 3, 预约锁定: 4, 故障: 255 }
  function guns() {
    const rows = [...document.querySelectorAll('tr')].map(tr => tr.innerText.split('\t').map(s => s.trim()))
    return rows.filter(a => a[5] === '521520' && a[4] === station && a[6]).map(a => ({
      gun_name: a[3], gun: a[6], pile: a[7], model: a[10], kw: Number(a[11]), state: states[a[16]] ?? null,
      station_name: station,
    }))
  }
  function orders() {
    return document.body.innerText.split('充电单号：').slice(1).map((section) => {
      const a = section.split('\n').map(s => s.trim())
      const value = (label, offset) => a.indexOf(label) < 0 ? '' : a[a.indexOf(label) + offset]
      const times = a.filter(s => /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(s))
      const energy = value('电站名称：', 1)
      const amount = value('结束充电：', 2)
      const plate = value('充电方式：', 4)
      if (!a[0] || times.length < 2 || !energy?.endsWith('度') || !amount?.endsWith('元') || value('电站名称：', 5) !== station)
        throw new Error('订单格式或电站不匹配，已停止同步')
      const percent = s => /^\d+(\.\d+)?%$/.test(s) ? parseFloat(s) : null
      return { seq: a[0], plate: plate === '——' ? '' : plate, gun_name: value('订单类型：', 1),
        start_soc: percent(value('电站名称：', 3)), end_soc: percent(value('电站名称：', 4)),
        energy: parseFloat(energy), amount: parseFloat(amount), started: times[0], ended: times[1] }
    })
  }
  const count = await wait(() => document.body.innerText.match(/共\s*(\d+)\s*条/)?.[1])
  if (Number(count) > 1500) throw new Error('超过 1500 条，请缩小日期范围')
  const result = []
  const seen = new Set()
  while (result.length < Number(count)) {
    const rows = await wait(() => {
      if ([...document.querySelectorAll('.el-loading-mask')].some(e => e.offsetHeight)) return
      const list = kind === 'guns' ? guns() : orders()
      if (list.length && !seen.has(list[0].seq || list[0].gun)) return list
    })
    for (const item of rows) {
      const id = item.seq || item.gun
      if (seen.has(id)) throw new Error('列表发生变化，请重新同步')
      seen.add(id)
      result.push(item)
    }
    if (result.length >= Number(count)) break
    const next = [...document.querySelectorAll('button.btn-next')].find(b => b.offsetHeight && !b.disabled)
    if (!next) throw new Error('未找到下一页，请检查列表')
    next.click()
  }
  if (result.length !== Number(count)) throw new Error('记录条数发生变化，请重新同步')
  return result
}
