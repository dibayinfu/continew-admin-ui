<template>
  <section>
    <div class="tools">
      <a-button type="primary" :disabled="!available.length" @click="open()">
        <template #icon><icon-plus /></template>添加
      </a-button>
      <a-select v-model="filter" placeholder="全部机构" allow-search allow-clear style="width: 280px">
        <a-option v-for="org in configured" :key="org.name" :value="org.name">{{ org.name }}</a-option>
      </a-select>
      <a-button @click="filter = undefined">重置</a-button>
    </div>
    <a-table class="settings-table" :data="rows" row-key="name" :pagination="false" :scroll="{ x: 960 }">
      <template #columns>
        <a-table-column title="机构名称" data-index="name" :min-width="240" ellipsis tooltip />
        <a-table-column v-for="field in fields" :key="field.key" :title="field.label" :width="field.width" align="center">
          <template #cell="{ record }">{{ record.settings[field.key] }}{{ field.unit }}</template>
        </a-table-column>
        <a-table-column title="操作" :width="128" fixed="right" align="center">
          <template #cell="{ record }">
            <a-space>
              <a-link @click="open(record)">编辑</a-link>
              <a-popconfirm :content="'删除「' + record.name + '」的配置？'" @ok="remove(record)">
                <a-link status="danger">删除</a-link>
              </a-popconfirm>
            </a-space>
          </template>
        </a-table-column>
      </template>
      <template #empty><a-empty description="暂无满溢参数配置" /></template>
    </a-table>
    <a-modal v-model:visible="visible" :title="originalName ? '编辑满溢参数配置' : '添加满溢参数配置'"
      :mask-closable="false" :on-before-ok="save" :width="540">
      <a-form :model="form" layout="vertical">
        <a-form-item label="所属机构" required>
          <a-select v-model="selected" placeholder="请选择机构" allow-search>
            <a-option v-for="org in organizations" :key="org.name" :value="org.name" :disabled="org.name !== originalName && !!org.settings">
              {{ org.name }}{{ org.name !== originalName && org.settings ? '（已配置）' : '' }}
            </a-option>
          </a-select>
        </a-form-item>
        <div class="fields">
          <a-form-item v-for="field in fields" :key="field.key" :label="field.label" required>
            <a-input-number v-model="form[field.key]" :min="0" :max="field.max" :precision="0">
              <template #suffix>{{ field.unit }}</template>
            </a-input-number>
          </a-form-item>
        </div>
        <div class="hint">持续时长设为 0 分钟时，达到阈值即切换状态。</div>
      </a-form>
    </a-modal>
  </section>
</template>

<script setup lang="ts">
import { Message } from '@arco-design/web-vue'
import { computed, ref } from 'vue'

const defaults = { nearPercent: 70, nearMinutes: 5, fullPercent: 80, fullMinutes: 5 }
const fields = [
  { key: 'nearPercent', width: 144, label: '接近满溢阈值', max: 100, unit: '%' },
  { key: 'nearMinutes', width: 174, label: '接近满溢持续时长', max: 1440, unit: ' 分钟' },
  { key: 'fullPercent', width: 120, label: '满溢阈值', max: 100, unit: '%' },
  { key: 'fullMinutes', width: 146, label: '满溢持续时长', max: 1440, unit: ' 分钟' },
] as const
type Settings = typeof defaults
const names = [
  '河南龙淼钧泽环卫有限公司',
  '龙安区城乡环境服务有限公司',
  '龙安区环卫清运有限公司',
  '龙安区智慧环卫运营有限公司',
  '龙安区市容环境管理有限公司',
  '龙安区洁净城市服务有限公司',
]
const storageKey = 'sanitation:fill-settings:prototype:v1'
const records = ref<Record<string, Settings>>({})
const organizations = computed(() => names
  .map(name => ({ name, settings: records.value[name] })))
const available = computed(() => organizations.value.filter(org => !org.settings))
const configured = computed(() => organizations.value.filter(org => org.settings))
const filter = ref<string>()
const rows = computed(() => configured.value.filter(org => !filter.value || org.name === filter.value))
const selected = ref('')
const form = ref({ ...defaults })
const originalName = ref<string>()
const visible = ref(false)

function load() {
  try {
    const stored = localStorage.getItem(storageKey)
    records.value = stored ? JSON.parse(stored) : {
      [names[1]]: { ...defaults },
      [names[2]]: { nearPercent: 75, nearMinutes: 10, fullPercent: 90, fullMinutes: 5 },
    }
    if (!configured.value.some(org => org.name === filter.value)) filter.value = undefined
  } catch {
    Message.error('读取本地满溢配置失败')
  }
}
load()
defineExpose({ load })

function open(org?: { name: string, settings: Settings }) {
  const target = org || available.value[0]
  if (!target) return
  selected.value = target.name
  originalName.value = org?.name
  form.value = { ...(target.settings || defaults) }
  visible.value = true
}

function persist(name: string, settings?: Settings) {
  if (!organizations.value.some(org => org.name === name)) return false
  const next = { ...records.value }
  if (settings) {
    if (originalName.value && originalName.value !== name) delete next[originalName.value]
    next[name] = { ...settings }
  } else {
    delete next[name]
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(next))
  } catch {
    Message.error('无法保存，请检查浏览器本地存储权限')
    return false
  }
  records.value = next
  if (!settings || !originalName.value) filter.value = undefined
  else if (filter.value === originalName.value) filter.value = name
  Message.success(settings ? '满溢参数已保存' : '配置已删除')
  return true
}

function save() {
  if (!selected.value || (selected.value !== originalName.value && records.value[selected.value])) {
    Message.warning('请选择未配置的机构')
    return false
  }
  if (fields.some(({ key, max }) => !Number.isInteger(form.value[key]) || form.value[key] < 0 || form.value[key] > max)) {
    Message.warning('请填写 0～100 的整数百分比和 0～1440 的整数分钟数')
    return false
  }
  if (form.value.nearPercent >= form.value.fullPercent) {
    Message.warning('接近满溢阈值必须小于满溢阈值')
    return false
  }
  return persist(selected.value, form.value)
}
function remove(org: { name: string }) {
  persist(org.name)
}
</script>

<style scoped>
.tools { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 16px; }
.settings-table :deep(.arco-table-th .arco-table-cell) { white-space: nowrap; }
.settings-table :deep(.arco-table-td) { font-variant-numeric: tabular-nums; }
.hint { color: var(--color-text-3); font-size: 13px; }
.fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 20px; }
</style>
