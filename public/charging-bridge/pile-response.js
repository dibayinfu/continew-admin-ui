// Only the sync popup requests this fragment. Observe business responses, never request headers or bodies.
;(() => {
  if (location.hash !== '#longan-pile-sync') return
  const records = new Map()
  const relevant = url => {
    try {
      const u = new URL(url, location.href)
      return u.origin === location.origin && u.pathname.startsWith('/ompApi/api/omp/base/web/pileExt/')
    } catch { return false }
  }
  function extract(item, depth = 0) {
    if (!item || depth > 6 || typeof item !== 'object') return
    if (Array.isArray(item)) {
      for (const row of item) extract(row, depth + 1)
      return
    }
    const code = String(item.pileCode || '')
    if (/^\d{14}$/.test(code) && String(item.stationId) === '521520') {
      const id = Number(item.pileId)
      const name = typeof item.instrumentName === 'string' ? item.instrumentName.trim() : ''
      if (Number.isSafeInteger(id) && id > 0)
        records.set(code, { code, id, name: name && name !== code && name.length <= 100 ? name : '' })
      return
    }
    // Pagination wrappers vary. Only descend into the business body.
    for (const child of Object.values(item)) {
      if (child && typeof child === 'object') extract(child, depth + 1)
    }
  }
  function read(value) {
    try {
      const result = typeof value === 'string' ? JSON.parse(value) : value
      if (result?.header?.resultCode != null && String(result.header.resultCode) !== '0') return
      extract(result?.body ?? result?.data ?? (result?.pileCode ? result : null))
    } catch { /* DOM fallback */ }
  }
  document.addEventListener('longan-pile-query', () => {
    if (records.size) document.dispatchEvent(new CustomEvent('longan-pile-data', {
      detail: JSON.stringify([...records.values()]),
    }))
  })
  const open = XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open = function (...args) {
    if (relevant(args[1])) this.addEventListener('load', function () {
      if (this.status === 200 && relevant(this.responseURL)) read(this.response)
    }, { once: true })
    return open.apply(this, args)
  }
  const fetch = window.fetch
  window.fetch = function (...args) {
    const response = fetch.apply(this, args)
    if (relevant(args[0]?.url || args[0])) response.then(res => {
      if (res.ok && relevant(res.url)) return res.clone().json().then(read)
    }).catch(() => {})
    return response
  }
})()
