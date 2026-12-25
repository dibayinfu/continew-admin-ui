import { collectorDaasFetch } from '@/utils/daas'
import { beijingDateTime, parseBeijingDateTime } from '@/utils/beijing-time'
import { historyTimeRange, type BoxHistoryDays, type BoxHistoryTimeRange, type BoxMetricHistory } from './box-history-metrics'

export interface VehicleBattery { percent: number | null, recordTime: string | null }
interface BatteryPage { points: { time: string, percent: number | null }[], totalPages: number }

function validSoc(value: number | null) {
  return value != null && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null
}

export async function loadVehicleBattery(vehicleId: number, plate: string, signal: AbortSignal): Promise<VehicleBattery> {
  const query = new URLSearchParams({ vehicleId: String(vehicleId), plate })
  const response = await collectorDaasFetch(`/api/collector/vehicles/battery?${query}`, { signal, timeoutMs: 23000, maxAttempts: 1 })
  const data = await response.json() as VehicleBattery
  return { percent: validSoc(data.percent), recordTime: data.recordTime }
}

export async function loadVehicleBatteryHistory(vehicleId: number, vin: string, days: BoxHistoryDays,
  custom: BoxHistoryTimeRange | undefined, signal: AbortSignal, progress: (count: number) => void): Promise<BoxMetricHistory> {
  const range = historyTimeRange(days, custom)
  const start = parseBeijingDateTime(range.from).getTime()
  const end = parseBeijingDateTime(range.to).getTime()
  const points = new Map<string, number | null>()
  // 与上游按日查询的时间范围一致。分页串行执行，切换时段或关闭面板立即停止。
  for (let cursor = start; cursor <= end;) {
    const until = Math.min(cursor + 86400000, end)
    const from = beijingDateTime(new Date(cursor))
    const to = beijingDateTime(new Date(until))
    for (let page = 1; ; page++) {
      signal.throwIfAborted()
      const query = new URLSearchParams({ vin, from, to, page: String(page) })
      const response = await collectorDaasFetch(`/api/collector/vehicles/battery/history?${query}`, { signal, timeoutMs: 25000, maxAttempts: 1 })
      const data = await response.json() as BatteryPage
      if (!Array.isArray(data.points) || !Number.isInteger(data.totalPages) || data.totalPages > 100) throw new Error('车辆电量分页异常，请缩短查询时间')
      for (const point of data.points) {
        const at = parseBeijingDateTime(point.time).getTime()
        if (at >= start && at <= end) points.set(point.time, validSoc(point.percent) ?? points.get(point.time) ?? null)
      }
      progress(points.size)
      if (page >= data.totalPages) break
    }
    cursor = until + 1000
  }
  const samples = Array.from(points, ([time, battery]) => ({ time, battery, fillLevel: null, temperature: null, pointId: null, pointName: null }))
  return { boxId: vehicleId, ...range, samples }
}
