import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { transformWithEsbuild } from 'vite'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
async function load(name, imports = {}) {
  const source = readFileSync(new URL('../src/views/sanitation/charging/' + name, import.meta.url), 'utf8')
  const { code } = await transformWithEsbuild(source, name, { format: 'cjs', target: 'es2020' })
  const module = { exports: {} }
  new Function('module', 'exports', 'require', code)(module, module.exports, key => imports[key] || require(key))
  return module.exports
}
const fields = await load('orderFields.ts')
const { accept, snapshot, systemData } = await load('system.ts', { './orderFields': fields })
const { defaultDepartment, vehicleVins, pileName, gunLabel, billingPeriods } = fields
const pile = '32010601351287'
const range = { from: '2026-12-14', to: '2026-12-14' }
const guns = ['A', 'B'].map((letter, i) => ({
  pile, gun: pile + '0' + (i + 1), gun_name: pile + '-' + letter,
  station_name: '河南龙淼钧泽环卫充电站', pile_name: '充电桩1号',
}))
const order = {
  plate: '豫E12345', started: '2026-12-14 09:00', ended: '2026-12-14 09:15',
  energy: 1.25, amount: 2.5, start_soc: 0, end_soc: 10,
}
test('机构和电桩过滤覆盖两把枪，汇总覆盖分页，保留分时明细', () => {
  const orders = Array.from({ length: 22 }, (_, i) => ({
    ...order, seq: String(i), gun_name: guns[i % 2].gun_name,
    department: i === 21 ? '其他机构' : '', periods: [{ DetailPower: 1.25, DetailSeviceMoney: 0.23 }],
  }))
  accept({ ...range, observed: range.to, orders, guns })
  const params = { ...range, department: defaultDepartment, pile, plate: 'e123' }
  const result = systemData('orders', params)
  assert.equal(result.rows.length, 20)
  assert.deepEqual(result.summary, { orders: 21, vehicles: 1, seconds: 18900, amount: 52.5, energy: 26.25 })
  assert.equal(systemData('orders', { ...params, page: '2' }).rows.length, 1)
  assert.equal(systemData('orders', { ...params, department: '其他机构' }).summary.orders, 1)
  assert.equal(systemData('orders', { ...params, pile: 'wrong' }).summary.orders, 0)
  assert.equal(pileName(guns), '充电桩1号')
  assert.deepEqual(result.rows.slice(0, 2).map(gunLabel), ['A枪', 'B枪'])
  assert.equal(fields.soc(order), '0% → 10%')
  assert.equal(billingPeriods(result.rows[0].periods)[0].service, 0.23)
  assert.deepEqual(billingPeriods('bad'), [])
})
test('VIN 只按龙安机构和完整车牌唯一匹配', () => {
  const record = { plateNumber: order.plate, organizationId: 506, vinCode: 'ABCDEFG1234567890' }
  const find = vehicles => vehicleVins([{ id: 506, name: defaultDepartment + '(579)', modelVehicleList: [{ vehicleList: vehicles }] }],
    [{ ...order, department: defaultDepartment }]).get(order.plate)
  assert.equal(find([record]), record.vinCode)
  assert.equal(find([{ ...record, organizationId: 507 }]), undefined)
  assert.equal(find([{ ...record, plateNumber: '豫E123456' }]), undefined)
  assert.ok(!find([record, { ...record, vinCode: 'ABCDEFG1234567891' }]))
})
if (process.env.CHARGING_FIXTURE) test('本地快照与车辆档案联查', async () => {
  const raw = JSON.parse(readFileSync(process.env.CHARGING_FIXTURE))
  accept(raw)
  const response = await fetch('http://127.0.0.1:8080/api/collector/vehicles/types', {signal: AbortSignal.timeout(15000)})
  const vins = vehicleVins((await response.json()).data, snapshot.value.orders)
  const { summary } = systemData('orders', { from: raw.from, to: raw.to, department: defaultDepartment })
  console.log('orders', summary.orders, 'vehicles', summary.vehicles, 'matched VINs', vins.size)
  assert.equal(summary.orders, raw.orders.length)
  assert.ok(vins.size > 0)
})

test('统计按开始时间分组，合并同桩双枪，跨机构明细与汇总一致', () => {
  accept({ ...range, observed: range.to, guns, orders: [
    { ...order, seq: '1', gun_name: guns[0].gun_name },
    { ...order, seq: '2', gun_name: guns[1].gun_name, department: '其他机构', plate: '豫E67890',
      started: '2026-12-14 23:55', ended: '2026-12-15 00:10' },
  ] })
  const stats = systemData('stats', range)
  assert.equal(stats.vehicles.length, 2)
  assert.equal(stats.daily.length, 1)
  assert.equal(stats.hours.find(h => h.bucket === '23').orders, 1)
  assert.equal(stats.piles.length, 1)
  assert.equal(stats.piles[0].pile_name, '充电桩1号')
  assert.equal(stats.piles[0].energy, 2.5)
  assert.deepEqual(stats.summary, systemData('orders', { ...range, pile }).summary)
})
