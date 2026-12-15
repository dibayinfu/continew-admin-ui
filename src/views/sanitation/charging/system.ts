import dayjs from 'dayjs'
import { shallowRef } from 'vue'
import type { Gun, Order } from './api'
import { defaultDepartment, pileName } from './orderFields'

type PortalOrder = Pick<Order, 'seq' | 'gun_name' | 'started' | 'ended' | 'energy' | 'amount' | 'plate' | 'start_soc' | 'end_soc'> & Partial<Pick<Order, 'vin' | 'department' | 'periods'>>
interface Snapshot { observed: string, from: string, to: string, guns: Gun[], orders: PortalOrder[] }
export const snapshot = shallowRef<(Omit<Snapshot, 'orders'> & { orders: Order[] })>()
export function connect(from: string, to: string, status: (msg: string) => void, signal: AbortSignal): Promise<Snapshot> {
  const id = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    let guns: Gun[] = []
    let observed = ''
    let timer: number
    let done = false
    let connected = false
    function dispatch(action: string) {
      document.dispatchEvent(new CustomEvent('longan-sync-request', { detail: JSON.stringify({ action, id, from, to }) }))
    }
    function stop() {
      done = true
      window.clearTimeout(timer)
      document.removeEventListener('longan-sync-response', receive)
      signal.removeEventListener('abort', cancel)
    }
    function fail(reason: string) {
      if (done) return
      stop()
      dispatch('cancel')
      reject(new Error(reason))
    }
    function cancel() {
      fail('已取消同步')
    }
    function deadline(ms: number, message: string) {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => fail(message), ms)
    }
    function receive(event: Event) {
      let data
      try {
        data = JSON.parse((event as CustomEvent).detail)
      } catch {
        return
      }
      if (done || data?.id !== id) return
      if (data.error) return fail(data.error)
      if (data.phase === 'starting' && !connected) {
        status('已检测到同步插件，正在启动…')
        deadline(15000, '插件已加载，但后台未响应。请在 Chrome 扩展管理中重新加载插件，再刷新本页。')
      } else if (data.phase === 'connected' && !connected) {
        connected = true
        status('扩展已连接，正在打开云快充…')
        deadline(25000, '云快充窗口未响应，请检查网络和扩展对 www.ykccn.com 的访问权限')
      } else if (data.phase === 'opened' && data.page === 'login') {
        connected = true
        status('请登录云快充。登录后未跳转可点击窗口顶部「已登录，继续同步」。')
        deadline(150000, '等待登录超时，请重新登录并同步')
      } else if (data.phase === 'logged-in') {
        connected = true
        status('登录已确认，请在云快充窗口顶部点击「确认同步」')
        deadline(90000, '读取终端超时，请确认站点权限并在云快充窗口确认同步')
      } else if (data.phase === 'names') {
        status(`正在自动读取 ${data.count} 台电桩的名称，请保持同步窗口打开。`)
        deadline(600000, '读取电桩名称超时，请检查云快充页面是否可用')
      } else if (data.phase === 'guns') {
        if (!Array.isArray(data.rows) || !data.rows.length) return fail('未查到龙安电站充电枪，请确认登录账号')
        guns = data.rows
        observed = new Date().toISOString()
        status(`已读取 ${guns.length} 把枪，请在订单页顶部点击「确认同步」`)
        deadline(120000, '订单读取超时，请确认同步或缩短结算日期范围')
      } else if (data.phase === 'orders' && guns.length) {
        stop()
        resolve({ observed, from, to, guns, orders: data.rows })
      }
    }
    if (signal.aborted) return cancel()
    status('正在检测同步扩展…')
    document.addEventListener('longan-sync-response', receive)
    signal.addEventListener('abort', cancel)
    deadline(5000, '未连接同步扩展。请在当前 Chrome 窗口的扩展菜单中点击「犀重 · 龙安充电数据同步」（1.5.1 起支持），再重试。若仍未连接，请检查插件对当前网站的访问权限并刷新本页。')
    dispatch('start')
  })
}

export function accept(raw: Snapshot) {
  const invalid = new Error('快照格式错误或充电枪与订单不匹配')
  if (![raw.observed, raw.from, raw.to].every((v) => typeof v === 'string' && v.length > 0)
    || !Array.isArray(raw.guns) || !raw.guns.length || !Array.isArray(raw.orders) || !dayjs(raw.observed).isValid()
    || !dayjs(raw.from).isValid() || !dayjs(raw.to).isValid() || raw.from > raw.to) throw invalid
  const guns = raw.guns.map((g) => {
    if (typeof g.gun !== 'string' || typeof g.pile !== 'string' || typeof g.gun_name !== 'string' || !g.gun || !g.pile || !g.gun_name || g.station_name !== '河南龙淼钧泽环卫充电站') throw invalid
    return { ...g, telemetry: null, sample_time: '', observed: raw.observed }
  })
  const byName = new Map(guns.map((g) => [g.gun_name, g]))
  if (byName.size !== guns.length || new Set(guns.map((g) => g.gun)).size !== guns.length) throw invalid
  // 龙安双枪终端改名后，历史订单可能仍显示原始的“电桩编码-A/B”。
  const originals = new Map<string, typeof guns[number]>()
  for (const g of guns) {
    const suffix = g.gun === `${g.pile}01` ? 'A' : g.gun === `${g.pile}02` ? 'B' : ''
    if (suffix) originals.set(`${g.pile}-${suffix}`, g)
  }
  const ids = new Set<string>()
  const orders = raw.orders.map((o) => {
    const original = originals.get(o.gun_name)
    const g = byName.get(o.gun_name) ?? original
    if (original && original !== g) throw invalid
    const seconds = dayjs(o.ended).diff(o.started, 'second')
    if (![o.started, o.ended, o.seq, o.plate].every((s) => typeof s === 'string') || !g || !o.seq || ids.has(o.seq) || !Number.isFinite(seconds) || seconds < 0 || !Number.isFinite(o.energy) || !Number.isFinite(o.amount)) throw invalid
    ids.add(o.seq)
    const vin = typeof o.vin === 'string' ? o.vin.trim().toUpperCase() : ''
    const department = typeof o.department === 'string' && o.department.trim() ? o.department.trim() : defaultDepartment
    const periods = typeof o.periods === 'string' ? o.periods : Array.isArray(o.periods) ? JSON.stringify(o.periods) : '[]'
    return { ...g, ...o, seconds, origin: 'system', periods, reason: -1, vin, matched: '', kind: '', department, electricity: null, service_fee: null }
  })
  snapshot.value = { guns, orders, observed: raw.observed, from: raw.from, to: raw.to }
}

function totals(rows: Order[]) {
  const sum = (field: 'energy' | 'amount' | 'seconds') => rows.reduce((s, r) => s + Math.round(r[field] * 10000), 0) / 10000
  return { orders: rows.length, vehicles: new Set(rows.map((r) => r.plate).filter(Boolean)).size, energy: sum('energy'), amount: sum('amount'), seconds: sum('seconds') }
}

export function systemData(path: string, p: Record<string, string>) {
  const source = snapshot.value
  if (path === 'monitor') return source?.guns || []
  const rows = (source?.orders || []).filter((r) => {
    const day = r.started.slice(0, 10)
    return day >= p.from && day <= p.to && (!p.pile || p.pile === r.pile) && (!p.gun || p.gun === r.gun)
      && (!p.department || p.department === r.department)
      && (!p.seq || p.seq === r.seq) && (!p.plate || (p.exact === '1' ? p.plate === r.plate : r.plate?.toUpperCase().includes(p.plate.toUpperCase())))
  }).sort((a, b) => b.started.localeCompare(a.started))
  const summary = totals(rows)
  if (path === 'orders') {
    const offset = (Number(p.page || 1) - 1) * 20
    return { summary, rows: rows.slice(offset, offset + 20) }
  }
  function group(fn: (o: Order) => string) {
    const grouped = new Map<string, Order[]>()
    for (const row of rows) {
      const k = fn(row)
      if (!grouped.has(k)) grouped.set(k, [])
      grouped.get(k)!.push(row)
    }
    return [...grouped].map(([bucket, list]) => ({ bucket, ...totals(list) }))
  }
  const piles = [...new Set(source?.guns.map((g) => g.pile))].map((pile) => {
    const guns = source!.guns.filter((g) => g.pile === pile)
    return { pile, pile_name: pileName(guns), guns: guns.length, kw: guns[0].kw, ...totals(rows.filter((o) => o.pile === pile)) }
  })
  return { summary, daily: group((o) => o.started.slice(0, 10)), hours: group((o) => String(dayjs(o.started).hour())), reasons: [], piles, vehicles: group((o) => o.plate).map((item) => ({ ...item, plate: item.bucket })) }
}
