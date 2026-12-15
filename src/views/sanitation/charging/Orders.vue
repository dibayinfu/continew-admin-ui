<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Message } from '@arco-design/web-vue'
import ChargingDates from './ChargingDates.vue'
import { billingPeriods, defaultDepartment, gunLabel, loadVehicleVins, pileName, soc } from './orderFields'
import { snapshot } from './system'
import Shell from './Shell.vue'
import { type Gun, type Order, type Totals, access, decimal, duration, mode, month, request, run, time } from './api'

const route = useRoute()
const form = ref<Record<string, string>>({})
function defaultRange() {
  return mode.value === 'system' && snapshot.value ? [snapshot.value.from, snapshot.value.to] : month()
}
const dates = ref(defaultRange())
const guns = ref<Gun[]>([])
const piles = computed(() => {
  const groups = new Map<string, Gun[]>()
  for (const gun of guns.value) {
    if (!groups.has(gun.pile)) groups.set(gun.pile, [])
    groups.get(gun.pile)!.push(gun)
  }
  return new Map([...groups].map(([code, group]) => [code, pileName(group)]))
})
function pileTitle(order: Order) {
  return piles.value.get(order.pile) || (order.pile_name !== order.pile && order.pile_name) || '—'
}
type Choice = Pick<Order, 'plate' | 'department'>
const options = ref<Choice[]>([])
const choices = computed(() => {
  if (mode.value !== 'system') return options.value
  const [from, to] = dates.value || []
  return (snapshot.value?.orders || []).filter((order) => {
    const day = order.started.slice(0, 10)
    return day >= from && day <= to
  })
})
const departments = computed(() => [...new Set([defaultDepartment, ...choices.value.map(o => o.department).filter(Boolean)])])
const plates = computed(() => {
  const keyword = form.value.plate?.trim().toUpperCase() || ''
  return [...new Set(choices.value.filter(o => !form.value.department || (o.department || defaultDepartment) === form.value.department)
    .map(o => o.plate).filter(plate => plate && plate.toUpperCase().includes(keyword)))].sort().slice(0, 8)
})
const vins = ref(new Map<string, string>())
const vinStatus = ref('')
function vehicleVin(order: Order) {
  return order.vin || (order.department === defaultDepartment && vins.value.get(order.plate?.trim().toUpperCase())) || '—'
}
watch([mode, snapshot], ([source, data], _, onCleanup) => {
  vins.value = new Map()
  vinStatus.value = ''
  if (source !== 'system' || !data?.orders.some(o => o.plate && !o.vin)) return
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 15000)
  let active = true
  onCleanup(() => {
    active = false
    clearTimeout(timer)
    controller.abort()
  })
  vinStatus.value = '正在匹配车辆档案'
  loadVehicleVins(data.orders, controller.signal).then((values) => {
    if (!active) return
    vins.value = values
    vinStatus.value = ''
  }).catch(() => {
    if (active) vinStatus.value = '车辆档案暂不可用，部分 VIN 码缺失'
  }).finally(() => clearTimeout(timer))
}, { immediate: true })
const rows = ref<Order[]>([])
const total = ref<Totals>()
const page = ref(1)
const detail = ref<Order>()
const file = ref<HTMLInputElement>()
const applied = ref<Record<string, string>>({})
const loading = ref(false)
let revision = 0
function reset(link = false) {
  const q = link ? route.query : {}
  form.value = { department: q.allDepartments === '1' ? '' : defaultDepartment }
  for (const k of ['pile', 'plate', 'vin', 'exact', 'plateOnly']) if (q[k]) form.value[k] = String(q[k])
  dates.value = q.from && q.to ? [String(q.from), String(q.to)] : defaultRange()
  load()
}
async function load(n = 1, keep = false) {
  const id = ++revision
  const params: Record<string, string> = keep ? applied.value : { ...form.value, plate: form.value.plate?.trim(), seq: form.value.seq?.trim(), from: dates.value?.[0], to: dates.value?.[1] }
  loading.value = true
  await run(async () => {
    if (!params.from || !params.to) throw new Error('请选择日期范围')
    const result = await request<{ rows: Order[], summary: Totals, options?: Choice[] }>('orders', {
      ...params, page: String(n), includeOptions: keep ? '0' : '1',
    })
    if (id !== revision) return
    if (result.options) options.value = result.options
    applied.value = params
    rows.value = result.rows
    total.value = result.summary
    page.value = n
    if (!guns.value.length) {
      const devices = await request<Gun[]>('monitor')
      if (id === revision) guns.value = devices
    }
  })
  if (id === revision) loading.value = false
}
watch(() => route.fullPath, () => {
  if (route.name === 'ChargingOrders') reset(true)
}, { immediate: true })

function clearExact() {
  form.value.exact = form.value.plateOnly = ''
}
const cards = computed(() => {
  const t = total.value
  return [
    { label: '充电次数', value: t?.orders || 0, unit: '次', color: '#165dff' },
    { label: '充电车辆', value: t?.vehicles || 0, unit: '辆', color: '#009f72' },
    { label: '充电时长', value: duration(t?.seconds || 0), unit: '', color: '#e87515' },
    { label: '累计电量', value: decimal(t?.energy || 0, 4), unit: '度', color: '#6154d6' },
  ]
})
function download(template = false) {
  run(async () => {
    const blob = await request<Blob>('export', template ? { template: '1' } : applied.value)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = template ? '充电历史导入模板.xlsx' : '充电记录.xlsx'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  })
}
function upload() {
  const item = file.value?.files?.[0]
  if (!item) return
  file.value!.value = ''
  run(async () => {
    const data = new FormData()
    data.append('file', item)
    const result = await request<{ added: number, duplicates: number }>('import', {}, data)
    Message.success(`导入 ${result.added} 条，重复 ${result.duplicates} 条`)
    await load()
  })
}
const periods = computed(() => billingPeriods(detail.value?.periods))
const fields = computed(() => {
  const d = detail.value
  if (!d) return {}
  return {
    车辆信息: { 车牌号: d.plate, VIN码: vehicleVin(d), 机构: d.department || defaultDepartment },
    设备信息: { 充电桩: pileTitle(d), 电桩编码: d.pile, 终端编码: d.gun, 功率: d.kw == null ? '—' : `${Number(d.kw)} kW` },
    充电信息: {
      单号: d.seq, 开始时间: time(d.started), 结束时间: time(d.ended), 充电时长: duration(d.seconds),
      电量变化: soc(d), '充电量（度）': decimal(d.energy, 4), 订单金额: `${decimal(d.amount)} 元`,
    },
  }
})
watch([access, mode, snapshot], () => {
  dates.value = defaultRange()
  revision++
  rows.value = []
  form.value = { department: defaultDepartment }
  total.value = undefined
  detail.value = undefined
  guns.value = []
  options.value = []
  applied.value = {}
  page.value = 1
  loading.value = false
}, { flush: 'sync' })
</script>

<template>
  <Shell title="充电记录" subtitle="按开始充电时间查询已结算订单 · 金额按平台订单口径展示" hide-snapshot @reload="load()">
    <template v-if="mode === 'api'" #actions>
      <input ref="file" type="file" accept=".xlsx" hidden @change="upload">
      <a-button @click="download(true)">下载模板</a-button>
      <a-popconfirm content="按模板导入历史记录？单号和终端编码需对应接口编码。" @ok="file?.click()"><a-button>历史导入</a-button></a-popconfirm>
      <a-button type="primary" :disabled="!total?.orders" @click="download()">导出结果</a-button>
    </template>
    <template #filters>
      <section class="panel order-toolbar">
        <div class="query-row date-filters">
          <ChargingDates v-model="dates" @shortcut="load()" />
          <a-select v-model="form.department" class="department" placeholder="全部机构" aria-label="机构" allow-clear allow-search>
            <a-option v-for="name in departments" :key="name" :value="name">{{ name }}</a-option>
          </a-select>
        </div>
        <div class="query-row record-filters">
          <a-auto-complete v-model="form.plate" class="vehicle" :data="plates" :filter-option="false" placeholder="车牌号" aria-label="车牌号"
            allow-clear @change="clearExact" @clear="clearExact" @press-enter="load()" />
          <a-select v-model="form.pile" class="pile" placeholder="充电桩编号 / 电桩编码" aria-label="充电桩编号或电桩编码" allow-search allow-clear>
            <a-option v-for="[code, name] in piles" :key="code" :value="code" :label="name ? name + ' · ' + code : code">
              {{ name ? name + ' · ' + code : code }}
            </a-option>
          </a-select>
          <a-input v-if="mode === 'api'" v-model="form.vin" class="order-input vin" placeholder="VIN码" allow-clear @input="clearExact" @press-enter="load()" />
          <a-input v-model="form.seq" class="order-input" placeholder="充电单号" allow-clear @press-enter="load()" />
          <div class="query-actions">
            <a-button type="primary" :loading="loading" @click="load()"><template #icon><icon-search /></template>查询</a-button>
            <a-button @click="reset()"><template #icon><icon-refresh /></template>重置</a-button>
          </div>
        </div>
      </section>
    </template>
    <section class="order-summary">
      <div v-for="card in cards" :key="card.label" class="panel metric">
        <span>{{ card.label }}</span>
        <div><strong :style="{ color: card.color }">{{ card.value }}</strong> {{ card.unit }}</div>
      </div>
    </section>
    <div class="panel orders-panel">
      <a-table row-key="seq" :loading="loading" :data="rows" :pagination="false" :scroll="{ x: 1979 }">
        <template #columns>
          <a-table-column title="车牌号" :width="132" fixed="left"><template #cell="{ record }">{{ record.plate || '—' }}</template></a-table-column>
          <a-table-column title="充电桩" :width="125"><template #cell="{ record }">{{ pileTitle(record) }}</template></a-table-column>
          <a-table-column title="电桩编码" data-index="pile" :width="166" />
          <a-table-column title="充电枪" :width="92"><template #cell="{ record }">{{ gunLabel(record) }}</template></a-table-column>
          <a-table-column title="开始时间" :width="185"><template #cell="{ record }">{{ time(record.started) }}</template></a-table-column>
          <a-table-column title="结束时间" :width="185"><template #cell="{ record }">{{ time(record.ended) }}</template></a-table-column>
          <a-table-column title="充电时长" :width="150"><template #cell="{ record }">{{ duration(record.seconds) }}</template></a-table-column>
          <a-table-column title="电量变化" :width="138"><template #cell="{ record }">{{ soc(record) }}</template></a-table-column>
          <a-table-column title="充电量（度）" :width="132" align="right"><template #cell="{ record }">{{ decimal(record.energy, 4) }}</template></a-table-column>
          <a-table-column title="订单金额（元）" :width="145" align="right"><template #cell="{ record }">{{ decimal(record.amount) }}</template></a-table-column>
          <a-table-column title="VIN码" :width="208"><template #cell="{ record }">{{ vehicleVin(record) }}</template></a-table-column>
          <a-table-column title="机构" :width="236"><template #cell="{ record }">{{ record.department || defaultDepartment }}</template></a-table-column>
          <a-table-column title="操作" fixed="right" :width="80"><template #cell="{ record }"><a-link @click="detail = record">详情</a-link></template></a-table-column>
        </template>
      </a-table>
      <div class="table-footer">
        <small>{{ vinStatus }}</small>
        <a-pagination :current="page" :total="total?.orders || 0" :page-size="20" show-total @change="load($event, true)" />
      </div>
    </div>
    <a-drawer :visible="!!detail" title="充电订单详情" width="min(620px, 100vw)" :footer="false" @cancel="detail = undefined">
      <section v-for="(values, title) in fields" :key="title">
        <h3>{{ title }}</h3>
        <dl class="charge-details"><template v-for="(v, k) in values" :key="k"><dt>{{ k }}</dt><dd>{{ v === '' ? '—' : v ?? '—' }}</dd></template></dl>
      </section>
      <h3>分时计费</h3>
      <a-table v-if="periods.length" :data="periods" :pagination="false" size="small" :scroll="{ x: 550 }" :columns="[
        { title: '开始时间', dataIndex: 'start' }, { title: '结束时间', dataIndex: 'end' },
        { title: '电量（度）', dataIndex: 'energy' }, { title: '电费（元）', dataIndex: 'electricity' }, { title: '服务费（元）', dataIndex: 'service' },
      ]" />
      <a-empty v-else description="该订单未提供分时计费明细" />
    </a-drawer>
  </Shell>
</template>

<style scoped>
.order-toolbar.panel { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px 12px; }
.query-row, .query-actions, .table-footer { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.query-row { min-width: 0; }
.date-filters { flex: 1 1 730px; }
.record-filters { flex: 1 1 625px; }
.record-filters:has(.vin) { flex-basis: 820px; }
.query-row > :deep(*) { min-width: 0; max-width: 100%; }
.query-row > :deep(.dates) { flex: 1 1 246px; }
.query-row > :deep(.department) { flex: 1 1 218px; }
.query-row > :deep(.vehicle) { flex: 1 1 110px; }
.query-row > :deep(.pile) { flex: 2 1 180px; }
.query-row .order-input { flex: 1 1 136px; }
.query-actions { flex-wrap: nowrap; }
.order-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.order-summary .metric { padding: 10px 14px; font-size: 13px; color: var(--color-text-2); }
.metric div { margin-top: 4px; }
.metric strong { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
.orders-panel { min-width: 0; }
.table-footer { margin-top: 16px; justify-content: space-between; }
@media (max-width: 900px) {
  .order-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .metric strong { font-size: 18px; }
}
</style>
