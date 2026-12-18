import { computed, onActivated, onDeactivated, ref, watch, type Ref } from 'vue'
import { requireDaasLogin } from '@/utils/daas'

interface Row { plate: string; model: string; count: number; drivers: string[]; km: number | null }
interface Report { through: string; todayPending: boolean; rows: Row[] }
const base = (import.meta.env.VITE_COLLECTOR_API_BASE_URL || '').replace(/\/$/, '')

export function useVehicleMileage(active: Ref<boolean>, range: Ref<{ from: string; to: string }>) {
  const report = ref<Report>()
  const busy = ref(false)
  const error = ref('')
  const attempt = ref(0)
  const visible = ref(true)
  onDeactivated(() => { visible.value = false })
  onActivated(() => { visible.value = true })
  const through = computed(() => report.value?.through || '')
  const ranked = computed(() => [...(report.value?.rows || [])].sort((a, b) => (b.km ?? -1) - (a.km ?? -1)
    || a.plate.localeCompare(b.plate)).map(row => ({
    ...row,
    label: row.km != null ? row.km.toFixed(1) : '—',
    average: row.count && row.km != null ? (row.km / row.count).toFixed(1) : '—',
  })))
  const progress = computed(() => {
    if (error.value) return error.value
    if (busy.value) return '正在查询车辆里程…'
    if (report.value?.todayPending) return '今日里程数据暂未生成'
    if (!ranked.value.length) return '暂无勾臂车'
    return ''
  })

  watch([active, range, attempt, visible], async (_, __, cleanup) => {
    if (!active.value || !visible.value) return
    const controller = new AbortController()
    const { signal } = controller
    cleanup(() => controller.abort())
    report.value = undefined
    busy.value = true
    error.value = ''
    try {
      const query = new URLSearchParams(range.value)
      const url = `${base}/api/metrics/transport-statistics/mileage?${query}`
      const response = await fetch(url, { signal, cache: 'no-store' })
      if (signal.aborted) return
      if (response.status === 401) {
        error.value = '请重新登录后查询里程'
        try {
          await requireDaasLogin()
          if (!signal.aborted) attempt.value++
        } catch { /* 取消后可用页面查询按钮重试 */ }
        return
      }
      if (response.status === 403) {
        error.value = '当前账号暂无车辆里程查询权限'
        return
      }
      if (!response.ok) throw new Error(String(response.status))
      const result: Report = await response.json()
      if (!signal.aborted) report.value = result
    } catch {
      if (!signal.aborted) error.value = '车辆里程查询失败，请稍后重试'
    } finally {
      if (!signal.aborted) busy.value = false
    }
  }, { immediate: true })
  return { ranked, progress, through }
}
