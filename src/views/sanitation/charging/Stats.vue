<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import dayjs from 'dayjs'
import VChart from 'vue-echarts'
import { use } from 'echarts/core'
import { BarChart, LineChart, PieChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { snapshot } from './system'
import Shell from './Shell.vue'
import { type Totals, access, decimal, duration, mode, month, reason, request, run, summary } from './api'

use([BarChart, LineChart, PieChart, GridComponent, TooltipComponent, CanvasRenderer])
interface Bucket extends Totals { bucket: string }
interface Pile extends Totals { pile: string, pile_name: string, busy: number, guns: number, kw: number }
interface Vehicle extends Totals { plate: string, vin: string, kind: string, department: string }
interface Stats { summary: Totals, daily: Bucket[], hours: Bucket[], reasons: Bucket[], piles: Pile[], vehicles: Vehicle[] }
const router = useRouter()
function defaultRange() {
  return mode.value === 'system' && snapshot.value ? [snapshot.value.from, snapshot.value.to] : month()
}
const dates = ref(defaultRange())
const range = ref(month())
const data = ref<Stats>()
const days = computed(() => dayjs(range.value[1]).diff(dayjs(range.value[0]), 'day') + 1)
const metrics = computed(() => {
  const t = data.value?.summary
  if (!t?.orders) return []
  return [...summary(t), ['日均电量', `${decimal(t.energy / days.value)} 度`], ['单次平均电量', `${decimal(t.energy / t.orders)} 度`], ['单次平均时长', `${Math.round(t.seconds / t.orders / 60)} 分钟`]]
})
const charts = computed(() => {
  const s = data.value
  if (!s?.summary.orders) return []
  const daily = new Map(s.daily.map((x) => [dayjs(x.bucket).format('YYYY-MM-DD'), x]))
  const labels = Array.from({ length: days.value }, (_, i) => dayjs(range.value[0]).add(i, 'day').format('YYYY-MM-DD'))
  const hours = Array.from({ length: 24 }, (_, i) => String(i))
  const piles = [...s.piles].sort((a, b) => (b.energy || 0) - (a.energy || 0))
  function chart(title: string, categories: string[], values: number[], type = 'bar', color = '#3974ea') {
    return { title, option: { tooltip: { trigger: 'axis', renderMode: 'richText' }, grid: { left: 55, right: 24, bottom: 48, top: 18 }, xAxis: { type: 'category', data: categories, axisLabel: { hideOverlap: true } }, yAxis: { type: 'value' }, series: [{ type, color, data: values, barMaxWidth: 30, showSymbol: false }] } }
  }
  const options = [
    chart('每日充电量 (度)', labels, labels.map((l) => daily.get(l)?.energy || 0)),
    chart('每日订单金额 (元)', labels, labels.map((l) => daily.get(l)?.amount || 0), 'line', '#009e73'),
    chart('各小时开始充电次数', hours, hours.map((h) => s.hours.find((x) => String(x.bucket) === h)?.orders || 0)),
    chart('充电桩电量排名 (度)', piles.map((p) => p.pile_name || p.pile), piles.map((p) => p.energy || 0), 'bar', '#009e73'),
    { title: '充电结束原因', option: { tooltip: {}, series: [{ type: 'pie', radius: ['38%', '68%'], data: s.reasons.map((x) => ({ name: reason(Number(x.bucket)), value: x.orders })) }] } },
  ]
  return mode.value === 'system' ? options.slice(0, 4) : options
})
function drill(filter: Record<string, string>) {
  router.push({ name: 'ChargingOrders', query: { from: range.value[0], to: range.value[1], exact: '1', ...filter } })
}
let revision = 0
function load() {
  const id = ++revision
  run(async () => {
    const [from, to] = dates.value
    const result = await request<Stats>('stats', { from, to })
    if (id !== revision) return
    data.value = result
    range.value = [from, to]
  })
}
onMounted(load)
watch([access, mode, snapshot], () => {
  dates.value = defaultRange()
  revision++
  data.value = undefined
}, { flush: 'sync' })
</script>

<template>
  <Shell title="充电统计" :subtitle="`${range.join(' 至 ')} · 按订单开始日期汇总`" :metrics="metrics" @reload="load">
    <template #actions><a-range-picker v-model="dates" value-format="YYYY-MM-DD" :allow-clear="false" @change="load" /></template>
    <div v-if="data" class="panel">
      <a-tabs>
        <a-tab-pane key="overview" title="综合统计">
          <a-empty v-if="!charts.length" description="此时段暂无结算订单" />
          <div class="charts"><div v-for="c in charts" :key="c.title"><h3>{{ c.title }}</h3><VChart style="height:260px" :option="c.option" autoresize /></div></div>
        </a-tab-pane>
        <a-tab-pane v-for="v in [true, false]" :key="v ? 'vehicle' : 'pile'" :title="v ? '车辆充电统计' : '充电桩统计'">
          <p class="hint">{{ mode === 'system' ? '按快照内的车辆名称和充电桩汇总，缺失的字段不参与计算。' : v ? '优先按 VIN 识别车辆，无标识的记录合并为未识别。' : '利用率按区间内已结算订单的充电秒数 ÷ 枪数 ÷ 区间秒数计算。' }}</p>
          <a-table :data="v ? data.vehicles : data.piles" :scroll="{ x: 980 }" :pagination="{ pageSize: 15 }">
            <template #columns>
              <a-table-column :title="v ? '车辆' : '充电桩'" :width="200">
                <template #cell="{ record: r }">
                  <span v-if="v && !r.vin && !r.plate">未识别</span>
                  <a-link v-else @click="drill(v ? (r.vin ? { vin: r.vin } : { plate: r.plate, plateOnly: '1' }) : { pile: r.pile })">{{ v ? r.plate || r.vin : r.pile_name || r.pile }}</a-link>
                </template>
              </a-table-column>
              <a-table-column :title="v ? '车型' : '功率 (kW)'" :data-index="v ? 'kind' : 'kw'" />
              <a-table-column :title="v ? '所属机构' : '枪数'" :data-index="v ? 'department' : 'guns'" />
              <a-table-column title="充电次数"><template #cell="{ record }">{{ record.orders || 0 }}</template></a-table-column>
              <a-table-column title="充电量 (度)"><template #cell="{ record }">{{ decimal(record.energy || 0, 4) }}</template></a-table-column>
              <a-table-column title="累计时长" :width="160"><template #cell="{ record }">{{ duration(record.seconds || 0) }}</template></a-table-column>
              <a-table-column title="订单金额 (元)"><template #cell="{ record }">{{ decimal(record.amount || 0) }}</template></a-table-column>
              <a-table-column v-if="!v && mode === 'api'" title="利用率"><template #cell="{ record }">{{ decimal((record.busy || 0) / (days * 864 * record.guns)) }}%</template></a-table-column>
            </template>
          </a-table>
        </a-tab-pane>
      </a-tabs>
    </div>
  </Shell>
</template>

<style scoped>
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(440px,100%),1fr));gap:20px;padding:15px 0}
</style>
