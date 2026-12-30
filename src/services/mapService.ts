import { reliefSource, type ReliefTile } from './relief'
import { drawStreets, type StreetTile } from './streetMap'
import { resource } from './atlasCache'
import { asset } from './reverseGeocoding'
import { themes } from '../config'
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Camera = { x: number; y: number; span: number }
type Tile = { x: number; y: number; lines: Path2D[] }
const styles = [
  ['#14293a', '#1e1d1a', '#9a6e93', '#6b4416', 'grayscale(.72) brightness(.58) contrast(1.18) sepia(.18)'],
  ['#061021', '#193447', '#426682', '#5d7a80', 'none'],
  ['#0a171c', '#25433d', '#61887d', '#8d927b', 'hue-rotate(-35deg) saturate(.72)'],
  ['#0a1c34', '#2d4a33', '#669986', '#b6ac88', 'brightness(1.48) hue-rotate(-45deg)'],
  ['#c3dcea', '#edf1ed', '#9ab5bb', '#bcc0b2', 'invert(1) grayscale(.8) brightness(1.07)'],
  ['#0e0723', '#201442', '#945bdf', '#db62fc', 'hue-rotate(78deg) saturate(2)'],
  ['#a7c9c9', '#e4d6b4', '#afa786', '#b89d73', 'invert(1) sepia(.65)'],
]
async function bitmap(url: string, low: boolean) {
  const res = await resource(url + '.webp')
  if (!res.ok) throw Error('Cannot load map imagery. Reload and try again.')
  return createImageBitmap(await res.blob(), low ? { resizeWidth: 2700 } : {})
}
let cache: Promise<Awaited<ReturnType<typeof atlas>>> | undefined
export function loadAtlas(low: boolean) {
  return (cache ??= atlas(low).catch((e) => {
    cache = undefined
    throw e
  }))
}
export function releaseAtlas() {
  cache = undefined
}
async function atlas(low: boolean) {
  const [earth, europe, buffer, detail, landmarks, relief, lights] = await Promise.all([
    bitmap('earth', low),
    low ? null : bitmap('europe', false),
    asset('lines')
      .then((r) => r.arrayBuffer())
      .catch(() => null),
    asset('detail')
      .then((r) => r.arrayBuffer())
      .catch(() => null),
    asset('landmarks')
      .then((r) => r.json() as Promise<[number, number, string][]>)
      .catch(() => []),
    reliefSource(low).catch(() => null),
    asset('cities')
      .then((r) => r.text())
      .then((text) => {
        const cells = new Map<number, number[]>()
        for (const row of text.split('\n')) {
          const [, y, x, , , population] = row.split('\t')
          if (+population < 3000) continue
          const id = Math.floor(+x / 5) * 100 + Math.floor(+y / 5)
          if (!cells.has(id)) cells.set(id, [])
          cells.get(id)!.push(+x, +y, +population)
        }
        return cells
      })
      .catch(() => new Map<number, number[]>()),
  ])
  const tiles = new Map<number, Tile>()
  const ground = new Path2D()
  for (const source of [buffer, detail]) {
    const data = source ? new Int32Array(source) : []
    for (let i = 0; i < data.length;) {
      const k = data[i++],
        n = data[i++],
        end = i + n
      if (k === 0) {
        ground.moveTo(data[i] / 1000, -data[i + 1] / 1000)
        for (let j = i + 2; j < end; j += 2) ground.lineTo(data[j] / 1000, -data[j + 1] / 1000)
        ground.closePath()
      }
      if (k === 5) {
        const tx = Math.floor(data[i] / 5000) * 5,
          ty = Math.floor(data[i + 1] / 5000) * 5,
          id = tx * 1000 + ty
        let tile = tiles.get(id)
        if (!tile) {
          tile = { x: tx, y: ty, lines: Array.from({ length: 7 }, () => new Path2D()) }
          tiles.set(id, tile)
        }
        const path = tile.lines[k]
        path.moveTo(data[i] / 1000, -data[i + 1] / 1000)
        for (let j = i + 2; j < end; j += 2) path.lineTo(data[j] / 1000, -data[j + 1] / 1000)
        path.closePath()
        i = end
        continue
      }
      if (low && k === 4) {
        i = end
        continue
      }
      let prev: Tile | undefined
      for (i += 2; i < end; i += 2) {
        const x = data[i] / 1000,
          y = data[i + 1] / 1000,
          tx = Math.floor(x / 5) * 5,
          ty = Math.floor(y / 5) * 5,
          id = tx * 1000 + ty
        let tile = tiles.get(id)
        if (!tile) {
          tile = { x: tx, y: ty, lines: Array.from({ length: 7 }, () => new Path2D()) }
          tiles.set(id, tile)
        }
        const line = tile.lines[k]
        if (tile !== prev) line.moveTo(data[i - 2] / 1000, -data[i - 1] / 1000)
        line.lineTo(x, -y)
        prev = tile
      }
    }
  }
  return { relief, lights, ground, hasLand: !!buffer, tiles: [...tiles.values()], earth, europe, landmarks }
}
export type Atlas = Awaited<ReturnType<typeof atlas>>
export function background(
  atlas: Atlas,
  theme: string,
  w: number,
  h: number,
  cos: number,
  streets: StreetTile[] = [],
  relief: ReliefTile[] = [],
) {
  const idx = Math.max(0, themes.indexOf(theme))
  const [sea, land, border, road, filter] = styles[idx]
  const osm = idx === 0
  const light = idx === 4 || idx === 6
  const neon = idx === 5
  const pad = streets.length ? 1.4 : 1.6
  const layer =
    typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(Math.ceil(w * pad), Math.ceil(h * pad))
      : document.createElement('canvas')
  layer.width = Math.ceil(w * pad)
  layer.height = Math.ceil(h * pad)
  const ctx = layer.getContext('2d', { alpha: false }) as Ctx
  let old: Camera | undefined
  function paint(cam: Camera) {
    const { x, y, span } = cam,
      s = w / span,
      r = (layer.height * cos) / s / 2,
      l = layer.width / s / 2
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = sea
    ctx.fillRect(0, 0, layer.width, layer.height)
    for (let j = Math.floor((x - l + 180) / 360); j <= Math.floor((x + l + 180) / 360); j++) {
      const center = x - j * 360
      ctx.setTransform(s, 0, 0, s / cos, layer.width / 2 - center * s, layer.height / 2 + (y * s) / cos)
      // The global relief has only 15 pixels per degree. Replace it with
      // vector land, water, built-up areas and roads before it loses detail.
      const local = Math.min(1, Math.max(0, (4 - span) / 2.8))
      const vector = atlas.hasLand ? Math.min(1, Math.max(0, (36 - span) / 16)) : 0
      if (vector < 1) {
        ctx.filter = filter
        ctx.drawImage(atlas.earth, -180, -90, 360, 180)
        if (atlas.europe && center + l > -24 && center - l < 26 && y + r > 35 && y - r < 60)
          ctx.drawImage(atlas.europe, -24, -60, 50, 25)
        ctx.filter = 'none'
      }
      if (vector > 0) {
        ctx.globalAlpha = vector
        ctx.fillStyle = sea
        ctx.fillRect(center - l, -y - r, 2 * l, 2 * r)
        ctx.fillStyle = land
        ctx.fill(atlas.ground, 'evenodd')
        // Preserve the theme's hue while applying full-resolution hillshade.
        if (local < 1) {
          ctx.globalCompositeOperation = 'overlay'
          ctx.globalAlpha = vector * (1 - local) * 0.95
          for (const { west, north, image } of relief) {
            if (west > center + l || west + 15 < center - l || north < y - r || north - 15 > y + r) continue
            ctx.drawImage(image, west, -north, 15, 15)
          }
          ctx.globalCompositeOperation = 'source-over'
        }
        ctx.globalAlpha = 1
      }
      if (span > 95) continue
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      const lines = atlas.tiles.filter(
        (t) => t.x < center + l + 1 && t.x + 6 > center - l && t.y < y + r + 1 && t.y + 6 > y - r,
      )
      const unit = Math.min(w, h) / 540 / s
      if (vector > 0) {
        ctx.fillStyle = osm ? '#2a2824' : light ? '#cecac3' : neon ? '#342859' : '#284858'
        ctx.globalAlpha = vector * (osm ? 0.55 + local * 0.25 : 0.44 + local * 0.34)
        for (const tile of lines) ctx.fill(tile.lines[5], 'evenodd')
      }
      for (const k of [0, 1, 4, 3, 6, 2]) {
        if ((k === 6 && !vector) || (k >= 2 && span > (k === 2 ? 40 : 26))) continue
        const width = k === 6 ? (osm ? 1.1 : 1.05) : k === 2 ? (osm ? 2.15 : 1.8) : k === 4 && osm ? 1.15 : 1.3
        ctx.lineWidth =
          unit * (local * width + (1 - local) * (k === 6 ? 0.65 : k === 2 ? (osm ? 1.25 : 1.02) : 1.1))
        if (osm && (k === 1 || k === 4)) {
          ctx.setLineDash([unit * 5.5, unit * 2.8, unit * 1.4, unit * 2.8])
        } else {
          ctx.setLineDash([])
        }
        ctx.strokeStyle =
          k === 6
            ? osm
              ? '#4a321a'
              : light
                ? '#ffffff'
                : neon
                  ? '#7054af'
                  : '#607f8d'
            : k === 2
              ? osm
                ? '#6b4416'
                : vector
                  ? light
                    ? '#d1a45d'
                    : neon
                      ? '#bc8bf1'
                      : '#c2a271'
                  : road
              : k === 3
                ? osm
                  ? '#27719c'
                  : '#277fa2'
                : k === 4 && osm
                  ? '#9a6e93'
                  : border
        ctx.globalAlpha =
          k === 6
            ? vector * (osm ? 0.42 + 0.18 * local : 0.38 + 0.34 * local)
            : k >= 2
              ? osm && k === 2
                ? Math.min(0.62, 0.22 + 1.0 / span + 0.18 * vector)
                : Math.min(0.82, 0.05 + 1.4 / span + 0.22 * vector)
              : osm
                ? 0.68
                : 0.76
        if (osm && k === 2 && local > 0.05) {
          ctx.save()
          ctx.strokeStyle = '#141210'
          ctx.lineWidth = unit * (local * 2.4 + (1 - local) * 1.6)
          ctx.globalAlpha = vector * (0.4 + local * 0.25)
          for (const tile of lines) ctx.stroke(tile.lines[k])
          ctx.restore()
        }
        for (const tile of lines) ctx.stroke(tile.lines[k])
      }
      ctx.setLineDash([])
      ctx.globalAlpha = 1
      if (vector > 0 && local < 1) {
        ctx.save()
        ctx.globalAlpha = vector * (1 - local)
        ctx.fillStyle = osm ? '#f0e9d8' : light ? '#857457' : neon ? '#ff94f7' : '#ffe2ab'
        for (const tile of lines) {
          const a = atlas.lights.get((tile.x / 5) * 100 + tile.y / 5)
          if (!a) continue
          for (let i = 0; i < a.length; i += 3) {
            const lon = a[i],
              lat = a[i + 1],
              pop = a[i + 2]
            if (pop < span * 900 || Math.abs(lon - center) > l || Math.abs(lat - y) > r) continue
            const radius = Math.min(osm ? 1.8 : 2.6, 0.55 + Math.sqrt(pop / 300000))
            ctx.globalAlpha = vector * (1 - local) * (osm ? 0.65 : 0.88)
            ctx.beginPath()
            ctx.arc(lon, -lat, radius * unit, 0, 2 * Math.PI)
            ctx.fill()
            if (!osm && radius > 1.25) {
              ctx.globalAlpha *= 0.17
              ctx.beginPath()
              ctx.arc(lon, -lat, 3 * radius * unit, 0, 2 * Math.PI)
              ctx.fill()
            }
          }
        }
        ctx.restore()
      }
      if (streets.length && span < 25) {
        drawStreets(ctx, streets, center, y, l, r, unit, idx, land, sea)
      }
    }
    old = cam
  }
  return (out: Ctx, cam: Camera, exact = false) => {
    const scale = old ? old.span / cam.span : 1
    if (
      !old ||
      (exact && (old.x !== cam.x || old.y !== cam.y || old.span !== cam.span)) ||
      scale > (streets.length ? 1.04 : cam.span < 36 ? 1.025 : 1.08) ||
      scale < (streets.length ? 0.95 : cam.span < 36 ? 0.96 : 0.9) ||
      (Math.abs(cam.x - old.x) * w) / cam.span > (layer.width * scale - w) * 0.49 ||
      (Math.abs(cam.y - old.y) * w) / (cos * cam.span) > (layer.height * scale - h) * 0.49
    )
      paint(cam)
    const ratio = old!.span / cam.span
    out.drawImage(
      layer,
      (w - layer.width * ratio) / 2 + ((old!.x - cam.x) * w) / cam.span,
      (h - layer.height * ratio) / 2 + ((cam.y - old!.y) * w) / cam.span / cos,
      layer.width * ratio,
      layer.height * ratio,
    )
  }
}
