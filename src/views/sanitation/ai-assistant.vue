<template>
  <div class="ai-doc">
    <nav aria-label="AI助手需求目录">
      <strong>AI 智能体需求</strong>
      <button v-for="(chapter, i) in chapters" :key="chapter.id" :aria-current="page === chapter ? 'page' : undefined" @click="selectPage(chapter.id)">
        <span>0{{ i+1 }}</span>{{ chapter.title }}
      </button>
    </nav>
    <main :key="page.id">
      <article>
        <header>
          <div><small>犀重　/　AI助手　·　开发需求 V1.1 草案</small><h1>{{ page.title }}</h1></div>
          <a-button @click="$router.push('/sanitation/boxMap')">查看箱体地图 <icon-arrow-right /></a-button>
        </header>
        <p class="lead">{{ page.summary }}</p>
        <template v-if="page.id === 'overview'">
          <div class="hero">
            <b>调度员问　“马投涧镇哪些箱子要先清？”</b>
            <div class="flow">
              <div v-for="item in journey" :key="item[0]"><b>{{ item[0] }}</b><small>{{ item[1] }}</small></div>
            </div>
            <span>人工确认清运顺序，助手不派车、不建单。</span>
          </div>
          <div class="highlights">
            <button v-for="item in highlights" :key="item[0]" @click="selectPage(item[0])"><small>{{ item[1] }} ↗</small><b>{{ item[2] }}</b>{{ item[3] }}</button>
          </div>
        </template>
        <template v-else-if="page.id === 'cases'">
          <div class="sources">
            <button v-for="(group,i) in caseGroups" :key="group.label" :aria-pressed="source === i" @click="changeSource(i)">{{ group.label }} · {{ group.rows.length }}</button>
          </div>
          <p>{{ currentGroup.intro }}</p>
          <figure v-if="source === 0 && !query && !topic">
            <b>出现最多的 5 条原文 <small>　按句计次，标签已简写</small></b>
            <div v-for="[label,count] in frequencies" :key="label" class="frequency">
              <span>{{ label }}</span><i :style="{ width: count / 111 * 100 + '%' }"></i><b>{{ count }}</b>
            </div>
            <small>577 条标记成功，19 条失败。成功仅代表请求执行完毕。例：用户追问“分别是哪4单？”时，工具只返回了汇总。</small>
          </figure>
          <div class="filters">
            <input v-model.trim="query" aria-label="搜索问例" placeholder="搜索问题、工具或业务结果" type="search">
            <select v-model="topic" aria-label="筛选业务类型"><option value="">全部业务</option><option v-for="t in topics" :key="t">{{ t }}</option></select>
            <span>共 {{ filtered.length }} 条</span>
          </div>
          <div class="table-wrap cases">
            <table>
              <thead><tr><th>业务问题</th><th>{{ source ? '所需数据与交付' : '历史调用与结果' }}</th><th>业务验收要求</th></tr></thead>
              <tbody>
                <tr v-for="row in filtered" :key="row[1]">
                  <th scope="row"><small>{{ row[0] }}</small>{{ row[1] }}</th>
                  <td><small>{{ row[2] }}</small>{{ row[3] }}</td><td>{{ row[4] }}</td>
                </tr>
              </tbody>
            </table>
            <p v-if="!filtered.length">没有匹配的问题，请换个关键词或业务分类。</p>
          </div>
        </template>
        <template v-else-if="page.id === 'map'">
          <AiDispatchDemo />
          <figure>
            <b>清运评分示例 · 87 分 / 100 分</b>
            <div class="score" role="img" aria-label="装载得72分，连续满溢得5分，停留得10分，合计87分"><i></i><i></i><i></i></div>
            <div class="legend"><span>装载 90%　72 分</span><span>连续满溢 6 小时　5 分</span><span>停留 30 小时　10 分</span></div>
            <small>单查时长时按实际时长排序，只有综合评分才封顶。</small>
          </figure>
        </template>
        <AiStreamDemo v-else-if="page.id === 'stream'" />
        <figure v-else-if="page.id === 'engineering'">
          <b>请求如何到达业务工具</b>
          <div class="flow">
            <div>地图提问<small>身份与范围校验</small></div>
            <div class="branches"><span>快捷项 → 指定工具</span><span>自由问 → 模型选工具</span></div>
            <div>授权工具<small>业务服务查数</small></div>
          </div>
          <div class="fork">↓　同一份业务结果　↓</div>
          <div class="parallel"><div>统计摘要 → 模型 → 文字流</div><div>原始数据 → 图表 / 清单</div></div>
          <div class="fork">↓　SSE 分块返回 Vue　↓</div>
          <div class="end">用户查看结果并定位　·　服务端记录会话和日志</div>
        </figure>
        <div v-else class="flow">
          <div v-for="label in ['准备固定快照','复现业务问题','核对明细与动作','记录成效']" :key="label">{{ label }}</div>
        </div>
        <details v-for="(section,i) in page.sections" :key="section.title" :open="i === 0 || page.id === 'stream'">
          <summary>{{ section.title }}</summary>
          <p>{{ section.intro }}</p>
          <div class="table-wrap">
            <table :aria-label="section.title">
              <thead><tr><th v-for="column in section.columns" :key="column">{{ column }}</th></tr></thead>
              <tbody>
                <tr v-for="row in section.rows" :key="row[0]">
                  <th scope="row">{{ row[0] }}</th>
                  <td v-for="(cell, j) in row.slice(1)" :key="j">
                    <span v-if="section.showStatus && !j" :class="{ implemented: cell === '已实现' }">{{ cell }}</span>
                    <template v-else>{{ cell }}</template>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="section.note" class="note">{{ section.note }}</p>
          <pre v-if="section.example">{{ section.example }}</pre>
        </details>
      </article>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import AiDispatchDemo from './components/AiDispatchDemo.vue'
import AiStreamDemo from './components/AiStreamDemo.vue'
import { caseGroups } from './data/aiAssistantCases'
import { chapters } from './data/aiAssistantRequirements'

defineOptions({ name: 'SanitationAiAssistant' })

const pageId = ref('overview')
const page = computed(() => chapters.find(c => c.id === pageId.value) ?? chapters[0])
const journey = [['确认范围', '马投涧镇'], ['查业务数据', '箱况与停留记录'], ['计算优先级', '按综合分排序'], ['查看结果', '点击箱号定位']]
const highlights = [
  ['cases', '业务问例', '596 条历史记录', '查看真实问题和能力缺口'],
  ['map', '首期应用', '7 个快捷问题', '区域清运与单箱分析'],
  ['stream', '交互演示', '图文独立加载', '重播输出或模拟局部失败'],
]
const frequencies = [['优先清运排名', 111], ['只读清运建议', 78], ['满溢箱体清单', 47], ['哪些箱优先清运', 28], ['停留时长排序', 25]] as const
const source = ref(0)
const query = ref('')
const topic = ref('')
const currentGroup = computed(() => caseGroups[source.value])
const topics = computed(() => [...new Set(currentGroup.value.rows.map(row => row[0]))])
const filtered = computed(() => currentGroup.value.rows.filter(row =>
  (!topic.value || row[0] === topic.value) && row.join(' ').toLowerCase().includes(query.value.toLowerCase()),
))
function selectPage(id: string) {
  pageId.value = id
}
function changeSource(index: number) {
  source.value = index
  query.value = topic.value = ''
}
</script>

<style scoped>
.ai-doc { display:grid; grid-template-columns:210px minmax(0,1fr); grid-template-rows:minmax(0,1fr); height:100%; min-height:0; padding:14px; gap:14px; box-sizing:border-box; color:var(--color-text-2); font-size:14px; line-height:1.7; --accent:rgb(var(--primary-6)); --line:var(--color-border-2); --wash:var(--color-primary-light-1); }
nav,main { overflow:auto; background:var(--color-bg-2); border-radius:10px; }
nav { padding:18px 10px; }
nav strong { display:block; padding:0 10px 16px; }
nav button,.sources button,.highlights button { border:none; padding:10px; font:inherit; cursor:pointer; color:inherit; background:transparent; border-radius:6px; }
nav button { display:block; width:100%; text-align:left; margin-bottom:5px; white-space:nowrap; }
nav span { margin-right:9px; font-size:12px; opacity:.7; }
nav button:hover,.sources button:hover { background:var(--color-fill-2); }
nav button[aria-current],.sources button[aria-pressed=true] { color:var(--accent); background:var(--wash); font-weight:600; }
article { max-width:1080px; margin:auto; padding:26px clamp(18px,3vw,46px) 54px; }
header,.filters,.sources,.legend { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
header { justify-content:space-between; }
small { font-size:13px; color:var(--color-text-3); }
header small,.cases small,.highlights small { color:var(--accent); }
h1,summary,b,th,strong { color:var(--color-text-1); }
h1 { margin:3px 0; font-size:26px; }
p { margin:8px 0 14px; }
.lead { font-size:15px; margin-bottom:20px; }
.hero,figure { background:var(--color-fill-1); border:1px solid var(--line); padding:18px; margin:0 0 18px; border-radius:10px; }
.hero { background:var(--wash); }
.flow,.parallel,.highlights { display:flex; gap:24px; margin:14px 0; }
.flow div,.parallel div,.end { flex:1; position:relative; text-align:center; padding:12px 6px; border:1px solid var(--line); border-radius:7px; background:var(--color-bg-2); }
.flow div + div::before { position:absolute; content:'→'; left:-21px; top:calc(50% - 14px); color:var(--accent); font-size:17px; }
.flow small,.branches span,.highlights b,.cases small { display:block; }
.flow .branches { flex:1.5; }
.parallel,.highlights { gap:12px; }
.fork { text-align:center; color:var(--accent); }
.end { margin-top:12px; }
.highlights button { flex:1; border:1px solid var(--line); padding:14px; text-align:left; font-size:13px; }
.highlights button:hover { border-color:var(--accent); }
.highlights b { font-size:17px; margin:6px 0; }
.sources { gap:4px; }
.sources button { padding:6px 12px; }
.frequency { display:grid; grid-template-columns:118px 1fr 40px; align-items:center; gap:12px; margin:5px 0; font-size:13px; }
.frequency i { height:10px; border-radius:0 4px 4px 0; background:var(--accent); }
.filters { margin:16px 0; }
input,select { box-sizing:border-box; padding:7px 12px; border:1px solid var(--line); background:var(--color-bg-2); color:inherit; border-radius:5px; }
input { width:min(100%,300px); }
.score { display:flex; height:20px; background:var(--color-fill-3); border-radius:5px; overflow:hidden; margin:16px 0 10px; }
.score i,.legend span { --color:#2771ee; }
.score i { width:72%; background:var(--color); }
.score i:nth-child(2),.legend span:nth-child(2) { --color:#0ba88a; }
.score i:nth-child(2) { width:5%; }
.score i:last-child,.legend span:last-child { --color:#ef9b30; }
.score i:last-child { width:10%; }
.legend span::before { content:''; display:inline-block; width:10px; height:10px; background:var(--color); margin-right:6px; }
details { border-top:1px solid var(--line); margin-top:14px; }
summary { padding:14px 0 0; cursor:pointer; font-size:17px; font-weight:600; }
summary::marker { color:var(--accent); font-size:13px; }
.table-wrap { overflow:auto; }
table { width:100%; min-width:550px; border-collapse:collapse; }
th,td { text-align:left; padding:10px 12px; border:1px solid var(--line); vertical-align:top; overflow-wrap:anywhere; }
thead th { background:var(--color-fill-2); }
tbody th { width:21%; white-space:pre-line; font-weight:500; }
.cases tbody th,.cases td:first-of-type { width:32%; }
.implemented { color:rgb(var(--success-7)); }
.note,pre { background:var(--wash); border-radius:6px; padding:12px; margin:12px 0; }
pre { font-size:13px; white-space:pre-wrap; overflow-wrap:anywhere; background:var(--color-fill-2); }
@media(max-width:1100px) {
  .ai-doc { grid-template-columns:minmax(0,1fr); grid-template-rows:auto minmax(0,1fr); padding:8px; gap:8px; }
  nav { display:flex; padding:5px; }
  nav strong { display:none; }
  nav button { margin:0; width:auto; }
}
@media(max-width:780px) {
  .flow,.highlights,.parallel { flex-direction:column; }
  .flow div + div::before { content:'↓'; left:49%; top:-28px; }
  .frequency { grid-template-columns:105px 1fr 28px; }
}
</style>
