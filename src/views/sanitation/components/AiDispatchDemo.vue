<template>
  <section class="dispatch">
    <header>
      <b>哪些箱子先清？ · 模拟调度</b>
      <a-button size="small" @click="toggle">{{ playing ? '暂停' : step === 3 ? '重播' : '播放' }}</a-button>
    </header>
    <div class="steps">
      <button v-for="(label,i) in labels" :key="label" :aria-pressed="step === i" @click="go(i)">{{ i+1 }}　{{ label }}</button>
    </div>
    <div class="scene">
      <svg viewBox="0 0 360 200" role="img" aria-label="模拟点位图，101 和 102 号箱在选区内，103 号箱在选区外">
        <rect width="360" height="200" fill="#edf3f5" />
        <g fill="#dcebdc">
          <path d="M0 0H98L88 36L36 58H0Z"/><path d="M253 200L246 138L309 114L360 126V200Z"/>
        </g>
        <path d="M304 -10Q218 49 308 97T315 215" stroke="#bbe3f5" stroke-width="18" fill="none"/>
        <g fill="none" stroke="white" stroke-width="9">
          <path d="M-10 103L132 68L245 94L370 52M55 211L132 68L128 -10M184 210L217 85L202 -10M42 142L177 170L360 142"/>
        </g>
        <path :class="{ selected: step >= 1 }" d="M33 40L160 15L255 47L237 168L116 188L24 131Z" fill="#276eff" stroke="#276eff" stroke-dasharray="6 4" class="area"/>
        <g font-size="12" fill="#486479"><text x="12" y="18">马投涧镇 · 示意范围</text><text x="282" y="186">邻近区域</text></g>
        <g v-for="box in boxes" :key="box.no" :transform="'translate('+box.x+' '+box.y+')'" :class="{ muted: step > 0 && !box.inside }">
          <circle r="25" fill="#136ef3" class="halo" :class="{ focus: step === 3 && box.no === 101 }"/>
          <circle r="16" :fill="box.inside ? '#1767d7' : '#62778b'" stroke="white" stroke-width="2"/>
          <text text-anchor="middle" y="4" fill="white" font-weight="bold" font-size="12">{{ box.no }}</text>
        </g>
      </svg>
      <div class="rank">
        <b>{{ step < 2 ? '候选箱体 · 装载率' : '优先清运 · 综合分' }}</b>
        <TransitionGroup name="rank">
          <div v-for="box in visible" :key="box.no" class="entry" :class="{ chosen: step === 3 && box.no === 101 }">
            <span>{{ box.no }} 号箱</span><b>{{ step < 2 ? box.fill : box.score }}</b>
            <small>{{ box.info }}</small>
          </div>
        </TransitionGroup>
      </div>
    </div>
    <p aria-live="polite">{{ captions[step] }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

const labels = ['读取箱况', '筛选区域', '综合排名', '点击定位']
const captions = [
  '调度员询问马投涧镇的清运顺序。先读取授权范围内的箱况和点位。',
  '103 号箱不在该镇，排除。101 和 102 号箱均满足清运候选条件。',
  '101 号箱装载率较低，但满溢和停留更久，得分超过 102 号箱。',
  '模拟用户点击第一名，地图高亮 101 号箱。查看位置不会创建运单。',
]
const boxes = [
  { no: 102, x: 188, y: 115, fill: '95%', score: '79.33 分', info: '满溢 1 小时 · 停留 6 小时', inside: true },
  { no: 101, x: 89, y: 79, fill: '90%', score: '87 分', info: '满溢 6 小时 · 停留 30 小时', inside: true },
  { no: 103, x: 302, y: 72, fill: '98%', score: '', info: '邻近区域', inside: false },
]
const step = ref(0)
const playing = ref(false)
const visible = computed(() => {
  const rows = boxes.filter(box => !step.value || box.inside)
  return step.value >= 2 ? rows.reverse() : rows
})
let timer: ReturnType<typeof setInterval>
function go(index: number) {
  clearInterval(timer)
  playing.value = false
  step.value = index
}
function toggle() {
  if (playing.value) return go(step.value)
  if (step.value === 3) step.value = 0
  playing.value = true
  timer = setInterval(() => {
    if (step.value === 2) go(3)
    else step.value++
  }, 2600)
}
onMounted(() => { if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) toggle() })
onUnmounted(() => clearInterval(timer))
</script>

<style scoped>
.dispatch { border:1px solid var(--color-border-2); border-radius:10px; padding:16px; margin:0 0 16px; }
header,.entry { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; }
.steps,.scene { display:flex; gap:8px; margin-top:12px; }
.steps { flex-wrap:wrap; }
.steps button { flex:1 0 105px; background:var(--color-fill-1); color:inherit; border:0; border-radius:5px; padding:7px; cursor:pointer; }
.steps button[aria-pressed=true],.chosen { color:rgb(var(--primary-6)); background:var(--color-primary-light-1); }
.scene { flex-wrap:wrap; gap:16px; }
svg { flex:1.5 1 280px; min-width:0; max-height:235px; border-radius:6px; background:#edf3f5; }
.area,.halo { opacity:0; }
.selected { opacity:1; fill-opacity:.09; }
.muted { opacity:.3; }
.focus { opacity:.25; }
.rank { flex:1 1 200px; min-height:207px; }
.entry { border-top:1px solid var(--color-border-2); padding:6px; font-size:13px; }
small { width:100%; color:var(--color-text-3); font-size:12px; }
p { margin:10px 0 0; }
@media (prefers-reduced-motion: no-preference) {
  .area,g,.rank-move,.rank-leave-active,.halo { transition: opacity .5s, transform .55s; }
  .rank-leave-to { opacity:0; }
  .focus { animation: pulse 1s ease-out 2; }
}
@keyframes pulse { from { transform:scale(.65); opacity:.65; } to { transform:scale(1.45); opacity:0; } }
</style>
