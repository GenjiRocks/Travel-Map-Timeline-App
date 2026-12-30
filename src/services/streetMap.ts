import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { targetCores } from '../config'
import { rad, wrap } from './distanceCalculator'
import type { Trip } from '../types'
import type { Ctx } from './mapService'

// Only coarse, fixed-size tile indices leave the device after the user opts in.
const defaultZoom = 12,
  defaultCount = 2 ** defaultZoom,
  defaultDegrees = 360 / defaultCount

export type TileIndex = { x: number; y: number; z?: number }
export type StreetTile = TileIndex & { z?: number; bytes: ArrayBuffer }

function tileXY(lat: number, lng: number, z: number) {
  const n = 2 ** z
  return {
    x: Math.floor(((wrap(lng) + 180) / 360) * n) % n,
    y: Math.max(0, Math.min(n - 1, Math.floor(((1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) * n) / 2))),
  }
}

// Keep fixed z=12 bounded planner for existing unit tests / lightweight usage.
export function planStreets(trips: Trip[], low: boolean): TileIndex[] {
  const ranked = new Map<number, number>()
  for (const trip of trips) {
    if (trip.mode === 'Flight') continue
    const visited = new Set<number>()
    for (const { lat, lng } of trip.points) {
      if (Math.abs(lat) > 85) continue
      const { x, y } = tileXY(lat, lng, defaultZoom)
      visited.add(y * defaultCount + x)
    }
    for (const id of visited) ranked.set(id, (ranked.get(id) || 0) + 1)
  }
  const tiles = new Map<number, TileIndex>()
  const max = low ? 16 : 40
  for (const [id] of [...ranked].sort((a, b) => b[1] - a[1])) {
    const x = id % defaultCount,
      y = Math.floor(id / defaultCount)
    for (const dy of [0, -1, 1])
      for (const dx of [0, -1, 1]) {
        const col = (x + dx + defaultCount) % defaultCount,
          row = y + dy
        if (row < 0 || row >= defaultCount) continue
        tiles.set(row * defaultCount + col, { z: defaultZoom, x: col, y: row })
        if (tiles.size >= max) return [...tiles.values()]
      }
  }
  return [...tiles.values()]
}

// Seamless 3-layer multi-zoom OpenFreeMap vector pyramid covering every ground trip:
//  1. Base layer (z=7..12): full bounding box + generous padding (zero blank cutouts!)
//  2. Corridor layer (z=11..13): every tile crossed by any trip route
//  3. Detail layer (z=14): crisp buildings, lanes & street names at the busiest city stops
export function planFullStreets(trips: Trip[], low: boolean): TileIndex[] {
  const ground = trips.filter((t) => t.mode !== 'Flight')
  if (!ground.length) return []
  let minLat = Infinity,
    maxLat = -Infinity,
    minLng = Infinity,
    maxLng = -Infinity
  const lats: number[] = [],
    lngs: number[] = []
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
  const fullSpan = Math.max(maxLat - minLat, maxLng - minLng)
  const coreSpan = Math.max(q(lats, 0.75) - q(lats, 0.25), q(lngs, 0.75) - q(lngs, 0.25))

  const totalMax = low ? 56 : 160
  const tiles = new Map<string, TileIndex>()
  const addTile = (z: number, x: number, y: number, limit = totalMax) => {
    const n = 2 ** z
    const col = ((x % n) + n) % n
    if (y < 0 || y >= n || tiles.size >= limit) return false
    const id = `${z}/${col}/${y}`
    if (!tiles.has(id)) tiles.set(id, { z, x: col, y })
    return true
  }

  // Layer 1: Full regional base covering the entire bounding box + 1-tile margin
  const baseLimit = low ? 18 : 40
  let baseZ = 12
  for (const candidate of [12, 11, 10, 9, 8, 7, 6]) {
    const n = 2 ** candidate
    const a = tileXY(maxLat, minLng, candidate),
      b = tileXY(minLat, maxLng, candidate)
    const w = ((b.x - a.x + n) % n) + 3
    const h = b.y - a.y + 3
    baseZ = candidate
    if (w * h <= baseLimit) break
  }
  {
    const n = 2 ** baseZ
    const a = tileXY(maxLat, minLng, baseZ),
      b = tileXY(minLat, maxLng, baseZ)
    const dxRect = (b.x - a.x + n) % n
    for (let y = a.y - 1; y <= b.y + 1; y++)
      for (let ox = -1; ox <= dxRect + 1; ox++) addTile(baseZ, a.x + ox, y, baseLimit)
  }

  // Layer 2: Corridor layer covering every highway/route between cities
  const midZ = Math.min(13, Math.max(baseZ + 1, fullSpan < 0.35 ? 13 : fullSpan < 1.2 ? 12 : 11))
  if (midZ > baseZ) {
    const midLimit = low ? 34 : 84
    const n = 2 ** midZ
    const midRank = new Map<number, number>()
    for (const trip of ground) {
      const seen = new Set<number>()
      for (const p of trip.points) {
        if (Math.abs(p.lat) > 85) continue
        const { x, y } = tileXY(p.lat, p.lng, midZ)
        seen.add(y * n + x)
      }
      for (const id of seen) midRank.set(id, (midRank.get(id) || 0) + 1)
    }
    const rankedMid = [...midRank].sort((p, q) => q[1] - p[1])
    for (const [id] of rankedMid) {
      addTile(midZ, id % n, Math.floor(id / n), midLimit)
      if (tiles.size >= midLimit) break
    }
    for (const [id] of rankedMid) {
      const x = id % n,
        y = Math.floor(id / n)
      for (const dy of [0, -1, 1])
        for (const dx of [0, -1, 1]) {
          addTile(midZ, x + dx, y + dy, midLimit)
          if (tiles.size >= midLimit) break
        }
      if (tiles.size >= midLimit) break
    }
  }

  // Layer 3: Ultra-sharp street & building layer (z=14) at the busiest stops
  const detailZ = coreSpan < 0.55 ? 14 : 13
  if (detailZ > baseZ) {
    const n = 2 ** detailZ
    const hot = new Map<number, number>()
    for (const trip of ground) {
      const visited = new Set<number>()
      for (const p of trip.points) {
        if (Math.abs(p.lat) > 85) continue
        const { x, y } = tileXY(p.lat, p.lng, detailZ)
        const id = y * n + x
        visited.add(id)
        hot.set(id, (hot.get(id) || 0) + 1)
      }
      for (const id of visited) hot.set(id, (hot.get(id) || 0) + 8)
    }
    const rankedHot = [...hot].sort((p, q) => q[1] - p[1])
    for (const [id] of rankedHot) {
      addTile(detailZ, id % n, Math.floor(id / n), totalMax)
      if (tiles.size >= totalMax) break
    }
    for (const [id] of rankedHot) {
      const x = id % n,
        y = Math.floor(id / n)
      for (const dy of [0, -1, 1])
        for (const dx of [0, -1, 1]) {
          addTile(detailZ, x + dx, y + dy, totalMax)
          if (tiles.size >= totalMax) break
        }
      if (tiles.size >= totalMax) break
    }
  }

  return [...tiles.values()].sort((a, b) => (a.z ?? defaultZoom) - (b.z ?? defaultZoom))
}

export async function downloadStreets(
  plan: TileIndex[],
  signal: AbortSignal,
  progress: (n: number) => void,
): Promise<StreetTile[]> {
  const opts: RequestInit = {
    credentials: 'omit',
    referrerPolicy: 'origin',
    cache: 'force-cache',
    signal,
  }
  const meta = await fetch('https://tiles.openfreemap.org/planet', opts)
  if (!meta.ok) throw Error('Cannot reach the street map provider.')
  const template = (await meta.json()).tiles[0] as string
  if (!template.startsWith('https://tiles.openfreemap.org/planet/'))
    throw Error('Unexpected street map source.')
  const result: StreetTile[] = []
  let next = 0,
    size = 0,
    done = 0
  async function load() {
    while (next < plan.length) {
      if (signal.aborted) return
      const { x, y, z = defaultZoom } = plan[next++]
      const url = template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))
      try {
        const response = await fetch(url, opts)
        if (!response.ok) continue
        const bytes = await response.arrayBuffer()
        size += bytes.byteLength
        if (size > 48000000) throw Error('Street data too large. Select fewer trips.')
        if (bytes.byteLength) {
          const tile = new VectorTile(new PbfReader(bytes))
          if (Object.keys(tile.layers).length) result.push({ z, x, y, bytes })
        }
      } catch (e) {
        if (signal.aborted || (e instanceof Error && e.message.includes('too large'))) throw e
      } finally {
        done++
        progress(done)
      }
    }
  }
  const concurrency = Math.max(2, targetCores(16))
  await Promise.all(Array.from({ length: concurrency }, () => load()))
  if (!result.length) throw Error('No street data in this area.')
  return result.sort((a, b) => (a.z ?? defaultZoom) - (b.z ?? defaultZoom))
}

type RoadLabel = { x: number; y: number; name: string; angle: number }
type PlaceLabel = { x: number; y: number; name: string; region: boolean; rank: number }
type DecodedTile = { groups: Path2D[]; labels: PlaceLabel[]; roads: RoadLabel[] }
const latitude = (row: number, z = defaultZoom) =>
  Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / 2 ** z))) / rad
const decoded = new WeakMap<StreetTile, DecodedTile>()

function decodeTile(tile: StreetTile): DecodedTile {
  const saved = decoded.get(tile)
  if (saved) return saved
  const z = tile.z ?? defaultZoom
  const deg = 360 / 2 ** z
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
            ![
              'wood',
              'forest',
              'park',
              'grass',
              'farmland',
              'scrub',
              'grassland',
              'meadow',
              'recreation_ground',
            ].includes(kind))
        )
          continue
        group = 0
      }
      const path = groups[group]
      for (const line of f.loadGeometry()) {
        for (let j = 0; j < line.length; j++) {
          const x = (tile.x + line[j].x / f.extent) * deg - 180,
            y = -latitude(tile.y + line[j].y / f.extent, z)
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
      const ax = (tile.x + a.x / f.extent) * deg - 180,
        ay = -latitude(tile.y + a.y / f.extent, z)
      const bx = (tile.x + b.x / f.extent) * deg - 180,
        by = -latitude(tile.y + b.y / f.extent, z)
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
        x: (tile.x + pt.x / f.extent) * deg - 180,
        y: -latitude(tile.y + pt.y / f.extent, z),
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

const sortedCache = new WeakMap<StreetTile[], StreetTile[]>()
function getOrdered(tiles: StreetTile[]) {
  let list = sortedCache.get(tiles)
  if (!list) {
    list = [...tiles].sort((a, b) => (a.z ?? defaultZoom) - (b.z ?? defaultZoom))
    sortedCache.set(tiles, list)
  }
  return list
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
  const span = rx * 2
  const osm = theme === 0
  const light = theme === 4 || theme === 6
  const neon = theme === 5
  const colors = osm
    ? ['#1f331b', sea, '#27719c', '#3a3834', '#4a321a', '#6b4416', '#9a6e93']
    : [
        light ? '#c1d6b8' : neon ? '#263358' : '#174941',
        sea,
        light ? '#7dafca' : '#2380a1',
        light ? '#c2bfb2' : '#476474',
        light ? '#fffefa' : neon ? '#7662bd' : '#688898',
        light ? '#edb977' : neon ? '#dc72e5' : '#b4996a',
        light ? '#9ab5bb' : neon ? '#8a62c9' : '#58788a',
      ]
  // Pick the ideal zoom layers for the current viewport so zoomed-out shots use
  // the seamless base/corridor tiles and close-ups draw sharp z=14 buildings & streets.
  const ordered = getOrdered(tiles)
  const visibleLabels: PlaceLabel[] = []
  const visibleRoads: RoadLabel[] = []
  for (const tile of ordered) {
    const z = tile.z ?? defaultZoom
    // Skip ultra-fine detail tiles when zoomed way out (keeps frame clean & fast).
    if (z >= 14 && span > 0.5) continue
    if (z === 13 && span > 1.4) continue
    const deg = 360 / 2 ** z
    const left = tile.x * deg - 180,
      top = latitude(tile.y, z),
      bottom = latitude(tile.y + 1, z)
    if (left > x + rx || left + deg < x - rx || top < y - ry || bottom > y + ry) continue
    ctx.save()
    ctx.beginPath()
    ctx.rect(left - unit * 0.4, -top - unit * 0.4, deg + unit * 0.8, top - bottom + unit * 0.8)
    ctx.clip()
    ctx.fillStyle = land
    ctx.fillRect(left - unit, -top - unit, deg + 2 * unit, top - bottom + 2 * unit)
    const { groups: p, labels, roads } = decodeTile(tile)
    for (let k = 0; k < p.length; k++) {
      if (k === 7) {
        if (span > 0.2 || z < 14) continue
        ctx.fillStyle = osm ? '#2c2925' : light ? '#dedad2' : '#243a49'
        ctx.fill(p[k])
        if (osm && span < 0.12) {
          ctx.strokeStyle = '#3b3732'
          ctx.lineWidth = unit * 0.35
          ctx.stroke(p[k])
        }
      } else if (k < 2) {
        ctx.fillStyle = colors[k]
        ctx.fill(p[k])
      } else {
        if (k === 3 && span > 0.9) continue
        if (k === 6 && span < 2.5) ctx.setLineDash([unit * 5, unit * 2.5, unit * 1.4, unit * 2.5])
        else ctx.setLineDash([])
        if (osm && (k === 4 || k === 5)) {
          ctx.strokeStyle = '#141210'
          ctx.lineWidth = unit * (k === 5 ? 2.3 : 1.5)
          ctx.globalAlpha = 0.65
          ctx.stroke(p[k])
        }
        ctx.strokeStyle = colors[k]
        ctx.globalAlpha = osm ? (k === 5 ? 0.68 : k === 4 ? 0.58 : k === 3 ? 0.55 : k === 6 ? 0.62 : 0.85) : 1
        ctx.lineWidth =
          unit * [0, 0, osm ? 1.3 : 1, osm ? 0.55 : 0.65, osm ? 0.95 : 1.25, osm ? 1.55 : 1.9, osm ? 0.95 : 0.9][k]
        ctx.stroke(p[k])
        ctx.globalAlpha = 1
      }
    }
    ctx.setLineDash([])
    ctx.restore()
    if (osm) {
      for (const l of labels) {
        if (Math.abs(l.x - x) < rx && Math.abs(-l.y - y) < ry) visibleLabels.push(l)
      }
      if (span < 0.32 && z >= 13) {
        for (const r of roads) {
          if (Math.abs(r.x - x) < rx && Math.abs(-r.y - y) < ry) visibleRoads.push(r)
        }
      }
    }
  }
  if (osm && (visibleLabels.length || visibleRoads.length)) {
    visibleLabels.sort((a, b) => a.rank - b.rank)
    const m = ctx.getTransform()
    const yStretch = m.d ? m.a / m.d : 1
    const placed: [number, number, number][] = []
    const seenNames = new Set<string>()
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    for (const l of visibleLabels) {
      if (seenNames.has(l.name)) continue
      const px = l.region ? 10.5 : l.rank <= 6 ? 11.5 : 9.5
      const boxW = (l.name.length * px * 0.62 + 8) * unit
      const boxH = (px + 8) * unit * yStretch
      if (placed.some(([ax, ay, aw]) => Math.abs(l.x - ax) < (boxW + aw) / 2 && Math.abs(l.y - ay) < boxH))
        continue
      seenNames.add(l.name)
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

export { defaultDegrees as degrees }
