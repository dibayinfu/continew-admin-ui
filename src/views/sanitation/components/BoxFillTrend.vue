<template>
  <section class="fill-trend" aria-label="近2小时装载率">
    <header>装载率趋势<span>近 2 小时</span></header>
    <div v-if="failed" class="placeholder">曲线加载失败<a-button type="text" size="mini" @click="load">重试</a-button></div>
    <div v-else-if="!history" class="placeholder"><a-spin :size="16" /></div>
    <VChart v-else-if="hasValues" class="chart" :option="option" :theme="appStore.theme === 'dark' ? 'dark' : undefined" autoresize />
    <div v-else class="placeholder">{{ bigDeviceNo && history.samples.length ? '仅上报定位，暂无装载率数据' : '近 2 小时暂无装载率数据' }}</div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import VChart from 'vue-echarts'
import { use } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { useAppStore } from '@/stores'
import { beijingDateTime, beijingTime, parseBeijingDateTime } from '@/utils/beijing-time'
import { loadOfficialBoxMetric } from '../box-history-api'
import { metricLineData, normalizeHistorySamples, type BoxMetricHistory } from '../box-history-metrics'

use([LineChart, GridComponent, TooltipComponent, CanvasRenderer])
const props = defineProps<{ boxId: number, bigDeviceNo?: string }>()
const appStore = useAppStore()
const history = shallowRef<BoxMetricHistory>()
const failed = ref(false)
const controller = new AbortController()
let timer: number | undefined

async function load() {
  window.clearTimeout(timer)
  failed.value = false
  const now = Date.now()
  const range = { from: beijingDateTime(new Date(now - 7200000)), to: beijingDateTime(new Date(now)) }
  try {
    history.value = await loadOfficialBoxMetric(props.boxId, 'fillLevel', 1, range, controller.signal, props.bigDeviceNo)
  } catch {
    failed.value = true
  } finally {
    if (!controller.signal.aborted) timer = window.setTimeout(load, 60000)
  }
}
onMounted(load)
onBeforeUnmount(() => {
  controller.abort()
  window.clearTimeout(timer)
})

const data = computed(() => metricLineData(normalizeHistorySamples(history.value?.samples ?? []), 'fillLevel'))
const hasValues = computed(() => data.value.some(row => row.value[1] != null))
const option = computed(() => ({
  animation: false,
  backgroundColor: 'transparent',
  grid: { top: 12, right: 20, bottom: 24, left: 38 },
  xAxis: {
    type: 'value', min: parseBeijingDateTime(history.value!.from).getTime(), max: parseBeijingDateTime(history.value!.to).getTime(),
    interval: 3600000, splitLine: { show: false }, axisTick: { show: false },
    axisLabel: { fontSize: 11, formatter: (ms: number) => beijingTime(new Date(ms)).slice(0, 5) },
  },
  yAxis: { type: 'value', min: 0, max: 100, interval: 50, axisLabel: { fontSize: 11, formatter: '{value}%' }, splitLine: { lineStyle: { type: 'dashed', opacity: 0.55 } } },
  tooltip: {
    trigger: 'axis', confine: true, renderMode: 'richText',
    formatter: ([point]: Array<{ value: [number, number | null] }>) => {
      if (!point) return ''
      const [ms, level] = point.value
      return beijingTime(new Date(ms)) + '  ' + (level == null ? '缺测' : level + '%')
    },
  },
  series: [{ type: 'line', data: data.value, connectNulls: false, symbol: 'circle', symbolSize: data.value.length > 30 ? 3 : 5,
    color: '#165dff', lineStyle: { width: 2 }, areaStyle: { opacity: 0.08 } }],
}))
</script>

<style scoped>
.fill-trend { margin-top: 14px; }
header { display: flex; align-items: center; justify-content: space-between; color: var(--color-text-1); font-size: 13px; font-weight: 500; }
header span, .placeholder { color: var(--color-text-3); font-size: 12px; font-weight: 400; }
.chart { height: 120px; margin-top: 6px; }
.placeholder { display: flex; align-items: center; justify-content: center; min-height: 64px; }
</style>
