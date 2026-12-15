<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import dayjs from 'dayjs'
import VChart from 'vue-echarts'
import { use } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import ChargingDates from './ChargingDates.vue'
import { snapshot } from './system'
import Shell from './Shell.vue'
import { type Totals, access, decimal, duration, mode, month, reason, request, run } from './api'

use([BarChart, GridComponent, TooltipComponent, CanvasRenderer])
interface Bucket extends Totals { bucket: string }
interface Pile extends Totals { pile: string, pile_name: string, busy: number, guns: number, kw: number }
interface Vehicle extends Totals { plate: string, vin: string, kind: string, department: string }
interface Stats { summary: Totals, daily: Bucket[], hours: Bucket[], reasons: Bucket[], piles: Pile[], vehicles: Vehicle[] }
const router = useRouter()
function defaultRange() {
  return mode.value === 'system' && snapshot.value ? [snapshot.value.from, snapshot.value.to] : month()
}
const dates = ref(defaultRange())
const tab = ref('overview')
const data = ref<Stats>()
const range = computed(() => {
  const [from, to] = dates.value
  const source = mode.value === 'system' && snapshot.value
  return source ? [from < source.from ? source.from : from, to > source.to ? source.to : to] : [from, to]
})
const days = computed(() => dayjs(range.value[1]).diff(dayjs(range.value[0]), 'day') + 1)
const metrics = computed(() => {
  const t = data.value?.summary
  return [
    ['充电次数', t?.orders ?? '—', '次'],
    ['充电车辆', t?.vehicles ?? '—', '辆'],
    ['充电时长', t ? duration(t.seconds || 0) : '—', ''],
    ['累计电量', t ? decimal(t.energy || 0) : '—', '度'],
  ]
})
const charts = computed(() => {
  const s = data.value
  if (!s?.summary.orders) return []
  const daily = new Map(s.daily.map(x => [dayjs(x.bucket).format('YYYY-MM-DD'), x]))
  const hours = new Map(s.hours.map(x => [Number(x.bucket), x]))
  const labels = Array.from({ length: days.value }, (_, i) => dayjs(range.value[0]).add(i, 'day').format('YYYY-MM-DD'))
  const clock = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0') + ':00')
  function chart(title: string, categories: string[], values: number[], unit: string, color: string) {
    return {
      title,
      option: {
        tooltip: { trigger: 'axis', renderMode: 'richText', axisPointer: { type: 'shadow' } },
        grid: { left: 8, right: 12, bottom: 4, top: 14, containLabel: true },
        xAxis: { type: 'category', data: categories, axisLabel: { hideOverlap: true }, axisTick: { show: false } },
        yAxis: { type: 'value', minInterval: unit === '次' ? 1 : undefined, splitLine: { lineStyle: { type: 'dashed' } } },
        series: [{ type: 'bar', name: unit, data: values, barMaxWidth: 32, itemStyle: { color, borderRadius: [3, 3, 0, 0] } }],
      },
    }
  }
  const options = [
    days.value === 1
      ? chart('按开始小时汇总电量（度）', clock, clock.map((_, i) => Number(decimal(hours.get(i)?.energy || 0))), '度', '#4080ff')
      : chart('每日充电量（度）', labels, labels.map(l => Number(decimal(daily.get(l)?.energy || 0))), '度', '#4080ff'),
    chart('各时段开始充电次数（次）', clock, clock.map((_, i) => hours.get(i)?.orders || 0), '次', '#00b48a'),
  ]
  if (mode.value === 'api' && s.reasons.length) {
    options.push(chart('充电结束原因（次）', s.reasons.map(x => reason(Number(x.bucket))), s.reasons.map(x => x.orders), '次', '#7565de'))
  }
  return options
})
function byEnergy(a: Totals, b: Totals) {
  return (b.energy || 0) - (a.energy || 0)
}
const vehicles = computed(() => [...(data.value?.vehicles || [])].sort(byEnergy).map(r => ({ ...r, vehicleKey: r.vin || r.plate || 'unknown' })))
const piles = computed(() => [...(data.value?.piles || [])].sort(byEnergy))
const rankings = computed(() => [
  { key: 'vehicle', title: '车辆充电量', rows: vehicles.value.filter(r => r.plate || r.vin).slice(0, 5)
    .map(r => ({ name: r.plate || r.vin, energy: r.energy, orders: r.orders })) },
  { key: 'pile', title: '电桩充电量', rows: piles.value.slice(0, 6)
    .map(r => ({ name: r.pile_name || r.pile, energy: r.energy, orders: r.orders })) },
])
function share(energy: number) {
  const total = data.value?.summary.energy
  return total ? decimal(energy / total * 100, 1) + '%' : '—'
}
function drill(filter: Record<string, string>) {
  router.push({ name: 'ChargingOrders', query: { from: range.value[0], to: range.value[1], exact: '1', allDepartments: '1', ...filter } })
}
let revision = 0
const loading = ref(false)
async function load() {
  const id = ++revision
  data.value = undefined
  loading.value = true
  await run(async () => {
    if (days.value < 1 || (mode.value === 'system' && !snapshot.value)) return
    const [from, to] = range.value
    const result = await request<Stats>('stats', { from, to })
    if (id === revision) data.value = result
  })
  if (id === revision) loading.value = false
}
onMounted(load)
watch([access, mode, snapshot], () => {
  dates.value = defaultRange()
  revision++
  loading.value = false
  data.value = undefined
}, { flush: 'sync' })
</script>

<template>
  <Shell title="充电统计" subtitle="按开始充电时间统计已结算订单" hide-snapshot @reload="load">
    <template #filters>
      <section class="panel filters stats-filters">
        <ChargingDates :model-value="dates" @update:model-value="dates = $event; load()" />
        <small v-if="days > 0 && range.join() !== dates.join()">实际统计范围 {{ range.join(' 至 ') }}</small>
      </section>
    </template>
    <section class="cards">
      <div v-for="[label, value, unit] in metrics" :key="label" class="panel">
        <small>{{ label }}</small>
        <div><strong>{{ value }}</strong> {{ unit }}</div>
      </div>
    </section>
    <section class="panel report">
      <a-tabs v-model:active-key="tab">
        <a-tab-pane key="overview" title="综合统计" />
        <a-tab-pane key="vehicle" title="车辆充电统计" />
        <a-tab-pane key="pile" title="充电桩统计" />
      </a-tabs>
      <a-empty v-if="!data?.summary.orders" :description="loading ? '统计中…' : days < 1 ? '所选日期暂无导入数据' : '此时段暂无结算订单'" />
      <div v-else-if="tab === 'overview'" class="charts">
        <article v-for="c in charts.slice(0, 2)" :key="c.title">
          <h3>{{ c.title }}</h3>
          <VChart style="height: 200px" :option="c.option" autoresize />
        </article>
        <article v-for="group in rankings" :key="group.key">
          <div class="line">
            <h3>{{ group.title }}排名（度）</h3>
            <a-link @click="tab = group.key">查看全部</a-link>
          </div>
          <a-empty v-if="!group.rows.length" description="暂无已识别车辆" />
          <div v-for="(row, index) in group.rows" :key="index" class="rank">
            <span :title="row.name">{{ index + 1 }}　{{ row.name }}</span>
            <div class="track"><div :style="{ width: (row.energy || 0) / (group.rows[0].energy || 1) * 100 + '%' }" /></div>
            <small>{{ row.orders || 0 }} 次</small>
            <b>{{ decimal(row.energy || 0) }}</b>
          </div>
        </article>
        <article v-if="charts[2]" class="reasons">
          <h3>{{ charts[2].title }}</h3>
          <VChart style="height: 180px" :option="charts[2].option" autoresize />
        </article>
      </div>
      <a-table v-else :key="tab + range.join()" :data="tab === 'vehicle' ? vehicles : piles"
        :row-key="tab === 'vehicle' ? 'vehicleKey' : 'pile'" :scroll="{ x: 1060 }" :pagination="{ pageSize: 15, hideOnSinglePage: true }">
        <template #columns>
          <a-table-column v-if="tab === 'vehicle'" title="车牌号" :width="180">
            <template #cell="{ record: r }">
              <a-link v-if="r.plate || r.vin" @click="drill(r.vin ? { vin: r.vin } : { plate: r.plate, plateOnly: '1' })">{{ r.plate || r.vin }}</a-link>
              <span v-else>未识别</span>
            </template>
          </a-table-column>
          <template v-else>
            <a-table-column title="充电桩" :width="165">
              <template #cell="{ record: r }"><a-link @click="drill({ pile: r.pile })">{{ r.pile_name && r.pile_name !== r.pile ? r.pile_name : '未命名' }}</a-link></template>
            </a-table-column>
            <a-table-column title="电桩编码" data-index="pile" :width="165" />
            <a-table-column title="功率 (kW)" data-index="kw" :width="100" />
            <a-table-column title="枪数" data-index="guns" :width="72" />
          </template>
          <a-table-column title="充电次数" data-index="orders" :sortable="{ sortDirections: ['descend', 'ascend'], sorter: true }" :width="118" />
          <a-table-column title="充电量 (度)" data-index="energy" :sortable="{ sortDirections: ['descend', 'ascend'], sorter: true }" :width="145">
            <template #cell="{ record }">{{ decimal(record.energy || 0) }}</template>
          </a-table-column>
          <a-table-column title="电量占比" :width="100"><template #cell="{ record }">{{ share(record.energy || 0) }}</template></a-table-column>
          <a-table-column title="次均电量 (度)" :width="125"><template #cell="{ record }">{{ record.orders ? decimal(record.energy / record.orders) : '—' }}</template></a-table-column>
          <a-table-column title="累计时长" data-index="seconds" :sortable="{ sortDirections: ['descend', 'ascend'], sorter: true }" :width="175"><template #cell="{ record }">{{ duration(record.seconds || 0) }}</template></a-table-column>
          <a-table-column title="次均时长" :width="120"><template #cell="{ record }">{{ record.orders ? Math.round(record.seconds / record.orders / 60) + ' 分钟' : '—' }}</template></a-table-column>
          <template v-if="tab === 'vehicle' && mode === 'api'">
            <a-table-column title="所属机构" data-index="department" :width="220" />
            <a-table-column title="车型" data-index="kind" :width="140" />
          </template>
          <a-table-column v-if="tab === 'pile' && mode === 'api'" title="枪利用率" :width="110"><template #cell="{ record }">{{ record.guns ? decimal((record.busy || 0) / (days * 864 * record.guns)) + '%' : '—' }}</template></a-table-column>
        </template>
      </a-table>
    </section>
  </Shell>
</template>

<style scoped>
.stats-filters.panel { padding: 8px 12px; }
.stats-filters :deep(.dates) { max-width: 100%; }
.cards, .charts { display: grid; gap: 10px; }
.cards { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.cards .panel { padding: 9px 14px; font-size: 13px; }
.cards strong { display: inline-block; margin-top: 4px; font-size: 21px; font-weight: 600; color: rgb(var(--primary-6)); }
.cards > :nth-child(2) strong { color: #009f72; }
.cards > :nth-child(3) strong { color: #e87515; }
.cards > :nth-child(4) strong { color: #6154d6; }
.report.panel { container-type: inline-size; padding: 4px 14px 14px; min-width: 0; font-variant-numeric: tabular-nums; }
.charts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
article { min-width: 0; padding: 14px; border: 1px solid var(--color-border-2); border-radius: 8px; }
article h3 { font-size: 14px; margin-bottom: 10px; }
.reasons { grid-column: 1 / -1; }
.rank { display: grid; grid-template-columns: min(42%, 165px) 1fr 52px 76px; gap: 8px; align-items: center; height: 32px; font-size: 13px; }
.rank span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rank small, .rank b { text-align: right; }
.track, .track div { height: 7px; border-radius: 4px; background: var(--color-fill-2); }
.track div { background: #4080ff; }
article:nth-child(4) .track div { background: #00b48a; }
@container (max-width: 840px) {
  .charts { grid-template-columns: 1fr; }
}
@media (max-width: 900px) {
  .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .cards strong { font-size: 17px; }
}
</style>
