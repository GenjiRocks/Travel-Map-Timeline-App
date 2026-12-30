import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { rad, wrap } from './distanceCalculator'
import type { Trip } from '../types'
import type { Ctx } from './mapService'

// Only coarse, fixed-size tile indices leave the device after the user opts in.
const zoom = 12,
  count = 2 ** zoom,
  degrees = 360 / count
export type TileIndex = { x: number; y: number }
export type StreetTile = TileIndex & { bytes: ArrayBuffer }
export function planStreets(trips: Trip[], low: boolean) {
  const ranked = new Map<number, number>()
  for (const trip of trips) {
    if (trip.mode === 'Flight') continue
    const visited = new Set<number>()
    for (const { lat, lng } of trip.points) {
      if (Math.abs(lat) > 85) continue
      const x = Math.floor((wrap(lng) + 180) / degrees) % count
      const y = Math.floor(((1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) * count) / 2)
      visited.add(y * count + x)
    }
    for (const id of visited) ranked.set(id, (ranked.get(id) || 0) + 1)
  }
  const tiles = new Map<number, TileIndex>()
  const max = low ? 16 : 40
  for (const [id] of [...ranked].sort((a, b) => b[1] - a[1])) {
    const x = id % count,
      y = Math.floor(id / count)
    for (const dy of [0, -1, 1])
      for (const dx of [0, -1, 1]) {
        const col = (x + dx + count) % count,
          row = y + dy
        if (row < 0 || row >= count) continue
        tiles.set(row * count + col, { x: col, y: row })
        if (tiles.size >= max) return [...tiles.values()]
      }
  }
  return [...tiles.values()]
}
export async function downloadStreets(plan: TileIndex[], signal: AbortSignal, progress: (n: number) => void) {
  const opts: RequestInit = {
    credentials: 'omit',
    referrerPolicy: 'origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
  }
  const meta = await fetch('https://tiles.openfreemap.org/planet', opts)
  if (!meta.ok) throw Error('Cannot reach the street map provider.')
  const template = (await meta.json()).tiles[0] as string
  if (!template.startsWith('https://tiles.openfreemap.org/planet/'))
    throw Error('Unexpected street map source.')
  const result: StreetTile[] = []
  let next = 0,
    size = 0
  async function load() {
    while (next < plan.length) {
      const { x, y } = plan[next++]
      const url = template.replace('{z}', String(zoom)).replace('{x}', String(x)).replace('{y}', String(y))
      const response = await fetch(url, opts)
      if (!response.ok) throw Error('Street data unavailable.')
      const bytes = await response.arrayBuffer()
      size += bytes.byteLength
      if (size > 24000000) throw Error('Street data too large. Select fewer trips.')
      if (bytes.byteLength) {
        const tile = new VectorTile(new PbfReader(bytes))
        if (!Object.keys(tile.layers).length) continue
        result.push({ x, y, bytes })
      }
      progress(result.length)
    }
  }
  await Promise.all([load(), load(), load()])
  if (!result.length) throw Error('No street data in this area.')
  return result
}
const latitude = (row: number) => Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / count))) / rad
const decoded = new WeakMap<StreetTile, Path2D[]>()
function paths(tile: StreetTile) {
  const saved = decoded.get(tile)
  if (saved) return saved
  const groups = Array.from({ length: 6 }, () => new Path2D())
  const layers = new VectorTile(new PbfReader(tile.bytes)).layers
  for (const name of ['landcover', 'landuse', 'water', 'waterway', 'transportation']) {
    const layer = layers[name]
    if (!layer) continue
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i),
        kind = String(f.properties.class)
      let group: number
      if (name === 'transportation') {
        if (f.type !== 2 || ['ferry', 'path', 'aerialway', 'transit'].includes(kind)) continue
        group = /motorway|trunk|primary/.test(kind) ? 5 : /secondary|tertiary/.test(kind) ? 4 : 3
      } else if (name === 'water' || name === 'waterway') group = f.type === 3 ? 1 : 2
      else {
        if (
          f.type !== 3 ||
          !['wood', 'forest', 'park', 'grass', 'farmland', 'scrub', 'grassland', 'meadow'].includes(kind)
        )
          continue
        group = 0
      }
      const path = groups[group]
      for (const line of f.loadGeometry()) {
        for (let j = 0; j < line.length; j++) {
          const x = (tile.x + line[j].x / f.extent) * degrees - 180,
            y = -latitude(tile.y + line[j].y / f.extent)
          if (j === 0) path.moveTo(x, y)
          else path.lineTo(x, y)
        }
        if (f.type === 3) path.closePath()
      }
    }
  }
  decoded.set(tile, groups)
  return groups
}
export function drawStreets(
  ctx: Ctx,
  tiles: StreetTile[],
  x: number,
  y: number,
  rx: number,
  ry: number,
  unit: number,
  theme: number,
  land: string,
  sea: string,
) {
  const light = theme === 3 || theme === 5
  const colors = [
    light ? '#c1d6b8' : theme === 4 ? '#263358' : '#174941',
    sea,
    light ? '#7dafca' : '#2380a1',
    light ? '#c2bfb2' : '#476474',
    light ? '#fffefa' : theme === 4 ? '#7662bd' : '#688898',
    light ? '#edb977' : theme === 4 ? '#dc72e5' : '#b4996a',
  ]
  for (const tile of tiles) {
    const left = tile.x * degrees - 180,
      top = latitude(tile.y),
      bottom = latitude(tile.y + 1)
    if (left > x + rx || left + degrees < x - rx || top < y - ry || bottom > y + ry) continue
    ctx.save()
    ctx.beginPath()
    ctx.rect(left - unit * 0.4, -top - unit * 0.4, degrees + unit * 0.8, top - bottom + unit * 0.8)
    ctx.clip()
    ctx.fillStyle = land
    ctx.fillRect(left - unit, -top - unit, degrees + 2 * unit, top - bottom + 2 * unit)
    const p = paths(tile)
    for (let k = 0; k < p.length; k++) {
      if (k < 2) {
        ctx.fillStyle = colors[k]
        ctx.fill(p[k])
      } else {
        ctx.strokeStyle = colors[k]
        ctx.lineWidth = unit * [0, 0, 1, 0.65, 1.25, 1.9][k]
        ctx.stroke(p[k])
      }
    }
    ctx.restore()
  }
}
