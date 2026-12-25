import { collectorDaasFetch } from '@/utils/daas'
import { parseBeijingDateTime } from '@/utils/beijing-time'
import { HISTORY_DAY_OPTIONS, historyTimeRange } from './box-history-metrics'
import type { BoxHistoryDays, BoxHistoryMetric, BoxHistoryTimeRange, BoxHistoryView, BoxMetricHistory } from './box-history-metrics'

interface MetricRow { time: string, value: number | null, pointName?: string | null }
interface TrackRow { startTime: string, lng: number, lat: number, pointLng: number, pointLat: number }
interface VisitRow {
  startTime: string
  endTime: string
  pointName: string
  pointLng: number
  pointLat: number
  townshipName?: string
  villageName?: string
}
interface OfficialBoxHistory {
  startTime: string
  endTime: string
  totalPointNum?: number
  garbagePercentages?: MetricRow[] | null
  socAndTempVOS?: MetricRow[] | null
  historicalTrajectoryList?: TrackRow[] | null
  afterPoints?: VisitRow[] | null
}
export interface HistoryTrackPoint { time: string, longitude: number, latitude: number }
export interface HistoryPointVisit {
  pointName: string
  townshipName?: string
  villageName?: string
  arrivalTime: string
  departureTime: string
  stayMinutes: number
  position: HistoryTrackPoint
}
export interface HistoryTrackResponse extends BoxHistoryTimeRange {
  track: HistoryTrackPoint[]
  pointVisits: HistoryPointVisit[]
  summary: { snapshotCount: number, uniquePointCount: number, visitCount: number }
}

function timestamp(value: string) {
  return typeof value === 'string' ? parseBeijingDateTime(value).getTime() : NaN
}

async function loadBoxHistory(boxId: number, view: BoxHistoryView, days: BoxHistoryDays, custom?: BoxHistoryTimeRange, signal?: AbortSignal, bigDeviceNo?: string) {
  const now = Date.now()
  const range = custom && historyTimeRange(days, custom, now)
  const age = range ? (now - timestamp(range.from)) / 86_400_000 : 0
  const queryDays = range ? HISTORY_DAY_OPTIONS.find(option => option > age) ?? 7 : days
  const query = new URLSearchParams(bigDeviceNo ? { deviceNo: bigDeviceNo } : { boxId: String(boxId) })
  query.set('days', String(queryDays))
  query.set('view', view)
  const endpoint = bigDeviceNo ? 'big-boxes/history' : 'history'
  const response = await collectorDaasFetch(`/api/collector/box-map/${endpoint}?${query}`, { signal, timeoutMs: 28000, maxAttempts: 1 })
  const data = await response.json() as OfficialBoxHistory
  if (!Number.isFinite(timestamp(data?.startTime)) || !Number.isFinite(timestamp(data?.endTime))) {
    throw new Error('箱体历史接口返回的时间范围无效')
  }
  const from = range?.from ?? data.startTime
  const to = range?.to ?? data.endTime
  const start = timestamp(from)
  const end = timestamp(to)
  return { data, from, to, start, end, inRange: (time: string) => {
    const timeMs = timestamp(time)
    return timeMs >= start && timeMs <= end
  } }
}

export async function loadOfficialBoxMetric(boxId: number, metric: BoxHistoryMetric, days: BoxHistoryDays, custom?: BoxHistoryTimeRange, signal?: AbortSignal, bigDeviceNo?: string): Promise<BoxMetricHistory> {
  const { data, from, to, inRange } = await loadBoxHistory(boxId, metric, days, custom, signal, bigDeviceNo)
  const rows = metric === 'fillLevel' ? data.garbagePercentages : data.socAndTempVOS
  const samples = (rows ?? []).filter(row => inRange(row.time)).map(row => ({
    time: row.time,
    fillLevel: null,
    temperature: null,
    battery: null,
    [metric]: row.value,
    pointId: null,
    pointName: row.pointName ?? null,
  }))
  return { boxId, from, to, samples }
}

function validCoordinates(longitude: number, latitude: number) {
  return Number.isFinite(longitude) && Math.abs(longitude) <= 180
    && Number.isFinite(latitude) && Math.abs(latitude) <= 90 && (longitude !== 0 || latitude !== 0)
}

export async function loadOfficialBoxTrack(boxId: number, days: BoxHistoryDays, custom?: BoxHistoryTimeRange, signal?: AbortSignal, bigDeviceNo?: string): Promise<HistoryTrackResponse> {
  const { data, from, to, start, end, inRange } = await loadBoxHistory(boxId, 'track', days, custom, signal, bigDeviceNo)
  const rows = (data.historicalTrajectoryList ?? []).filter(row => inRange(row.startTime) && validCoordinates(row.lng, row.lat))
  const track = rows
    .map(row => ({ time: row.startTime, longitude: row.lng, latitude: row.lat }))
    .sort((a, b) => timestamp(a.time) - timestamp(b.time))
  const pointVisits = (data.afterPoints ?? []).flatMap((row) => {
    const arrival = timestamp(row.startTime)
    const departure = timestamp(row.endTime)
    const clippedArrival = Math.max(start, arrival)
    const clippedDeparture = Math.min(end, departure)
    if (!(clippedArrival <= clippedDeparture) || !validCoordinates(row.pointLng, row.pointLat)) return []
    const arrivalTime = arrival < start ? from : row.startTime
    return [{
      pointName: row.pointName,
      townshipName: row.townshipName,
      villageName: row.villageName,
      arrivalTime,
      departureTime: departure > end ? to : row.endTime,
      stayMinutes: Math.floor((clippedDeparture - clippedArrival) / 60_000),
      position: { time: arrivalTime, longitude: row.pointLng, latitude: row.pointLat },
    }]
  }).sort((a, b) => timestamp(a.arrivalTime) - timestamp(b.arrivalTime))
  const uniquePoints = new Set(rows.filter(row => validCoordinates(row.pointLng, row.pointLat)).map(row => `${row.pointLng},${row.pointLat}`))
  const uniquePointCount = custom ? uniquePoints.size : data.totalPointNum ?? uniquePoints.size
  return { from, to, track, pointVisits, summary: { snapshotCount: track.length, uniquePointCount, visitCount: pointVisits.length } }
}
