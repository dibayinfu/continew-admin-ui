import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as vue from 'vue'
import { parse, compileTemplate } from 'vue/compiler-sfc'

const read = name => readFileSync(new URL('../src/views/sanitation/' + name, import.meta.url), 'utf8')
function evaluate(source, dependencies) {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  })
  const exports = {}
  new Function('exports', 'require', 'fetch', outputText)(exports, name => dependencies[name], (...args) => fetchMock(...args))
  return exports
}

const api = evaluate(read('vehicle-stays.ts').replace('import.meta.env.VITE_COLLECTOR_API_BASE_URL', "''"), { vue })
const filename = 'vehicle-stays.vue'
const { descriptor, errors } = parse(read(filename))
assert.deepEqual(errors, [])
assert.deepEqual(compileTemplate({ filename, id: 'stays', source: descriptor.template.content,
  compilerOptions: { expressionPlugins: ['typescript'] } }).errors, [])
const page = evaluate(descriptor.scriptSetup.content + '\nexport { load, data, owner, error, changeOwner, organizations, busy }', {
  vue: { ...vue, onMounted() {}, onBeforeUnmount() {} },
  './vehicle-stays': api,
  '@arco-design/web-vue': { Message: { warning() {} } },
})
const report = (id = 506) => ({ organizationId: id, organizations: [{ id }], config: { rules: [] }, active: [], history: [] })
const response = (body, status = 200) => new Response(JSON.stringify(body), { status })
let calls = 0
let fetchMock = () => { calls++; return response(report()) }
assert.equal(await page.load(), true)
assert.equal(calls, 1)
const previous = page.data.value
fetchMock = () => { throw new DOMException('timeout', 'TimeoutError') }
assert.equal(await page.load(), false)
assert.equal(page.data.value, previous)
assert.match(page.error.value, /超时.*上次成功/)
fetchMock = () => response({}, 502)
await page.load()
assert.match(page.error.value, /502/)
assert.equal(page.data.value, previous)
assert.equal(await page.changeOwner(507), false)
assert.equal(page.owner.value, 506)
fetchMock = url => url.endsWith('/organizations') ? response([{ id: 506 }]) : response({ ...report(), organizations: undefined })
assert.equal(await page.load(), true)
assert.equal(page.error.value, '')
let release
fetchMock = () => new Promise(resolve => { release = resolve })
const pending = page.load()
fetchMock = () => response(report(507))
assert.equal(await page.changeOwner(507), true)
release(response(report()))
await pending
assert.equal(page.data.value.organizationId, 507)
assert.equal(page.busy.value, false)
for (const status of [401, 403, 200]) {
  fetchMock = () => response({ ...report(507), organizations: [] }, status)
  assert.equal(await page.load(), false)
  assert.equal(page.data.value, undefined)
  assert.equal(page.owner.value, 0)
  assert.equal(page.organizations.value.length, 0)
  fetchMock = () => response(report(507))
  assert.equal(await page.load(), true)
}
console.log('Vehicle stay refresh checks passed')
