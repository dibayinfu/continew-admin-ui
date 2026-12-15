import type { Gun, Order } from './api'

export const defaultDepartment = '河南龙淼钧泽环卫有限公司'

export function gunLabel(g: Gun) {
  const letter = g.gun_name?.trim().match(/(?:^|[-_ ])([AB])枪?$/i)?.[1]?.toUpperCase()
  if (letter) return `${letter}枪`
  if (g.gun === `${g.pile}01`) return 'A枪'
  if (g.gun === `${g.pile}02`) return 'B枪'
  return g.gun_name || g.gun || '—'
}

export function pileName(group: Gun[]) {
  const code = group[0].pile
  const name = group.find(g => g.pile_name?.trim() && g.pile_name.trim() !== code)?.pile_name
  if (name) return name.trim()
  const names = new Set(group.map(g => g.gun_name?.trim()))
  for (const text of names) {
    const prefix = text?.match(/^(.+)-A$/)?.[1]
    if (prefix && prefix !== code && names.size === 2 && names.has(`${prefix}-B`)) return prefix
  }
  return ''
}

export function soc(order: Order) {
  const percent = (n: number | null) => n == null ? '—' : `${n}%`
  return order.start_soc == null && order.end_soc == null ? '—' : `${percent(order.start_soc)} → ${percent(order.end_soc)}`
}

export function billingPeriods(value?: string) {
  try {
    const periods = JSON.parse(value || '[]')
    if (!Array.isArray(periods)) return []
    return periods.filter(row => row && typeof row === 'object').map(row => ({
      start: row.DetailStartTime, end: row.DetailEndTime, energy: row.DetailPower,
      electricity: row.DetailElecMoney, service: row.DetailSeviceMoney ?? row.DetailServiceMoney,
    }))
  } catch {
    return []
  }
}

interface Fleet {
  id: number
  name: string
  children?: Fleet[]
  modelVehicleList?: { vehicleList?: { organizationId: number, plateNumber: string, vinCode?: string }[] }[]
}

// Match only this project's directory. Never use an alias or fuzzy plate to assign a VIN.
export function vehicleVins(fleets: Fleet[], orders: Order[]) {
  const wanted = new Set(orders.filter(o => !o.vin && o.department === defaultDepartment).map(o => o.plate.trim().toUpperCase()).filter(Boolean))
  const vins = new Map<string, string>()
  function visit(fleet: Fleet) {
    if (Number(fleet.id) === 506 && fleet.name?.replace(/\s*\(\d+\)$/, '') === defaultDepartment) {
      for (const group of fleet.modelVehicleList || []) {
        for (const vehicle of group.vehicleList || []) {
          const plate = vehicle.plateNumber?.trim().toUpperCase()
          const vin = vehicle.vinCode?.trim().toUpperCase()
          if (Number(vehicle.organizationId) !== 506 || !wanted.has(plate) || !vin || !/^[A-Z0-9]{17}$/.test(vin)) continue
          vins.set(plate, vins.has(plate) && vins.get(plate) !== vin ? '' : vin)
        }
      }
    }
    fleet.children?.forEach(visit)
  }
  fleets.forEach(visit)
  return vins
}

export async function loadVehicleVins(orders: Order[], signal: AbortSignal) {
  const base = (import.meta.env.VITE_COLLECTOR_API_BASE_URL || '').replace(/\/$/, '')
  const response = await fetch(`${base}/api/collector/vehicles/types`, { signal, cache: 'no-store' })
  if (!response.ok) throw new Error('车辆档案暂不可用')
  const result = await response.json()
  return vehicleVins(result.data, orders)
}
