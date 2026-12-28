<template>
  <section class="gi_page stays">
    <header class="page-header">
      <div>
        <h2 class="page-title">超时停留分析</h2>
        <div class="page-subtitle">查看车辆在作业时段内的超时停留记录</div>
      </div>
      <div class="page-actions">
        <a-tag v-if="demo" color="orange">示例数据</a-tag>
        <a-tag v-else-if="data" :color="enabled ? 'blue' : 'gray'">{{ status }}</a-tag>
        <a-popover key="cases" trigger="click" position="br" title="案例">
          <a-button type="text" shape="circle" aria-label="查看案例">
            <template #icon><IconExclamationCircle :size="20" /></template>
          </a-button>
          <template #content>
            <div class="case-links">
              <a v-for="item in cases" :key="item.url" :href="item.url" target="_blank" rel="noopener noreferrer">
                {{ item.label }} <IconLaunch />
              </a>
            </div>
          </template>
        </a-popover>
        <a-button key="mode" :disabled="saving" @click="switchMode">{{ demo ? '返回实时数据' : '查看示例' }}</a-button>
        <a-button key="places" @click="openPlaces()">电子围栏</a-button>
        <a-button key="rules" type="primary" @click="openRules">规则设置</a-button>
      </div>
    </header>
    <a-alert v-if="error || data?.problem" type="warning">{{ error || data?.problem }}</a-alert>
    <article>
      <div class="toolbar">
        <div><span>日期</span><a-range-picker v-model="dates" value-format="YYYY-MM-DD" allow-clear /></div>
        <div><span>机构</span>
          <a-select :model-value="owner || undefined" :options="organizationOptions" placeholder="请选择机构" aria-label="机构"
            allow-search :disabled="switching || saving" @change="changeOwner(Number($event))" />
        </div>
        <div><span>车牌号</span>
          <a-auto-complete v-model="plate" :data="plateSuggestions" :filter-option="false" allow-clear
            placeholder="输入车牌号" aria-label="车牌号" @focus="ensureFleet" />
        </div>
        <div><span>车型</span><a-select v-model="type" aria-label="车型" :options="types" allow-clear placeholder="请选择车型" /></div>
        <div class="duration-filter">
          <a-select v-model="minMinutes" :options="durationOptions" allow-clear placeholder="停留时长" aria-label="搜索停留时长" />
        </div>
        <a-space>
          <a-button type="primary" :loading="busy" :disabled="switching" @click="query">查询</a-button>
          <a-button @click="resetFilters">重置</a-button>
        </a-space>
      </div>
      <a-table :data="rows" :bordered="false" :loading="switching" :pagination="{ current:page, pageSize:12, showTotal:true }"
        @page-change="page=$event" row-key="key" :scroll="{ x: 1320 }">
        <template #columns>
          <a-table-column title="车牌号" :width="126">
            <template #cell="{record}"><a-link @click="openPlaces(record.stop,record.active)">{{ record.plate }}</a-link></template>
          </a-table-column>
          <a-table-column title="姓名" data-index="driver" :width="98" ellipsis tooltip />
          <a-table-column title="作业时间" data-index="workPeriod" :width="158" />
          <a-table-column title="车型" data-index="type" :width="118" ellipsis tooltip />
          <a-table-column title="停留开始时间" data-index="start" :width="186" />
          <a-table-column title="停留结束时间" data-index="end" :width="186" />
          <a-table-column title="停留时长" data-index="length" :width="140" />
          <a-table-column title="停留地点" data-index="address" ellipsis tooltip />
          <a-table-column title="超时停留类型" :width="142"><template #cell>超时停留</template></a-table-column>
        </template>
        <template #empty><a-empty :description="error ? '暂时无法获取数据' : !enabled && !events.length ? '请在规则设置中启用监测' : '暂无符合条件的超时停留'" /></template>
      </a-table>
    </article>

    <a-drawer v-model:visible="rulesOpen" title="超时停留规则" :width="'min(960px,100vw)'" :footer="false">
      <div class="rule-head">
        <a-select :model-value="owner" :options="organizationOptions" allow-search aria-label="所属机构"
          placeholder="选择机构" :disabled="switching || saving" @change="selectRuleOwner(Number($event))" />
        <a-input-search v-model="ruleSearch" allow-clear placeholder="搜索规则名称" />
        <a-select v-model="ruleStatus" aria-label="启用状态">
          <a-option value="all">全部状态</a-option>
          <a-option value="on">启用</a-option>
          <a-option value="off">停用</a-option>
        </a-select>
        <a-button type="primary" :disabled="switching || saving" @click="edit()">新增规则</a-button>
      </div>
      <a-table :data="filteredRules" row-key="id" :loading="switching" :pagination="{ current:rulePage, pageSize:ruleSize, showTotal:true, showPageSize:true, pageSizeOptions:[10,20,50] }"
        @page-change="rulePage=$event" @page-size-change="ruleSize=$event; rulePage=1" :bordered="false" :scroll="{x:850}">
        <template #columns>
          <a-table-column title="规则名称" data-index="name" />
          <a-table-column title="监控车辆"><template #cell="{record:r}">{{ scopeText(r) }}</template></a-table-column>
          <a-table-column title="生效时间" :width="164"><template #cell="{record:r}">
            <span v-if="!r.shifts.length">全天</span>
            <div v-for="s in r.shifts" :key="s.start">{{ s.start }} – {{ s.start > s.end ? '次日' : '' }}{{ s.end }}</div>
          </template></a-table-column>
          <a-table-column title="停留时长"><template #cell="{record:r}">{{ r.minutes }} 分钟</template></a-table-column>
          <a-table-column title="忽略地点"><template #cell="{record:r}">{{ config.fences.filter(f=>f.enabled && r.ignored.includes(f.id)).length }} 个已启用</template></a-table-column>
          <a-table-column title="启用" :width="76"><template #cell="{record:r}"><a-switch :model-value="r.enabled" :disabled="saving || switching" @change="toggle(r)" /></template></a-table-column>
          <a-table-column title="操作"><template #cell="{record:r}">
            <a-space>
              <a-link :disabled="saving || switching" @click="edit(r)">编辑</a-link>
              <a-popconfirm content="删除此规则？历史记录将保留。" @ok="remove(r)"><a-link status="danger" :disabled="saving || switching">删除</a-link></a-popconfirm>
            </a-space>
          </template></a-table-column>
        </template>
        <template #empty><a-empty :description="config.rules.length ? '没有符合条件的规则' : '尚未设置超时停留规则，点击新增规则开始监测'" /></template>
      </a-table>
      <small>每天生效，优先级依次为指定车辆、车辆类型、全部车辆。</small>
    </a-drawer>

    <a-drawer v-model:visible="editing" :width="'min(510px,100vw)'" :title="existing ? '编辑超时停留规则' : '新增超时停留规则'"
      :on-before-ok="submit" ok-text="保存" :ok-loading="saving">
      <a-form :model="draft" layout="vertical">
        <a-form-item label="所属机构" required>
          <a-select :model-value="ruleOwner" :options="organizationOptions" allow-search placeholder="请选择所属机构"
            :disabled="existing || switching || saving" @change="selectRuleOwner(Number($event))" />
        </a-form-item>
        <a-form-item label="规则名称" required><a-input v-model="draft.name" placeholder="例如：小勾臂车白班" :max-length="40" /></a-form-item>
        <a-form-item label="监控车辆" required>
          <div class="full">
            <a-radio-group v-model="draft.scope" @change="draft.targets=[]">
              <a-radio value="ALL">全部车辆</a-radio><a-radio value="TYPE">按车辆类型</a-radio><a-radio value="VEHICLE">指定车辆</a-radio>
            </a-radio-group>
            <a-select v-if="draft.scope!=='ALL'" :key="draft.scope" v-model="draft.targets" multiple allow-search allow-clear
              :options="draft.scope==='TYPE' ? types : options" :placeholder="draft.scope==='TYPE' ? '选择车辆类型' : '搜索车牌，可多选'" />
            <small v-if="fleetError && draft.scope==='VEHICLE'">{{ fleetError }}</small>
          </div>
        </a-form-item>
        <a-form-item label="生效时间" required>
          <div class="full">
            <a-radio-group :model-value="draft.shifts.length ? 'custom' : 'all'" @change="setTime">
              <a-radio value="all">全天</a-radio><a-radio value="custom">指定时间</a-radio>
            </a-radio-group>
            <div v-for="(s,i) in draft.shifts" :key="i" class="shift">
              <input v-model="s.start" type="time" aria-label="开始时间" /> 至 {{ s.end && s.end < s.start ? '次日' : '' }}
              <input v-model="s.end" type="time" aria-label="结束时间" />
              <a-link v-if="draft.shifts.length>1" @click="draft.shifts.splice(i,1)">删除</a-link>
            </div>
            <a-link v-if="draft.shifts.length && draft.shifts.length<8" @click="draft.shifts.push({start:'',end:''})">+ 添加时间段</a-link>
          </div>
        </a-form-item>
        <a-form-item label="停留时长" required>
          <a-input-number v-model="draft.minutes" :min="1" :max="720" :precision="0"><template #suffix>分钟</template></a-input-number>
        </a-form-item>
        <a-form-item label="忽略地点">
          <a-select v-model="draft.ignored" multiple allow-clear allow-search placeholder="选择允许长时间停留的地点">
            <a-option v-for="f in working.fences" :key="f.id" :value="f.id" :disabled="!f.enabled && !draft.ignored.includes(f.id)">{{ f.name }}{{ f.enabled ? '' : '（已停用）' }}</a-option>
          </a-select>
        </a-form-item>
        <a-form-item label="启用规则"><a-switch v-model="draft.enabled" /></a-form-item>
      </a-form>
    </a-drawer>
    <StayPlaces ref="places" :owner="owner" :organizations="organizationOptions" :change-owner="changeOwner" :switching="switching" :config="config" :demo="demo" :persist="persist" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Message } from '@arco-design/web-vue'
import { IconExclamationCircle, IconLaunch } from '@arco-design/web-vue/es/icon'
import StayPlaces from './components/StayPlaces.vue'
import { staySeconds, stayLength, stayOrganization, clone, example, getStayReport, StayAccessError, stayErrorMessage, saveConfig, newRule, validate, vehicleTypes, demoFleet, getFleet, demoOrganizations, type Organization,
  type Report, type Stop, type Config, type Rule, type Vehicle } from './vehicle-stays'

const cases = [
  { label: 'CMSV6 · 停车超时规则', url: 'https://docs.alwaycare.com/docs/1573/' },
  { label: 'Verizon Connect · 长时间停留告警', url: 'https://reveal-help.verizonconnect.com/hc/en-au/articles/360010453700-Alert-Types' },
]
const data = ref<Report>()
const demo = ref(false)
const organizations = ref<Organization[]>([])
const organizationOptions = computed(()=>organizations.value.map(o=>({value:o.id,label:o.name})))
const owner = ref(stayOrganization.value)
const switching = ref(false)
const samples = new Map<number,Report>()
const busy = ref(false)
const error = ref('')
const minMinutes = ref<number>()
const durationOptions = [20,40,60,120].map(value => ({ value, label: '≥' + value + '分钟' }))
const page = ref(1)
const dates = ref<string[]>([])
const type = ref('')
const plate = ref('')
const fleet = ref<Vehicle[]>([])
const fleetError = ref('')
const config = computed<Config>(()=>data.value?.config || {version:0,rules:[],fences:[]})
const enabled = computed(()=>config.value.rules.some(r=>r.enabled))
const status = computed(() => {
  const d = data.value
  if (!d || !enabled.value) return '监测未启用'
  if (!d.monitoring) return '非监测时段'
  return d.updated ? '有效定位 ' + d.samples + ' 辆 · ' + d.updated.slice(11,19) + ' 更新' : '等待首次定位'
})
const events = computed(() => {
  const d = data.value
  if (!d) return []
  const row = (stop: Stop, active: boolean) => {
    const seconds = staySeconds(stop)
    return {
      key: stop.origin.id + '-' + stop.origin.time, active, stop, plate: stop.origin.plate,
      type: stop.origin.type || '—', driver: stop.origin.driver || '—', workPeriod: stop.workPeriod || '—',
      address: stop.origin.address || stop.origin.lng.toFixed(5)+', '+stop.origin.lat.toFixed(5),
      start: stop.origin.time.replace('T',' '), end: active ? '—' : stop.last.replace('T',' '),
      seconds, length: stayLength(seconds),
    }
  }
  return [...d.active.map(s => row(s,true)), ...d.history.map(s => row(s,false))]
    .sort((a,b) => b.start.localeCompare(a.start))
})
const types = computed(()=>[...new Set([...vehicleTypes,...fleet.value.map(v=>v.type),...events.value.map(v=>v.type)])].filter(t=>t && t!=='—'))
const options = computed(()=>fleet.value.map(v=>({value:String(v.id),label:v.plate+' · '+v.type})))
const plateQuery = computed(() => plate.value.trim().toUpperCase())
const plates = computed(() => [...new Set([...events.value, ...fleet.value].map(v => v.plate).filter(Boolean))])
const plateSuggestions = computed(() => plates.value.filter(p => p.toUpperCase().includes(plateQuery.value)))
const rows = computed(() => events.value.filter(r => (!dates.value?.length || (r.start.slice(0,10)>=dates.value[0] && r.start.slice(0,10)<=dates.value[1]))
  && (!type.value || type.value===r.type) && r.plate.toUpperCase().includes(plateQuery.value)
  && r.seconds >= (minMinutes.value || 0) * 60))
watch([dates,owner,plate,type,minMinutes], () => { page.value=1 })
watch(() => rows.value.length, n => { page.value=Math.min(page.value,Math.max(1,Math.ceil(n/12))) })
function query() {
  page.value=1
  void load()
}
function resetFilters() {
  dates.value=[]
  type.value=plate.value=''
  minMinutes.value=undefined
  page.value=1
}
let timer: number
let version = 0
let lastSuccess = ''
function clearUnauthorized(e: unknown) {
  if (!(e instanceof StayAccessError)) return
  version++
  busy.value = false
  data.value = undefined
  owner.value = stayOrganization.value = 0
  organizations.value = []
  fleet.value = []
  editing.value = rulesOpen.value = false
  places.value?.close()
  error.value = e.message
}
async function load(target=owner.value) {
  if (demo.value || (switching.value && target===owner.value)) return false
  const request = ++version
  busy.value = true
  try {
    const { report: d, choices } = await getStayReport(target)
    if (request !== version) return false
    lastSuccess = new Date().toLocaleString('zh-CN', { hour12: false })
    organizations.value = choices
    owner.value = stayOrganization.value = d.organizationId
    data.value = d
    error.value = ''
    return true
  } catch (e) {
    if (request === version) {
      const message = stayErrorMessage(e)
      if (e instanceof StayAccessError) clearUnauthorized(e)
      else if (switching.value) Message.warning('切换机构失败，' + message)
      else error.value = message + (data.value ? ' 正在显示上次成功查询的数据（' + lastSuccess + '）。' : '')
    }
    return false
  } finally { if (request === version) busy.value = false }
}
async function changeOwner(id:number) {
  if (!id || switching.value || saving.value) return false
  if (id===owner.value) return true
  const mode=modeVersion
  switching.value=true
  try {
    if (demo.value) {
      if (data.value) samples.set(owner.value,data.value)
      data.value=samples.get(id) || example(id)
      owner.value=id
    } else if (!await load(id)) return false
    fleet.value=demo.value && id===1 ? demoFleet : []
    plate.value=''
    fleetError.value=''
    return true
  } finally { if (mode===modeVersion) switching.value=false }
}
let modeVersion=0
function switchMode() {
  version++
  modeVersion++
  switching.value=false
  demo.value = !demo.value
  samples.clear()
  owner.value=demo.value ? 1 : stayOrganization.value
  organizations.value=demo.value ? demoOrganizations : []
  data.value = demo.value ? example() : undefined
  fleet.value = demo.value ? demoFleet : []
  busy.value=false
  resetFilters()
  error.value = fleetError.value = ''
  void load()
}
onMounted(() => { void load(); timer = window.setInterval(() => {
  if (!busy.value && !saving.value && !switching.value) void load()
}, 30000) })
onBeforeUnmount(() => { version++; modeVersion++; window.clearInterval(timer) })

const places = ref<InstanceType<typeof StayPlaces>>()
const rulesOpen = ref(false), editing = ref(false), saving = ref(false), existing = ref(false)
const ruleSearch = ref(''), ruleStatus = ref('all')
const rulePage = ref(1), ruleSize = ref(10), ruleOwner = ref(0)
const filteredRules = computed(() => {
  const query = ruleSearch.value.trim().toLowerCase()
  return config.value.rules.filter(r => r.name.toLowerCase().includes(query)
    && (ruleStatus.value === 'all' || r.enabled === (ruleStatus.value === 'on')))
})
watch([ruleSearch,ruleStatus,owner], () => { rulePage.value=1 })
watch(() => filteredRules.value.length, n => {
  rulePage.value=Math.min(rulePage.value,Math.max(1,Math.ceil(n/ruleSize.value)))
})
function resetRuleFilters() {
  ruleSearch.value=''
  ruleStatus.value='all'
  rulePage.value=1
}
const draft = ref(newRule())
const working = ref<Config>({version:0,rules:[],fences:[]})
function ready() {
  if (data.value) return true
  Message.warning('请连接采集服务，或点击查看示例')
  return false
}
function openPlaces(stop?:Stop, active=false) {
  if (ready()) places.value?.open(stop,active)
}
function openRules() {
  if (!ready()) return
  resetRuleFilters()
  rulesOpen.value=true
  void loadFleet()
}
async function selectRuleOwner(id:number) {
  if (id===owner.value || (editing.value && existing.value)) return
  if (!await changeOwner(id)) return
  resetRuleFilters()
  if (editing.value) {
    ruleOwner.value=id
    working.value=clone(config.value)
    draft.value.targets=[]
    draft.value.ignored=[]
  }
  await loadFleet()
}
function ensureFleet() {
  if (owner.value && !switching.value && !fleet.value.length) void loadFleet()
}
async function loadFleet() {
  if (demo.value) return
  const id=owner.value, mode=modeVersion
  try {
    const result=await getFleet(id)
    if (mode===modeVersion && owner.value===id) {
      fleet.value=result
      fleetError.value=result.length ? '' : '当前机构未获取到车辆'
    }
  } catch (e) {
    if (mode !== modeVersion || owner.value !== id) return
    clearUnauthorized(e)
    fleetError.value = stayErrorMessage(e)
  }
}
function scopeText(r:Rule) {
  if (r.scope==='ALL') return '全部车辆'
  return r.scope==='TYPE' ? r.targets.join('、') : '指定 '+r.targets.length+' 辆'
}
function edit(r?:Rule) {
  if (switching.value || saving.value || !ready()) return
  ruleOwner.value=owner.value
  working.value=clone(config.value)
  existing.value=!!r
  draft.value=r ? clone(r) : newRule()
  editing.value=true
}
function setTime(value:unknown) {
  draft.value.shifts=value==='all' ? [] : newRule().shifts
}
async function persist(next:Config) {
  if (saving.value || switching.value || !ready()) return false
  const warning=validate(next)
  if (warning) { Message.warning(warning); return false }
  saving.value=true
  try {
    if (demo.value) data.value!.config=clone(next)
    else { await saveConfig(next,owner.value); await load() }
    Message.success(demo.value ? '已更新示例配置，历史示例保持不变' : '已保存')
    return true
  } catch (e) { clearUnauthorized(e); Message.error(stayErrorMessage(e)); return false }
  finally { saving.value=false }
}
async function submit() {
  if (!ruleOwner.value || ruleOwner.value!==owner.value || switching.value) {
    Message.warning('请确认所属机构后再保存')
    return false
  }
  const next=clone(working.value)
  const index=next.rules.findIndex(r=>r.id===draft.value.id)
  if (index<0) next.rules.push(draft.value)
  else next.rules[index]=draft.value
  const saved=await persist(next)
  if (saved && index<0) {
    resetRuleFilters()
    rulePage.value=Math.ceil(next.rules.length/ruleSize.value)
  }
  return saved
}
function toggle(r:Rule) {
  const next=clone(config.value)
  const rule=next.rules.find(t=>t.id===r.id)
  if (rule) { rule.enabled=!r.enabled; void persist(next) }
}
function remove(r:Rule) {
  const next=clone(config.value)
  next.rules=next.rules.filter(t=>t.id!==r.id)
  void persist(next)
}
</script>
<style scoped>
.case-links { display:grid; gap:10px; max-width:calc(100vw - 56px) }
.case-links a { display:flex; align-items:center; justify-content:space-between; gap:14px; color:rgb(var(--primary-6)); text-decoration:none }
.case-links a:hover { text-decoration:underline }
.rule-head { display:grid; grid-template-columns:minmax(220px,1.4fr) minmax(180px,1fr) 130px auto; gap:12px; margin-bottom:20px }
@media(max-width:760px) {
  .rule-head { grid-template-columns:minmax(0,1fr) auto }
  .rule-head > :first-child,.rule-head > :nth-child(2) { grid-column:1/-1 }
}
.full { display:grid; width:100%; gap:10px; grid-template-columns:minmax(0,1fr) }
.stays { display:grid; align-content:start; grid-template-columns:minmax(0,1fr); gap:16px; color:var(--color-text-1); min-width:0 }
header,.shift { display:flex; align-items:center; gap:12px; flex-wrap:wrap }
.page-actions { display:flex; align-items:center; flex-wrap:wrap; gap:8px }
.page-header { justify-content: space-between; padding: 2px 0; }
.page-title { margin: 0; color: var(--color-text-1); font-size: 20px; font-weight: 600; line-height: 30px; }
.page-subtitle { color: var(--color-text-3); font-size: 13px; }
@media (max-width: 960px) {
  .page-header { align-items: flex-start; flex-direction: column; }
}
@media (max-width: 600px) {
  .page-header { gap: 8px; }
  .page-title { font-size: 18px; line-height: 26px; }
  .page-subtitle { display: none; }
}
article { container-type:inline-size; background:var(--color-bg-2); padding:22px; border-radius:8px; min-width:0 }
small { color:var(--color-text-3); font-size:13px }
.toolbar { display:flex; align-items:center; flex-wrap:wrap; gap:10px 12px; margin-bottom:16px }
.toolbar > div:not(.arco-space) { display:flex; gap:6px; align-items:center; min-width:0 }
.toolbar > div:first-child { width:282px }
.toolbar > div:nth-child(2) { flex:1 1 202px; max-width:320px }
.toolbar > div:nth-child(3) { width:184px }
.toolbar > div:nth-child(4) { width:164px }
.toolbar .duration-filter { width:124px }
.toolbar > div:not(.duration-filter,.arco-space) > span:first-child { flex:none; color:var(--color-text-2) }
@container (max-width: 1160px) {
  .toolbar { column-gap:8px }
  .toolbar > div:not(.duration-filter,.arco-space) > span:first-child { display:none }
  .toolbar > div:first-child { width:248px }
  .toolbar > div:nth-child(2) { flex-basis:154px }
  .toolbar > div:nth-child(3) { width:132px }
  .toolbar > div:nth-child(4) { width:128px }
}
.toolbar :deep(.arco-picker),.toolbar :deep(.arco-select),.toolbar :deep(.arco-input-wrapper),.toolbar :deep(.arco-auto-complete) { min-width:0; width:100% }
.shift { margin-bottom:12px; flex-wrap:nowrap }
.shift input { padding:6px 10px; background:var(--color-fill-2); border:0; color:inherit }

</style>
