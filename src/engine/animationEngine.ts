import { greatCircle, km, rad, wrap } from '../services/distanceCalculator'
import { key, last, type Coord, type Story, type Point } from '../types'
import { colorFor } from '../config'
import { stats } from '../services/statistics'
import type { Camera } from '../services/mapService'
export const clamp = (x: number) => Math.max(0, Math.min(1, x))
export const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
const mix = (x: number, y: number, t: number) => x + (y - x) * t
function blend(a: Camera, b: Camera, t: number) {
  return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), span: mix(a.span, b.span, t) }
}
function bounds(p: Coord[]) {
  let l = Infinity,
    r = -Infinity,
    b = Infinity,
    t = -Infinity
  for (const q of p) {
    l = Math.min(l, q.lng)
    r = Math.max(r, q.lng)
    b = Math.min(b, q.lat)
    t = Math.max(t, q.lat)
  }
  return { x: (r + l) / 2, y: (t + b) / 2, width: r - l, height: t - b }
}
export function animation({ trips, s, colors, labels, streets }: Story, aspect: number) {
  const totals = stats(trips, s.estimates)
  let lon = trips[0].points[0].lng,
    weight = 0,
    total = 0
  const places = new Map<string, { x: number; y: number; name: string; pop: number }>()
  const paths = trips.map((trip, i) => {
    const raw = trip.points,
      p: Point[] = []
    for (let j = 0; j < raw.length; j++) {
      const a = raw[j - 1],
        b = raw[j]
      const n =
        j && (trip.mode === 'Flight' || (trip.gap && !trip.road)) ? Math.max(1, Math.ceil(km(a, b) / 25)) : 1
      for (let k = 1; k <= n; k++) {
        const q = k === n ? b : greatCircle(a, b, k / n)
        lon += wrap(q.lng - lon)
        p.push({ ...b, lat: q.lat, lng: lon })
      }
    }
    for (const [city, q] of [
      [trip.from, p[0]],
      [trip.to, last(p)],
    ] as const) {
      if (!city) continue
      const id = key(city),
        label = labels[id]
      if (!label?.hidden)
        places.set(id, { x: q.lng, y: q.lat, name: label?.name ?? city.city, pop: city.pop })
    }
    const lengths = [0]
    for (let j = 1; j < p.length; j++) lengths.push(last(lengths) + km(p[j - 1], p[j]))
    const cost = Math.pow(Math.max(1, trip.estimated + trip.recorded), 0.42) * (trip.commute ? 0.55 : 1)
    const distance = trip.recorded + (s.estimates ? trip.estimated : 0)
    const a = {
      p,
      trip,
      box: bounds(p),
      lengths,
      weight,
      cost,
      total,
      distance,
      color: colors[trip.id] || colorFor(i),
    }
    weight += cost
    total += distance
    return a
  })
  const globe = bounds(
    paths.flatMap((a) => [
      a.p[0],
      { lng: a.box.x - a.box.width / 2, lat: a.box.y - a.box.height / 2 },
      { lng: a.box.x + a.box.width / 2, lat: a.box.y + a.box.height / 2 },
    ]),
  )
  const cos = Math.max(0.22, Math.cos(globe.y * rad))
  for (const [id, l] of Object.entries(labels))
    if (id.startsWith('custom') && !l.hidden)
      places.set(id, { x: globe.x + wrap(l.lng - globe.x), y: l.lat, name: l.name, pop: Infinity })
  function camera(b: typeof globe): Camera {
    return {
      x: b.x,
      y: b.y,
      span: Math.max(streets?.length ? 0.035 : 0.16, b.width / 0.72, (b.height * aspect) / cos / 0.57),
    }
  }
  const overview = camera(globe)
  // Reserve the lower quarter for the summary and keep routes above its title.
  overview.span = Math.max(overview.span, (globe.height * aspect) / cos / 0.5)
  overview.y -= (0.04 * overview.span * cos) / aspect
  const begin = s.intro ? 2 / 30 : 0,
    finish = s.summary ? 26 / 30 : 1
  function coord(i: number, f: number) {
    const { p, lengths } = paths[i],
      at = last(lengths) * clamp(f)
    let l = 1,
      r = p.length - 1
    while (l < r) {
      const m = (l + r) >> 1
      if (lengths[m] < at) l = m + 1
      else r = m
    }
    const a = p[l - 1],
      b = p[l],
      t = (at - lengths[l - 1]) / (lengths[l] - lengths[l - 1] || 1)
    return {
      x: mix(a.lng, b.lng, t),
      y: mix(a.lat, b.lat, t),
      idx: l,
      angle: Math.atan2((a.lat - b.lat) / cos, b.lng - a.lng),
    }
  }
  function follow(i: number, f: number) {
    const a = paths[i],
      cam = camera(a.box)
    const z = clamp(s.zoom * 0.42)
    let x = 0,
      y = 0
    for (let k = -4; k <= 4; k++) {
      const q = coord(i, f + k * 0.024)
      x += q.x / 9
      y += q.y / 9
    }
    return {
      x: mix(cam.x, x, z),
      y: mix(cam.y, y, z),
      span: Math.min(overview.span, cam.span * (1.12 - z * 0.62)),
    }
  }
  function frame(t: number) {
    const pos = clamp((t - begin) / (finish - begin)) * weight
    let i = 0,
      r = paths.length - 1
    while (i < r) {
      const m = Math.ceil((i + r) / 2)
      if (paths[m].weight <= pos) i = m
      else r = m - 1
    }
    const active = paths[i],
      u = clamp((pos - active.weight) / active.cost)
    const move = i === 0 ? 0 : 0.14
    const v = clamp((u - move) / (1 - move))
    const f = mix(v, ease(v), clamp(s.speed - 0.5))
    let cam = follow(i, f)
    const intro = begin ? 1 - ease(t / begin) : 0,
      summary = finish < 1 ? ease((t - finish) / 0.073) : 0
    if (i > 0 && u < move) {
      const prev = follow(i - 1, 1),
        k = ease(u / move)
      cam = blend(prev, cam, k)
      cam.span +=
        Math.sin(Math.PI * k) *
        0.75 *
        Math.max(Math.abs(prev.x - cam.x), (Math.abs(prev.y - cam.y) * aspect) / cos)
    }
    cam = blend(cam, overview, Math.max(intro, summary))
    return {
      cam,
      active,
      i,
      f,
      marker: coord(i, f),
      intro,
      summary,
      count: active.total + active.distance * f,
      transition: move ? ease(u / move) : 1,
    }
  }
  return { frame, cos, paths, totals, places: [...places.values()].sort((a, b) => b.pop - a.pop) }
}
