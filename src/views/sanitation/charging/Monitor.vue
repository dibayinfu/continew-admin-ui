<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Message } from '@arco-design/web-vue'
import dayjs from 'dayjs'
import { snapshot } from './system'
import Shell from './Shell.vue'
import { type Gun, access, duration, mode, request, run, time } from './api'

const router = useRouter()
const guns = ref<Gun[]>([])
const selected = ref('')
const updated = ref('')
const now = ref(Date.now())
const states: Record<number, string> = { '0': '离线', '1': '空闲', '2': '已插枪', '3': '充电中', '4': '预约锁定', '255': '故障', '-1': '待更新' }
const colors = { '0': '#86909c', '1': '#165dff', '2': '#ed8500', '3': '#009e73', '4': '#722ed1', '255': '#ef4141', '-1': '#86909c' }
function gunLabel(g: Gun) {
  const letter = g.gun_name?.trim().match(/(?:^|[-_ ])([AB])枪?$/i)?.[1]?.toUpperCase()
  if (letter) return `${letter}枪`
  if (g.gun === `${g.pile}01`) return 'A枪'
  if (g.gun === `${g.pile}02`) return 'B枪'
  return '充电枪'
}

const rows = computed(() => guns.value.map((g) => {
  const stale = mode.value === 'api' && (!g.observed || now.value - dayjs(g.observed).valueOf() > 26 * 3600000
    || (g.state === 3 && now.value - dayjs(g.sample_time || g.observed).valueOf() > 90000))
  const state = stale ? -1 : g.state ?? -1
  const live = state === 3 && g.telemetry ? JSON.parse(g.telemetry) : {}
  return { ...g, state, live, gunLabel: gunLabel(g), label: states[state], color: colors[state] }
}))
const piles = computed(() => {
  const groups = new Map<string, typeof rows.value>()
  for (const gun of rows.value) {
    if (!groups.has(gun.pile)) groups.set(gun.pile, [])
    groups.get(gun.pile)!.push(gun)
  }
  return [...groups.values()]
})
function pileTitle(group: Gun[]) {
  const first = group[0]
  const name = group.find((g) => g.pile_name?.trim() && g.pile_name.trim() !== first.pile)?.pile_name
  if (name) return name.trim()
  const names = new Set(group.map((g) => g.gun_name?.trim()))
  for (const name of names) {
    const prefix = name?.match(/^(.+)-A$/)?.[1]
    if (prefix && prefix !== first.pile && names.size === 2 && names.has(`${prefix}-B`)) return prefix
  }
  return '未获取电桩名称'
}
const detail = computed(() => rows.value.find((g) => g.gun === selected.value))
const metrics = computed(() => [['充电桩', `${piles.value.length} 台`], ['充电枪', `${rows.value.length} 把`], ...[3, 1, 0].map((s) => [states[s], `${rows.value.filter((g) => g.state === s).length} 把`])])
let timer: number
let revision = 0
async function load() {
  const id = ++revision
  now.value = Date.now()
  await run(async () => {
    const result = await request<Gun[]>('monitor')
    if (revision !== id) return
    guns.value = result
    updated.value = dayjs().format('HH:mm:ss')
  })
}
const syncing = ref(false)
async function sync() {
  syncing.value = true
  await run(async () => {
    const result = await request<{ message: string }>('sync', {}, 'sync')
    Message.success(result.message)
    await load()
  })
  syncing.value = false
}
onMounted(() => {
  load()
  timer = window.setInterval(() => {
    if (mode.value === 'api') load()
  }, 15000)
})
onUnmounted(() => clearInterval(timer))
watch([access, mode, snapshot], () => {
  revision++
  guns.value = []
  selected.value = ''
}, { flush: 'sync' })
</script>

<template>
  <Shell title="充电监控" hide-snapshot :subtitle="`${guns[0]?.station_name || '项目充电站'} · ${mode === 'system' ? '同步时状态' : `每 15 秒刷新 ${updated}`}`" :metrics="guns.length ? metrics : []" @reload="load">
    <template #actions>
      <a-popconfirm v-if="mode === 'api'" content="同步设备档案？每日最多主动查询一次枪状态。" @ok="sync">
        <a-button :loading="syncing">同步电站</a-button>
      </a-popconfirm>
    </template>
    <a-empty v-if="!guns.length" class="panel" description="暂无设备，请先同步或导入快照" />
    <div class="piles">
      <section v-for="pile in piles" :key="pile[0].pile" class="panel">
        <div class="line"><h3>{{ pileTitle(pile) }}</h3><a-tag color="arcoblue">{{ pile[0].kw ?? '—' }} kW</a-tag></div>
        <div class="pile-meta">
          <div>电桩编码 <strong>{{ pile[0].pile }}</strong></div>
          <div>型号 <strong>{{ pile[0].model || '—' }}</strong></div>
        </div>
        <button v-for="g in pile" :key="g.gun" class="gun" :style="{ '--tone': g.color }" @click="selected = g.gun">
          <div class="line">
            <div class="gun-id">
              <b>{{ g.gunLabel }}</b>
              <small>{{ g.gun_name && g.gun_name !== g.gunLabel ? g.gun_name : g.gun }}</small>
            </div>
            <span>● {{ g.label }}</span>
          </div>
          <template v-if="g.live.StartTime">
            <div class="line">{{ g.plate || '未匹配车辆' }}<b>{{ g.live.Soc ?? '—' }}%</b></div>
            <a-progress :percent="(g.live.Soc || 0) / 100" :show-text="false" color="#009e73" />
            <small>已充 {{ g.live.TotalPower }} 度 · {{ duration(Math.max(0, dayjs(g.sample_time).diff(dayjs(g.live.StartTime), 'second'))) }}</small>
          </template>
        </button>
      </section>
    </div>
    <a-drawer :visible="!!detail" title="充电枪详情" :width="440" :footer="false" @cancel="selected = ''">
      <template v-if="detail">
        <dl class="charge-details">
          <template v-for="(value, label) in { '电站': detail.station_name, '电桩编码': detail.pile, '终端编码': detail.gun, '型号': detail.model, '额定功率 kW': detail.kw, '状态': detail.label, '状态时间': time(detail.observed) }" :key="label">
            <dt>{{ label }}</dt><dd>{{ value ?? '—' }}</dd>
          </template>
          <template v-if="detail.live.StartTime">
            <template v-for="(v, k) in { '车辆': detail.plate || detail.live.vin, '开始时间': detail.live.StartTime, '采样时间': time(detail.sample_time), '电量 %': detail.live.Soc, '电压 V': detail.live.VoltageA, '电流 A': detail.live.CurrentA, '已充电量 (度)': detail.live.TotalPower, '金额 (元)': detail.live.TotalMoney }" :key="k">
              <dt>{{ k }}</dt><dd>{{ v ?? '—' }}</dd>
            </template>
          </template>
        </dl>
        <a-button type="primary" @click="router.push({ name: 'ChargingOrders', query: { gun: detail.gun } })">查看充电记录</a-button>
      </template>
    </a-drawer>
  </Shell>
</template>

<style scoped>
.piles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:16px}
.panel h3,.pile-meta,.gun-id{overflow-wrap:anywhere}
.pile-meta{display:grid;gap:5px;margin-top:6px;color:var(--color-text-3);font-size:13px}
.pile-meta strong{margin-left:6px;font-weight:500;color:var(--color-text-2)}
.gun-id{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.gun{width:100%;display:grid;gap:9px;border:0;border-left:3px solid var(--tone);border-radius:6px;padding:15px;margin-top:14px;background:var(--color-fill-1);color:inherit;text-align:left;cursor:pointer}
.gun:hover{background:var(--color-fill-2)}
.gun span{color:var(--tone)}
</style>
