import { ref } from 'vue'
import { beijingDateTime, parseBeijingDateTime } from '@/utils/beijing-time'

// 实时分析和箱体地图共享机构，示例模式不写入。
export const stayOrganization = ref(0)
export interface Point { lng: number, lat: number }
export interface Vehicle { id: number, plate: string, type: string, driver: string }
export interface Organization { id: number, name: string }
export interface Fence extends Point { id: string, name: string, organizationId: number, enabled: boolean, radius: number, path: Point[] }
export interface Rule {
  id: string
  name: string
  scope: 'ALL' | 'TYPE' | 'VEHICLE'
  targets: string[]
  enabled: boolean
  minutes: number
  shifts: { start: string, end: string }[]
  ignored: string[]
}
export interface Config { version: number, rules: Rule[], fences: Fence[] }
export interface Stop {
  origin: Point & Vehicle & { time: string, address: string }
  last: string
  minutes: number
  ruleId: string
  workPeriod?: string
  ruleName: string
  track?: Point[]
}
export interface Report {
  organizations?: Organization[]
  organizationId: number
  config: Config
  monitoring: boolean
  active: Stop[]
  history: Stop[]
  updated?: string
  problem?: string
  samples: number
}

export const vehicleTypes = ['小勾臂车','大勾臂车','小三轮']
export const demoOrganizations = [{id:1,name:'东区环卫项目'},{id:2,name:'西区环卫项目'}]
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2)
export function newRule(): Rule {
  return { id: newId(), name: '', scope: 'TYPE', targets: [], enabled: true, minutes: 20,
    shifts: [{ start: '06:00', end: '12:00' }, { start: '13:00', end: '18:00' }], ignored: [] }
}

// 拆成当日半开区间，跨夜时段也参与同级冲突校验。
export function validate(config: Config) {
  const windows: { rule: Rule, start: string, end: string }[] = []
  for (const r of config.rules) {
    if (!r.name.trim()) return '请填写规则名称'
    if (r.scope !== 'ALL' && !r.targets.length) return '请选择车辆类型或车牌'
    if (!r.minutes || r.minutes < 1 || r.minutes > 720) return '停留时长须为 1 至 720 分钟'
    for (const { start, end } of r.shifts.length ? r.shifts : [{ start: '00:00', end: '24:00' }]) {
      if (!start || !end || start === end) return '请填写有效时段，全天请直接选择全天'
      const segments = start < end ? [[start,end]] : [[start,'24:00'],['00:00',end]]
      for (const [a,b] of segments) {
        if (a === b) continue
        for (const w of windows) {
          if (w.start >= b || w.end <= a) continue
          if (r === w.rule) return '同一规则内的时间段不能重叠'
          if (r.enabled && w.rule.enabled && r.scope === w.rule.scope
            && (r.scope === 'ALL' || r.targets.some(t => w.rule.targets.includes(t))))
            return '规则「' + w.rule.name + '」与「' + r.name + '」的监控车辆和时段重叠'
        }
        windows.push({ rule:r, start:a, end:b })
      }
    }
  }
}

const endpoint = (import.meta.env.VITE_COLLECTOR_API_BASE_URL || '').replace(/\/$/, '') + '/api/collector/vehicle-stays'
export class StayAccessError extends Error {}

// 上游机构请求最多等待 20 秒，给代理和响应传输留出时间。
async function request(path: string, label: string, init?: RequestInit) {
  const response = await fetch(endpoint + path, { ...init, signal: AbortSignal.timeout(25000), cache: 'no-store' })
  if (response.status === 401) throw new StayAccessError('请先登录采集平台，再选择机构。')
  if (response.status === 403) throw new StayAccessError('当前账号无法访问该机构，请刷新机构列表。')
  if (response.status === 409) throw new Error('配置已变更，请关闭设置并刷新后重试')
  if (!response.ok) throw new Error(label + '失败（HTTP ' + response.status + '）')
  return response
}

export function stayErrorMessage(e: unknown) {
  if (e instanceof Error && e.name === 'TimeoutError') return '停留分析请求超时，请稍后重试。'
  if (e instanceof TypeError) return '网络请求失败，请检查网络连接。'
  if (e instanceof SyntaxError) return '停留分析接口返回的数据格式异常。'
  return e instanceof Error ? e.message : '停留分析加载失败，请稍后重试。'
}

export async function getStays(activeOnly = false, organizationId?: number): Promise<Report> {
  const response = await request('?activeOnly=' + activeOnly + (organizationId ? '&organizationId=' + organizationId : ''), '获取停留记录')
  const result: Report = await response.json()
  if (!activeOnly && (!result?.config?.rules || !result.organizationId)) throw new Error('采集服务版本较旧，请重启新版后端。')
  if (!Array.isArray(result?.active) || (!activeOnly && !Array.isArray(result.history))) throw new SyntaxError()
  if (organizationId && result.organizationId !== organizationId) throw new StayAccessError('机构权限已变更，请重新查询。')
  return result
}

export async function getStayReport(organizationId: number) {
  const report = await getStays(false, organizationId)
  // 兼容尚未随报表返回机构列表的后端。
  const choices: Organization[] = report.organizations ?? await (await request('/organizations', '获取机构列表')).json()
  if (!Array.isArray(choices)) throw new SyntaxError()
  if (!choices.some(o => o.id === report.organizationId)) throw new StayAccessError('机构权限已变更，请重新查询。')
  return { report, choices }
}

export async function getFleet(organizationId: number): Promise<Vehicle[]> {
  return (await request('/fleet?organizationId=' + organizationId, '加载车辆档案')).json()
}
export async function saveConfig(config: Config, organizationId: number) {
  await request('?organizationId=' + organizationId, '保存配置', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config),
  })
}
export function staySeconds(s: Stop) {
  return Math.floor((+parseBeijingDateTime(s.last) - +parseBeijingDateTime(s.origin.time)) / 1000)
}
export function stayLength(seconds: number) {
  return Math.floor(seconds / 60) + ' 分钟' + (seconds % 60 ? ' ' + seconds % 60 + ' 秒' : '')
}
export function duration(s: Stop) {
  return Math.ceil(staySeconds(s) / 60)
}

export const demoFleet = ['小勾臂车','小勾臂车','大勾臂车','小三轮'].map((type,i) => ({
  type, id:i+1, plate:'示例 0'+(i+1), driver:['张师傅','李师傅','王师傅','赵师傅'][i],
}))
export function example(organizationId=1): Report {
  if (organizationId===2) return {
    organizationId, active:[], history:[], samples:0, monitoring:false,
    config:{version:0,rules:[],fences:[{id:'west',name:'西区转运站',organizationId,enabled:true,lng:114.08,lat:36.04,radius:150,path:[]}]},
  }
  const demoTime = Date.parse(beijingDateTime().slice(0,10) + 'T11:30:00+08:00')
  const at = (minutes: number) => beijingDateTime(new Date(demoTime - minutes * 60000))
  const stop = (id: number, address: string, lng: number, lat: number, length: number, ago = 0): Stop => ({
    origin: { ...demoFleet[id-1], address, lng, lat, time: at(length + ago) }, last: at(ago), minutes: 20,
    ruleId: 'day', ruleName: '勾臂车白班', workPeriod: '06:00–12:00', track: [{lng,lat},{lng:lng+0.0001,lat:lat+0.00008},{lng:lng-0.00007,lat:lat+0.00012}],
  })
  return {
    organizationId, config: { version:0, rules:[
      { ...newRule(), id:'day', name:'勾臂车白班', targets:vehicleTypes.slice(0,2), ignored:['yard'] },
      { ...newRule(), id:'reserve', name:'备用车辆', scope:'VEHICLE', targets:['4'], enabled:false },
      { ...newRule(), id:'night', name:'夜班车辆', scope:'VEHICLE', targets:['3'], shifts:[{start:'20:00',end:'05:00'}] },
    ], fences:[
      { id:'yard', name:'示例停车场', organizationId, enabled:true, lng:114.106, lat:36.042, radius:100, path:[] },
      ...['东区转运站','环卫基地','城东充电站','北门停车场','河滨作业点','南区维修站','东路停车场','文昌作业点','中心广场','环卫服务站','沿河清运点'].map((name,i)=>{
        const lng=114.12+i*0.004, lat=36.045+i*0.002
        return { id:'place-'+i, name, organizationId, enabled:i%4!==2, lng, lat, radius:150,
          path:i%3===0 ? [{lng,lat},{lng:lng+0.001,lat},{lng:lng+0.001,lat:lat+0.001},{lng,lat:lat+0.001}] : [] }
      }),
    ] },
    active: [stop(1,'村委会附近',114.102,36.043,48), stop(2,'村口东侧',114.115,36.038,32)],
    history: [stop(3,'转运站路口',114.098,36.046,26,18), stop(1,'村道北侧',114.089,36.051,35,95)],
    updated: at(0), samples: 4, monitoring:true,
  }
}
