<template>
  <template v-for="part in parts" :key="part.id">
    <p v-if="part.text" :class="part.id === 'text-0' ? 'ai-lead' : 'ai-follow'">{{ part.text }}</p>
    <AiResultCard v-else-if="part.card" :card="part.card" :question="question" @focus="emit('focus', $event)" />
  </template>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { AiCardBlock, AiReply } from '../box-map-ai'
import AiResultCard from './AiResultCard.vue'

const props = defineProps<{ content: string, question: string, blocks?: AiCardBlock[] }>()
const emit = defineEmits<{ focus: [box: string] }>()
type Part = { id: string, text?: string, card?: Partial<AiReply> }

// 文字可决定卡片的相邻位置，不能决定卡片数据、箱号或地图动作。
function subject(card: Partial<AiReply>): RegExp {
  if (card.weather) return /天气|气温|降雨|℃|预报/
  if (card.transportMetrics) return /运单|收运量|吨|车次/
  if (card.priorityRanking) return /优先|先清|首位|评分/
  if (card.residenceDuration) return /停留|驻留/
  if (card.overflowDuration) return /持续满溢|连续满溢|满溢时长/
  if (card.boxAnalysis?.metric === 'battery') return /电量/
  if (card.boxAnalysis?.metric === 'temperature') return /温度/
  return /箱|满溢|收集点/
}

const parts = computed<Part[]>(() => {
  const text = props.content.trim()
  const blocks = props.blocks || []
  if (!blocks.length) return [{ id: 'text-0', text }]
  const paragraphs = text.split(/(?<=[。！？])|\n+/).map(line => line.trim()).filter(Boolean)
  const slots: Part[][] = Array.from({ length: Math.max(1, paragraphs.length) }, () => [])
  const visualFirst = /先(看|给|展示|画|列).{0,6}(图|表|清单)/.test(props.question)
  for (const { blockId, data } of blocks) {
    const keyword = subject(data)
    const index = paragraphs.findIndex(line => keyword.test(line))
    const after = /最后.{0,6}(图|表|清单)/.test(props.question) ? slots.length - 1 : Math.max(0, index)
    slots[visualFirst ? 0 : after].push({ id: blockId, card: data })
  }
  return slots.flatMap((cards, index) => {
    const line = { id: 'text-' + index, text: paragraphs[index] }
    if (!line.text) return cards
    return index === 0 && visualFirst
      ? [...cards, line] : [line, ...cards]
  })
})
</script>
<style scoped>
.ai-lead { color: var(--color-text-1); }
.ai-follow { padding-top: 5px; }
</style>
