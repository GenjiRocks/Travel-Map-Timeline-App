import type { Coord, Point } from '../types'
export const rad = Math.PI / 180
export const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
export function km(a: Coord, b: Coord) {
  const x =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lng - b.lng) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, x)))
}
export function distance(p: Coord[]) {
  let n = 0
  for (let i = 1; i < p.length; i++) n += km(p[i - 1], p[i])
  return n
}
export function deviation(p: Coord, a: Coord, b: Coord) {
  const c = Math.cos(p.lat * rad),
    x = wrap(b.lng - a.lng) * c,
    y = b.lat - a.lat,
    u = wrap(p.lng - a.lng) * c,
    v = p.lat - a.lat
  const t = Math.min(1, Math.max(0, (u * x + v * y) / (x * x + y * y || 1)))
  return Math.hypot(u - x * t, v - y * t) * 111.195
}
// Iterative Douglas-Peucker, distances measured in kilometres.
export function simplify(p: Point[], tolerance = 0.012): Point[] {
  if (p.length < 3) return p
  if (p.length > 4096) {
    const result: Point[] = []
    for (let i = 0; i < p.length - 1; i += 4095) {
      const part = simplify(p.slice(i, i + 4096), tolerance)
      result.push(...(i ? part.slice(1) : part))
    }
    return result
  }
  const keep = new Uint8Array(p.length),
    stack = [0, p.length - 1]
  keep[0] = keep[p.length - 1] = 1
  while (stack.length) {
    const b = stack.pop()!,
      a = stack.pop()!
    let high = tolerance,
      index = 0
    for (let j = a + 1; j < b; j++) {
      const d = deviation(p[j], p[a], p[b])
      if (d > high) {
        index = j
        high = d
      }
    }
    if (index) {
      keep[index] = 1
      stack.push(a, index, index, b)
    }
  }
  return p.filter((_, i) => keep[i])
}
export function greatCircle(a: Coord, b: Coord, f: number): Coord {
  const d = km(a, b) / 6371
  if (Math.sin(d) < 1e-8) return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + wrap(b.lng - a.lng) * f }
  const A = Math.sin((1 - f) * d) / Math.sin(d),
    B = Math.sin(f * d) / Math.sin(d)
  const x = A * Math.cos(a.lat * rad),
    y = B * Math.cos(b.lat * rad)
  return {
    lat: Math.asin(Math.min(1, Math.max(-1, A * Math.sin(a.lat * rad) + B * Math.sin(b.lat * rad)))) / rad,
    lng:
      Math.atan2(
        x * Math.sin(a.lng * rad) + y * Math.sin(b.lng * rad),
        x * Math.cos(a.lng * rad) + y * Math.cos(b.lng * rad),
      ) / rad,
  }
}
