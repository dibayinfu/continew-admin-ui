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
function setup(installed = true, gunRows, cache = {}, appUrl = 'http://localhost:5173/') {
  const document = new EventTarget()
  const controller = new AbortController()
  const storage = {}
  const status = []
  let timeout, worker, client, onClose, url, removed
  const app = { tab: { id: 1 }, documentId: 'main', frameId: 0, url: appUrl }
  const send = (data, sender) => new Promise(resolve => worker(data, sender, resolve))
  const window = Object.assign(new EventTarget(), {
    setTimeout(fn, ms) { timeout = { fn, ms } },
    clearTimeout() { timeout = undefined },
  })
  let click, badge, inject
  if (installed) {
    vm.runInNewContext(read('worker.js'), { URL, chrome: {
      action: {
        onClicked: { addListener(fn) { click = fn } },
        async setBadgeText({ text }) { badge = text },
      },
      scripting: { async executeScript({ target, files }) {
        assert.equal(target.tabId, 1)
        assert.equal(files.join(), 'client.js')
        inject()
      } },
      storage: { local: {
        async get(keys) { return Object.fromEntries(keys.map(k => [k, cache[k]])) },
        async remove(keys) { for (const key of keys) delete cache[key] },
      }, session: {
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
    inject = () => vm.runInNewContext(read('client.js'), { window, document, CustomEvent, chrome: { runtime: {
      id: 'extension', sendMessage: data => send(data, app), onMessage: { addListener(fn) { client = fn } },
    } } })
    if (installed !== 'manual') inject()
  }
  const connect = vm.runInNewContext(ui + '\nconnect', { crypto, document, window, CustomEvent })
  const start = () => connect('2026-12-14', '2026-12-14', msg => status.push(msg), controller.signal)
  const result = installed === 'manual' ? undefined : start()
  async function portal(text, querySelectorAll = () => [], querySelector = () => null, payload) {
    const here = new URL(url)
    const sender = { tab: { id: 2 }, documentId: 'portal', frameId: 0, url }
    const body = { innerText: text, append() {} }
    const button = { style: {} }
    const doc = Object.assign(new EventTarget(), { body, querySelectorAll, querySelector,
      createElement: name => name === 'button' ? button : { style: {}, append() {} } })
    if (payload) {
      class Request extends EventTarget {
        open(method, url) { this.responseURL = url }
      }
      vm.runInNewContext(read('pile-response.js'), { window: {}, location: here, URL, document: doc, CustomEvent, XMLHttpRequest: Request })
      const xhr = new Request()
      xhr.open('POST', 'https://www.ykccn.com/ompApi/api/omp/base/web/pileExt/' + (here.pathname.endsWith('Edit') ? 'getDetail' : 'list'))
      xhr.status = 200
      xhr.response = JSON.stringify(payload)
      xhr.dispatchEvent(new Event('load'))
    }
    await vm.runInNewContext(read('names.js') + '\n' + read('bridge.js'), {
      chrome: { runtime: { sendMessage: msg => send(msg, sender) } }, location: here,
      document: doc, CustomEvent,
      setTimeout: fn => fn(),
      collectCharging: async kind => kind === 'guns' && gunRows ? gunRows : [{ kind }], setInterval() {}, clearInterval() {},
    })
    await tick()
    return button
  }
  return { result, start, click, get badge() { return badge }, portal, controller, status, send, close: () => onClose(2), get url() { return url },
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

test('详情只采集龙安电站设备器具名称', async () => {
  const station = '河南龙淼钧泽环卫充电站'
  const id = '32010601351287'
  const form = { innerText: '电桩编号\n' + id + '\n电站名称 ' + station }
  const field = { querySelector: () => ({ offsetHeight: 18, value: '充电桩1号' }) }
  const label = { innerText: '设备器具名称', offsetHeight: 18, closest: selector => selector === '.el-form-item' ? field : form }
  const document = { querySelectorAll: selector => selector.startsWith('label') ? [label] : [] }
  const context = vm.createContext({ document })
  vm.runInContext(read('names.js'), context)
  assert.equal(context.readPileNames(document).get(id), '充电桩1号')
  form.innerText = '电桩编号 ' + id + ' 其他电站'
  assert.equal(context.readPileNames(document).size, 0)

})

test('终端列表按表头读取，新增名称列不影响其他字段', async () => {
  const headers = ['电站ID', '归属电站', '终端编码', '终端名称', '电桩编码', '设备器具名称', '终端型号', '终端功率(KW)', '工作状态']
  const values = ['521520','河南龙淼钧泽环卫充电站','3201060135128701','32010601351287-A','32010601351287','充电桩1号','GWXNY-120-2','120','空闲']
  const cells = a => a.map(innerText => ({innerText}))
  const table = { offsetHeight: 20, querySelectorAll: s => s.startsWith('thead') ? cells(headers) : [{offsetHeight: 20, cells: cells(values)}] }
  const document = {
    body: { innerText: '共1条' },
    querySelectorAll: s => s === 'tr' ? [headers,values].map(a => ({innerText:a.join('\t')})) : s === '.el-table, table' ? [table] : [],
  }
  const context = vm.createContext({ document })
  vm.runInContext(read('names.js') + '\n' + read('collect.js'), context)
  const [gun] = await context.collectCharging('guns')
  assert.equal(gun.pile_name, '充电桩1号')
  assert.equal(gun.pile, '32010601351287')
  assert.equal(gun.kw, 120)
  assert.equal(gun.state, 1)
})

test('无电站列时只接受本次龙安终端列表中缺名称的电桩', () => {
  const id = '32010601351287'
  const cells = items => items.map(innerText => ({ innerText }))
  const table = { offsetHeight: 20, querySelectorAll: selector => selector.startsWith('thead')
    ? cells(['电桩编号', '设备器具名称'])
    : [id, '32010601351286'].map(code => ({ offsetHeight: 18, cells: cells([code, '充电桩1号']) })) }
  const document = { querySelectorAll: selector => selector === '.el-table, table' ? [table] : [] }
  const context = vm.createContext({ document })
  vm.runInContext(read('names.js'), context)
  assert.equal(context.readPileNames(document).size, 0)
  assert.deepEqual(Object.fromEntries(context.readPileNames(document, [id])), { [id]: '充电桩1号' })
})

async function beginNames(ids, cache) {
  const ctx = setup(true, ids.flatMap(pile => ['01', '02'].map(suffix => ({ pile, gun: pile + suffix }))), cache)
  await tick()
  await ctx.portal('订单管理 电站电桩')
  const guns = await ctx.portal('终端列表 共12条')
  await guns.onclick({ isTrusted: true })
  assert.match(ctx.url, /PileRegulatoryInfoList/)
  assert.equal(ctx.timeout.ms, 600000)
  return ctx
}
async function finishOrders(ctx) {
  assert.match(ctx.url, /OperatorHistoricalOrderList/)
  const orders = await ctx.portal('历史订单列表 共1条')
  await orders.onclick({ isTrusted: true })
  return ctx.result
}
function listFixture(ids, opened, missing) {
  let current
  const rows = ids.map(id => ({
    innerText: id, offsetHeight: 20, cells: [{ innerText: id }],
    querySelectorAll: () => ['删除', '保存', '编辑'].map(innerText => ({
      innerText, offsetHeight: 20, closest: () => null,
      click() { opened.push([id, innerText]); current = id },
    })),
  }))
  return selector => {
    if (selector === 'tbody tr') return rows
    if (!selector.startsWith('label') || !current) return []
    const form = { innerText: '电桩编号 ' + current + ' 电站名称 河南龙淼钧泽环卫充电站' }
    const field = { querySelector: () => ({ offsetHeight: 18, value: current === missing ? '' : '桩' + current.slice(-3) }) }
    return [{ innerText: '设备器具名称', offsetHeight: 18, closest: s => s === '.el-form-item' ? field : form }]
  }
}
test('六台双枪自动逐台查看，无需手动点击，空名称不中断，不点击其他设备和保存', async () => {
  const ids = ['32010601328526','32010601332313','32010601332314','32010601351285','32010601351286','32010601351287']
  const ctx = await beginNames(ids)
  const opened = []
  for (const id of ids) {
    await ctx.portal('电桩信息', listFixture(['99999999999999', ...ids], opened, ids[1]))
    assert.deepEqual(opened.at(-1), [id, '编辑'])
  }
  const result = await finishOrders(ctx)
  assert.equal(opened.length, 6)
  assert.equal(result.guns.length, 12)
  for (const g of result.guns) assert.equal(g.pile_name, g.pile === ids[1] ? undefined : '桩' + g.pile.slice(-3))
})
test('电桩列表无权限或超时仍可同步枪和订单', async () => {
  const ctx = await beginNames(['32010601351286'])
  await ctx.portal('无权限')
  const result = await finishOrders(ctx)
  assert.equal(result.guns.length, 2)
  assert.match(result.guns[0].name_issue, /列表未加载/)
  assert.equal(result.orders.length, 1)
})

test('自动翻到第二页，从名称列读取后直接进入订单', async () => {
  const id = '32010601351287'
  const ctx = await beginNames([id])
  let page = 1
  await ctx.portal('电桩信息', selector => {
    const code = page === 1 ? '99999999999999' : id
    const row = { offsetHeight: 20, innerText: code, cells: [{ innerText: code }, { innerText: '一号桩' }] }
    if (selector === 'tbody tr') return [row]
    if (selector === '.el-table, table') return [{ offsetHeight: 20, querySelectorAll: s => s.startsWith('thead')
      ? [{ innerText: '电桩编码' }, { innerText: '设备器具名称' }] : [row] }]
    if (selector.startsWith('.el-pagination')) return [{ offsetHeight: 20, getAttribute: () => null, click() { page++ } }]
    return []
  })
  assert.equal(page, 2)
  const result = await finishOrders(ctx)
  assert.ok(result.guns.every(g => g.pile_name === '一号桩'))
})

test('详情整页跳转后恢复选中编码，仅接收本次目标电桩', async () => {
  const id = '32010601351287'
  const ctx = await beginNames([id])
  const sender = { tab: { id: 2 }, documentId: 'list', frameId: 0, url: ctx.url }
  const open = pile => ctx.send({ phase: 'names', action: 'open-pile', pile }, sender)
  assert.equal(await open('99999999999999'), null)
  assert.ok((await open(id)).ok)
  const fixture = listFixture([id], [])
  fixture('tbody tr')[0].querySelectorAll()[2].click()
  await ctx.portal('电桩编号', fixture)
  const result = await finishOrders(ctx)
  assert.ok(result.guns.every(g => g.pile_name === '桩287'))
})

for (const state of ['慢加载', '无数据', '名称为空', '编号不符']) {
  test('监管信息编辑页 instrumentName · ' + state, async () => {
    const id = '32010601351287'
    const ctx = await beginNames([id], state === '名称为空' ? { ['longan:521520:pile:' + id]: '旧名称' } : {})
    const sender = { tab: { id: 2 }, documentId: 'list', frameId: 0, url: ctx.url }
    await ctx.send({ phase: 'names', action: 'open-pile', pile: id }, sender)
    let polls = 0
    const item = (label, text) => ({ querySelector: sel => ({ innerText: sel === 'label' ? label : text }) })
    await ctx.portal('电桩监管信息登记编辑', () => [], selector => {
      if (selector !== 'label[for="instrumentName"]') return null
      const ready = ++polls > 40 && state !== '无数据'
      const form = { querySelectorAll: () => [
        item('电桩编号', ready ? state === '编号不符' ? '32010601351286' : id : ''),
        item('电站名称', ready ? '河南龙淼钧泽环卫充电站' : ''),
      ] }
      const field = { closest: () => form, querySelector: () => ({ value: ready && state !== '名称为空' ? '充电桩1号' : '' }) }
      return { closest: () => field }
    })
    const { guns } = await finishOrders(ctx)
    assert.ok(polls > 40)
    for (const gun of guns) {
      if (state === '慢加载') {
        assert.equal(gun.pile_name, '充电桩1号')
        assert.equal(gun.name_issue, undefined)
      } else {
        assert.equal(gun.pile_name, undefined)
        assert.match(gun.name_issue, { 无数据: /未加载编号/, 名称为空: /名称为空/, 编号不符: /不匹配/ }[state])
      }
    }
  })
}

test('网络失败时只按本电站编码读取旧插件已记住的名称，标记来源', async () => {
  const id = '32010601351287'
  const ctx = await beginNames([id, '32010601351286'], { ['longan:521520:pile:' + id]: '充电桩1号' })
  await ctx.portal('暂无数据')
  await ctx.portal('详情加载失败')
  const { guns } = await finishOrders(ctx)
  for (const gun of guns) {
    assert.equal(gun.pile_name, gun.pile === id ? '充电桩1号' : undefined)
    assert.equal(gun.name_cached, gun.pile === id ? true : undefined)
  }
})

test('监管列表提供内部 ID 后逐台打开详情，按 body.instrumentName 匹配 A/B 枪', async () => {
  const pileCode = '32010601351287'
  const pile = { pileCode, pileId: 4303286, stationId: 521520, pileName: pileCode }
  const other = { pileCode: '32010601351286', pileId: 999, stationId: 521520 }
  const ctx = await beginNames([pileCode, other.pileCode])
  await ctx.portal('电桩信息', undefined, undefined, { body: { records: [pile, other] } })
  assert.match(ctx.url, /PileRegulatoryInfoEdit/)
  const readId = () => JSON.parse(decodeURIComponent(new URL(ctx.url).searchParams.get('param'))).id
  assert.equal(readId(), 4303286)
  await ctx.portal('详情', undefined, undefined, {
    header: { resultCode: '0' }, body: { ...pile, instrumentName: '充电桩1号' },
  })
  assert.equal(readId(), other.pileId)
  await ctx.portal('详情', undefined, undefined, { body: { ...other, instrumentName: '测试桩' } })
  const { guns } = await finishOrders(ctx)
  assert.deepEqual(Array.from(guns, g => g.pile_name), ['充电桩1号', '充电桩1号', '测试桩', '测试桩'])
})
test('不接受其他站点、错误结果或同一编号的错误详情 ID', async () => {
  const pileCode = '32010601351287'
  const pile = { pileCode, pileId: 4303286, stationId: 521520 }
  for (const response of [
    { body: { ...pile, stationId: 1, instrumentName: '其他站' } },
    { header: { resultCode: '1' }, body: { ...pile, instrumentName: '无效' } },
    { body: { ...pile, pileId: 1, instrumentName: '其他桩' } },
  ]) {
    const ctx = await beginNames([pileCode])
    await ctx.portal('列表', undefined, undefined, { body: [pile] })
    await ctx.portal('详情', undefined, undefined, response)
    const { guns } = await finishOrders(ctx)
    assert.ok(guns.every(g => !g.pile_name))
  }
})

test('列表不可用时仅访问已核实的详情链接，名称改动实时生效', async () => {
  const pileCode = '32010601351287'
  const ctx = await beginNames([pileCode, '32010601351285'])
  await ctx.portal('暂无数据')
  assert.match(ctx.url, /PileRegulatoryInfoEdit.*4303286/)
  await ctx.portal('详情', undefined, undefined, { body: { stationId: 521520, pileId: 4303286, pileCode, instrumentName: '新名称' } })
  const result = await finishOrders(ctx)
  assert.equal(result.guns[0].pile_name, '新名称')
  assert.equal(result.guns[0].name_issue, undefined)
  assert.equal(result.guns[2].pile_name, undefined)
  assert.match(result.guns[2].name_issue, /列表未加载/)
})

test('正式站已打开的页面可手动补接，重复点击不重复启动', async () => {
  const url = 'https://longan.mozi365.com/#/sanitation/charging/monitor'
  const ctx = setup('manual', undefined, {}, url)
  await ctx.click({ id: 1, url: 'https://example.org/' })
  assert.equal(ctx.badge, undefined)
  await ctx.click({ id: 1, url })
  await ctx.click({ id: 1, url })
  assert.equal(ctx.badge, 'OK')
  const result = ctx.start()
  assert.equal(ctx.timeout.ms, 15000)
  await tick()
  assert.equal(ctx.timeout.ms, 25000)
  assert.equal(ctx.url, 'https://www.ykccn.com/OMP/')
  ctx.controller.abort()
  await assert.rejects(result, /取消/)
})
