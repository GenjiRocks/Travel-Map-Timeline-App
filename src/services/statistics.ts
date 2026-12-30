import { key, last, type Trip, type Coord, type Zone } from '../types'
import { deviation, km, greatCircle } from './distanceCalculator'
export function stats(trips: Trip[], estimates = true) {
  let recorded = 0,
    estimated = 0,
    longest = 0
  const days = new Set<string>(),
    cities = new Map<string, { name: string; count: number }>(),
    states = new Set<string>(),
    countries = new Set<string>()
  const months: Record<string, number> = {},
    modes: Record<string, number> = {}
  let previous = ''
  for (const t of trips) {
    recorded += t.recorded
    estimated += t.estimated
    const total = t.recorded + (estimates ? t.estimated : 0)
    longest = Math.max(longest, total)
    for (const date of t.days) days.add(date)
    const m = t.points[0].day.slice(0, 7)
    months[m] = (months[m] || 0) + total
    modes[t.mode] = (modes[t.mode] || 0) + total
    for (const p of [t.from, t.to]) {
      if (!p) {
        previous = ''
        continue
      }
      const k = key(p)
      if (k !== previous) cities.set(k, { name: p.city, count: (cities.get(k)?.count || 0) + 1 })
      previous = k
      if (p.state) states.add(p.country + p.state)
      if (p.country) countries.add(p.country)
    }
  }
  const dates = [...days].sort()
  return {
    recorded,
    estimated,
    total: recorded + (estimates ? estimated : 0),
    longest,
    days: days.size,
    cities: cities.size,
    states: states.size,
    countries: countries.size,
    most: [...cities.values()].sort((a, b) => b.count - a.count)[0]?.name,
    months,
    modes,
    start: dates[0] || '',
    end: last(dates) || '',
  }
}
export function frequent(trips: Trip[]) {
  const centers = new Map<string, { p: Coord; days: Set<string> }>()
  for (const t of trips)
    for (const p of [t.points[0], last(t.points)]) {
      const k = p.lat.toFixed(2) + '/' + p.lng.toFixed(2)
      if (!centers.has(k)) centers.set(k, { p, days: new Set() })
      centers.get(k)!.days.add(p.day)
    }
  return [...centers.values()].filter((x) => x.days.size >= 3).map((x) => x.p)
}
export function intersects(t: Trip, zones: Zone[]) {
  return zones.some((z) =>
    t.points.some((b, i) => {
      if (km(b, z) < z.radius) return true
      if (i === 0) return false
      const a = t.points[i - 1],
        n = t.mode === 'Flight' || t.gap ? Math.ceil(km(a, b) / 25) : 1
      let prev: Coord = a
      for (let j = 1; j <= n; j++) {
        const p = j === n ? b : greatCircle(a, b, j / n)
        if (deviation(z, prev, p) < z.radius) return true
        prev = p
      }
      return false
    }),
  )
}
