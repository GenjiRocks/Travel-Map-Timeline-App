import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { rad, wrap } from './distanceCalculator'
import type { Trip } from '../types'
import type { Ctx } from './mapService'

// Only coarse, fixed-size tile indices leave the device after the user opts in.
const zoom = 12,
  count = 2 ** zoom,
  degrees = 360 / count
export type TileIndex = { x: number; y: number; z?: number }
export type VectorStreetTile = TileIndex & { kind?: 'vector'; bytes: ArrayBuffer }
export type RasterStreetTile = TileIndex & { kind: 'raster'; z: number; image: ImageBitmap }
export type StreetTile = VectorStreetTile | RasterStreetTile

function tileXY(lat: number, lng: number, z: number) {
  const n = 2 ** z
  return {
    x: Math.floor(((wrap(lng) + 180) / 360) * n) % n,
    y: Math.max(0, Math.min(n - 1, Math.floor(((1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) * n) / 2))),
  }
}

export function planOsmTiles(trips: Trip[], low: boolean): TileIndex[] {
  const ground = trips.filter((t) => t.mode !== 'Flight')
  if (!ground.length) return []
  const lats: number[] = [],
    lngs: number[] = []
  let minLat = Infinity,
    maxLat = -Infinity,
    minLng = Infinity,
    maxLng = -Infinity
  for (const trip of ground) {
    const step = Math.max(1, Math.floor(trip.points.length / 40))
    for (let i = 0; i < trip.points.length; i += step) {
      const p = trip.points[i]
      if (Math.abs(p.lat) > 85) continue
      lats.push(p.lat)
      lngs.push(p.lng)
      minLat = Math.min(minLat, p.lat)
      maxLat = Math.max(maxLat, p.lat)
      minLng = Math.min(minLng, p.lng)
      maxLng = Math.max(maxLng, p.lng)
    }
  }
  if (!lats.length) return []
  lats.sort((a, b) => a - b)
  lngs.sort((a, b) => a - b)
  const q = (arr: number[], f: number) => arr[Math.min(arr.length - 1, Math.floor(arr.length * f))]
  // Use the core 50% (IQR) spread so occasional long trips don't force a blurry zoom.
  const coreSpan = Math.max(q(lats, 0.75) - q(lats, 0.25), q(lngs, 0.75) - q(lngs, 0.25))
  const maxTiles = low ? 20 : 48
  const z = coreSpan < 0.22 ? 14 : coreSpan < 0.7 ? 13 : 12
  const n = 2 ** z
  // Rank tiles by density of trip points (plus 1-tile padding around hotspots).
  const ranked = new Map<number, number>()
  for (const trip of ground) {
    const visited = new Set<number>()
    for (const { lat, lng } of trip.points) {
      if (Math.abs(lat) > 85) continue
      const { x, y } = tileXY(lat, lng, z)
      visited.add(y * n + x)
      ranked.set(y * n + x, (ranked.get(y * n + x) || 0) + 1)
    }
    for (const id of visited) ranked.set(id, (ranked.get(id) || 0) + 5)
  }
  const tiles = new Map<number, TileIndex>()
  const add = (x: number, y: number) => {
    const col = (x + n) % n
    if (y < 0 || y >= n || tiles.size >= maxTiles) return
    tiles.set(y * n + col, { x: col, y, z })
  }
  // If the entire trip bounding box fits in our budget, fill the full rectangle cleanly.
  const a = tileXY(maxLat, minLng, z),
    b = tileXY(minLat, maxLng, z)
  const dxRect = (b.x - a.x + n) % n
  const dyRect = b.y - a.y
  if (dxRect >= 0 && dyRect >= 0 && (dxRect + 3) * (dyRect + 3) <= maxTiles) {
    for (let y = a.y - 1; y <= b.y + 1; y++)
      for (let ox = -1; ox <= dxRect + 1; ox++) add(a.x + ox, y)
    return [...tiles.values()]
  }
  // Otherwise cover the busiest tiles plus their immediate neighbors.
  for (const [id] of [...ranked].sort((p, q) => q[1] - p[1])) {
    const x = id % n,
      y = Math.floor(id / n)
    for (const dy of [0, -1, 1])
      for (const dx of [0, -1, 1]) {
        add(x + dx, y + dy)
        if (tiles.size >= maxTiles) return [...tiles.values()]
      }
  }
  return [...tiles.values()]
}

export async function downloadOsmTiles(
  plan: TileIndex[],
  signal: AbortSignal,
  progress: (n: number) => void,
): Promise<RasterStreetTile[]> {
  const opts: RequestInit = {
    credentials: 'omit',
    referrerPolicy: 'origin',
    cache: 'force-cache',
    signal,
  }
  const result: RasterStreetTile[] = []
  let next = 0,
    size = 0
  async function load() {
    while (next < plan.length) {
      const { x, y, z = 14 } = plan[next++]
      const url = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
      const response = await fetch(url, opts)
      if (!response.ok) throw Error('OpenStreetMap tiles unavailable.')
      const blob = await response.blob()
      size += blob.size
      if (size > 24000000) throw Error('Map tiles too large. Select fewer trips.')
      const image = await createImageBitmap(blob)
      result.push({ kind: 'raster', x, y, z, image })
      progress(result.length)
    }
  }
  // Polite concurrency for OpenStreetMap's public tile servers.
  await Promise.all([load(), load()])
  if (!result.length) throw Error('No OpenStreetMap tiles in this area.')
  return result
}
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
type RoadLabel = { x: number; y: number; name: string; angle: number }
type PlaceLabel = { x: number; y: number; name: string; region: boolean; rank: number }
type DecodedTile = { groups: Path2D[]; labels: PlaceLabel[]; roads: RoadLabel[] }
const latitude = (row: number, z = zoom) => Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / 2 ** z))) / rad
const decoded = new WeakMap<VectorStreetTile, DecodedTile>()
function decodeTile(tile: VectorStreetTile): DecodedTile {
  const saved = decoded.get(tile)
  if (saved) return saved
  const groups = Array.from({ length: 8 }, () => new Path2D())
  const labels: PlaceLabel[] = []
  const roads: RoadLabel[] = []
  const layers = new VectorTile(new PbfReader(tile.bytes)).layers
  for (const name of ['landcover', 'landuse', 'park', 'water', 'waterway', 'building', 'boundary', 'transportation']) {
    const layer = layers[name]
    if (!layer) continue
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i),
        kind = String(f.properties.class ?? '')
      let group: number
      if (name === 'building') {
        if (f.type !== 3) continue
        group = 7
      } else if (name === 'transportation') {
        if (f.type !== 2 || ['ferry', 'path', 'aerialway', 'transit'].includes(kind)) continue
        group = /motorway|trunk|primary/.test(kind) ? 5 : /secondary|tertiary/.test(kind) ? 4 : 3
      } else if (name === 'boundary') {
        if (f.type !== 2 || Number(f.properties.maritime) === 1) continue
        group = 6
      } else if (name === 'water' || name === 'waterway') group = f.type === 3 ? 1 : 2
      else {
        if (
          f.type !== 3 ||
          (name !== 'park' &&
            !['wood', 'forest', 'park', 'grass', 'farmland', 'scrub', 'grassland', 'meadow', 'recreation_ground'].includes(kind))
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
  const roadLayer = layers['transportation_name']
  if (roadLayer) {
    for (let i = 0; i < roadLayer.length; i++) {
      const f = roadLayer.feature(i)
      if (f.type !== 2) continue
      const name = String(f.properties['name:en'] || f.properties.name_en || f.properties.name || '').trim()
      if (!name || name.length > 28) continue
      const line = f.loadGeometry()[0]
      if (!line || line.length < 2) continue
      const mid = Math.floor(line.length / 2)
      const a = line[Math.max(0, mid - 1)],
        b = line[Math.min(line.length - 1, mid)]
      const ax = (tile.x + a.x / f.extent) * degrees - 180,
        ay = -latitude(tile.y + a.y / f.extent)
      const bx = (tile.x + b.x / f.extent) * degrees - 180,
        by = -latitude(tile.y + b.y / f.extent)
      let angle = Math.atan2(by - ay, bx - ax)
      if (angle > Math.PI / 2 || angle < -Math.PI / 2) angle += Math.PI
      roads.push({ x: (ax + bx) / 2, y: (ay + by) / 2, name, angle })
    }
  }
  const placeLayer = layers['place']
  if (placeLayer) {
    for (let i = 0; i < placeLayer.length; i++) {
      const f = placeLayer.feature(i)
      if (f.type !== 1) continue
      const name = String(f.properties['name:en'] || f.properties.name_en || f.properties.name || '').trim()
      if (!name) continue
      const kind = String(f.properties.class ?? '')
      const region = /country|state|province|county|region|district/.test(kind)
      const rank = Number(f.properties.rank ?? (region ? 4 : 10))
      const pt = f.loadGeometry()[0]?.[0]
      if (!pt) continue
      labels.push({
        x: (tile.x + pt.x / f.extent) * degrees - 180,
        y: -latitude(tile.y + pt.y / f.extent),
        name,
        region,
        rank,
      })
    }
    labels.sort((a, b) => a.rank - b.rank)
  }
  const result = { groups, labels, roads }
  decoded.set(tile, result)
  return result
}
const rasterFilters = [
  'invert(1) hue-rotate(180deg) brightness(.92) contrast(1.05) saturate(.95)',
  'invert(1) hue-rotate(195deg) brightness(.86) contrast(1.08) saturate(.75)',
  'invert(1) hue-rotate(160deg) brightness(.88) contrast(1.05) saturate(.72)',
  'invert(1) hue-rotate(140deg) brightness(.92) contrast(1.1) saturate(.85)',
  'grayscale(.72) brightness(1.02)',
  'invert(1) hue-rotate(250deg) brightness(.88) contrast(1.15) saturate(1.8)',
  'sepia(.35) brightness(.96)',
]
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
  const rasterTiles = tiles.filter((t): t is RasterStreetTile => t.kind === 'raster')
  if (rasterTiles.length) {
    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.filter = rasterFilters[theme] ?? rasterFilters[0]
    for (const tile of rasterTiles) {
      const span = 360 / 2 ** tile.z
      const left = tile.x * span - 180,
        top = latitude(tile.y, tile.z),
        bottom = latitude(tile.y + 1, tile.z)
      if (left > x + rx || left + span < x - rx || top < y - ry || bottom > y + ry) continue
      const bleed = span * 0.004
      ctx.drawImage(tile.image, left - bleed, -top - bleed, span + bleed * 2, top - bottom + bleed * 2)
    }
    ctx.filter = 'none'
    ctx.restore()
    return
  }
  const osm = theme === 0
  const light = theme === 4 || theme === 6
  const neon = theme === 5
  const colors = osm
    ? ['#1f331b', sea, '#27719c', '#4b4843', '#8a5928', '#e8941c', '#b07ea8']
    : [
        light ? '#c1d6b8' : neon ? '#263358' : '#174941',
        sea,
        light ? '#7dafca' : '#2380a1',
        light ? '#c2bfb2' : '#476474',
        light ? '#fffefa' : neon ? '#7662bd' : '#688898',
        light ? '#edb977' : neon ? '#dc72e5' : '#b4996a',
        light ? '#9ab5bb' : neon ? '#8a62c9' : '#58788a',
      ]
  const visibleLabels: PlaceLabel[] = []
  const visibleRoads: RoadLabel[] = []
  for (const rawTile of tiles) {
    const tile = rawTile as VectorStreetTile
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
    const { groups: p, labels, roads } = decodeTile(tile)
    for (let k = 0; k < p.length; k++) {
      if (k === 7) {
        ctx.fillStyle = osm ? '#2b2926' : light ? '#dedad2' : '#243a49'
        ctx.fill(p[k])
      } else if (k < 2) {
        ctx.fillStyle = colors[k]
        ctx.fill(p[k])
      } else {
        if (k === 6) {
          ctx.setLineDash([unit * 5, unit * 2.5, unit * 1.4, unit * 2.5])
        } else {
          ctx.setLineDash([])
        }
        if (osm && (k === 4 || k === 5)) {
          ctx.strokeStyle = '#141210'
          ctx.lineWidth = unit * (k === 5 ? 3.4 : 2.15)
          ctx.stroke(p[k])
        }
        ctx.strokeStyle = colors[k]
        ctx.lineWidth = unit * [0, 0, osm ? 1.35 : 1, 0.65, osm ? 1.35 : 1.25, osm ? 2.25 : 1.9, osm ? 1.1 : 0.9][k]
        ctx.stroke(p[k])
      }
    }
    ctx.setLineDash([])
    ctx.restore()
    if (osm) {
      for (const l of labels) {
        if (Math.abs(l.x - x) < rx && Math.abs(-l.y - y) < ry) visibleLabels.push(l)
      }
      for (const r of roads) {
        if (Math.abs(r.x - x) < rx && Math.abs(-r.y - y) < ry) visibleRoads.push(r)
      }
    }
  }
  if (osm && (visibleLabels.length || visibleRoads.length)) {
    visibleLabels.sort((a, b) => a.rank - b.rank)
    const m = ctx.getTransform()
    const yStretch = m.d ? m.a / m.d : 1
    const placed: [number, number, number][] = []
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    for (const l of visibleLabels) {
      const px = l.region ? 10.5 : l.rank <= 6 ? 11.5 : 9.5
      const boxW = (l.name.length * px * 0.62 + 8) * unit
      const boxH = (px + 8) * unit * yStretch
      if (placed.some(([ax, ay, aw]) => Math.abs(l.x - ax) < (boxW + aw) / 2 && Math.abs(l.y - ay) < boxH))
        continue
      placed.push([l.x, l.y, boxW])
      ctx.save()
      ctx.translate(l.x, l.y)
      ctx.scale(unit, unit * yStretch)
      ctx.font = l.region
        ? `italic 600 ${px}px Inter, sans-serif`
        : `${l.rank <= 6 ? 700 : 550} ${px}px Inter, sans-serif`
      ctx.strokeStyle = '#141210e8'
      ctx.lineWidth = 3
      ctx.strokeText(l.name, 0, 0)
      ctx.fillStyle = l.region ? '#c496be' : '#f2f0ec'
      ctx.fillText(l.name, 0, 0)
      ctx.restore()
      if (placed.length >= 28) break
    }
    for (const r of visibleRoads) {
      const px = 8
      const boxW = (r.name.length * px * 0.58 + 10) * unit
      const boxH = 14 * unit * yStretch
      if (placed.some(([ax, ay, aw]) => Math.abs(r.x - ax) < (boxW + aw) / 2 && Math.abs(r.y - ay) < boxH))
        continue
      placed.push([r.x, r.y, boxW])
      ctx.save()
      ctx.translate(r.x, r.y)
      ctx.scale(unit, unit * yStretch)
      ctx.rotate(r.angle)
      ctx.font = `500 ${px}px Inter, sans-serif`
      ctx.strokeStyle = '#141210e0'
      ctx.lineWidth = 2.6
      ctx.strokeText(r.name, 0, 0)
      ctx.fillStyle = '#d4d0c8'
      ctx.fillText(r.name, 0, 0)
      ctx.restore()
      if (placed.length >= 55) break
    }
    ctx.restore()
  }
}
