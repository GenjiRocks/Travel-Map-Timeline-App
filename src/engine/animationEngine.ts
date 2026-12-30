import { greatCircle, km, rad, wrap } from '../services/distanceCalculator'
import { key, last, type Coord, type Story, type Point } from '../types'
import { colorFor } from '../config'
import { stats } from '../services/statistics'
import type { Camera } from '../services/mapService'
export const clamp = (x: number) => Math.max(0, Math.min(1, x))
export const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
const smoother = (x: number) => {
  const c = clamp(x)
  return c * c * c * (c * (c * 6 - 15) + 10)
}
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
      span: Math.max(streets?.length ? 0.065 : 0.16, b.width / 0.72, (b.height * aspect) / cos / 0.57),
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
  // When a timeline has dozens/hundreds of trips, calm the zoom & blend short hops
  // toward a steadier framing so the camera never whips or pumps between trips.
  const density = clamp((paths.length - 8) / 60)
  const tripCams = paths.map((a) => camera(a.box))
  function follow(i: number, f: number) {
    const cam = tripCams[i]
    const z = clamp(s.zoom * (0.32 - density * 0.16))
    let x = 0,
      y = 0,
      totalW = 0
    for (let k = -5; k <= 5; k++) {
      const w = Math.exp(-(k * k) / 10)
      const q = coord(i, f + k * 0.032)
      x += q.x * w
      y += q.y * w
      totalW += w
    }
    x /= totalW
    y /= totalW
    const targetSpan = Math.min(overview.span, cam.span * (1.32 - z * 0.45))
    return {
      x: mix(cam.x, x, z),
      y: mix(cam.y, y, z),
      span: mix(targetSpan, Math.max(targetSpan, overview.span * 0.35), density * 0.45),
    }
  }
  function step(t: number) {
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
    const move = i === 0 ? 0 : 0.24
    const v = clamp((u - move) / (1 - move))
    const f = mix(v, ease(v), clamp(s.speed - 0.5))
    return { active, i, u, move, f }
  }
  function rawCam(t: number): Camera {
    const { i, u, move, f } = step(t)
    let cam = follow(i, f)
    if (i > 0 && u < move) {
      const prev = follow(i - 1, 1),
        k = smoother(u / move)
      cam = blend(prev, cam, k)
      // Gentle zoom pull-back on long jumps, suppressed on dense city timelines.
      const jumpArc = 0.32 * (1 - density * 0.7)
      cam.span +=
        Math.sin(Math.PI * k) *
        jumpArc *
        Math.max(Math.abs(prev.x - cam.x), (Math.abs(prev.y - cam.y) * aspect) / cos)
    }
    return cam
  }
  // Precompute a zero-phase low-pass filtered camera track in (x, y, log(span)).
  // Averaging log(span) eliminates zoom pumping, and 3 Gaussian passes remove
  // high-frequency shake even on 200+ trip timelines with mixed walks and drives.
  const samples = 240
  const trackX = new Float64Array(samples + 1)
  const trackY = new Float64Array(samples + 1)
  const trackLogS = new Float64Array(samples + 1)
  for (let k = 0; k <= samples; k++) {
    const c = rawCam(k / samples)
    trackX[k] = c.x
    trackY[k] = c.y
    trackLogS[k] = Math.log(Math.max(1e-4, c.span))
  }
  const radius = Math.round(4 + density * 9)
  const smoothOnce = (src: Float64Array) => {
    const dst = new Float64Array(src.length)
    for (let k = 0; k < src.length; k++) {
      let sum = 0,
        tw = 0
      for (let d = -radius; d <= radius; d++) {
        const idx = Math.max(0, Math.min(samples, k + d))
        const w = Math.exp(-(d * d) / (radius * radius * 0.45 + 1))
        sum += src[idx] * w
        tw += w
      }
      dst[k] = sum / tw
    }
    return dst
  }
  let sx = trackX,
    sy = trackY,
    ss = trackLogS
  for (let pass = 0; pass < 3; pass++) {
    sx = smoothOnce(sx)
    sy = smoothOnce(sy)
    ss = smoothOnce(ss)
  }
  function sampleTrack(t: number): Camera {
    const pos = clamp(t) * samples
    const a = Math.min(samples - 1, Math.floor(pos))
    const f = pos - a
    return {
      x: mix(sx[a], sx[a + 1], f),
      y: mix(sy[a], sy[a + 1], f),
      span: Math.exp(mix(ss[a], ss[a + 1], f)),
    }
  }
  function frame(t: number) {
    const { active, i, u, move, f } = step(t)
    const intro = begin ? 1 - smoother(t / begin) : 0,
      summary = finish < 1 ? smoother((t - finish) / 0.085) : 0
    const cam = blend(sampleTrack(t), overview, Math.max(intro, summary))
    return {
      cam,
      active,
      i,
      f,
      marker: coord(i, f),
      intro,
      summary,
      count: active.total + active.distance * f,
      transition: move ? smoother(u / move) : 1,
    }
  }
  return { frame, cos, paths, totals, places: [...places.values()].sort((a, b) => b.pop - a.pop) }
}
