<template>
  <VChart class="plot" :option="option" autoresize :theme="store.theme === 'dark' ? 'dark' : undefined" />
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { use } from 'echarts/core'
import { LineChart, PieChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import VChart from 'vue-echarts'
import { useAppStore } from '@/stores'

use([LineChart, PieChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer])
const store = useAppStore()
const props = defineProps<{
  labels: string[]
  series: { name: string, values: (number | null)[] }[]
  pie?: boolean
  unit: string
}>()
const option = computed(() => {
  const palette = props.unit === '℃' ? ['#f18247', '#3886ff'] : ['#326ff4', '#19af99', '#f8aa43', '#8476e8', '#e97384', '#57b4db']
  const common = { backgroundColor: 'transparent', color: palette, animationDuration: 260 }
  if (props.pie) return {
    ...common,
    tooltip: { trigger: 'item', renderMode: 'richText', confine: true },
    legend: { type: 'scroll', bottom: 0, textStyle: { fontSize: 11 } },
    series: [{ type: 'pie', radius: ['43%', '68%'], center: ['50%', '43%'], avoidLabelOverlap: true,
      label: { formatter: '{d}%', fontSize: 11 }, labelLine: { length: 6, length2: 4 },
      data: props.labels.map((name, i) => ({ name, value: props.series[0].values[i] })) }],
  }
  return {
    ...common,
    legend: { show: props.series.length > 1, top: 0, right: 0, itemWidth: 14, textStyle: { fontSize: 11 } },
    grid: { top: 38, left: 6, right: 14, bottom: 4, containLabel: true },
    tooltip: { trigger: 'axis', confine: true, renderMode: 'richText' },
    xAxis: { type: 'category', data: props.labels, boundaryGap: false,
      axisLabel: { fontSize: 10, hideOverlap: true, formatter: (v: string) => v.replace(/^\d{4}-/, '') } },
    yAxis: { type: 'value', name: props.unit, scale: true, splitNumber: 4, axisLabel: { fontSize: 10 },
      splitLine: { lineStyle: { type: 'dashed', opacity: 0.45 } } },
    series: props.series.map(({ name, values }, i) => ({
      type: 'line', name, data: values, connectNulls: false, showSymbol: values.length <= 12,
      symbol: 'circle', symbolSize: 5, lineStyle: { width: 2.4 },
      areaStyle: props.series.length === 1 ? { color: palette[i], opacity: 0.09 } : undefined,
    })),
  }
})
</script>
<style scoped>
.plot { width:100%; min-width:0; height:169px; }
</style>
