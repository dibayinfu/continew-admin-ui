<template>
  <section class="weather-card">
    <header><b>{{ weather.city }} · 天气</b><small>北京时间</small></header>
    <template v-if="weather.status === 'SUPPORTED'">
      <div class="current"><strong>{{ number(weather.current?.temperature) }}℃</strong><span>{{ weather.current?.condition || '天气状态未知' }}</span></div>
      <small v-if="!plot && weather.current?.time">当前估算 {{ weather.current.time.replace('T', ' ') }}</small>
      <small v-if="!plot || /湿度|风速/.test(question || '')">湿度 {{ number(weather.current?.humidity) }}% · 风速 {{ number(weather.current?.windSpeed) }} km/h</small>
      <AiDataChart v-if="plot" v-bind="plot" />
      <details v-if="days.length" :open="!plot">
        <summary>逐日预报 · {{ days.length }} 天</summary>
        <table><thead><tr><th>日期</th><th>天气</th><th>气温</th><th>降雨概率</th></tr></thead><tbody>
        <tr v-for="day in weather.forecast" :key="day.date"><td>{{ day.date.slice(5) }}</td><td>{{ day.condition }}</td><td>{{ number(day.minTemperature) }}～{{ number(day.maxTemperature) }}℃</td><td>{{ number(day.rainProbability) }}%</td></tr>
      </tbody></table>
      </details>
      <small>{{ weather.dataKind || '天气预报' }} · Open-Meteo</small>
    </template>
    <template v-else>
      <p>{{ weather.message || '暂无天气数据' }}</p>
      <p v-if="weather.candidates?.length">{{ weather.candidates.join('；') }}</p>
    </template>
  </section>
</template>

<script setup lang="ts">
import type { AiWeather } from '../box-map-ai'
import { computed, defineAsyncComponent } from 'vue'
const AiDataChart = defineAsyncComponent(() => import('./AiDataChart.vue'))
const props = defineProps<{ weather: AiWeather, detail?: boolean, question?: string }>()
const days = computed(() => props.weather.forecast || [])
const plot = computed(() => {
  if (props.detail || days.value.length < 2 || !/\d+\s*天|[三五七]天|周|趋势|图|预报|变化|未来|接下来/.test(props.question || '')) return
  const rain = /降雨|下雨|降水/.test(props.question || '')
  const series = rain ? [{ name: '降雨概率', values: days.value.map(d => d.rainProbability) }] : [
    { name: '最高温', values: days.value.map(d => d.maxTemperature) },
    { name: '最低温', values: days.value.map(d => d.minTemperature) },
  ]
  if (!series.some(s => s.values.filter(v => v != null).length > 1)) return
  return { labels: days.value.map(d => d.date), series, unit: rain ? '%' : '℃' }
})
function number(value?: number | null) { return value != null && Number.isFinite(value) ? `${Number(value.toFixed(1))}` : '未知' }
</script>

<style scoped>
.weather-card { display: grid; gap: 5px; margin-top: 8px; padding: 10px; border: 1px solid var(--color-border-2); border-radius: 6px; background: var(--color-bg-2); }
header { display: flex; justify-content: space-between; gap: 4px; }
b { color: var(--color-text-1); font-size: 12px; }
small, p { color: var(--color-text-3); font-size: 11px; line-height: 1.6; margin: 0; }
.current { display: flex; align-items: baseline; gap: 12px; color: var(--color-text-2); }
strong { color: rgb(var(--primary-6)); font-size: 26px; }
summary { cursor:pointer; color:rgb(var(--primary-6)); font-size:12px; }
table { width: 100%; border-collapse: collapse; font-size: 11px; color: var(--color-text-2); }
th, td { padding: 6px 3px; text-align: left; border-bottom: 1px solid var(--color-fill-2); }
th { color: var(--color-text-3); font-weight: normal; }
</style>
