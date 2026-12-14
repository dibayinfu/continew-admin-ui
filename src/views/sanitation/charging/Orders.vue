<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Message } from '@arco-design/web-vue'
import dayjs from 'dayjs'
import { snapshot } from './system'
import Shell from './Shell.vue'
import { type Gun, type Order, type Totals, access, decimal, duration, mode, month, reason, reasons, request, run, summary, time } from './api'

const route = useRoute()
const form = ref<Record<string, string>>({})
function defaultRange() {
  return mode.value === 'system' && snapshot.value ? [snapshot.value.from, snapshot.value.to] : month()
}
const dates = ref(defaultRange())
const guns = ref<Gun[]>([])
const piles = computed(() => [...new Map(guns.value.map((g) => [g.pile, g])).values()])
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
  form.value = {}
  for (const k of ['gun', 'pile', 'plate', 'vin', 'exact', 'plateOnly']) if (q[k]) form.value[k] = String(q[k])
  dates.value = q.from && q.to ? [String(q.from), String(q.to)] : defaultRange()
  load()
}
async function load(n = 1, keep = false) {
  const id = ++revision
  const params = keep ? applied.value : { ...form.value, from: dates.value?.[0], to: dates.value?.[1] }
  loading.value = true
  await run(async () => {
    if (!params.from || !params.to) throw new Error('请选择日期范围')
    const result = await request<{ rows: Order[], summary: Totals }>('orders', { ...params, page: String(n) })
    if (id !== revision) return
    applied.value = params
    rows.value = result.rows
    total.value = result.summary
    page.value = n
    if (!guns.value.length) guns.value = await request<Gun[]>('monitor')
  })
  if (id === revision) loading.value = false
}
watch(() => route.fullPath, () => {
  if (route.name === 'ChargingOrders') reset(true)
}, { immediate: true })

function shortcut(i: number) {
  const day = dayjs().subtract(i, 'day').format('YYYY-MM-DD')
  const last = dayjs().subtract(1, 'month')
  dates.value = i < 2 ? [day, day] : i === 2 ? month() : [last.startOf('month').format('YYYY-MM-DD'), last.endOf('month').format('YYYY-MM-DD')]
  load()
}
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
const fields = computed(() => {
  const d = detail.value
  if (!d) return {}
  return {
    车辆信息: { 车牌号: d.plate, VIN: d.vin, 车型: d.kind, 所属机构: d.department, 档案关联: d.matched ? '已匹配' : '未匹配' },
    设备信息: { '电站': d.station_name, '充电桩': d.pile_name || d.pile, '终端编码': d.gun, '功率 kW': d.kw },
    充电信息: { '单号': d.seq, '来源': d.origin === 'system' ? '云快充系统' : d.origin === 'push' ? '云快充推送' : '历史导入', '开始': time(d.started), '结束': time(d.ended), '时长': duration(d.seconds), '电量变化 %': `${d.start_soc ?? '—'} → ${d.end_soc ?? '—'}`, '充电量 (度)': decimal(d.energy, 4), '结束原因': reason(d.reason) },
    订单费用: { '电费 (元)': decimal(d.electricity), '服务费 (元)': decimal(d.service_fee), '总金额 (元)': decimal(d.amount) },
  }
})
watch([access, mode, snapshot], () => {
  dates.value = defaultRange()
  revision++
  rows.value = []
  form.value = {}
  total.value = undefined
  detail.value = undefined
  guns.value = []
}, { flush: 'sync' })
</script>

<template>
  <Shell title="充电记录" subtitle="按开始充电时间查询已结算订单 · 金额按平台订单口径展示" :metrics="total ? summary(total) : []" @reload="load()">
    <template v-if="mode === 'api'" #actions>
      <input ref="file" type="file" accept=".xlsx" hidden @change="upload">
      <a-button @click="download(true)">下载模板</a-button>
      <a-popconfirm content="按模板导入历史记录？单号和终端编码需对应接口编码。" @ok="file?.click()"><a-button>历史导入</a-button></a-popconfirm>
      <a-button type="primary" :disabled="!total?.orders" @click="download()">导出结果</a-button>
    </template>
    <template #filters>
      <div class="panel filters">
        <a-range-picker v-model="dates" value-format="YYYY-MM-DD" :allow-clear="false" />
        <a-button v-for="(name, i) in ['今日', '昨日', '本月', '上月']" :key="name" size="small" @click="shortcut(i)">{{ name }}</a-button>
        <a-input v-for="(label, key) in mode === 'system' ? { plate: '车辆', seq: '充电单号' } : { plate: '车牌号', vin: 'VIN 码', seq: '充电单号', department: '所属机构', kind: '车型' }" :key="key" v-model="form[key]" :placeholder="label" allow-clear @input="form.exact = form.plateOnly = ''" @press-enter="load()" />
        <a-select v-model="form.pile" placeholder="全部充电桩" allow-clear @change="form.gun = ''">
          <a-option v-for="g in piles" :key="g.pile" :value="g.pile">{{ g.pile_name || g.pile }}</a-option>
        </a-select>
        <a-select v-model="form.gun" placeholder="全部充电枪" allow-clear>
          <a-option v-for="g in guns.filter(x => !form.pile || x.pile === form.pile)" :key="g.gun" :value="g.gun">{{ g.gun_name || g.gun }}</a-option>
        </a-select>
        <a-select v-if="mode === 'api'" v-model="form.reason" placeholder="结束原因" allow-clear allow-create allow-search>
          <a-option v-for="(s, i) in reasons" :key="i" :value="String(i)">{{ s }}</a-option>
        </a-select>
        <a-button type="primary" @click="load()">查询</a-button><a-button @click="reset()">重置</a-button>
      </div>
    </template>
    <div class="panel">
      <a-table row-key="seq" :loading="loading" :data="rows" :pagination="false" :scroll="{ x: 1850 }">
        <template #columns>
          <a-table-column title="车辆 / 车型" :width="175" fixed="left">
            <template #cell="{ record: r }">{{ r.plate || r.vin || '—' }}<br><small>{{ r.matched ? r.kind || '已匹配' : '未匹配档案' }}</small></template>
          </a-table-column>
          <a-table-column title="充电桩 / 枪" :width="195"><template #cell="{ record: r }">{{ r.pile_name || r.pile }}<br><small>{{ r.gun_name || r.gun }}</small></template></a-table-column>
          <a-table-column title="开始时间" :width="185"><template #cell="{ record }">{{ time(record.started) }}</template></a-table-column>
          <a-table-column title="结束时间" :width="185"><template #cell="{ record }">{{ time(record.ended) }}</template></a-table-column>
          <a-table-column title="时长" :width="145"><template #cell="{ record }">{{ duration(record.seconds) }}</template></a-table-column>
          <a-table-column title="起止电量" :width="140"><template #cell="{ record: r }">{{ r.start_soc ?? '—' }}% → {{ r.end_soc ?? '—' }}%</template></a-table-column>
          <a-table-column title="充电量 (度)" :width="125"><template #cell="{ record }">{{ decimal(record.energy, 4) }}</template></a-table-column>
          <a-table-column v-for="(name, k) in { electricity: '电费', service_fee: '服务费', amount: '总金额' }" :key="k" :title="`${name} (元)`" :width="120"><template #cell="{ record }">{{ decimal(record[k]) }}</template></a-table-column>
          <a-table-column title="结束原因" :width="165"><template #cell="{ record }">{{ reason(record.reason) }}</template></a-table-column>
          <a-table-column title="操作" fixed="right" :width="85"><template #cell="{ record }"><a-link @click="detail = record">详情</a-link></template></a-table-column>
        </template>
      </a-table>
      <a-pagination style="margin-top:16px;justify-content:flex-end" :current="page" :total="total?.orders || 0" :page-size="20" show-total @change="load($event, true)" />
    </div>
    <a-drawer :visible="!!detail" title="充电订单详情" :width="520" :footer="false" @cancel="detail = undefined">
      <section v-for="(values, title) in fields" :key="title">
        <h3>{{ title }}</h3>
        <dl class="charge-details"><template v-for="(v, k) in values" :key="k"><dt>{{ k }}</dt><dd>{{ v ?? '—' }}</dd></template></dl>
      </section>
      <h3>分时计费</h3>
      <a-table
        :data="JSON.parse(detail?.periods || '[]')" :pagination="false" :columns="[
          { title: '开始', dataIndex: 'DetailStartTime' }, { title: '结束', dataIndex: 'DetailEndTime' },
          { title: '度数', dataIndex: 'DetailPower' }, { title: '电费', dataIndex: 'DetailElecMoney' }, { title: '服务费', dataIndex: 'DetailSeviceMoney' },
        ]"
      />
    </a-drawer>
  </Shell>
</template>
