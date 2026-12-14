<script setup lang="ts">
import dayjs from 'dayjs'
import { onBeforeRouteLeave } from 'vue-router'
import Settings from './Settings.vue'
import { snapshot } from './system'
import { access, error, mode } from './api'

defineProps<{ title: string, subtitle: string, hideSnapshot?: boolean, metrics?: (string | number)[][] }>()
const emit = defineEmits(['reload'])
onBeforeRouteLeave((to) => {
  if (!to.path.startsWith('/sanitation/charging/')) {
    access.value = ''
    snapshot.value = undefined
  }
})
</script>

<template>
  <main class="charging">
    <header>
      <div><h2>{{ title }}</h2><small>{{ subtitle }}</small></div>
      <a-space wrap>
        <slot name="actions" />
        <a-button v-if="mode === 'api'" @click="emit('reload')"><template #icon><icon-refresh /></template>刷新</a-button>
        <Settings @reload="emit('reload')" />
      </a-space>
    </header>
    <a-alert v-if="error" type="warning">{{ error }}</a-alert>
    <a-alert v-if="mode === 'system' && (!snapshot || !hideSnapshot)">
      <template v-if="snapshot">云快充快照 · {{ dayjs(snapshot.observed).format('YYYY-MM-DD HH:mm:ss') }} 结算范围 {{ snapshot.from }} 至 {{ snapshot.to }} · 共 {{ snapshot.orders.length }} 单。筛选和统计仅覆盖此快照，重新登录同步可更新。</template>
      <template v-else>打开「数据源设置」登录云快充或导入 JSON 快照，无需 API 密钥。</template>
    </a-alert>
    <slot name="filters" />
    <section v-if="metrics?.length" class="metrics">
      <div v-for="m in metrics" :key="m[0]"><small>{{ m[0] }}</small><strong>{{ m[1] }}</strong></div>
    </section>
    <slot />
  </main>
</template>

<style>
.charging{padding:20px;display:flex;flex-direction:column;gap:16px;height:100%;overflow:auto;box-sizing:border-box;color:var(--color-text-1);background:var(--color-fill-1)}
.charging>*{flex-shrink:0}
.charging header,.charging .line{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.charging h2,.charging h3{margin:0 0 5px;font-weight:600}
.charging small,.charging .hint{color:var(--color-text-3);font-size:13px}
.charging .metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}
.charging .panel,.charging .metrics>div{padding:18px;background:var(--color-bg-2);border:1px solid var(--color-border-2);border-radius:10px}
.charging .metrics strong{display:block;font-size:21px;margin-top:9px;font-weight:600;font-variant-numeric:tabular-nums}
.charging .metrics>div:first-child strong{color:rgb(var(--primary-6))}
.charging .filters{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.charging .filters>.arco-input-wrapper,.charging .filters>.arco-select{width:165px}
.charging .filters .arco-picker{width:260px}
.charge-details{display:grid;grid-template-columns:120px 1fr;line-height:2.4;margin-bottom:22px}
.charge-details dt{color:var(--color-text-3)}
.charge-details dd{margin:0;overflow-wrap:anywhere}
</style>
