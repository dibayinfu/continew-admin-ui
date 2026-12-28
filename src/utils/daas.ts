/**
 * daas-api 全局登录 / 请求工具
 *
 * 地图通过 collectorMapRequest 使用后端 Redis Token；旧直连接口保留 localStorage 兼容。
 * 所有页面共用同一个全局登录弹窗，保存到 Redis 成功后再更新本地状态：
 * - 调用 daasRequest 时若未登录或 token 过期，会自动弹出全局登录框
 * - 登录成功后自动重试原请求，各页面无需自己处理登录/401
 */
import { reactive } from 'vue'

export const DAS_API_BASE = 'https://daas-api.seazonmotor.com'
export const DAS_TOKEN_KEY = 'sbg-monitor:token'
export const DAS_REFRESH_KEY = 'sbg-monitor:refresh-token'
export const DAS_CLIENT_ID = 'XyeIWUO2gq'
export const DAS_CLIENT_SECRET = 'Wy2h@bGi9S'
const COLLECTOR_API_BASE_URL = (import.meta.env.VITE_COLLECTOR_API_BASE_URL || '').replace(/\/$/, '')

function read(key: string) {
  try { return localStorage.getItem(key) || '' } catch { return '' }
}
function write(key: string, value: string) {
  try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key) } catch { /* 忽略 */ }
}

/** 全局 daas 登录状态（单例，页面与全局登录弹窗共享） */
export const daasAuth = reactive({
  token: read(DAS_TOKEN_KEY),
  refreshToken: read(DAS_REFRESH_KEY),
  visible: false, // 全局登录弹窗是否显示
  expired: false, // 最近一次请求发现 token 过期 / 未登录
})

export function setDaasToken(token: string, refreshToken?: string) {
  daasAuth.token = token
  write(DAS_TOKEN_KEY, token)
  if (refreshToken !== undefined) {
    daasAuth.refreshToken = refreshToken
    write(DAS_REFRESH_KEY, refreshToken)
  }
  daasAuth.expired = false
}

export function clearDaasToken() {
  daasAuth.token = ''
  daasAuth.refreshToken = ''
  write(DAS_TOKEN_KEY, '')
  write(DAS_REFRESH_KEY, '')
}

/** 隐藏配置的本地缓存：后台不可用时保留上次成功读取的全局名单作为兜底。 */
const HIDDEN_BOXES_KEY = 'sbg-monitor:hidden-boxes'
const HIDDEN_BIG_BOXES_KEY = 'sbg-monitor:hidden-big-box-devices'
const HIDDEN_POINTS_KEY = 'sbg-monitor:hidden-points'

function readIdSet(key: string): Set<number> {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return new Set()
    const arr = JSON.parse(raw)
    return new Set(Array.isArray(arr) ? arr.filter((n): n is number => typeof n === 'number') : [])
  } catch { return new Set() }
}
function writeIdSet(key: string, ids: Set<number> | number[]) {
  try { localStorage.setItem(key, JSON.stringify(Array.from(ids))) } catch { /* 忽略 */ }
}
function readBigBoxDevices(): Set<string> {
  try {
    const ids = JSON.parse(read(HIDDEN_BIG_BOXES_KEY) || '[]')
    return new Set(Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : [])
  } catch { return new Set() }
}
const dataVisibility = reactive({
  hiddenBigBoxDeviceNos: readBigBoxDevices(),
  hiddenBoxIds: readIdSet(HIDDEN_BOXES_KEY),
  hiddenPointIds: readIdSet(HIDDEN_POINTS_KEY),
})
// 地图筛选追踪隐藏名单，保存成功后立即重绘。
export function getHiddenBigBoxDeviceNos(): Set<string> { return new Set(dataVisibility.hiddenBigBoxDeviceNos) }
export function getHiddenBoxIds(): Set<number> { return new Set(dataVisibility.hiddenBoxIds) }
export function getHiddenPointIds(): Set<number> { return new Set(dataVisibility.hiddenPointIds) }
function cacheHiddenBoxIds(ids: Set<number> | number[]) { writeIdSet(HIDDEN_BOXES_KEY, ids) }
function cacheHiddenPointIds(ids: Set<number> | number[]) { writeIdSet(HIDDEN_POINTS_KEY, ids) }

export interface DataVisibilityConfig { hiddenBigBoxDeviceNos?: string[]; hiddenBoxIds: number[]; hiddenPointIds: number[] }

function normalizeIds(value: unknown): number[] {
  return Array.from(new Set(Array.isArray(value) ? value.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0) : []))
}
function applyDataVisibility(config: Partial<DataVisibilityConfig>) {
  if (Array.isArray(config.hiddenBigBoxDeviceNos)) {
    dataVisibility.hiddenBigBoxDeviceNos = new Set(config.hiddenBigBoxDeviceNos)
    write(HIDDEN_BIG_BOXES_KEY, JSON.stringify([...dataVisibility.hiddenBigBoxDeviceNos]))
  }
  if (config.hiddenBoxIds) {
    dataVisibility.hiddenBoxIds = new Set(normalizeIds(config.hiddenBoxIds))
    cacheHiddenBoxIds(dataVisibility.hiddenBoxIds)
  }
  if (config.hiddenPointIds) {
    dataVisibility.hiddenPointIds = new Set(normalizeIds(config.hiddenPointIds))
    cacheHiddenPointIds(dataVisibility.hiddenPointIds)
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key === HIDDEN_BIG_BOXES_KEY || event.key === HIDDEN_BOXES_KEY || event.key === HIDDEN_POINTS_KEY || event.key === null) {
      visibilityLoadedAt = 0
      visibilityRevision++
    }
    if (event.key === HIDDEN_BIG_BOXES_KEY || event.key === null) dataVisibility.hiddenBigBoxDeviceNos = readBigBoxDevices()
    if (event.key === HIDDEN_BOXES_KEY || event.key === null) dataVisibility.hiddenBoxIds = readIdSet(HIDDEN_BOXES_KEY)
    if (event.key === HIDDEN_POINTS_KEY || event.key === null) dataVisibility.hiddenPointIds = readIdSet(HIDDEN_POINTS_KEY)
  })
}

let visibilityRevision = 0
let visibilitySaves = 0
let visibilityLoadedAt = 0
let visibilityRequest: Promise<DataVisibilityConfig> | undefined
let visibilityRequestRevision = -1

function currentDataVisibility(): DataVisibilityConfig {
  return { hiddenBigBoxDeviceNos: [...dataVisibility.hiddenBigBoxDeviceNos], hiddenBoxIds: [...dataVisibility.hiddenBoxIds], hiddenPointIds: [...dataVisibility.hiddenPointIds] }
}

/** 配置页默认强制校验；地图可短缓存。同一版本的并发读取复用请求。 */
export async function loadDataVisibility(maxAgeMs = 0): Promise<DataVisibilityConfig> {
  if (maxAgeMs > 0 && visibilityLoadedAt > 0 && Date.now() - visibilityLoadedAt < maxAgeMs) {
    return currentDataVisibility()
  }
  const revision = visibilityRevision
  if (visibilityRequest && visibilityRequestRevision === revision) return visibilityRequest
  const request = (async () => {
    const response = await collectorDaasFetch('/api/collector/data-visibility', { timeoutMs: 4000, maxAttempts: 1 })
    const config = await response.json() as DataVisibilityConfig
    const normalized = { hiddenBigBoxDeviceNos: config.hiddenBigBoxDeviceNos, hiddenBoxIds: normalizeIds(config.hiddenBoxIds), hiddenPointIds: normalizeIds(config.hiddenPointIds) }
    // 保存前发出的 GET 可能晚返回，不能用旧名单覆盖已保存的开关或缓存时间。
    if (revision === visibilityRevision && visibilitySaves === 0) {
      applyDataVisibility(normalized)
      visibilityLoadedAt = Date.now()
      return normalized
    }
    return currentDataVisibility()
  })()
  visibilityRequest = request
  visibilityRequestRevision = revision
  try { return await request }
  finally { if (visibilityRequest === request) visibilityRequest = undefined }
}

/** 保存完整全局名单，成功后才更新本地兜底缓存。 */
export async function saveDataVisibility(config: DataVisibilityConfig): Promise<void> {
  const normalized = { hiddenBoxIds: normalizeIds(config.hiddenBoxIds), hiddenPointIds: normalizeIds(config.hiddenPointIds) }
  return putVisibility('', normalized, () => normalized)
}

export async function saveBigBoxVisibility(deviceNos: string[], hidden: boolean) {
  return putVisibility('/big-boxes', { deviceNos, hidden }, (text) => {
    const devices = JSON.parse(text)
    if (!Array.isArray(devices)) throw new Error('大勾臂箱隐藏名单格式错误')
    return { hiddenBigBoxDeviceNos: devices }
  })
}

async function putVisibility(path: string, payload: object, result: (text: string) => Partial<DataVisibilityConfig>) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15000)
  visibilityRevision++
  visibilitySaves++
  visibilityLoadedAt = 0
  try {
    const response = await fetch(`${COLLECTOR_API_BASE_URL}/api/collector/data-visibility${path}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: controller.signal,
    })
    // 读完响应体后再清除超时，避免响应体挂起阻塞后续保存。
    const text = await response.text()
    if (!response.ok) {
      let detail = ''
      try {
        const body = JSON.parse(text)
        detail = typeof body.message === 'string' ? body.message : typeof body.detail === 'string' ? body.detail : ''
      } catch { /* 代理可能返回 HTML 错误页 */ }
      throw new Error(`保存全局隐藏配置失败：${detail || `HTTP ${response.status}`}`)
    }
    applyDataVisibility(result(text))
    visibilityLoadedAt = Date.now()
  } catch (error) {
    if (controller.signal.aborted) throw new Error('保存全局隐藏配置超时，请刷新配置确认结果后重试')
    throw error
  } finally {
    visibilityRevision++
    visibilitySaves--
    window.clearTimeout(timeout)
  }
}

interface LoginWaiter {
  resolve: () => void
  reject: (error: Error) => void
}
const pendingLogins: LoginWaiter[] = []

/** 打开全局登录弹窗；返回的 Promise 在登录成功后 resolve（取消则 reject） */
export function requireDaasLogin(): Promise<void> {
  daasAuth.expired = true
  daasAuth.visible = true
  return new Promise((resolve, reject) => pendingLogins.push({ resolve, reject }))
}

/** 全局登录弹窗在登录成功后调用 */
export function notifyDaasLoginSuccess(token: string, refreshToken?: string) {
  setDaasToken(token, refreshToken)
  daasAuth.visible = false
  daasAuth.expired = false
  const waiters = pendingLogins.splice(0)
  waiters.forEach((w) => w.resolve())
}

/** 将 daas-api 登录 token 同步到采集服务，供后端定时采集任务使用。 */
export async function syncCollectorToken(token: string) {
  const response = await fetch(`${COLLECTOR_API_BASE_URL}/api/collector/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  })
  if (!response.ok) throw new Error(`采集服务返回 HTTP ${response.status}`)
}

interface CollectorFetchOptions { timeoutMs?: number, maxAttempts?: number, signal?: AbortSignal }

async function fetchCollectorEndpoint(url: string, options: CollectorFetchOptions = {}): Promise<Response> {
  // 车辆上游偶发断连时，浏览器会直接抛出 Failed to fetch，拿不到 HTTP 响应。
  // GET 请求无副作用，短暂退避后重试可避免将瞬时网络抖动直接暴露给地图页面。
  let lastError: unknown
  const maxAttempts = options.maxAttempts ?? 3
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 25000)
    try {
      const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal
      const response = await fetch(url, { signal })
      // 503 在采集服务中表示缺少 Token，直接交给登录流程，避免无效重试。
      if (response.status < 500 || response.status === 503 || attempt === maxAttempts - 1) {
        // fetch 在响应头到达时即完成；读取响应体也必须处于超时范围内。
        const body = await response.arrayBuffer()
        return new Response(response.status === 204 || response.status === 205 || response.status === 304 ? null : body, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        })
      }
      await response.body?.cancel()
    } catch (error) {
      options.signal?.throwIfAborted()
      if (controller.signal.aborted) throw new Error('云端请求超时，请稍后刷新')
      lastError = error
      if (attempt === maxAttempts - 1) throw error
    } finally {
      window.clearTimeout(timeout)
    }
    await new Promise((resolve) => window.setTimeout(resolve, 400 * (attempt + 1)))
  }
  throw lastError instanceof Error ? lastError : new Error('云端请求失败')
}

/** 地图统一由采集服务读取 Redis Token；登录保存成功后重试一次。 */
export async function collectorDaasFetch(path: string, options: CollectorFetchOptions = {}): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt++) {
    options.signal?.throwIfAborted()
    const response = await fetchCollectorEndpoint(`${COLLECTOR_API_BASE_URL}${path}`, options)
    if (response.ok) {
      daasAuth.expired = false
      return response
    }
    if (response.status === 401 || response.status === 503) {
      daasAuth.expired = true
      if (attempt === 0) {
        await requireDaasLogin()
        continue
      }
      throw new Error('登录后仍无法访问云端接口，请检查 Token 或采集服务')
    }
    const body = await response.clone().json().catch(() => undefined) as { message?: unknown, detail?: unknown } | undefined
    const message = typeof body?.message === 'string' ? body.message
      : typeof body?.detail === 'string' ? body.detail
        : `HTTP ${response.status}`
    throw new Error(message)
  }
  throw new Error('云端数据加载失败')
}

export async function collectorMapRequest<T>(includeTransportTasks = true): Promise<T> {
  // 名单和地图数据并行读取；名单先应用再交给页面绘制，失败沿用已有名单。
  const visibility = loadDataVisibility().catch(() => undefined)
  const response = await collectorDaasFetch(`/api/collector/box-map/data?includeTransportTasks=${includeTransportTasks}`, {
    timeoutMs: 28000,
    maxAttempts: 1,
  })
  const data = await response.json() as T
  await visibility
  return data
}

/** 箱体每次实时获取，独立于慢收集点和运单；隐藏名单使用已有配置并后台校验。 */
export async function collectorMapBoxesRequest<T>(): Promise<T> {
  void loadDataVisibility(60_000).catch(() => undefined)
  const response = await collectorDaasFetch('/api/collector/box-map/boxes', {
    timeoutMs: 28000,
    maxAttempts: 1,
  })
  return await response.json() as T
}

export async function collectorMapPointsRequest<T>(): Promise<T> {
  const response = await collectorDaasFetch('/api/collector/box-map/points', {
    timeoutMs: 28000,
    maxAttempts: 1,
  })
  return await response.json() as T
}

/** 运单独立加载，不能阻塞箱体主数据刷新。 */
export async function collectorMapTransportTasksRequest<T>(): Promise<T> {
  const response = await collectorDaasFetch('/api/collector/box-map/transport-tasks', {
    timeoutMs: 28000,
    maxAttempts: 1,
  })
  return await response.json() as T
}

/** 箱体地图车辆图层：实时位置与车型档案保持两个独立请求。 */
export async function collectorVehicleRuntimeRequest<T>(source: 'default' | 'map' = 'default'): Promise<T> {
  const response = await collectorDaasFetch(source === 'map' ? '/api/collector/vehicles/map-runtime' : '/api/collector/vehicles/runtime')
  return await response.json() as T
}

export async function collectorVehicleBasicInfoRequest<T>(plateNum: string): Promise<T> {
  const response = await collectorDaasFetch(`/api/collector/vehicles/basic-info?plateNum=${encodeURIComponent(plateNum)}`)
  const result = await response.json() as T & { code?: number, message?: string }
  if (result.code !== undefined && result.code !== 200) throw new Error(result.message || `车辆档案接口返回 ${result.code}`)
  return result
}

export async function collectorVehicleTypesRequest<T>(source: 'default' | 'map' = 'default'): Promise<T> {
  const response = await collectorDaasFetch(source === 'map' ? '/api/collector/vehicles/map-types' : '/api/collector/vehicles/types')
  return await response.json() as T
}

/** Redis 保存成功后才更新本地兼容状态、关闭弹窗并唤醒请求。 */
export async function saveSharedDaasToken(token: string, refreshToken?: string) {
  const normalized = token.trim().replace(/^Bearer\s+/i, '')
  if (!normalized) throw new Error('请输入 Token')
  await syncCollectorToken(normalized)
  notifyDaasLoginSuccess(normalized, refreshToken)
}

/** 全局登录弹窗被取消时调用 */
export function cancelDaasLogin() {
  daasAuth.visible = false
  const waiters = pendingLogins.splice(0)
  waiters.forEach((w) => w.reject(new Error('登录已取消')))
}

export interface DaasRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: unknown
  query?: Record<string, unknown>
}

/**
 * 统一请求 daas-api：未登录 / 401 时自动弹登录框，登录成功后自动重试一次。
 * 返回接口 data 字段；失败抛错（含「登录已取消」「登录后仍无法访问」等提示）。
 */
export async function daasRequest<T = unknown>(path: string, options: DaasRequestOptions = {}): Promise<T> {
  const run = async (retried: boolean): Promise<T> => {
    if (!daasAuth.token) {
      await requireDaasLogin()
      return run(true)
    }
    let url = `${DAS_API_BASE}${path}`
    if (options.query) {
      const qs = new URLSearchParams()
      Object.entries(options.query).forEach(([key, value]) => {
        if (Array.isArray(value)) {
          // Spring 的 List<String> 查询参数需要重复传参：start2end=a&start2end=b，
          // 不能拼成一个 "a,b" 字符串。
          value.forEach((item) => { if (item !== undefined && item !== null) qs.append(key, String(item)) })
        } else if (value !== undefined && value !== null) {
          qs.set(key, String(value))
        }
      })
      const q = qs.toString()
      if (q) url += `?${q}`
    }
    const hasBody = options.body !== undefined
    const res = await fetch(url, {
      method: options.method || (hasBody ? 'POST' : 'GET'),
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${daasAuth.token}`,
      },
      body: hasBody ? JSON.stringify(options.body) : undefined,
    })
    let json: { code?: number, message?: string, data?: T } | null = null
    try { json = await res.json() } catch { /* 忽略解析失败 */ }
    // 仅明确的认证/权限错误触发重新登录，普通业务错误直接返回。
    if (res.status === 401 || res.status === 403 || json?.code === 401 || json?.code === 403) {
      clearDaasToken()
      if (retried) throw new Error(json?.message || '登录后仍无法访问云端接口')
      await requireDaasLogin()
      return run(true)
    }
    if (!json) throw new Error('云端接口响应解析失败')
    if (!res.ok || json.code !== 200) throw new Error(json.message || `云端接口请求失败：HTTP ${res.status}`)
    return json.data as T
  }
  return run(false)
}
