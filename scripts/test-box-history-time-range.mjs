import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { computed, ref, watch } from 'vue'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const transpile = source => ts.transpileModule(source.replace(/^import .*$/gm, '').replace(/^export /gm, ''), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText
const context = vm.createContext({ Date, Intl, URLSearchParams })
vm.runInContext(transpile(read('../src/utils/beijing-time.ts')), context)
vm.runInContext(transpile(read('../src/views/sanitation/box-history-metrics.ts')), context)
const now = Date.parse('2026-11-04T10:30:45+08:00')
const valid = { from: '2026-11-02T09:12', to: '2026-11-02T09:29' }
assert.equal(context.validateHistoryTimeRange(valid, now), '')
assert.equal(context.historyTimeRange(2, valid, now), valid)
for (const range of [
  { from: '', to: '' },
  { from: valid.to, to: valid.from },
  { from: valid.from, to: valid.from },
  { from: '2026-10-28T10:29', to: valid.to },
  { from: valid.from, to: '2026-11-04T10:31' },
  { from: '2026-10-28T10:30', to: '2026-11-04T10:30:01' },
]) {
  assert.ok(context.validateHistoryTimeRange(range, now))
  assert.throws(() => context.historyTimeRange(2, range, now))
}
assert.equal(context.validateHistoryTimeRange({ from: '2026-10-28T10:30', to: valid.to }, now), '')
for (const days of [1, 2, 3, 7]) {
  const range = context.historyTimeRange(days, undefined, now)
  assert.equal(context.parseBeijingDateTime(range.to) - context.parseBeijingDateTime(range.from), days * 86400000)
  assert.equal(context.validateHistoryTimeRange(range, now), '')
}

const historyRequests = []
context.collectorDaasFetch = async (path) => {
  if (path.includes('deviceNo=')) assert.ok(path.startsWith('/api/collector/box-map/big-boxes/history?'))
  historyRequests.push(new URL(path, 'https://prototype.test').searchParams)
  return { json: async () => ({
    startTime: '2026-11-01 10:30:45',
    endTime: '2026-11-04 10:30:45',
    garbagePercentages: [
      { time: '2026-11-02 09:11:00', value: 3 },
      { time: '2026-11-02 09:12:00', value: 0, pointName: '测试收集点' },
    ],
    historicalTrajectoryList: [{ startTime: '2026-11-02 09:13:00', lng: 114, lat: 36 }],
    afterPoints: [{ startTime: '2026-11-02 09:11:00', endTime: '2026-11-02 09:15:00', pointName: '测试收集点', pointLng: 114, pointLat: 36 }],
  }) }
}
vm.runInContext(transpile(read('../src/views/sanitation/box-history-api.ts')), context)
for (const offset of [-86400000, 0, 86400000]) {
  context.Date = class extends Date { static now() { return now + offset } }
  for (const days of [1, 2, 3, 7]) {
    await context.loadOfficialBoxMetric(362, 'fillLevel', days)
    assert.equal(historyRequests.at(-1).toString(), 'boxId=362&days=' + days + '&view=fillLevel')
  }
}
context.Date = class extends Date { static now() { return now } }
const metric = await context.loadOfficialBoxMetric(362, 'fillLevel', 2, valid)
assert.equal(historyRequests.at(-1).get('days'), '3')
assert.equal(metric.samples.length, 1)
assert.equal(metric.samples[0].fillLevel, 0)
assert.equal(metric.samples[0].pointName, '测试收集点')
const track = await context.loadOfficialBoxTrack(362, 2, valid)
assert.equal(track.track.length, 1)
assert.equal(track.pointVisits[0].arrivalTime, valid.from)
assert.equal(track.pointVisits[0].stayMinutes, 3)

await context.loadOfficialBoxMetric(-1, 'fillLevel', 2, valid, undefined, 'Y21935')
assert.equal(historyRequests.at(-1).toString(), 'deviceNo=Y21935&days=3&view=fillLevel')
await context.loadOfficialBoxTrack(-1, 2, valid, undefined, 'Y21935')
assert.equal(historyRequests.at(-1).toString(), 'deviceNo=Y21935&days=3&view=track')

// 工具栏仅在合法时间提交后请求查询；回到相同快捷天数也必须清除自定义条件。
const events = [], warnings = []
context.Date = class extends Date {
  constructor(value) { super(value === undefined ? now : value) }
  static now() { return now }
}
Object.assign(context, {
  computed, ref, watch,
  defineProps: () => ({ boxNo: '65', view: 'track', days: 2, loading: false }),
  defineEmits: () => (...args) => events.push(args),
  Message: { warning: text => warnings.push(text) },
})
const toolbar = read('../src/views/sanitation/components/BoxHistoryToolbar.vue').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
vm.runInContext(transpile(toolbar), context)
assert.equal(vm.runInContext('views.value.length', context), 4)
const bigContext = vm.createContext({
  computed, ref, watch, METRIC_LABELS: vm.runInContext('METRIC_LABELS', context), defineEmits: () => () => {},
  defineProps: () => ({ bigBox: true, boxNo: 'DGB-002', view: 'fillLevel', days: 2, loading: false }),
})
vm.runInContext(transpile(toolbar), bigContext)
assert.equal(vm.runInContext('views.value.map(item => item.value).join(",")', bigContext), 'fillLevel,track')
assert.equal(vm.runInContext('views.value[0].label', bigContext), '装载率')
assert.equal(vm.runInContext('title.value', bigContext), '装载率曲线')
context.changeDays('custom')
assert.equal(events.length, 0)
assert.equal(vm.runInContext('draftRange.value[0].slice(11)', context), '00:00')
assert.equal(vm.runInContext('draftRange.value[1].slice(11)', context), '23:59')
context.selectCalendarRange(['2026-10-31 00:00', '2026-11-02 23:59'])
assert.equal(context.calendarDayClass(new Date(2026, 9, 31))['history-calendar-start'], true)
assert.equal(context.calendarDayClass(new Date(2026, 10, 1))['history-calendar-in-range'], true)
assert.equal(context.calendarDayClass(new Date(2026, 10, 2))['history-calendar-end'], true)
assert.deepEqual(Object.keys(context.calendarDayClass(new Date(2026, 10, 5))), [])
// 今日的默认结束时间按当前分钟查询，不把未来时间发送给接口。
vm.runInContext('applyRange()', context)
assert.equal(events[0][1].from, '2026-11-02T00:00')
assert.equal(events[0][1].to, '2026-11-04T10:30')
events.length = 0
// 手动选择的历史分钟范围保持原样。
vm.runInContext("draftRange.value = ['2026-10-31 08:12', '2026-11-01 14:37']; applyRange()", context)
assert.equal(events[0][1].from, '2026-10-31T08:12')
assert.equal(events[0][1].to, '2026-11-01T14:37')
events.length = 0
vm.runInContext("draftRange.value = ['', '']; applyRange()", context)
assert.equal(warnings.length, 1)
assert.equal(events.length, 0)
// 使用相对当前时间，避免测试随日期推移过期。
vm.runInContext("draftRange.value = Object.values(historyTimeRange(1)).map(value => value.slice(0, 16)); applyRange()", context)
assert.equal(events[0][0], 'update:customRange')
assert.equal(events[0][1].from.length, 16)
assert.equal(events[1][0], 'range-change')
context.changeDays(2)
assert.deepEqual(events.slice(2).map(event => event[0]), ['update:customRange', 'update:days', 'range-change'])
assert.equal(events[2][1], undefined)
console.log('Box history minute ranges and toolbar transitions passed')

// 大箱只上报位置时，装载率留空；恢复供电后的 0% 仍为有效读数。
const curves = read('../src/views/sanitation/components/BoxHistoryCurves.vue').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
const chart = vm.createContext({
  Date, Intl, computed, ref, shallowRef: ref, watch, onMounted() {}, onBeforeUnmount() {},
  defineProps: () => ({ bigDeviceNo: 'Y21935', initialMetric: 'fillLevel' }),
  defineEmits: () => () => {}, useAppStore: () => ({}),
})
vm.runInContext(transpile(read('../src/utils/beijing-time.ts')), chart)
vm.runInContext(transpile(read('../src/views/sanitation/box-history-metrics.ts')), chart)
vm.runInContext(transpile(curves.slice(curves.indexOf('const props ='))), chart)
vm.runInContext(`history.value = {
  from: '2026-11-02 09:00:00', to: '2026-11-02 12:00:00',
  samples: [
    { time: '2026-11-02 09:00:00', fillLevel: 65 },
    { time: '2026-11-02 09:05:00', fillLevel: null },
    { time: '2026-11-02 09:10:00', fillLevel: 0 },
    { time: '2026-11-02 11:30:00', fillLevel: 12 },
  ],
}`, chart)
const series = vm.runInContext('option.value.series', chart)
assert.deepEqual(Array.from(series[0].data, row => row.value[1]), [65, null, 0, null, 12])
assert.equal(series[0].connectNulls, false)
assert.equal(series[1].data.length, 0)
console.log('Big box position-only reports and reporting gaps passed')

const trend = read('../src/views/sanitation/components/BoxFillTrend.vue').split('<script setup lang="ts">')[1].split('</script>')[0]
for (const bigDeviceNo of [undefined, 'Y22094']) {
  let cleanup
  const preview = vm.createContext({
    Date: context.Date, Intl, computed, ref, shallowRef: ref, AbortController,
    window: { clearTimeout() {}, setTimeout() {} },
    defineProps: () => ({ boxId: 48, bigDeviceNo }), useAppStore: () => ({}),
    onMounted() {}, onBeforeUnmount(fn) { cleanup = fn },
    collectorDaasFetch: async path => {
      assert.ok(path.endsWith((bigDeviceNo ? 'big-boxes/history?deviceNo=Y22094' : 'history?boxId=48') + '&days=1&view=fillLevel'))
      return { json: async () => ({
        startTime: '2026-11-03 10:30:45', endTime: '2026-11-04 10:30:45',
        garbagePercentages: [ [-7201, 30], [-7200, 0], [-6000, -1], [-4000, 80], [0, 90], [1, 95] ]
          .map(([offset, value]) => ({ time: new Date(now + offset * 1000).toISOString(), value })),
      }) }
    }, URLSearchParams,
  })
  for (const file of ['utils/beijing-time', 'views/sanitation/box-history-metrics', 'views/sanitation/box-history-api']) {
    vm.runInContext(transpile(read('../src/' + file + '.ts')), preview)
  }
  vm.runInContext(transpile(trend.slice(trend.indexOf('const props ='))), preview)
  await vm.runInContext('load()', preview)
  const config = vm.runInContext('option.value', preview)
  assert.equal(config.xAxis.max, now)
  assert.equal(config.xAxis.min, now - 7200000)
  assert.deepEqual(Array.from(config.series[0].data, row => row.value[1]), [0, null, 80, null, 90])
  cleanup()
  assert.ok(vm.runInContext('controller.signal.aborted', preview))
}
console.log('Two-hour fill previews, time boundaries and cancellation passed')
