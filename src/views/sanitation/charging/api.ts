import { ref } from 'vue'
import dayjs from 'dayjs'
import { systemData } from './system'

export const mode = ref<'system' | 'api'>('system')

export interface Gun {
  station_name: string
  pile: string
  pile_name: string
  gun: string
  gun_name: string
  kw: number
  model: string
  state: number | null
  observed: string
  sample_time: string
  telemetry: string | null
  plate: string
}
export interface Order extends Gun {
  seq: string
  vin: string
  matched: string
  kind: string
  department: string
  started: string
  ended: string
  seconds: number
  start_soc: number | null
  end_soc: number | null
  energy: number
  electricity: number | null
  service_fee: number | null
  amount: number
  reason: number
  periods: string
  origin: string
}
export interface Totals {
  orders: number
  vehicles: number
  energy: number
  amount: number
  seconds: number
}
export const access = ref('')
export const error = ref('')
export const reasons = ['用户手动停止', '运营平台停止', '电池管理系统停止', '充电机故障', '连接器断开']
export const reason = (n: number) => n === -1 ? '—' : reasons[n] || `自定义 · ${n}`
export const duration = (s: number) => `${Math.floor(s / 3600)}小时${Math.floor(s % 3600 / 60)}分${s % 60 ? `${s % 60}秒` : ''}`
export const time = (s: string) => s ? dayjs(s).format('YYYY-MM-DD HH:mm:ss') : '—'
export const decimal = (n: number | null, digits = 2) => n == null ? '—' : Number(n).toFixed(digits)
export const month = () => [dayjs().startOf('month').format('YYYY-MM-DD'), dayjs().format('YYYY-MM-DD')]
export function summary(t: Totals) {
  return [['充电次数', `${t.orders} 次`], ['已识别车辆', `${t.vehicles} 辆`], ['累计电量', `${decimal(t.energy || 0, 4)} 度`], ['充电时长', duration(t.seconds || 0)], ['订单金额', `${decimal(t.amount || 0)} 元`]]
}

const base = `${(import.meta.env.VITE_COLLECTOR_API_BASE_URL || '').replace(/\/$/, '')}/api/charging/`
export async function request<T>(path: string, params: Record<string, string> = {}, body?: FormData | string): Promise<T> {
  if (mode.value === 'system') return systemData(path, params) as T
  const session = access.value
  const headers = access.value ? { 'X-Charging-Key': access.value } : undefined
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value != null && value !== '') search.set(key, value)
  const response = await fetch(`${base + path}?${search}`, { headers, method: body ? 'POST' : 'GET', body, cache: 'no-store' })
  if (response.status === 403) throw new Error(body ? '此操作需要管理权限' : '请使用项目访问密钥或联系管理员授权')
  if (response.status === 503) throw new Error('充电服务尚未配置访问权限')
  if (!response.ok) {
    const detail = await response.json().catch(() => null)
    throw new Error(detail?.message || '请求失败，请检查参数或联系管理员')
  }
  const value = path === 'export' ? await response.blob() : await response.json()
  if (mode.value !== 'api' || session !== access.value) throw new Error('授权已变更，请刷新')
  return value
}
export async function run(action: () => Promise<void>) {
  error.value = ''
  try {
    await action()
  } catch (e) {
    error.value = e instanceof Error ? e.message : '充电服务暂不可用'
  }
}

export async function configure(key: string, values: Record<string, string>, signal: AbortSignal) {
  const url = new URL(`${base}config`, location.href)
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('远程配置必须使用 HTTPS')
  const response = await fetch(url, { method: 'POST', signal, redirect: 'error', headers: { 'X-Charging-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(values) })
  if (!response.ok) throw new Error(response.status === 400 ? '请检查接口域名、站点及全部密钥，AES 密钥和向量须为 16 字节' : '配置失败，请检查服务地址及管理员密钥')
}
