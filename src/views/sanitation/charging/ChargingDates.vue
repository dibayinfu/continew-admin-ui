<script setup lang="ts">
import { computed } from 'vue'
import dayjs from 'dayjs'
import { beijingDate } from '@/utils/beijing-time'

const props = defineProps<{ modelValue: string[] }>()
const emit = defineEmits(['update:modelValue', 'shortcut'])
const dates = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})
const ranges = ['今天', '昨天', '近7天', '近30天']
function rangeFor(label: string) {
  const end = dayjs(beijingDate()).subtract(label === '昨天' ? 1 : 0, 'day')
  return [end.subtract(label === '近7天' ? 6 : label === '近30天' ? 29 : 0, 'day').format('YYYY-MM-DD'), end.format('YYYY-MM-DD')]
}
const preset = computed(() => ranges.find(label => rangeFor(label).join() === dates.value?.join()) || '')
function shortcut(label: string) {
  dates.value = rangeFor(label)
  emit('shortcut')
}
function disableFuture(date: Date) {
  return dayjs(date).format('YYYY-MM-DD') > beijingDate()
}
</script>

<template>
  <a-radio-group :model-value="preset" type="button" @change="shortcut(String($event))">
    <a-radio v-for="label in ranges" :key="label" :value="label">{{ label }}</a-radio>
  </a-radio-group>
  <a-range-picker class="dates" v-model="dates" value-format="YYYY-MM-DD" :allow-clear="false" :disabled-date="disableFuture" />
</template>
