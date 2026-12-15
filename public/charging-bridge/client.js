// Use DOM events only within the initiating document. Cross-site routing is handled by Chrome.
(() => {
  // A toolbar click can run this file again in the same isolated world.
  if (window.longanClientReady) return
  window.longanClientReady = true
  let active
  function deliver(data) {
    document.dispatchEvent(new CustomEvent('longan-sync-response', { detail: JSON.stringify(data) }))
  }
  chrome.runtime.onMessage.addListener((data, sender, respond) => {
    if (sender.id !== chrome.runtime.id || !active || data.id !== active) return
    if (data.error || data.phase === 'orders') active = undefined
    deliver(data)
    respond(true)
  })
  document.addEventListener('longan-sync-request', async event => {
    if (!chrome.runtime?.id) return
    let data
    try { data = JSON.parse(event.detail) } catch { return }
    const { id, action } = data || {}
    if (!id || !['start', 'cancel'].includes(action)) return
    if (action === 'cancel') {
      if (active !== id) return
      active = undefined
    } else {
      if (active) return deliver({ id, error: '已有同步正在进行，请先取消或刷新犀重页面' })
      active = id
      deliver({ id, phase: 'starting' })
    }
    try {
      const reply = await chrome.runtime.sendMessage({ action, id, from: data.from, to: data.to })
      if (active !== id) return
      if (!reply || reply.error) {
        active = undefined
        return deliver({ id, error: reply?.error || '扩展未能启动，请刷新页面' })
      }
      deliver({ id, phase: 'connected' })
    } catch {
      if (active !== id) return
      active = undefined
      deliver({ id, error: '扩展连接失效，请在扩展管理中重新加载后刷新犀重页面' })
    }
  })
  window.addEventListener('pagehide', () => {
    if (active) chrome.runtime.sendMessage({ action: 'cancel', id: active }).catch(() => {})
    active = undefined
  })
})()
