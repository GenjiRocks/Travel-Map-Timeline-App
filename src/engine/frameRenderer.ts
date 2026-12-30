import { wrap } from '../services/distanceCalculator'
import { animation, clamp } from './animationEngine'
import { background, loadAtlas, type Ctx } from '../services/mapService'
import { number } from '../config'
import type { Story } from '../types'
import inter from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url'
import manrope from '@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2?url'
const loaded = new Set<string>()
async function font(name: string) {
  if (loaded.has(name) || !['Inter', 'Manrope'].includes(name)) return
  const face = new FontFace(name, 'url(' + (name === 'Inter' ? inter : manrope) + ')', { weight: '100 800' })
  const host = globalThis as unknown as { fonts?: FontFaceSet; document?: Document }
  const fonts = host.fonts ?? host.document?.fonts
  fonts?.add(await face.load())
  loaded.add(name)
}
export async function renderer(canvas: HTMLCanvasElement | OffscreenCanvas, story: Story) {
  const { s } = story,
    w = canvas.width,
    h = canvas.height,
    size = Math.min(w, h) / 400
  const [atlas] = await Promise.all([loadAtlas(s.low), font(s.font)])
  const c = canvas.getContext('2d', { alpha: false }) as Ctx
  if (!c) throw Error('Canvas rendering is unavailable on this device.')
  const { frame, cos, paths, totals, places } = animation(story, w / h)
  const terrain = await atlas.relief?.(story.trips).catch(() => [])
  const bg = background(atlas, s.theme, w, h, cos, story.streets, terrain)
  const dates = totals.start === totals.end ? totals.start : totals.start + '  –  ' + totals.end
  const years = [...new Set([totals.start.slice(0, 4), totals.end.slice(0, 4)])].join(' – ')
  function line(text: string, x: number, y: number, px: number, weight = 700, limit = w * 0.86) {
    c.fillStyle = s.text
    c.font = weight + ' ' + px * size + 'px ' + s.font + ', sans-serif'
    c.shadowColor = '#000d'
    c.shadowBlur = size * 6
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    c.fillText(text, x, y, limit)
    c.shadowBlur = 0
  }
  const osm = s.theme === 'Dark OSM'
  const hasRaster = Boolean(story.streets?.some((t) => t.kind === 'raster'))
  const shade = c.createLinearGradient(0, 0, 0, h)
  for (const [stop, opacity] of [
    [0, hasRaster ? 0.58 : osm ? 0.72 : 0.82],
    [0.24, 0.03],
    [0.66, 0.03],
    [1, hasRaster ? 0.72 : osm ? 0.84 : 0.9],
  ])
    shade.addColorStop(stop, (osm ? 'rgba(14,13,12,' : 'rgba(3,9,22,') + opacity + ')')
  const plane = new Path2D(
    'M 17 0 Q 16 -3 10 -3 L 4 -3 L -5 -15 L -8 -15 L -4 -3 L -11 -2 L -15 -6 L -17 -6 L -15 0 L -17 6 L -15 6 L -11 2 L -4 3 L -8 15 L -5 15 L 4 3 L 10 3 Q 16 3 17 0',
  )
  return (t: number) => {
    const { cam, active, i, f, marker, intro, summary, count, transition } = frame(t)
    const scale = w / cam.span,
      X = (v: number) => w / 2 + (v - cam.x) * scale,
      Y = (v: number) => h / 2 + ((cam.y - v) * scale) / cos
    bg(c, cam, summary === 1 || intro === 1)
    c.fillStyle = shade
    c.fillRect(0, 0, w, h)
    const overview = Math.max(intro, summary),
      travel = 1 - overview
    c.lineJoin = 'round'
    c.lineCap = 'round'
    for (let n = 0; n < paths.length; n++) {
      const { p, color, box } = paths[n]
      if (
        Math.abs(X(box.x) - w / 2) > w * 0.55 + (box.width * scale) / 2 ||
        Math.abs(Y(box.y) - h / 2) > h * 0.55 + (box.height * scale) / cos / 2
      )
        continue
      const full = (n < i && s.history) || (n === i && f >= 1) || overview > 0
      if (n !== i && !full) continue
      const draw = (limit: number, alpha: number, partial: boolean) => {
        if (!alpha) return
        c.beginPath()
        c.moveTo(X(p[0].lng), Y(p[0].lat))
        for (let j = 1; j < limit; j++) c.lineTo(X(p[j].lng), Y(p[j].lat))
        if (partial) c.lineTo(X(marker.x), Y(marker.y))
        c.strokeStyle = color
        c.globalAlpha = alpha
        c.lineWidth = s.width * size
        if (s.glow) {
          c.globalAlpha = alpha * 0.2
          c.lineWidth = (s.width + s.glow * 0.65) * size
          c.stroke()
          c.globalAlpha = alpha
          c.lineWidth = s.width * size
          if (paths.length < 100 && !s.low) {
            c.shadowColor = color
            c.shadowBlur = s.glow * size
          }
        }
        c.stroke()
        c.shadowBlur = 0
        c.strokeStyle = '#ffffff88'
        c.lineWidth = s.width * 0.28 * size
        c.stroke()
      }
      if (full) draw(p.length, (n < i && s.history) || (n === i && f >= 1) ? 1 : overview, false)
      if (n === i && f < 1) draw(marker.idx, travel, true)
      if (places.length < 150 && paths.length < 200) {
        for (const q of [p[0], p[p.length - 1]]) {
          c.globalAlpha = full && n <= i ? 1 : overview
          c.beginPath()
          c.arc(X(q.lng), Y(q.lat), 4.3 * size, 0, 7)
          c.fillStyle = color
          c.fill()
          c.strokeStyle = '#fff'
          c.lineWidth = size * 1.4
          c.stroke()
        }
      }
    }
    c.globalAlpha = 1
    if (s.cities) {
      const rects: number[][] = []
      for (const p of places) {
        const x = X(p.x),
          y = Y(p.y) - 19 * size
        if (y < h * 0.2 || y > h * 0.735 || x < 0 || x > w) continue
        const width = Math.min(w * 0.6, (p.name.length * 9 + 24) * size),
          tx = Math.max(width / 2 + size * 5, Math.min(w - width / 2 - size * 5, x))
        if (rects.some(([a, b, d]) => Math.abs(tx - a) < (width + d) / 2 && Math.abs(y - b) < 30 * size))
          continue
        rects.push([tx, y, width])
        c.globalAlpha = clamp(Math.min(x, w - x, y - h * 0.2, h * 0.735 - y) / (24 * size))
        c.fillStyle = '#051222b8'
        c.beginPath()
        c.roundRect(tx - width / 2, y - 12 * size, width, 24 * size, 8 * size)
        c.fill()
        line(p.name, tx, y, 13, 650, width - size * 10)
        if (rects.length >= 7) break
      }
      if (cam.span < 12)
        for (const [lon, lat, name] of atlas.landmarks) {
          const x = X(cam.x + wrap(lon - cam.x)),
            y = Y(lat)
          if (
            x < size * 65 ||
            x > w - size * 65 ||
            y < h * 0.24 ||
            y > h * 0.7 ||
            rects.some(([a, b, d]) => Math.abs(x - a) < d / 2 + 65 * size && Math.abs(y - b) < 38 * size)
          )
            continue
          c.globalAlpha = clamp((12 - cam.span) / 4) * 0.68
          line(name, x, y, 11, 500, size * 125)
          break
        }
    }
    if (travel && s.marker !== 'None') {
      const x = X(marker.x),
        y = Y(marker.y)
      c.save()
      c.globalAlpha = travel * transition
      c.translate(x, y)
      c.scale(size, size)
      c.fillStyle = active.color
      c.beginPath()
      c.arc(0, 0, 14 + 4 * Math.sin(t * 2 * Math.PI * s.duration), 0, 7)
      c.globalAlpha *= 0.3
      c.fill()
      c.globalAlpha = travel * transition
      c.fillStyle = 'white'
      c.shadowBlur = 9 * size
      c.shadowColor = active.color
      if (s.marker === 'Plane' || (s.marker === 'Auto' && active.trip.mode === 'Flight')) {
        c.rotate(marker.angle)
        c.fill(plane)
      } else {
        c.beginPath()
        c.arc(0, 0, 7, 0, 7)
        c.fill()
        c.fillStyle = active.color
        c.beginPath()
        c.arc(0, 0, 4.8, 0, 7)
        c.fill()
      }
      c.restore()
    }
    c.globalAlpha = clamp(travel * 2 - 1)
    if (s.stats)
      line(
        'JOURNEY ' + (i + 1) + ' / ' + paths.length + '   •   ' + active.trip.mode.toUpperCase(),
        w / 2,
        h * 0.085,
        13,
        700,
      )
    if (s.dates) line(active.p[f < 1 ? marker.idx - 1 : marker.idx].day, w / 2, h * 0.14, 14, 550)
    if (s.distance) line(number(count, s.unit) + ' ' + s.unit, w / 2, h * 0.892, 34, 800)
    if (intro) {
      c.globalAlpha = clamp(intro * 2 - 0.9)
      if (s.dates) line(years, w / 2, h * 0.09, 18)
      line(s.title, w / 2, h * 0.82, 36, 800)
      line(s.subtitle, w / 2, h * 0.9, 16, 500)
    }
    if (summary) {
      c.globalAlpha = clamp(summary * 2 - 0.9)
      if (s.dates) line(dates, w / 2, h * 0.095, 15)
      if (s.distance) {
        line(
          s.estimates && totals.estimated ? 'Estimated Total Distance' : 'Total Distance',
          w / 2,
          h * 0.759,
          14,
          550,
        )
        line(number(totals.total, s.unit) + ' ' + s.unit, w / 2, h * 0.836, 33, 800)
      }
      if (s.stats)
        line(
          [
            paths.length + (paths.length === 1 ? ' trip' : ' trips'),
            totals.cities ? totals.cities + (totals.cities === 1 ? ' city' : ' cities') : '',
            totals.countries ? totals.countries + (totals.countries === 1 ? ' country' : ' countries') : '',
          ]
            .filter(Boolean)
            .join('   •   '),
          w / 2,
          h * 0.913,
          14,
          600,
        )
    }
    c.globalAlpha = 1
    if (story.streets?.length) {
      c.font = '500 ' + 8 * size + 'px Inter, sans-serif'
      c.textAlign = 'center'
      c.textBaseline = 'bottom'
      c.fillStyle = '#ffffffdf'
      c.fillText(
        hasRaster
          ? '© OpenStreetMap contributors'
          : 'OpenFreeMap  © OpenMapTiles  ·  Data from OpenStreetMap',
        w / 2,
        h - 2 * size,
        w * 0.93,
      )
    }
    if (s.bar) {
      const barY = story.streets?.length ? h - 16 * size : h * 0.966
      const n = Math.min(60, paths.length),
        width = (w * 0.86) / n
      for (let j = 0; j < n; j++) {
        c.fillStyle = '#ffffff45'
        c.fillRect(w * 0.07 + j * width, barY, width - size * 2, size * 2.5)
        c.fillStyle = s.text
        c.fillRect(w * 0.07 + j * width, barY, (width - size * 2) * clamp(t * n - j), size * 2.5)
      }
    }
  }
}
