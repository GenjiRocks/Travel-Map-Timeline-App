// Rebuild local map assets from public geographic datasets (see README).
import fs from 'node:fs'
import sharp from 'sharp'
import { mesh, feature } from 'topojson-client'
import { geoPath, geoIdentity } from 'd3-geo'
import shapefile from 'shapefile'
import { gzipSync } from 'node:zlib'
const base = process.argv[2] + '/',
  out = 'public/maps/'
const world = JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-10m.json'))
const country = mesh(world, world.objects.countries, (a, b) => a !== b)
const land = feature(world, world.objects.land)
const roads = await shapefile.read(base + 'ne_10m_roads.shp')
const lines = roads.features.filter((f) => f.properties.featurecla === 'Road' && f.properties.scalerank < 8)
const mapLines = lines.flatMap((f) =>
  f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates,
)
function write(name, data) {
  fs.writeFileSync(out + name + '.gz', gzipSync(data, { level: 9 }))
}
const adm = new Map(
  fs
    .readFileSync(base + 'admin1CodesASCII.txt', 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split('\t').slice(0, 2)),
)
const cities = fs
  .readFileSync(base + 'cities1000.txt', 'utf8')
  .trim()
  .split('\n')
  .map((l) => l.split('\t'))
  .filter((x) => x[7] !== 'PPLX' && !x[7].endsWith('H'))
  .map((x) =>
    [x[1], (+x[4]).toFixed(3), (+x[5]).toFixed(3), x[8], adm.get(x[8] + '.' + x[10]) || '', x[14]].join('\t'),
  )
write('cities', cities.join('\n'))
const sites = await shapefile.read(base + 'ne_10m_geography_regions_points.shp', undefined, {
  encoding: 'utf-8',
})
write(
  'landmarks',
  JSON.stringify(
    sites.features
      .filter((f) => f.properties.name)
      .map((f) => [...f.geometry.coordinates, f.properties.name_en || f.properties.name]),
  ),
)
const linesFrom = async (name) =>
  (await shapefile.read(base + name + '.shp')).features
    .filter((f) => f.geometry)
    .flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates))
const rivers = await linesFrom('ne_10m_rivers_lake_centerlines')
const states = await linesFrom('ne_10m_admin_1_states_provinces_lines')
const parts = []
for (const [k, group] of [
  mesh(world, world.objects.land).coordinates,
  country.coordinates,
  mapLines,
  rivers,
  states,
].entries()) {
  for (const l of group) {
    let path = [],
      prev = ''
    for (const [x, y] of l) {
      const p = [Math.round(x * 1000), Math.round(y * 1000)]
      if (p.join() != prev) path.push(...p)
      prev = p.join()
    }
    if (path.length >= 4) parts.push(new Int32Array([k, path.length, ...path]))
  }
}
write('lines', Buffer.concat(parts.map((p) => Buffer.from(p.buffer))))
fs.writeFileSync(
  out + 'world.json',
  JSON.stringify(
    feature(
      JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-110m.json')),
      JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-110m.json')).objects.countries,
    ),
  ),
)
for (const [name, left, top, span, width] of [
  ['europe', -24, 60, 50, 3000],
  ['earth', -180, 90, 360, 5400],
]) {
  const height = width / 2,
    scale = width / span
  const path = geoPath(
    geoIdentity()
      .reflectY(true)
      .scale(scale)
      .translate([-left * scale, top * scale]),
  ).digits(1)
  const svg = Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%"/><path d="${path(land)}" fill="white" fill-rule="evenodd"/><path d="${path(country)}" stroke="#999" stroke-width="0.8" fill="none"/></svg>`,
  )
  const mask = await sharp(svg).greyscale().raw().toBuffer()
  async function data(file, w, blur = 0) {
    const s = sharp(base + file, { limitInputPixels: false })
      .extract({
        left: Math.round(((left + 180) * w) / 360),
        top: Math.round(((90 - top) * w) / 360),
        width: Math.round((span * w) / 360),
        height: Math.round((span * w) / 720),
      })
      .resize(width, height, { fit: 'fill' })
      .greyscale()
    if (blur) s.blur(blur)
    return s.raw().toBuffer()
  }
  const relief = await data('GRAY_HR_SR_OB_DR.tif', 21600)
  const light = await data('night.jpg', 13500)
  const haze = await sharp(light, { raw: { width, height, channels: 1 } })
    .blur(6)
    .greyscale()
    .raw()
    .toBuffer()
  const buf = Buffer.alloc(width * height * 3)
  let seed = 3
  for (let i = 0; i < mask.length; i++) {
    const r = relief[i],
      l = light[i] / 255,
      glow = haze[i] / 255
    seed = (seed * 16807) % 2147483647
    const grain = seed / 2147483647
    const t = Math.max(-25, Math.min(75, (r - 155) * 0.97)) + (grain - 0.5) * 7
    const f = mask[i] / 255
    const edge = mask[i] !== 255 && mask[i] !== 0 ? 1 : 0
    const a = l ** 1.25 * (0.18 + grain ** 3 * 1.5) + glow * 0.28
    const color = [4 + f * (16 + t * 0.7) + a * 255, 14 + f * (32 + t) + a * 172, 31 + f * (24 + t) + a * 87]
    for (let j = 0; j < 3; j++) buf[3 * i + j] = Math.max(1, Math.min(255, color[j] + edge * (6 + j * 8)))
  }
  await sharp(buf, { raw: { width, height, channels: 3 } })
    .webp({ quality: name === 'europe' ? 94 : 87 })
    .toFile(out + name + '.webp')
}
