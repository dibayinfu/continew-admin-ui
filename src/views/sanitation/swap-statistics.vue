<template>
  <div class="gi_page transport-page">
    <header class="heading">
      <h2>运单统计</h2>
      <span class="muted"><icon-sync /> 最近同步 {{ formatTime(overview.summary.dataUpdatedAt) }}</span>
    </header>
    <section class="toolbar panel">
      <a-radio-group :model-value="preset" type="button" @change="setRange">
        <a-radio v-for="item in rangeOptions" :key="item.value" :value="item.value">{{ item.label }}</a-radio>
      </a-radio-group>
      <div class="date-query">
        <a-range-picker v-model="dates" value-format="YYYY-MM-DD" :allow-clear="false" :disabled-date="disableFuture" @change="preset = ''" />
        <a-button type="primary" :loading="loading" @click="loadOverview"><template #icon><icon-search /></template>查询</a-button>
      </div>
    </section>

    <div class="summary">
      <button v-for="card in cards" :key="card.label" type="button" class="panel metric"
        :style="{ '--accent': card.color }" :disabled="card.status == null" :title="card.note" :class="{ selected: card.forcedOnly && applied.forcedOnly }"
        @click="drill({ status: card.status, forcedOnly: !!card.forcedOnly })">
        <span>{{ card.label }}</span>
        <div><strong>{{ card.value }}</strong> {{ card.unit }}</div>
        <icon-right v-if="card.status != null" class="arrow" />
      </button>
    </div>

    <div class="panels">
      <section class="panel trend">
        <div class="heading"><h3>每日运单走势</h3><span class="muted">点击柱形查看当日明细</span></div>
        <v-chart v-if="overview.daily.length" class="chart" :option="chartOption" autoresize @click="selectDay" />
        <a-empty v-else description="该区间暂无运单" />
      </section>
      <section class="panel ranking">
        <div class="heading">
          <h3>运营排行</h3>
          <a-radio-group v-model="rankMetric" type="button" size="small">
            <a-radio value="taskCount">乡镇运单</a-radio>
            <a-radio value="weightTon">乡镇垃圾量</a-radio>
            <a-radio value="driver">司机运单</a-radio>
            <a-radio value="mileage">车辆里程</a-radio>
          </a-radio-group>
        </div>
        <template v-if="mileageMode">
          <div v-if="progress" class="mileage-info muted" role="status">{{ progress }}</div>
          <div v-if="ranked.length" class="mileage-list">
            <div class="rank-line mileage-columns mileage-labels muted">
              <span>#</span><span>车牌号 / 司机</span><span>里程 (km)</span>
              <span title="按车牌号和完成时间统计，含强制完成">完成单量</span>
              <span title="车辆行驶里程（含空驶）÷ 该车完成单量">公里/单</span>
            </div>
            <button v-for="(row, index) in ranked" :key="row.plate" type="button"
              class="rank-line rank-item mileage-columns" :class="{ active: applied.exactVehicle && applied.vehicle === row.plate }"
              @click="selectVehicle(row.plate)">
              <b>{{ row.km == null ? '—' : index + 1 }}</b>
              <span :title="row.model" class="mileage-vehicle">
                {{ row.plate }}
                <span class="muted">{{ row.drivers.join('、') || '—' }}</span>
              </span>
              <strong :class="{ muted: row.km == null }">{{ row.label }}</strong>
              <span>{{ row.count }}</span><span>{{ row.average }}</span>
            </button>
          </div>
        </template>
        <template v-else>
          <div v-if="driverMode && ranking.length" class="rank-line driver-columns driver-labels">
            <span>已完成</span><span>其中强制</span>
          </div>
          <div class="rank-list">
            <a-empty v-if="!ranking.length" description="暂无排行数据" />
            <button v-for="(row, index) in ranking" :key="row.name" type="button" class="rank-line rank-item"
              :class="{ 'driver-columns': driverMode, active: isRankSelected(row.name) }" @click="selectRank(row.name)">
              <b>{{ index + 1 }}</b>
              <span class="rank-name" :title="row.name">{{ row.name }}<i :style="{ width: (row.value / (ranking[0].value || 1)) * 100 + '%' }" /></span>
              <strong>{{ rankMetric === 'weightTon' ? formatWeight(row.value) + ' 吨' : row.value + ' 单' }}</strong>
              <span v-if="driverMode" class="forced-count" :class="{ highlighted: row.forcedCount }">
                {{ row.forcedCount == null ? '—' : row.forcedCount + ' 单' }}
              </span>
            </button>
          </div>
          <button v-if="driverMode && unassigned" class="unassigned" @click="drill({ unassigned: true, dateBy: 'completed', status: '已完成' })">未分配司机 {{ unassigned }} 单，未计入排名 <icon-right /></button>
        </template>
      </section>
    </div>

    <section class="panel details">
      <div class="heading">
        <div class="detail-title"><h3>运单明细</h3><span class="muted">共 {{ pagination.total }} 单</span>
          <a-tag v-if="filters.dateBy === 'completed'" color="arcoblue" closable @close="reset">按完成时间{{ filters.mileageTo ? ' · 截至 ' + filters.mileageTo : '' }}</a-tag>
          <a-tooltip v-if="filters.forcedOnly" content="仅显示强制完成，点击取消筛选">
            <button class="force-filter" aria-label="取消强制完成筛选" @click="changeStatus"><icon-exclamation-circle-fill class="force-icon" /><icon-close /></button>
          </a-tooltip>
          <a-tag v-if="filters.day" color="arcoblue" closable @close="clearDay">{{ filters.day }}</a-tag>
          <a-tag v-if="filters.unassigned" closable @close="reset">未分配司机</a-tag>
        </div>
        <a-button :loading="exportLoading" :disabled="loading || recordLoading || !pagination.total" @click="exportRecords">
          <template #icon><icon-download /></template>导出 CSV
        </a-button>
      </div>
      <div class="detail-filter" @keyup.enter="search">
        <a-input v-model="filters.taskNo" placeholder="运单号" allow-clear />
        <a-input v-model="filters.boxNo" placeholder="箱号" allow-clear />
        <a-input v-model="filters.vehicle" placeholder="车牌号" allow-clear @input="filters.exactVehicle = false" @clear="filters.exactVehicle = false" />
        <a-auto-complete v-model="filters.driver" :data="driverOptions" placeholder="司机姓名" allow-clear @input="editDriver" @clear="editDriver" />
        <a-select v-model="filters.township" placeholder="全部乡镇" allow-clear allow-search :options="townOptions" @change="search" />
        <a-select v-model="filters.status" aria-label="运单状态" :options="statuses" @change="changeStatus" />
        <a-space><a-button type="primary" @click="search">搜索</a-button><a-button @click="reset">重置</a-button></a-space>
      </div>
      <a-table row-key="taskId" :data="records" :loading="recordLoading" :pagination="pagination" :scroll="{ x: 1230 }" @page-change="loadRecords" @page-size-change="changeSize">
        <template #columns>
          <a-table-column :title="applied.dateBy === 'completed' ? '完成时间' : '创建时间'" :width="168"><template #cell="{ record }"><span class="cell-nowrap">{{ formatTime(applied.dateBy === 'completed' ? record.completedAt : record.createdAt) }}</span></template></a-table-column>
          <a-table-column title="箱号" data-index="boxNo" :width="90"><template #cell="{ record }">{{ record.boxNo || '—' }}</template></a-table-column>
          <a-table-column title="车牌号" data-index="vehicleNo" :width="130"><template #cell="{ record }"><span class="cell-nowrap">{{ record.vehicleNo || '—' }}</span></template></a-table-column>
          <a-table-column title="司机" data-index="driverName" :width="90"><template #cell="{ record }">{{ record.driverName || '—' }}</template></a-table-column>
          <a-table-column title="状态" :width="152">
            <template #cell="{ record }">
              <a-space :size="6">
                <a-tag :color="statusColor(record.displayStatus)">{{ record.displayStatus }}</a-tag>
                <a-tooltip v-if="record.completionMethod === '强制完成'" content="强制完成">
                  <icon-exclamation-circle-fill class="force-icon" aria-label="强制完成" tabindex="0" />
                </a-tooltip>
              </a-space>
            </template>
          </a-table-column>
          <a-table-column title="乡镇" data-index="townshipName" :width="110"><template #cell="{ record }">{{ record.townshipName || '未匹配乡镇' }}</template></a-table-column>
          <a-table-column title="起始收集点" data-index="startPointName" :width="160"><template #cell="{ record }"><span class="cell-ellipsis" :title="record.startPointName || ''">{{ record.startPointName || '—' }}</span></template></a-table-column>
          <a-table-column title="中转站" data-index="destinationName" :width="166"><template #cell="{ record }"><span class="cell-ellipsis" :title="record.destinationName || ''">{{ record.destinationName || '—' }}</span></template></a-table-column>
          <a-table-column title="垃圾量（吨）" data-index="weightTon" :width="130"><template #cell="{ record }">{{ record.weightTon == null ? '—' : formatWeight(record.weightTon) }}</template></a-table-column>
          <a-table-column title="操作" fixed="right" :width="70"><template #cell="{ record }"><a-link @click="showDetail(record)">详情</a-link></template></a-table-column>
        </template>
      </a-table>
    </section>
    <a-modal v-model:visible="detailVisible" title="运单详情" :footer="false" width="min(680px, 94vw)">
      <a-descriptions v-if="detail" :column="2" bordered>
        <a-descriptions-item label="运单号">{{ detail.taskNo || detail.taskId }}</a-descriptions-item>
        <a-descriptions-item label="创建时间">{{ formatTime(detail.createdAt) }}</a-descriptions-item>
        <a-descriptions-item label="箱号">{{ detail.boxNo || '—' }}</a-descriptions-item>
        <a-descriptions-item label="状态">{{ detail.displayStatus }}</a-descriptions-item>
        <a-descriptions-item label="乡镇">{{ detail.townshipName || '未匹配乡镇' }}</a-descriptions-item>
        <a-descriptions-item label="完成方式">{{ detail.completionMethod || '—' }}</a-descriptions-item>
        <a-descriptions-item v-if="detail.completedAt" label="完成时间">{{ formatTime(detail.completedAt) }}</a-descriptions-item>
        <a-descriptions-item v-if="detail.completionMethod === '强制完成'" label="强制完成时间">{{ formatTime(detail.forceCompleteTime) }}</a-descriptions-item>
        <a-descriptions-item label="车牌号">{{ detail.vehicleNo || '—' }}</a-descriptions-item>
        <a-descriptions-item label="司机">{{ detail.driverName || '—' }}</a-descriptions-item>
        <a-descriptions-item label="起始收集点">{{ detail.startPointName || '—' }}</a-descriptions-item>
        <a-descriptions-item label="中转站">{{ detail.destinationName || '—' }}</a-descriptions-item>
        <a-descriptions-item label="垃圾量">{{ detail.weightTon == null ? '—' : `${formatWeight(detail.weightTon)} 吨` }}</a-descriptions-item>
      </a-descriptions>
      <div class="muted raw-title">上游原始数据</div><pre class="raw">{{ rawDetail }}</pre>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { Message } from '@arco-design/web-vue'
import { useVehicleMileage } from './useVehicleMileage'
import dayjs from 'dayjs'
import { beijingDate } from '@/utils/beijing-time'

import VChart from 'vue-echarts'
import { use } from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

interface DriverRow { driverName: string | null; taskCount: number; forcedCount: number }
interface MetricRow { day: string; taskCount: number; weightTon: number }
interface TownshipRow { townshipName: string; taskCount: number; weightTon: number }
interface TaskRow { taskId: string; taskNo: string | null; taskStatus: string | null; statusName: string | null; displayStatus: string; completedAt: string | null; forceCompleteTime: string | null; completionMethod: string; vehicleNo: string | null; driverName: string | null; townshipName: string | null; createdAt: string | null; boxNo: string | null; startPointName: string | null; destinationName: string | null; weightTon: number | null; rawPayload: string | object }
interface Overview { summary: { completedCount: number; cancelledCount: number; forcedCount: number; taskCount: number; weightTon: number; weightCount: number; dataUpdatedAt: string | null }; daily: MetricRow[]; townships: TownshipRow[]; drivers: DriverRow[]; completionTowns: string[] }
type Preset = 'today' | 'yesterday' | 'week' | 'month'
const rangeOptions: { value: Preset; label: string }[] = [{ value: 'today', label: '今天' }, { value: 'yesterday', label: '昨天' }, { value: 'week', label: '近7天' }, { value: 'month', label: '近30天' }]
const base = (import.meta.env.VITE_COLLECTOR_API_BASE_URL || '').replace(/\/$/, '')
const today = beijingDate()
const dates = ref([today, today])
const range = ref({ from: today, to: today })
const preset = ref<Preset | ''>('today')
const rankMetric = ref<'taskCount' | 'weightTon' | 'driver' | 'mileage'>('driver')
const mileageMode = computed(() => rankMetric.value === 'mileage')
const { ranked, progress, through } = useVehicleMileage(mileageMode, range)
const driverMode = computed(() => rankMetric.value === 'driver')
const loading = ref(false)
const recordLoading = ref(false)
const exportLoading = ref(false)
const overview = ref<Overview>({
  summary: { taskCount: 0, completedCount: 0, cancelledCount: 0, forcedCount: 0, weightTon: 0, weightCount: 0, dataUpdatedAt: null },
  daily: [], townships: [], drivers: [], completionTowns: [],
})
const cards = computed(() => {
  const { taskCount, completedCount, forcedCount, cancelledCount, weightTon, weightCount } = overview.value.summary
  return [
    { label: '运单总数', value: taskCount, unit: '单', status: '', color: '#165dff', note: '全部状态' },
    { label: '已完成运单', value: completedCount, unit: '单', status: '已完成', color: '#009f72', note: '含强制完成' },
    { label: '强制完成', value: forcedCount, unit: '单', status: '已完成', forcedOnly: true, color: '#e87515', note: completedCount ? `占已完成运单 ${(100 * forcedCount / completedCount).toFixed(1)}%` : '暂无已完成运单' },
    { label: '已取消运单', value: cancelledCount, unit: '单', status: '已取消', color: '#64748b', note: '查看已取消运单' },
    { label: '垃圾总量', value: formatWeight(weightTon), unit: '吨', color: '#6154d6', note: `${weightCount} 单有重量` },
  ]
})
const ranking = computed(() => {
  const metric = rankMetric.value
  if (metric === 'mileage') return []
  if (metric === 'driver') return overview.value.drivers.flatMap(row => row.driverName
    ? [{ name: row.driverName, value: row.taskCount, forcedCount: row.forcedCount }] : [])
  return overview.value.townships.map(row => ({ name: row.townshipName, value: Number(row[metric]), forcedCount: null }))
    .sort((a, b) => b.value - a.value)
})
const unassigned = computed(() => overview.value.drivers.find(row => !row.driverName)?.taskCount)
const driverOptions = computed(() => overview.value.drivers.flatMap(row => row.driverName ? [row.driverName] : []))
const townOptions = computed(() => applied.value.dateBy === 'completed' ? overview.value.completionTowns : overview.value.townships.map(row => row.townshipName))
const statuses = ['全部', '待接单', '已接单', '收运中', '已完成', '已取消']
  .map(label => ({ label, value: label === '全部' ? '' : label }))
const defaults = {
  day: '', dateBy: 'created', taskNo: '', boxNo: '', vehicle: '', driver: '', township: '', status: '',
  mileageTo: '', exactVehicle: false, exactDriver: false, unassigned: false, forcedOnly: false,
}
const filters = reactive({ ...defaults })
const applied = ref({ ...defaults })
const records = ref<TaskRow[]>([])
const pagination = reactive({ current: 1, pageSize: 20, total: 0, showTotal: true, showPageSize: true, pageSizeOptions: [20, 50, 100] })
const detail = ref<TaskRow | null>(null)
const detailVisible = ref(false)
const rawDetail = computed(() => { try { const raw = detail.value?.rawPayload; return JSON.stringify(typeof raw === 'string' ? JSON.parse(raw) : raw, null, 2) } catch { return String(detail.value?.rawPayload || '') } })
const chartDays = computed(() => {
  const byDay = new Map(overview.value.daily.map(row => [String(row.day), row]))
  const days: MetricRow[] = []
  for (let day = dayjs(range.value.from); !day.isAfter(dayjs(range.value.to)); day = day.add(1, 'day')) {
    const key = day.format('YYYY-MM-DD')
    days.push(byDay.get(key) || { day: key, taskCount: 0, weightTon: 0 })
  }
  return days
})
const chartOption = computed(() => ({
  grid: { top: 56, bottom: 32, left: 44, right: 54 },
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
  legend: { left: 0, top: 4, itemWidth: 16, itemHeight: 9 },
  xAxis: { type: 'category', data: chartDays.value.map(row => row.day), axisLabel: { formatter: (v: string) => v.slice(5) } },
  yAxis: [
    { type: 'value', minInterval: 1, splitLine: { lineStyle: { type: 'dashed', color: '#e5e8ef' } } },
    { type: 'value', splitLine: { show: false } },
  ],
  series: [
    { name: '运单数（单）', type: 'bar', barMaxWidth: 46, itemStyle: { borderRadius: [4, 4, 0, 0] },
      data: chartDays.value.map(row => ({ value: row.taskCount, itemStyle: { color: row.day === applied.value.day ? '#144bd8' : '#5791ff' } })) },
    { name: '垃圾量（吨）', type: 'line', yAxisIndex: 1, symbolSize: 7, color: '#ff892c',
      data: chartDays.value.map(row => Number(formatWeight(row.weightTon))) },
  ],
}))
function statusColor(status: string) {
  return ({ 已完成: 'green', 收运中: 'arcoblue', 已接单: 'cyan', 待接单: 'gold' } as Record<string, string>)[status] || 'gray'
}
function formatWeight(value: number | null | undefined) { return Number(value || 0).toFixed(3).replace(/\.?0+$/, '') }
function formatTime(value: string | null | undefined) {
  if (!value) return '—'
  if (/^\d{10}(?:\d{3})?$/.test(value)) return dayjs(Number(value) * (value.length === 10 ? 1000 : 1)).format('YYYY-MM-DD HH:mm')
  return value.replace('T', ' ').slice(0, 16)
}
function disableFuture(date: Date) { return dayjs(date).format('YYYY-MM-DD') > beijingDate() }
function setRange(value: Preset) {
  preset.value = value
  const end = dayjs(beijingDate()).subtract(value === 'yesterday' ? 1 : 0, 'day')
  dates.value = [end.subtract(value === 'week' ? 6 : value === 'month' ? 29 : 0, 'day').format('YYYY-MM-DD'), end.format('YYYY-MM-DD')]
  void loadOverview()
}
function recordParams() {
  const { day, dateBy, taskNo, boxNo, vehicle, driver, township, status, exactDriver, unassigned } = applied.value
  return new URLSearchParams({
    from: day || range.value.from, to: day || applied.value.mileageTo || range.value.to, dateBy,
    taskNo: taskNo || '', boxNo: boxNo || '', vehicle: vehicle || '', driver: driver || '',
    township: township || '', status: applied.value.forcedOnly ? '强制完成' : status, exactTown: 'true',
    exactVehicle: String(applied.value.exactVehicle), exactDriver: String(exactDriver), unassigned: String(unassigned),
  })
}
async function getJson<T>(path: string, query: URLSearchParams): Promise<T> { const response = await fetch(`${base}/api/metrics/transport-statistics${path}?${query}`); if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json() as Promise<T> }
let overviewVersion = 0
let recordsVersion = 0
async function loadOverview() {
  const [from, to] = dates.value
  if (!from || !to || from > to || dayjs(to).diff(dayjs(from), 'day') > 30 || to > beijingDate()) {
    Message.warning('请选择不超过 31 天的有效日期区间')
    return
  }
  const version = ++overviewVersion
  loading.value = true
  try {
    const result = await getJson<Overview>('/overview', new URLSearchParams({ from, to }))
    if (version !== overviewVersion) return
    overview.value = result
    range.value = { from, to }
    reset()
  } catch (error) {
    if (version === overviewVersion) Message.error(`获取运单统计失败：${error instanceof Error ? error.message : '网络异常'}`)
  } finally { if (version === overviewVersion) loading.value = false }
}
async function loadRecords(page = pagination.current) {
  const version = ++recordsVersion
  recordLoading.value = true
  try {
    const query = recordParams()
    query.set('page', String(page))
    query.set('size', String(pagination.pageSize))
    const data = await getJson<{ total: number; list: TaskRow[] }>('/records', query)
    if (version !== recordsVersion) return
    records.value = data.list
    pagination.current = page
    pagination.total = data.total
  } catch (error) {
    if (version !== recordsVersion) return
    records.value = []
    pagination.total = 0
    Message.error(`获取运单明细失败：${error instanceof Error ? error.message : '网络异常'}`)
  } finally { if (version === recordsVersion) recordLoading.value = false }
}
async function exportRecords() {
  if (exportLoading.value) return
  const query = recordParams()
  const start = query.get('from') || '', end = query.get('to') || ''
  if (!start || !end || start > end || dayjs(end).diff(dayjs(start), 'day') > 30 || end > beijingDate()) { Message.warning('请选择过去 31 天以内的统计区间'); return }
  exportLoading.value = true
  try {
    const response = await fetch(`${base}/api/metrics/transport-statistics/export?${query}`)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url; link.download = `运单明细_${start}_${end}.csv`
    document.body.appendChild(link)
    try { link.click() }
    finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000) }
    Message.success('运单导出成功')
  } catch (error) { Message.error(`导出运单失败：${error instanceof Error ? error.message : '网络异常'}`) }
  finally { exportLoading.value = false }
}
function changeStatus() {
  filters.forcedOnly = false
  if (filters.status !== '已完成') { filters.dateBy = 'created'; filters.mileageTo = '' }
  search()
}
function search() {
  applied.value = { ...filters }
  void loadRecords(1)
}
function drill(selection: Partial<typeof defaults>) {
  Object.assign(filters, defaults, selection)
  search()
}
function reset() { drill({}) }
function editDriver() {
  filters.exactDriver = false
  filters.unassigned = false
}
function isRankSelected(name: string) {
  const f = applied.value
  return driverMode.value ? f.exactDriver && f.driver === name : f.township === name
}
function selectVehicle(plate: string) {
  if (applied.value.exactVehicle && applied.value.vehicle === plate) return reset()
  drill({ dateBy: 'completed', mileageTo: through.value !== range.value.to ? through.value : '', exactVehicle: true, vehicle: plate, status: '已完成' })
}
function selectRank(name: string) {
  if (isRankSelected(name)) return reset()
  if (driverMode.value) drill({ dateBy: 'completed', exactDriver: true, driver: name, status: '已完成' })
  else drill({ township: name })
}
function selectDay(event: { dataIndex: number }) {
  const day = chartDays.value[event.dataIndex]?.day
  if (day) drill({ day: day === applied.value.day ? '' : day })
}
function clearDay() { filters.day = ''; search() }
function changeSize(size: number) { pagination.pageSize = size; void loadRecords(1) }
function showDetail(row: TaskRow) { detail.value = row; detailVisible.value = true }
onMounted(() => { void loadOverview() })
</script>

<style scoped>
.transport-page { display: flex; flex-direction: column; gap: 14px; color: var(--color-text-1); }
.panel { padding: 18px 20px; min-width: 0; border-radius: 8px; background: var(--color-bg-2); }
.heading, .toolbar, .detail-title { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.heading { justify-content: space-between; }
h2, h3 { margin: 0; font-weight: 600; }
h2 { font-size: 20px; }
h3 { font-size: 16px; }
.muted { color: var(--color-text-3); font-size: 12px; }
.toolbar { padding-block: 10px; }
.date-query { display: flex; align-items: center; gap: 8px; min-width: 0; max-width: 100%; }
.date-query .arco-picker { width: 264px; min-width: 0; flex: 1 1 auto; }
.date-query .arco-btn { flex: none; }
.summary, .panels { display: grid; gap: 14px; }
.summary { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
button { cursor: pointer; border: 0; color: inherit; font: inherit; background: transparent; }
.summary .metric { padding: 10px 14px; font-size: 13px; position: relative; text-align: left; color: var(--color-text-2); }
.metric:disabled { cursor: default; opacity: 1; }
.metric.selected, .metric:enabled:hover { box-shadow: inset 0 0 0 1px var(--accent); }
.metric strong { font-size: 22px; font-weight: 600; color: var(--accent); font-variant-numeric: tabular-nums; }
.metric div { margin-top: 4px; }
.arrow { position: absolute; top: 12px; right: 12px; color: var(--color-text-3); }
.panels { grid-template-columns: minmax(0, 1.7fr) minmax(440px, 1fr); }
.chart { width: 100%; height: 232px; margin-top: 12px; }
.panels :deep(.arco-empty) { margin: 65px auto; }
.ranking { display: flex; flex-direction: column; }
.rank-line { display: grid; align-items: center; grid-template-columns: 24px minmax(0, 1fr) 90px; gap: 10px; padding: 0 6px; text-align: right; }
.rank-item > :first-child { text-align: center; }
.rank-item > :nth-child(2) { text-align: left; }
.rank-list { margin-top: 10px; height: 210px; overflow-y: auto; }
.mileage-info { margin: auto; padding: 24px 0; text-align: center; }
.mileage-list { margin-top: 10px; height: 210px; overflow: auto; }
.mileage-columns { grid-template-columns: 22px minmax(86px, 1fr) 76px 54px 60px; min-width: 330px; gap: 5px; }
.mileage-list .rank-item { height: auto; min-height: 46px; padding-block: 5px; }
.mileage-vehicle { line-height: 18px; }
.mileage-vehicle .muted { display: block; overflow-wrap: anywhere; }
.mileage-labels { position: sticky; top: 0; height: 26px; background: var(--color-bg-2); }
.mileage-labels :nth-child(2) { text-align: left; }
.driver-columns { grid-template-columns: 24px minmax(0, 1fr) 58px 64px; gap: 6px; }
.driver-labels { height: 20px; margin-top: 10px; font-size: 12px; color: var(--color-text-3); }
.driver-labels span:first-child { grid-column: 3; }
.driver-labels + .rank-list { height: 190px; margin-top: 0; }
.rank-list .driver-columns { height: 38px; }
.forced-count { color: var(--color-text-3); }
.forced-count.highlighted { color: #e87515; font-weight: 600; }
.rank-item { width: 100%; height: 42px; border-radius: 4px; font-size: 13px; font-variant-numeric: tabular-nums; }
.rank-item:hover, .rank-item.active { background: var(--color-primary-light-1); color: rgb(var(--primary-6)); }
.rank-item b { display: grid; place-items: center; width: 21px; height: 21px; border-radius: 6px; color: var(--color-text-3); }
.rank-item:nth-child(1) b { background: #fff0cf; color: #ae6200; }
.rank-item:nth-child(2) b { background: #e5eeff; color: #345c9f; }
.rank-item:nth-child(3) b { background: #ffe4d6; color: #a54b23; }
.rank-name, .cell-ellipsis { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rank-name i { display: block; height: 4px; margin-top: 5px; border-radius: 3px; background: #689bff; }
.force-icon { color: #e87515; font-size: 16px; vertical-align: middle; }
.force-filter { display: inline-flex; gap: 5px; align-items: center; background: var(--color-warning-light-1); padding: 4px 6px; border-radius: 4px; }
.unassigned { align-self: flex-start; font-size: 12px; margin-top: 5px; color: rgb(var(--primary-6)); }
.detail-filter { display: grid; grid-template-columns: repeat(6, minmax(100px, 1fr)) auto; gap: 10px; margin: 16px 0; }
.detail-filter > * { min-width: 0; }
.cell-nowrap { white-space: nowrap; }
.raw-title { margin: 16px 0 6px; }
.raw { max-height: 300px; overflow: auto; padding: 12px; background: var(--color-fill-2); font-size: 12px; }
@media (max-width: 1150px) {
  .detail-filter { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@media (max-width: 940px) {
  .panels { grid-template-columns: minmax(0, 1fr); }
  .summary, .detail-filter { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .panel { padding: 14px; }
}
</style>
