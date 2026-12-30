<template>
  <div v-if="!textOnly" class="result">
    <div v-if="failed" class="error">图表暂未加载 <a-button size="mini" @click="retry">重试</a-button></div>
    <Suspense v-else :key="attempt">
      <div>
        <WeatherCard v-if="card.weather" :weather="card.weather" :detail="detail" :question="question" />
        <BoxMetricCard v-if="card.boxAnalysis?.metric && card.boxAnalysis.basic" :analysis="card.boxAnalysis" :compact="currentOnly || detail" />
        <BoxAnalysisCard v-else-if="card.boxAnalysis?.basic" :analysis="card.boxAnalysis" :compact="compactBox || detail" />
        <section v-if="rows.length" class="data">
          <header><b>{{ title }}</b><small>{{ caption }}</small></header>
          <AiDataChart v-if="chart" v-bind="chart" />
          <div v-if="!chart || detail || expanded" class="list">
            <component :is="row.box ? 'button' : 'div'" v-for="(row,index) in shown" :key="index"
              class="row" :title="row.info" @click="row.box && emit('focus', row.box)">
              <span class="name">{{ row.name }}</span>
              <strong>{{ row.label }}</strong>
              <span v-if="row.info" class="location">{{ row.info }}</span>
              <span v-if="bars" class="bar"><i :style="{width: Math.min(100, Math.max(0, row.value / max * 100)) + '%'}" /></span>
            </component>
          </div>
          <button v-if="chart || rows.length > initialRows" class="more" @click="expanded = !expanded">
            {{ expanded ? '收起明细' : '查看全部 ' + rows.length + ' 条明细' }}
          </button>
          <details v-if="card.priorityRanking?.some(r => r.fillScore != null)">
            <summary>查看评分依据</summary>
            <small>分值依次为装载、满溢时长、停留时长</small>
            <div v-for="r in card.priorityRanking" :key="r.boxNo" class="scores">
              <span>{{ r.boxNo }} 号箱</span>
              <span>{{ number(r.fillScore, '') }} + {{ number(r.overflowDurationScore, '') }} + {{ number(r.residenceScore, '') }}</span>
            </div>
          </details>
          <small v-if="card.residenceDuration?.unknownCount">{{ card.residenceDuration.unknownCount }} 个箱体缺到达时间，未参与排序</small>
        </section>
        <div v-else-if="metrics && metrics.groupBy === 'NONE' && /运单.*(吨|收运量)|汇总|统计|概况/.test(question)" class="totals">
          <span>运单 <b>{{ metrics.taskCount ?? '—' }}</b> 单</span>
          <span>收运 <b>{{ metrics.garbageWeightTon ?? '—' }}</b> 吨</span>
        </div>
      </div>
      <template #fallback><div class="placeholder">正在绘图…</div></template>
    </Suspense>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onErrorCaptured, ref } from 'vue'
import type { AiReply } from '../box-map-ai'
import WeatherCard from './WeatherCard.vue'

const BoxMetricCard = defineAsyncComponent(() => import('./BoxMetricCard.vue'))
const BoxAnalysisCard = defineAsyncComponent(() => import('./BoxAnalysisCard.vue'))
const AiDataChart = defineAsyncComponent(() => import('./AiDataChart.vue'))
const props = defineProps<{ card: Partial<AiReply>, question: string }>()
const emit = defineEmits<{ focus: [box: string] }>()
const failed = ref(false)
const attempt = ref(0)
const expanded = ref(false)
onErrorCaptured(() => { failed.value = true; return false })
function retry() { attempt.value++; failed.value = false }

const textOnly = computed(() => /只(要|用|看|说|告诉我)(一句|文字|数量|数字|结论)|不要(图表和表格|任何图表)|纯文字/.test(props.question))
const currentOnly = computed(() => /现在|当前|还有多少|剩多少|多少度/.test(props.question) && !/曲线|近|图|趋势|变化|历史/.test(props.question))
const compactBox = computed(() => /在哪|位置|到达|经纬|离线|定位|哪天|什么时候|几号|车牌|哪辆/.test(props.question)
  && !/趋势|变化|曲线|历史装载/.test(props.question))
const detail = computed(() => /明细|表格|逐条|逐单|不要.*图/.test(props.question))
const metrics = computed(() => props.card.transportMetrics)
const weight = computed(() => /吨|垃圾量|收运量|重量|多少垃圾/.test(props.question)
  || props.card.visualization?.valueField === 'garbageWeightTon')
const scopeName: Record<string,string> = { overflowed: '满溢箱体', above_threshold: '达到阈值', all: '全部箱体' }
const title = computed(() => {
  const c = props.card
  if (c.priorityRanking) return '优先清运'
  if (c.residenceDuration) return '停留时长'
  if (c.overflowDuration) return '连续满溢'
  if (metrics.value) return weight.value ? '收运量' : '运单数量'
  return scopeName[c.boxList?.scope || c.boxStatistics?.scope || ''] || '箱体分布'
})
const caption = computed(() => {
  const c = props.card
  if (metrics.value) return [metrics.value.startDate, metrics.value.endDate].filter(Boolean).join(' 至 ')
  if (c.priorityRanking) return '综合评分 · 满分 100'
  const total = c.boxStatistics?.totalCount ?? c.boxList?.totalCount ?? c.residenceDuration?.totalCount ?? c.overflowDuration?.totalCount
  if (total == null) return c.overflowDuration ? '本次返回 ' + rows.value.length + ' 个' : ''
  return !c.boxStatistics && rows.value.length < total ? `返回 ${rows.value.length} / ${total} 个` : `共 ${total} 个`
})
type Row = { name: string, value: number, label: string, info?: string, box?: string }
function number(v: number | null | undefined, unit: string) {
  return v != null && Number.isFinite(v) ? Number(v.toFixed(2)) + unit : '未知'
}
function duration(m: number) {
  if (m < 60) return m + ' 分钟'
  if (m < 1440) return Math.floor(m / 60) + '小时' + (m % 60 ? m % 60 + '分' : '')
  return Math.floor(m / 1440) + '天' + Math.floor(m % 1440 / 60) + '小时'
}
const rows = computed<Row[]>(() => {
  const c = props.card
  const list = c.residenceDuration || c.overflowDuration
  if (list) return (list.items || []).flatMap(r => r.durationMinutes == null ? [] : [{
    box: r.boxNo, name: r.boxNo + ' 号箱', value: r.durationMinutes, label: duration(r.durationMinutes),
    info: [r.pointName, '装载 ' + number(r.fillLevel, '%')].filter(Boolean).join(' · '),
  }])
  if (c.priorityRanking) return c.priorityRanking.map((r,i) => ({
    box: r.boxNo, name: `${i+1}.　${r.boxNo} 号箱`, value: r.priorityScore, label: number(r.priorityScore, ' 分'),
    info: [r.villageName, r.pointName, '装载 ' + number(r.fillLevel, '%')].filter(Boolean).join(' · '),
  }))
  if (c.boxList) return (c.boxList.items || []).map(r => ({
    box: r.boxNo, name: r.boxNo + ' 号箱', value: r.fillLevel, label: '装载 ' + number(r.fillLevel, '%'),
    info: [r.townshipName, r.villageName, r.pointName].filter(Boolean).join(' · '),
  }))
  if (c.transportMetrics && c.transportMetrics.groupBy !== 'NONE') return (c.transportMetrics.rows || []).map(r => ({
    name: r.dimension, value: weight.value ? r.garbageWeightTon : r.taskCount,
    label: weight.value ? number(r.garbageWeightTon, ' 吨') : number(r.taskCount, ' 单'),
    info: weight.value ? number(r.taskCount, ' 单') : number(r.garbageWeightTon, ' 吨'),
  }))
  return (c.boxStatistics?.groups || []).map(r => ({ name: r.dimension, value: r.count, label: number(r.count, ' 个') }))
})
const initialRows = computed(() => detail.value || props.card.boxList ? 5 : 3)
const shown = computed(() => expanded.value ? rows.value : rows.value.slice(0,initialRows.value))
const max = computed(() => props.card.priorityRanking ? 100 : Math.max(0.001, ...rows.value.map(r => r.value)))
const bars = computed(() => rows.value.length > 1 && !props.card.boxList && !detail.value && !chart.value)
const chart = computed(() => {
  if (detail.value || rows.value.length < 2 || (!metrics.value && !props.card.boxStatistics)) return
  const byDay = metrics.value?.groupBy === 'DAY'
  const isShare = /占比|构成|比例|饼图/.test(props.question)
  const sum = rows.value.reduce((n, row) => n + row.value, 0)
  const total = props.card.boxStatistics?.totalCount ?? (weight.value ? metrics.value?.garbageWeightTon : metrics.value?.taskCount)
  const pie = !byDay && isShare && rows.value.length <= 6 && sum > 0 && total != null
    && Math.abs(sum - total) < 0.001 && rows.value.every(r => r.value >= 0)
  if (!byDay && !pie) return
  const data = byDay ? [...rows.value].sort((a,b) => a.name.localeCompare(b.name)) : rows.value
  return { pie, labels: data.map(r => r.name), unit: !metrics.value ? '个' : weight.value ? '吨' : '单',
    series: [{ name: title.value, values: data.map(r => r.value) }] }
})
</script>

<style scoped>
.result { min-width:0; font-variant-numeric:tabular-nums; }
.data,.totals { border:1px solid var(--color-border-2); border-radius:10px; padding:11px; margin:9px 0; }
summary { color:rgb(var(--primary-6)); cursor:pointer; font-size:12px; }
.scores { display:flex; justify-content:space-between; font-size:12px; }
header,.totals { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:5px; }
header b { color:var(--color-text-1); }
small,.location { font-size:11px; color:var(--color-text-3); }
button { font:inherit; background:none; color:inherit; border:0; cursor:pointer; }
.list { max-height:320px; overflow:auto; }
.row { box-sizing:border-box; width:100%; display:grid; grid-template-columns:minmax(0,1fr) auto; gap:3px 8px; text-align:left; padding:8px 1px; align-items:center; border-bottom:1px solid var(--color-fill-2); }
button.row:hover { background:var(--color-primary-light-1); }
.name,.location { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.location,.bar { grid-column:1/-1; }
strong,.more,.totals b { color:rgb(var(--primary-6)); }
.bar { background:var(--color-fill-2); border-radius:4px; height:5px; overflow:hidden; }
.bar i { display:block; height:100%; border-radius:inherit; background:linear-gradient(90deg,#2868ed,#63aeff); }
.more { width:100%; padding-top:7px; font-size:12px; }
.placeholder,.error { min-height:165px; display:grid; place-content:center; color:var(--color-text-3); background:var(--color-fill-1); border-radius:8px; margin-block:8px; }
</style>
