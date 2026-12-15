<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import dayjs from 'dayjs'
import { Message } from '@arco-design/web-vue'
import { zipSync } from 'fflate'
import { beijingDate } from '@/utils/beijing-time'
import { access, configure, error, mode } from './api'
import { accept, connect, snapshot } from './system'

const emit = defineEmits(['reload'])
const visible = ref(false)
const choice = ref(mode.value)
const dates = ref<string[]>([])
const input = ref<HTMLInputElement>()
const key = ref('')
const message = ref('')
const busy = ref(false)
const edit = ref(false)
const config = ref<Record<string, string>>({})
const fields = { 'operator': '运营商标识', 'secret': '运营商密钥', 'data-key': 'AES 密钥', 'iv': '初始向量', 'sign-key': '签名密钥' }
let controller: AbortController | undefined
function cancelSync() {
  controller?.abort()
}
function close() {
  controller?.abort()
  controller = undefined
  config.value = {}
  key.value = ''
  edit.value = false
  message.value = ''
  busy.value = false
  visible.value = false
}
onUnmounted(close)
function open() {
  const today = beijingDate()
  dates.value = [dayjs(today).subtract(4, 'day').format('YYYY-MM-DD'), today]
  choice.value = mode.value
  visible.value = true
}
function activate() {
  mode.value = choice.value
  access.value = mode.value === 'api' ? key.value.trim() : ''
  error.value = ''
  close()
  emit('reload')
}
async function submit() {
  if (busy.value) return
  busy.value = true
  const current = new AbortController()
  controller = current
  try {
    if (choice.value === 'system') {
      const [from, to] = dates.value
      if (dayjs(to).diff(from, 'day') > 30) throw new Error('单次最多同步 31 天')
      message.value = ''
      const result = await connect(from, to, (text) => message.value = text, current.signal)
      if (current.signal.aborted) return
      accept(result)
      const total = new Set(result.guns.map(g => g.pile)).size
      const named = new Set(result.guns.filter(g => g.pile_name?.trim() && g.pile_name.trim() !== g.pile).map(g => g.pile)).size
      const summary = `已读取 ${result.guns.length} 把枪、${result.orders.length} 条订单，电桩名称 ${named}/${total}`
      const cached = new Set(result.guns.filter(g => g.name_cached).map(g => g.pile)).size
      if (cached) Message.warning(`${summary}，其中 ${cached} 台使用本机记录`)
      else if (named < total) Message.warning(`${summary}，部分电桩未返回名称`)
      else Message.success(summary)
    } else if (edit.value) {
      await configure(key.value.trim(), config.value, current.signal)
      Message.success('服务配置已更新，重启后恢复环境变量配置')
    }
    if (!current.signal.aborted) activate()
  } catch (e) {
    if (!current.signal.aborted) message.value = e instanceof Error ? e.message : '同步失败'
  } finally {
    if (controller === current) busy.value = false
  }
}
async function importFile() {
  const file = input.value?.files?.[0]
  if (!file) return
  input.value!.value = ''
  try {
    if (file.size > 5000000) throw new Error('文件不可用')
    const raw = JSON.parse(await file.text())
    if (!visible.value || choice.value !== 'system' || busy.value) return
    accept(raw)
    activate()
  } catch {
    message.value = '请选择有效的龙安充电 JSON 快照（5 MB 以内）'
  }
}
const downloading = ref(false)
const showGuide = ref(false)
async function extension() {
  if (downloading.value) return
  downloading.value = true
  try {
    const files: Record<string, Uint8Array> = {}
    for (const name of ['manifest.json', 'pile-response.js', 'names.js', 'client.js', 'worker.js', 'bridge.js', 'collect.js']) {
      const res = await fetch(`${import.meta.env.BASE_URL}charging-bridge/${name}`, { cache: 'no-store' })
      if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error('文件不可用')
      files[name] = new Uint8Array(await res.arrayBuffer())
    }
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']))
    if (!manifest.version || Object.values(files).some((file) => !file.length)) throw new Error('插件文件不完整')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([zipSync(files)], { type: 'application/zip' }))
    a.download = `longan-charging-${manifest.version}.zip`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    showGuide.value = true
  } catch {
    Message.error('插件下载失败，请刷新重试或联系管理员检查部署文件')
  } finally {
    downloading.value = false
  }
}
</script>

<template>
  <a-space wrap>
    <a-button :loading="downloading" @click="extension"><template #icon><icon-download /></template>下载同步插件</a-button>
    <a-button type="primary" @click="open"><template #icon><icon-settings /></template>数据源设置 · {{ mode === 'system' ? '系统' : 'API' }}</a-button>
  </a-space>
  <a-modal v-model:visible="showGuide" title="安装云快充同步插件" :hide-cancel="true" ok-text="知道了">
    <p>已发起下载。请在使用犀重平台的 Chrome 浏览器中安装。</p>
    <ol class="plugin-steps">
      <li>解压下载的 ZIP 文件，保留解压后的文件夹。</li>
      <li>在地址栏打开 <code>chrome://extensions/</code>，开启「开发者模式」。</li>
      <li>点击「加载已解压的扩展程序」，选择包含 <code>manifest.json</code> 的文件夹。</li>
      <li>允许插件访问 longan.mozi365.com 和 www.ykccn.com。刷新犀重页面，进入「数据源设置 → 系统」，点击「登录云快充并同步」。</li>
    </ol>
    <a-alert>更新插件时，覆盖原目录文件，在扩展管理页重新加载插件，再刷新犀重页面。</a-alert>
  </a-modal>
  <a-modal :visible="visible" title="充电数据源设置" :width="560" :footer="false" @cancel="close">
    <a-radio-group v-model="choice" type="button" :disabled="busy" @change="message = ''">
      <a-radio value="system">系统 · 云快充登录</a-radio><a-radio value="api">API · 接口对接</a-radio>
    </a-radio-group>
    <div v-if="choice === 'system'" class="settings-body">
      <a-alert>登录云快充原站并确认读取。仅在本页内存中保留本次终端状态和所选结算日期的订单，重新同步将替换快照。</a-alert>
      <div>结算日期 <a-range-picker v-model="dates" :disabled="busy" :allow-clear="false" value-format="YYYY-MM-DD" /></div>
      <div>首次使用或更新请<a-link @click="extension">下载同步插件</a-link>并解压。在 Chrome 扩展程序中打开开发者模式，加载解压目录，更新后重新加载扩展并刷新本页。</div>
      <small>插件 1.5.1 支持手动连接。在 Chrome 扩展菜单中点击同步插件，图标显示 OK 后重试。</small>
      <small>支持 longan.mozi365.com 和本机 5173、5174、5050 端口。未安装扩展可直接导入已有快照。</small>
      <input ref="input" type="file" hidden accept=".json" @change="importFile">
      <a-space wrap>
        <a-button type="primary" :loading="busy" @click="submit">登录云快充并同步</a-button>
        <a-button v-if="busy" status="warning" @click="cancelSync">取消同步</a-button>
        <a-button :disabled="busy" @click="input?.click()">导入快照</a-button>
        <a-button v-if="snapshot" :disabled="busy" @click="activate">使用上次快照</a-button>
      </a-space>
    </div>
    <div v-else class="settings-body">
      <a-input-password v-model="key" placeholder="犀重项目访问密钥（已由网关授权可留空）" autocomplete="off" />
      <a-checkbox v-model="edit">配置供应商参数（管理员）</a-checkbox>
      <template v-if="edit">
        <a-alert type="warning">配置作用于当前后端实例，重启后恢复服务器环境配置。请确认已使用 HTTPS 或本机服务。</a-alert>
        <a-input v-model="config.url" placeholder="云快充 HTTPS 接口根地址" />
        <a-input v-model="config.station" placeholder="项目 StationID" />
        <template v-for="side in ['out', 'in']" :key="side">
          <b>{{ side === 'out' ? '犀重调用云快充' : '云快充回调犀重' }}</b>
          <a-input-password v-for="(title, field) in fields" :key="field" v-model="config[`${side}.${field}`]" :placeholder="title" autocomplete="off" />
        </template>
      </template>
      <a-button type="primary" :loading="busy" @click="submit">{{ edit ? '保存并使用 API' : '使用 API' }}</a-button>
    </div>
    <a-alert v-if="message" :type="busy ? 'info' : 'warning'">{{ message }}</a-alert>
  </a-modal>
</template>

<style scoped>
.plugin-steps{padding-left:20px;line-height:1.9;margin:12px 0}
.settings-body{display:grid;gap:14px;margin:18px 0;line-height:1.7;max-height:55vh;overflow:auto}
.settings-body small{color:var(--color-text-3)}
</style>
