<template>
  <section class="vehicle-power" aria-label="车辆电量">
    <div v-if="battery?.recordTime" class="power-time">最后上报：{{ battery.recordTime }}</div>
    <div class="reading" aria-live="polite">
      <span>{{ offline ? '最后上报电量' : '剩余电量' }}</span>
      <template v-if="battery?.percent != null">
        <span class="meter" :class="{ low, charging }" aria-hidden="true"><i :style="{ width: battery.percent + '%' }"></i></span>
        <b>{{ battery.percent }}%</b>
        <span v-if="low" class="warning">低电量</span>
      </template>
      <span v-else>{{ loading ? '读取中…' : failed ? '获取失败' : '暂无数据' }}</span>
      <a-button v-if="failed" size="mini" type="text" @click="retry++">重试</a-button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { loadVehicleBattery, type VehicleBattery } from '../vehicle-battery'

const props = defineProps<{
  vehicle: { id: number, plateNumber: string, vinCode?: string | null }
  sample?: VehicleBattery
  charging: boolean
  offline: boolean
}>()
const battery = ref<VehicleBattery>()
const loading = ref(false)
const failed = ref(false)
const retry = ref(0)
const low = computed(() => battery.value?.percent != null && battery.value.percent < 20)

watch([() => props.vehicle, () => props.sample, retry], async ([vehicle, sample], previous, onCleanup) => {
  if (sample) {
    battery.value = sample
    failed.value = loading.value = false
    return
  }
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  if (previous?.[0]?.id !== vehicle.id) battery.value = undefined
  failed.value = false
  loading.value = true
  try {
    const data = vehicle.plateNumber ? await loadVehicleBattery(vehicle.id, vehicle.plateNumber, controller.signal) : undefined
    if (!controller.signal.aborted) battery.value = data
  } catch {
    if (!controller.signal.aborted) {
      battery.value = undefined
      failed.value = true
    }
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}, { immediate: true })
</script>

<style scoped>
.vehicle-power { margin: -6px 0 14px; color: var(--color-text-3); font-size: 12px; }
.power-time { margin-bottom: 12px; }
.reading { display: flex; align-items: center; gap: 8px; min-height: 20px; }
.reading b { color: var(--color-text-1); font-size: 14px; }
.meter { width: 48px; height: 5px; border-radius: 4px; background: var(--color-fill-4); color: rgb(var(--primary-6)); }
.meter.charging { color: rgb(var(--success-6)); }
.meter.low, .warning { color: rgb(var(--danger-6)); }
.meter i { display: block; height: 100%; background: currentColor; border-radius: inherit; }
</style>
