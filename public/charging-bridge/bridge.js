/* global collectCharging, autoPileNames */
;(async () => {
  const job = await chrome.runtime.sendMessage({ action: 'hello' })
  if (!job?.phase) return
  const { phase } = job
  const send = data => chrome.runtime.sendMessage({ phase, ...data }).catch(() => {})
  const paths = { guns: '/OMP/PileList', orders: '/OMP/OperatorHistoricalOrderList' }
  const bar = document.createElement('div')
  bar.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:14px;padding:12px 18px;border-radius:8px;background:#122945;color:white;font:14px sans-serif;box-shadow:0 4px 16px #0004'
  const label = document.createElement('span')
  const button = document.createElement('button')
  button.style.cssText = 'background:#176aff;color:white;cursor:pointer;padding:8px 12px;border:0;border-radius:4px;white-space:nowrap'
  bar.append(label, button)
  document.body.append(bar)
  if (phase === 'names') {
    button.hidden = true
    try {
      await autoPileNames(job, send, text => { label.textContent = text })
    } catch {
      await send({ action: 'read-names', finish: true, reason: '电桩信息页面解析异常' })
    }
    return
  }
  let busy = false
  let timer
  function proceed() {
    if (busy) return
    busy = true
    clearInterval(timer)
    button.disabled = true
    label.textContent = '正在打开龙安电站数据…'
    send({ action: 'continue' })
  }
  function check() {
    if (busy) return
    const loggedOut = [...document.querySelectorAll('input[type=password]')].some(el => el.offsetHeight)
    const text = document.body.innerText
    if (paths[phase] !== location.pathname || loggedOut) {
      label.textContent = '犀重同步 · 登录成功后如未自动跳转，请点击继续'
      button.textContent = '已登录，继续同步'
      button.onclick = e => { if (e.isTrusted && !loggedOut) proceed() }
      button.disabled = loggedOut
      if (!loggedOut && (location.pathname === '/OMP/OprWork' && /工作台|充电数据|订单管理/.test(text)
        || text.includes('订单管理') && text.includes('电站电桩'))) proceed()
      return
    }
    const guns = phase === 'guns'
    const ready = text.includes(guns ? '终端列表' : '历史订单列表') && /共\s*\d+\s*条/.test(text)
    label.textContent = '龙安 · ' + (guns ? '充电枪状态和电桩名称' : job.from + ' 至 ' + job.to + ' 订单摘要（含车辆标识）') + ' → ' + job.origin
    button.disabled = !ready
    button.textContent = ready ? '确认同步' : '列表加载中…'
    button.onclick = async e => {
      if (!e.isTrusted || !ready || busy) return
      busy = true
      clearInterval(timer)
      button.disabled = true
      button.textContent = '正在同步…'
      try {
        const rows = await collectCharging(phase)
        await send({ action: 'rows', rows })
      } catch (error) {
        await send({ action: 'error', message: error.message })
      }
    }
  }
  timer = setInterval(check, 700)
  check()
})().catch(() => {})
