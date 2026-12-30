<template>
  <div class="demo">
    <div class="controls">
      <b>渲染演示 · 模拟数据</b>
      <a-button size="small" @click="play(false)">重播</a-button>
      <a-button size="small" @click="play(true)">模拟图表失败</a-button>
    </div>
    <div class="sample">
      <div class="reply">
        <small>用户　236 号箱这三天电量怎么样？</small>
        <strong>{{ first }}</strong>
        <div class="graph">
          <template v-if="phase >= 3 && !failed">
            <svg viewBox="0 0 360 106" role="img" aria-label="电量从 80% 变为 65%，中途有回升">
              <path d="M22 21H338M22 52H338M22 83H338" stroke="currentColor" opacity=".15" />
              <path d="M22 21L75 33L128 29L181 53L234 57L287 73L338 81V92H22Z" fill="#1686e9" opacity=".1" />
              <polyline points="22,21 75,33 128,29 181,53 234,57 287,73 338,81" stroke="#1686e9" stroke-width="2.5" fill="none" />
              <g fill="currentColor" font-size="11"><text x="15" y="14">80%</text><text x="315" y="73">65%</text><text x="15" y="104">3 天前</text><text x="315" y="104">现在</text></g>
            </svg>
          </template>
          <span v-else-if="phase >= 3">曲线加载失败　<a-button size="mini" @click="failed = false">仅重试图表</a-button></span>
          <span v-else-if="phase > 0"><a-spin :size="14" />　正在加载电量曲线…</span>
        </div>
        <div>{{ last }}</div>
      </div>
      <ol>
        <li v-for="(label,i) in steps" :key="label" :class="{ current: i === phase }"><b>0{{ i+1 }}</b> {{ label }}</li>
      </ol>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

const phase = ref(3)
const failed = ref(false)
const summary = '236 号箱当前电量为 65%。'
const analysis = '近 3 天由 80% 变为 65%，下降 15 个百分点。'
const first = ref(summary)
const last = ref(analysis)
const steps = computed(() => ['输出首段文字', '预留图表位置', '图下文字继续输出', failed.value ? '局部报错，保留文字' : '曲线原位显示'])
let timer: ReturnType<typeof setInterval>
function play(error: boolean) {
  clearInterval(timer)
  failed.value = error
  first.value = last.value = ''
  phase.value = 0
  let tick = 0
  timer = setInterval(() => {
    tick++
    first.value = summary.slice(0, tick)
    if (tick === 17) phase.value = 1
    if (tick === 27) phase.value = 2
    if (tick > 27) last.value = analysis.slice(0, tick - 27)
    if (tick === 49) phase.value = 3
    if (tick >= 27 + analysis.length) clearInterval(timer)
  }, 85)
}
onMounted(() => { if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) play(false) })
onUnmounted(() => clearInterval(timer))
</script>
<style scoped>
.demo { border: 1px solid var(--color-border-2); border-radius: 10px; padding: 16px; }
.controls,.sample { display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
.controls b { margin-right:auto; }
.reply { flex: 2 1 300px; background:var(--color-fill-1); padding:16px; border-radius:8px; min-width:0; }
.reply strong,.reply div { display:block; min-height:26px; }
.reply small { color:var(--color-text-3); }
.reply .graph { height:128px; display:grid; place-items:center; color:var(--color-text-2); background:var(--color-bg-2); margin:8px 0; border-radius:6px; }
svg { width:100%; height:115px; }
.sample { margin-top:14px; }
ol { flex:1 1 168px; list-style:none; padding:0; margin:0; }
li { padding:9px; color:var(--color-text-3); }
li b { margin-right:8px; }
.current { background:var(--color-primary-light-1); color:rgb(var(--primary-6)); border-radius:6px; }
</style>
