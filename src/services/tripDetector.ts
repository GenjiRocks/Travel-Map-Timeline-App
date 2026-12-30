import { distance, km, simplify } from './distanceCalculator'
import { last, type Point, type Mode, type Trip } from '../types'
export type Activity = {
  s: number
  e: number
  from?: Point
  to?: Point
  path: Point[]
  mode: Mode
  km: number
}
const speed = (a: Point, b: Point) => (km(a, b) * 3600000) / Math.max(1, b.time - a.time)
export function detectTrips(activities: Activity[], samples: Point[]) {
  const trips: Trip[] = []
  function commit(input: Point[], mode: Mode = 'Other', record = 0, gap = false) {
    const p: Point[] = []
    for (const b of input) {
      const a = last(p)
      if (!a || (km(a, b) > 0.009 && b.time > a.time && (speed(a, b) < 1450 || km(a, b) < 0.1))) p.push(b)
    }
    if (p.length < 2) return
    const length = distance(p)
    if (length < 0.025) return
    const hours = (last(p).time - p[0].time) / 3600000
    const recorded =
      record > 0 && record >= length * 0.65 && record <= Math.max(length * 6, 1) && record < 1450 * hours
        ? record
        : 0
    if (mode === 'Other' && length > 220 && (length / hours > 280 || (length > 1500 && gap))) mode = 'Flight'
    trips.push({
      id: trips.length,
      points: simplify(p),
      days: [...new Set(p.map((q) => q.day))],
      mode,
      recorded,
      estimated: recorded ? 0 : length,
      gap,
      commute: false,
    })
  }
  samples.sort((a, b) => a.time - b.time)
  activities.sort((a, b) => a.s - b.s || Number(b.km > 0) - Number(a.km > 0) || b.e - a.e)
  let i = 0,
    end = -Infinity,
    raw: Point[] = []
  function flush() {
    let group: Point[] = []
    for (let j = 0; j < raw.length; j++) {
      const b = raw[j],
        a = last(group)
      if (!a) {
        group = [b]
        continue
      }
      const d = km(a, b),
        dt = (b.time - a.time) / 60000
      if (dt <= 0 || (speed(a, b) > 1450 && d > 0.1)) {
        if (j + 1 < raw.length && speed(a, raw[j + 1]) < 1450) continue
        commit(group)
        group = [b]
        continue
      }
      if (d < 0.025) {
        if (dt > 12) {
          commit(group)
          group = [b]
        }
        continue
      }
      if (dt > 45 || d > 50) {
        commit(group)
        commit([a, b], 'Other', 0, true)
        group = [b]
      } else group.push(b)
    }
    commit(group)
    raw = []
  }
  for (const a of activities) {
    if (a.s < end) continue
    while (i < samples.length && samples[i].time < a.s) raw.push(samples[i++])
    const path = a.path.filter((p) => p.time >= a.s && p.time <= a.e)
    while (i < samples.length && samples[i].time <= a.e) path.push(samples[i++])
    if (a.from) path.unshift(a.from)
    if (a.to) {
      for (let k = path.length - 1; k >= 0; k--) if (path[k].time === a.e) path.splice(k, 1)
      path.push(a.to)
    }
    path.sort((a, b) => a.time - b.time)
    if (!path.length) continue
    raw.push(path[0])
    flush()
    commit(path, a.mode, a.km)
    raw = [last(path)]
    end = a.e
  }
  while (i < samples.length) raw.push(samples[i++])
  flush()
  const count = new Map<string, Set<string>>()
  const cell = (p: Point) => [p.lat.toFixed(2), p.lng.toFixed(2)].join()
  const pair = (t: Trip) => [cell(t.points[0]), cell(last(t.points))].sort().join('/')
  for (const t of trips) {
    const k = pair(t)
    if (!count.has(k)) count.set(k, new Set())
    count.get(k)!.add(t.points[0].day)
  }
  for (const t of trips) t.commute = count.get(pair(t))!.size >= 3 && t.estimated + t.recorded < 150
  return trips
}
