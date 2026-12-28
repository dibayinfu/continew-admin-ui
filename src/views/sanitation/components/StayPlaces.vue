<template>
  <a-drawer :visible="visible" :width="'min(960px,100vw)'" :title="title" :footer="false"
    @open="init" @cancel="close" @close="destroy">
    <section v-if="event && !form" class="stay-summary">
      <div class="identity">
        <strong>{{ event.origin.plate }}</strong>
        <a-tag v-if="active" color="red">仍在停留</a-tag>
        <span>{{ event.origin.type || '—' }}</span>
        <span>驾驶员　{{ event.origin.driver || '未绑定' }}</span>
      </div>
      <dl class="timing">
        <div><dt>停留开始时间</dt><dd>{{ event.origin.time.replace('T',' ') }}</dd></div>
        <div><dt>停留结束时间</dt><dd>{{ active ? '至今' : event.last.replace('T',' ') }}</dd></div>
        <div><dt>停留时长</dt><dd>{{ stayLength(elapsed) }}</dd></div>
        <div><dt>超时时长</dt><dd class="overdue">{{ stayLength(Math.max(0,elapsed-event.minutes*60)) }}</dd></div>
      </dl>
      <dl class="facts">
        <dt>超时停留规则</dt><dd>{{ event.ruleName || '—' }}（限时 {{ event.minutes }} 分钟）</dd>
        <dt>作业时间</dt><dd>{{ event.workPeriod || '—' }}</dd>
        <dt>停留地点</dt><dd class="address">{{ event.origin.address || address || coordinates(event.origin) }}</dd>
      </dl>
    </section>
    <div v-if="listMode" class="fences">
      <div class="filters">
        <a-select :model-value="owner" :options="organizations" aria-label="所属机构" placeholder="选择机构"
          allow-search :disabled="switching || saving" @change="selectOwner(Number($event))" />
        <a-input-search v-model="search" allow-clear placeholder="搜索围栏名称" />
        <a-select v-model="status" aria-label="启用状态">
          <a-option value="all">全部状态</a-option>
          <a-option value="on">启用</a-option>
          <a-option value="off">停用</a-option>
        </a-select>
        <a-button type="primary" :disabled="switching || saving" @click="edit()">新增围栏</a-button>
      </div>
      <a-table :data="pageRows" row-key="id" :pagination="false" :bordered="false" :scroll="{x:760}" :loading="switching">
        <template #columns>
          <a-table-column title="围栏名称" data-index="name" ellipsis tooltip />
          <a-table-column title="范围" :width="166">
            <template #cell="{record:f}">{{ f.path.length ? '多边形' : '圆形 · 半径 '+f.radius+' 米' }}</template>
          </a-table-column>
          <a-table-column title="关联规则" :width="126">
            <template #cell="{record:f}">
              <a-tooltip v-if="links(f).length" :content="links(f).join('、')"><span>{{ links(f).length }} 条</span></a-tooltip>
              <span v-else>—</span>
            </template>
          </a-table-column>
          <a-table-column title="启用" :width="76">
            <template #cell="{record:f}">
              <a-switch :model-value="f.enabled" :aria-label="'启用围栏'+f.name" :disabled="saving || switching" @change="toggle(f)" />
            </template>
          </a-table-column>
          <a-table-column title="操作" :width="132" fixed="right">
            <template #cell="{record:f}">
              <a-space>
                <a-link :disabled="saving || switching" @click="edit(f)">编辑</a-link>
                <a-popconfirm content="确认删除此围栏？" @ok="remove(f)"><a-link status="danger" :disabled="saving || switching">删除</a-link></a-popconfirm>
              </a-space>
            </template>
          </a-table-column>
        </template>
        <template #empty><a-empty :description="search || status!=='all' ? '没有符合条件的围栏' : '当前机构暂无围栏'" /></template>
      </a-table>
      <div class="pagination">
        <small>停用围栏后保留规则关联，停留不再豁免。</small>
        <a-pagination v-model:current="page" :total="filtered.length" :page-size="size" :page-size-options="[10,20,50]"
          show-total show-page-size @page-size-change="resizePage" />
      </div>
    </div>
    <section v-else>
        <div ref="canvas" class="canvas"></div>
        <a-alert v-if="mapError" type="warning">{{ mapError }}</a-alert>
        <div v-if="event && !form" class="buttons">
          <a-button type="primary" :disabled="!matched" @click="edit()">添加为忽略地点</a-button>
        </div>
        <small v-if="event && !matched">原规则已删除，无法直接加入忽略地点。</small>
        <template v-if="form">
          <div class="fence-fields">
            <div><span>所属机构</span>
              <a-select :model-value="form.organizationId" :options="organizations" allow-search placeholder="请选择所属机构"
                :disabled="!!event || switching || saving || config.fences.some(f=>f.id===form?.id)"
                @change="selectOwner(Number($event))" />
            </div>
            <div><span>围栏名称</span>
              <a-input v-model="form.name" placeholder="请输入围栏名称" :max-length="40" />
            </div>
            <div>启用 <a-switch v-model="form.enabled" aria-label="启用围栏" /></div>
          </div>
          <div class="buttons">
            <a-radio-group :model-value="shape" type="button" @change="changeShape">
              <a-radio value="circle">圆形</a-radio><a-radio value="polygon">多边形</a-radio>
            </a-radio-group>
            <a-input-number v-if="shape==='circle'" v-model="form.radius" style="width:150px" :min="10" :max="5000" :precision="0" @change="draw"><template #suffix>米</template></a-input-number>
            <a-link v-else @click="redraw">重绘</a-link>
            <small>{{ shape==='circle' ? '点击地图设置圆心' : finished ? '拖动顶点微调围栏范围' : '单击添加顶点，双击结束绘制（至少 3 个点）' }}</small>
          </div>
          <div class="buttons">
            <a-button :disabled="saving" @click="cancelEdit">取消</a-button>
            <a-button type="primary" :loading="saving" @click="submit">{{ event ? '保存并加入「'+matched?.name+'」' : '保存围栏' }}</a-button>
          </div>
        </template>
    </section>
  </a-drawer>
</template>
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Message } from '@arco-design/web-vue'
import { loadAmapJsApi, type AMapInstance, type AMapOverlay, type AMapNamespace } from '@/utils/amap'
import { toGcj } from '@/utils/stay-coordinate'
import { clone, stayLength, staySeconds, newId, type Config, type Point, type Fence, type Stop } from '../vehicle-stays'

const props = defineProps<{
  owner:number, organizations:{value:number,label:string}[], changeOwner:(id:number)=>Promise<boolean>, switching:boolean,
  config:Config, persist:(c:Config)=>Promise<boolean>, demo:boolean }>()
const visible = ref(false), active = ref(false), finished = ref(false), saving = ref(false)
const search = ref(''), address = ref(''), mapError = ref('')
const event = ref<Stop>()
const elapsed = computed(() => event.value ? staySeconds(event.value) : 0)
const form = ref<Fence>()
const shape = ref('circle')
const canvas = ref<HTMLDivElement>()
const matched = computed(() => props.config.rules.find(r => r.id === (event.value?.ruleId || 'legacy')))
const listMode = computed(() => !event.value && !form.value)
const title = computed(() => {
  if (event.value) return form.value ? '添加为忽略地点 · ' + event.value.origin.plate : '超时停留详情'
  if (!form.value) return '电子围栏'
  return props.config.fences.some(f=>f.id===form.value?.id) ? '编辑围栏' : '新增围栏'
})
const status = ref('all')
const page = ref(1), size = ref(10)
const filtered = computed(() => props.config.fences.filter(f =>
  f.name.toLowerCase().includes(search.value.trim().toLowerCase())
  && (status.value==='all' || f.enabled===(status.value==='on'))))
const pageRows = computed(() => filtered.value.slice((page.value-1)*size.value,page.value*size.value))
watch([search,status,()=>props.owner],()=>{ page.value=1 })
watch(()=>filtered.value.length, n=>{ page.value=Math.min(page.value,Math.max(1,Math.ceil(n/size.value))) })
function resizePage(n:number) { size.value=n; page.value=1 }
function links(f:Fence) { return props.config.rules.filter(r=>r.ignored.includes(f.id)).map(r=>r.name) }
async function toggle(f:Fence) {
  if (saving.value || props.switching) return
  const next=clone(props.config)
  const item=next.fences.find(p=>p.id===f.id)
  if (!item) return
  item.enabled=!item.enabled
  saving.value=true
  try { await props.persist(next) } finally { saving.value=false }
}
let api: AMapNamespace | undefined
let map: AMapInstance | undefined
let overlays: AMapOverlay[] = []
let version = 0
function open(stop?:Stop, ongoing=false) {
  status.value = 'all'
  page.value = 1
  event.value = stop
  active.value = ongoing
  search.value = mapError.value = address.value = ''
  finished.value = false
  form.value = undefined
  visible.value = true
}
defineExpose({open, close})
function close() { visible.value = false }
function destroy() { version++; map?.destroy(); map=undefined; overlays=[] }
onBeforeUnmount(destroy)
function center(p:Point): [number,number] {
  const g = toGcj(p.lng,p.lat)
  return [g.lng,g.lat]
}
function coordinates(p:Point) { return p.lng.toFixed(5)+', '+p.lat.toFixed(5) }
function locate(p:Point) { map?.setZoomAndCenter(16,center(p)) }
async function init() {
  if (listMode.value || map || !visible.value) return
  const request = ++version
  try {
    api = await loadAmapJsApi()
    if (!canvas.value || !visible.value || request!==version) return
    const p = event.value?.origin || (form.value?.lng ? form.value : props.config.fences[0])
    map = new api.Map(canvas.value,{ zoom:p?16:12, center:p?center(p):[114.1,36.04], animateEnable:false, jogEnable:false, doubleClickZoom:false })
    map.on('click', e => {
      if (!form.value || saving.value) return
      const point=fromMap(e.lnglat)
      if (!point) return
      if (shape.value==='polygon' && finished.value) return
      if (shape.value==='polygon') addPoint(point)
      else Object.assign(form.value,point)
      draw()
    })
    map.on('dblclick', e => {
      if (!form.value || shape.value!=='polygon' || finished.value || saving.value) return
      const point=fromMap(e.lnglat)
      if (point) addPoint(point)
      if (form.value.path.length<3) {
        draw()
        return Message.warning('至少需要 3 个不同的顶点')
      }
      finished.value=true
      draw()
    })
    draw()
    if (event.value && !event.value.origin.address && !props.demo && api.plugin) {
      const pos=center(event.value.origin)
      api.plugin(['AMap.Geocoder'],()=>{
        if (request!==version || !api?.Geocoder) return
        new api.Geocoder({}).getAddress(pos,(_,result)=>{
          if (request===version) address.value=result?.regeocode?.formattedAddress || ''
        })
      })
    }
  } catch { mapError.value='地图加载失败，请检查高德地图配置' }
}
function fromMap(position:{ getLng:()=>number, getLat:()=>number }): Point | undefined {
  const x=position.getLng(), y=position.getLat()
  let lng=x, lat=y
  for (let i=0;i<3;i++) {
    const g=toGcj(lng,lat)
    lng+=x-g.lng
    lat+=y-g.lat
  }
  if (Number.isFinite(lng) && Number.isFinite(lat)) return {lng,lat}
}
function addPoint(point:Point) {
  const path=form.value?.path
  if (!path || finished.value || path.length>=100) return
  // 双击可能先触发两次单击，避免把结束点重复写入边界。
  if (!path.some(p=>Math.hypot(p.lng-point.lng,p.lat-point.lat)<0.00001)) path.push(point)
}
function redraw() {
  if (!form.value) return
  finished.value=false
  form.value.path=[]
  draw()
}
function draw() {
  overlays.forEach(o=>o.setMap(null))
  overlays=[]
  if (!map || !api) return
  const add=(o:AMapOverlay)=>{ o.setMap(map!); overlays.push(o) }
  const places=props.config.fences.filter(f=>f.enabled && f.id!==form.value?.id)
  if (form.value) places.push(form.value)
  for (const f of places) {
    const color=f===form.value?'#165dff':'#009a78'
    const options={fillColor:color,strokeColor:color,fillOpacity:0.14,strokeWeight:2,bubble:true}
    if (f===form.value && shape.value==='polygon') {
      const path=f.path.map(center)
      if (!finished.value) {
        if (path.length>1) add(new api.Polyline({...options,path}))
        for (const position of path) add(new api.Circle({...options,center:position,radius:2,fillOpacity:1}))
        continue
      }
      const polygon=new api.Polygon({...options,path})
      add(polygon)
      for (const [index,position] of path.entries()) {
        const dot=document.createElement('span')
        dot.className='fence-vertex'
        const marker=new api.Marker({position,content:dot,anchor:'center',draggable:true,cursor:'move',zIndex:200})
        const move=()=>{
          const point=fromMap(marker.getPosition())
          if (!point || form.value!==f || !finished.value) return
          f.path[index]=point
          polygon.setPath(f.path.map(center))
        }
        marker.on('dragging',move)
        marker.on('dragend',move)
        add(marker)
      }
    } else if (f.path.length>=3) add(new api.Polygon({...options,path:f.path.map(center)}))
    else if (f.lng) add(new api.Circle({...options,center:center(f),radius:f.radius || 100}))
  }
  const s=event.value
  if (s) {
    const label=document.createElement('span')
    label.className='stay-pin'
    label.textContent=s.origin.plate
    add(new api.Marker({position:center(s.origin),content:label,anchor:'bottom-center'}))
  }
}
async function selectOwner(id:number) {
  if (!await props.changeOwner(id)) return
  search.value=''
  status.value='all'
  if (form.value) form.value.organizationId=id
  const first=props.config.fences[0]
  if (first && !form.value?.lng && !form.value?.path.length) locate(first)
  draw()
}
function edit(f?:Fence) {
  const fromList=listMode.value
  mapError.value=''
  const p=event.value?.origin
  form.value=f ? clone(f) : {id:newId(),name:'',enabled:true,organizationId:props.owner,radius:100,path:[],lng:p?.lng||0,lat:p?.lat||0}
  finished.value=!!f?.path.length
  shape.value=finished.value?'polygon':'circle'
  if (fromList) void nextTick(init)
  else draw()
}
function changeShape(value:unknown) {
  shape.value=String(value)
  redraw()
}
function cancelEdit() {
  if (!event.value) destroy()
  form.value=undefined
  if (event.value) draw()
}
async function remove(f:Fence) {
  const used=props.config.rules.find(r=>r.ignored.includes(f.id))
  if (used) return Message.warning('请先从「'+used.name+'」移除此地点')
  const next=clone(props.config)
  next.fences=next.fences.filter(p=>p.id!==f.id)
  saving.value=true
  try { await props.persist(next) } finally { saving.value=false }
}
async function submit() {
  const f=form.value
  if (props.switching || !props.owner || f?.organizationId!==props.owner) return Message.warning('请先选择所属机构')
  if (!f.name.trim()) return Message.warning('请填写围栏名称')
  if (shape.value==='polygon') {
    if (!finished.value) return Message.warning('请双击地图结束绘制')
    if (f.path.length<3 || f.path.length>100) return Message.warning('多边形需 3 至 100 个顶点')
    const area=f.path.reduce((sum,p,i)=>{
      const q=f.path[(i+1)%f.path.length]
      return sum+p.lng*q.lat-p.lat*q.lng
    },0)
    if (Math.abs(area)<=1e-12) return Message.warning('请绘制有效的多边形')
    Object.assign(f,f.path[0])
  } else if (!f.lng || !f.radius) return Message.warning('请选择圆心并填写半径')
  const next=clone(props.config)
  const index=next.fences.findIndex(p=>p.id===f.id)
  if (index<0) next.fences.push(f)
  else next.fences[index]=f
  if (event.value) {
    const rule=next.rules.find(r=>r.id===matched.value?.id)
    if (!rule) return Message.warning('原规则已删除')
    rule.ignored.push(f.id)
  }
  saving.value=true
  try {
    if (await props.persist(next)) {
      if (event.value) close()
      else {
        cancelEdit()
        if (index<0) {
          search.value=''
          status.value='all'
          await nextTick()
          page.value=Math.max(1,Math.ceil(filtered.value.length/size.value))
        }
      }
    }
  } finally { saving.value=false }
}
</script>
<style scoped>
.filters { display:grid; grid-template-columns:minmax(220px,1.4fr) minmax(180px,1fr) 130px auto; gap:12px; margin-bottom:20px }
.pagination { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-top:18px }
.canvas { height:min(48vh,470px); background:var(--color-fill-2) }
.buttons { display:flex; align-items:center; gap:12px; margin:14px 0; flex-wrap:wrap }
.stay-summary { color:var(--color-text-1); margin-bottom:16px }
.identity { display:flex; flex-wrap:wrap; align-items:center; gap:8px 16px; color:var(--color-text-2) }
.identity strong { font-size:20px; color:var(--color-text-1) }
.identity > span:last-child { border-left:1px solid var(--color-border-2); padding-left:16px }
.stay-summary dt { color:var(--color-text-3); font-size:13px }
.stay-summary dd { margin:0; overflow-wrap:anywhere; font-variant-numeric:tabular-nums }
.timing { display:grid; grid-template-columns:1.25fr 1.25fr 1fr 1fr; gap:16px; background:var(--color-fill-1); border-radius:6px; margin:16px 0; padding:16px }
.timing dd { margin-top:6px; font-weight:600 }
.overdue { color:rgb(var(--danger-6)) }
.facts { display:grid; grid-template-columns:auto 1fr auto 1fr; margin:0; gap:10px 16px; line-height:22px }
.address { grid-column:2/-1 }
.stay-summary + section .canvas { border-radius:6px }
.stay-summary + section .buttons > :last-child { margin-left:auto }
:global(.fence-vertex) { display:block; box-sizing:border-box; border:2px solid #165dff; border-radius:50%; background:white; width:14px; height:14px; cursor:move; box-shadow:0 1px 4px #0003 }
.fence-fields { display:flex; align-items:center; flex-wrap:wrap; gap:12px 24px; margin-top:16px }
.fence-fields > div { display:flex; align-items:center; gap:10px; white-space:nowrap }
.fence-fields :deep(.arco-select) { width:min(260px,60vw) }
.fence-fields :deep(.arco-input-wrapper) { width:min(220px,60vw) }
@media(max-width:760px) {
  .timing { grid-template-columns:repeat(2,minmax(0,1fr)); padding:12px }
  .facts { grid-template-columns:auto 1fr }
}
small { color:var(--color-text-3) }
:global(.stay-pin) { display:block; padding:5px 10px; white-space:nowrap; background:#d92d20; border-radius:20px; color:white; font-weight:600; box-shadow:0 2px 6px #0003 }
@media(max-width:760px){ .filters { grid-template-columns:minmax(0,1fr) auto } .filters > :first-child,.filters > :nth-child(2) {grid-column:1/-1} .pagination {overflow-x:auto} }
</style>
