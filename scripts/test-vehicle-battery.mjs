import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const ctx = vm.createContext({ Date, Intl, URLSearchParams })
for (const file of ['utils/beijing-time', 'views/sanitation/box-history-metrics', 'views/sanitation/vehicle-battery']) {
  const source = readFileSync(new URL(`../src/${file}.ts`, import.meta.url), 'utf8')
  const plain = source.replace(/^import .*$/gm, '').replace(/^export /gm, '')
  vm.runInContext(ts.transpileModule(plain, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, ctx)
}
const vin = 'ABC12345678901234'
const requests = []
const abort = new AbortController()
ctx.collectorDaasFetch = async path => {
  const url = new URL(path, 'https://test.local')
  const q = url.searchParams
  if (url.pathname.endsWith('/battery')) {
    assert.equal(q.get('plate'), '测试车')
    assert.equal(q.get('vehicleId'), '23')
    return { json: async () => ({ percent: 0, recordTime: '2026-12-25 13:00:00' }) }
  }
  assert.equal(url.pathname, '/api/collector/vehicles/battery/history')
  assert.equal(q.get('vin'), vin)
  requests.push(q)
  const time = q.get('from')
  const points = q.get('page') === '1' ? [{ time, percent: 66 }] : [
    { time, percent: null }, { time: q.get('to'), percent: 255 },
  ]
  return { json: async () => ({ points, totalPages: 2 }) }
}
assert.equal((await ctx.loadVehicleBattery(23, '测试车', abort.signal)).percent, 0)
const history = await ctx.loadVehicleBatteryHistory(23, vin, 2, undefined, abort.signal, () => {})
assert.deepEqual(requests.map(q => q.get('page')), ['1','2','1','2'])
assert.equal(ctx.parseBeijingDateTime(requests[2].get('from')) - ctx.parseBeijingDateTime(requests[1].get('to')), 1000)
assert.deepEqual(Array.from(history.samples, point => point.battery), [66, null, 66, null])
await assert.rejects(ctx.loadVehicleBatteryHistory(23, vin, 7, undefined, abort.signal, () => abort.abort()), { name: 'AbortError' })
assert.equal(requests.length, 5)
console.log('Vehicle battery, paging, missing values and cancellation passed')
