import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const read = name => readFileSync(new URL('../public/charging-bridge/' + name, import.meta.url), 'utf8')
const tick = () => new Promise(resolve => setImmediate(resolve))
const source = readFileSync(new URL('../src/views/sanitation/charging/system.ts', import.meta.url), 'utf8')
const ui = ts.transpileModule(source.slice(source.indexOf('export function connect'), source.indexOf('export function accept')).replace('export ', ''), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText

// Exercise the actual UI, extension client, worker and portal scripts with simulated Chrome APIs.
function setup(installed = true) {
  const document = new EventTarget()
  const controller = new AbortController()
  const storage = {}
  const status = []
  let timeout, worker, client, onClose, url, removed
  const app = { tab: { id: 1 }, documentId: 'main', frameId: 0, url: 'http://localhost:5173/' }
  const send = (data, sender) => new Promise(resolve => worker(data, sender, resolve))
  const window = Object.assign(new EventTarget(), {
    setTimeout(fn, ms) { timeout = { fn, ms } },
    clearTimeout() { timeout = undefined },
  })
  if (installed) {
    vm.runInNewContext(read('worker.js'), { URL, chrome: {
      storage: { session: {
        async get(k) { return structuredClone(k ? { [k]: storage[k] } : storage) },
        async set(data) { Object.assign(storage, structuredClone(data)) },
        async remove(k) { delete storage[k] },
      } },
      windows: { async create() { return { tabs: [{ id: 2 }] } } },
      runtime: { onMessage: { addListener(fn) { worker = fn } } },
      tabs: {
        async update(tab, options) { assert.equal(tab, 2); url = options.url },
        async remove(tab) { removed = tab; await onClose(tab) },
        onRemoved: { addListener(fn) { onClose = fn } },
        sendMessage(tab, data, options) {
          assert.equal(tab, 1)
          assert.equal(options.documentId, 'main')
          return new Promise(resolve => client(data, { id: 'extension' }, resolve))
        },
      },
    } })
    vm.runInNewContext(read('client.js'), { window, document, CustomEvent, chrome: { runtime: {
      id: 'extension', sendMessage: data => send(data, app), onMessage: { addListener(fn) { client = fn } },
    } } })
  }
  const connect = vm.runInNewContext(ui + '\nconnect', { crypto, document, window, CustomEvent })
  const result = connect('2026-12-14', '2026-12-14', msg => status.push(msg), controller.signal)
  async function portal(text) {
    const here = new URL(url)
    const sender = { tab: { id: 2 }, documentId: 'portal', frameId: 0, url }
    const body = { innerText: text, append() {} }
    const button = { style: {} }
    await vm.runInNewContext(read('bridge.js'), {
      chrome: { runtime: { sendMessage: msg => send(msg, sender) } }, location: here,
      document: { body, querySelectorAll: () => [], createElement: name => name === 'button' ? button : { style: {}, append() {} } },
      collectCharging: async kind => [{ kind }], setInterval() {}, clearInterval() {},
    })
    await tick()
    return button
  }
  return { result, portal, controller, status, send, close: () => onClose(2), get url() { return url },
    get timeout() { return timeout }, get removed() { return removed } }
}

for (const manual of [false, true]) {
  test(manual ? '手动继续同步' : '不依赖今日订单文案或 opener', async () => {
    const ctx = setup()
    await tick()
    const button = await ctx.portal(manual ? '其他首页' : '订单管理 电站电桩')
    if (manual) {
      button.onclick({ isTrusted: true })
      await tick()
    }
    assert.match(ctx.url, /PileList/)
    const guns = await ctx.portal('终端列表 共12条')
    await guns.onclick({ isTrusted: true })
    assert.match(ctx.url, /OperatorHistoricalOrderList/)
    const orders = await ctx.portal('历史订单列表 共18条')
    await orders.onclick({ isTrusted: true })
    const snapshot = await ctx.result
    assert.equal(snapshot.guns[0].kind, 'guns')
    assert.equal(snapshot.orders[0].kind, 'orders')
    assert.equal(ctx.timeout, undefined)
    assert.equal(ctx.removed, 2)
  })
}
test('未安装扩展在五秒内停止', async () => {
  const ctx = setup(false)
  assert.equal(ctx.timeout.ms, 5000)
  ctx.timeout.fn()
  await assert.rejects(ctx.result, /未连接同步扩展/)
})
test('关闭登录窗口立即解除等待', async () => {
  const ctx = setup()
  await tick()
  await ctx.close()
  await assert.rejects(ctx.result, /窗口已关闭/)
})
test('取消后清理同步窗口', async () => {
  const ctx = setup()
  await tick()
  ctx.controller.abort()
  await assert.rejects(ctx.result, /取消/)
  await tick()
  assert.equal(ctx.removed, 2)
})
test('其他云快充窗口不能提交结果', async () => {
  const ctx = setup()
  await tick()
  assert.equal(ctx.timeout.ms, 25000)
  await ctx.portal('登录')
  const other = { tab: { id: 3 }, url: ctx.url, frameId: 0, documentId: 'other' }
  assert.equal(await ctx.send({ action: 'continue', phase: 'login' }, other), null)
  assert.equal(ctx.timeout.ms, 150000)
  ctx.timeout.fn()
  await assert.rejects(ctx.result, /登录超时/)
})
