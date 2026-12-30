import { resource } from './atlasCache'
import { km, wrap, rad } from './distanceCalculator'
import type { Coord, Place } from '../types'
export async function asset(name: string) {
  const res = await resource(name + '.gz')
  if (!res.ok || !res.body) throw Error('Unable to load the local atlas. Reload and try again.')
  const bytes = await res.arrayBuffer()
  return new Uint8Array(bytes)[0] === 31
    ? new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')))
    : new Response(bytes)
}
export async function cityIndex() {
  const map = new Map<number, Place[]>()
  const cell = (x: number, y: number) => Math.floor(wrap(x)) * 200 + Math.floor(y)
  for (const line of (await (await asset('cities')).text()).split('\n')) {
    const [city, y, x, country, state, pop] = line.split('\t')
    const i = cell(+x, +y)
    if (!map.has(i)) map.set(i, [])
    map.get(i)!.push({ lat: +y, lng: +x, city, country, state, pop: +pop })
  }
  return (p: Coord) => {
    let best: Place | undefined,
      score = Infinity
    const r = Math.min(12, Math.ceil(0.45 / Math.cos(p.lat * rad)))
    for (let i = -r; i <= r; i++)
      for (let j = -1; j <= 1; j++) {
        for (const q of map.get(cell(p.lng + i, p.lat + j)) || []) {
          const d = km(p, q),
            cost = (d + 2) / (1 + Math.min(5, Math.sqrt(q.pop / 100000)))
          if (d < 35 && cost < score) {
            score = cost
            best = q
          }
        }
      }
    return best
  }
}
