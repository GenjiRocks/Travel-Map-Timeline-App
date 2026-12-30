// Optional rebuild of the close-up vector layers from Natural Earth 1:10m.
import shapefile from 'shapefile'
import { gzipSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const parts = []
function addLine(kind, coords) {
  const data = []
  for (const [lng, lat] of coords) {
    const x = Math.round(lng * 1000),
      y = Math.round(lat * 1000)
    if (x !== data.at(-2) || y !== data.at(-1)) data.push(x, y)
  }
  if (data.length >= 4) parts.push(Buffer.from(new Int32Array([kind, data.length, ...data]).buffer))
}
for (const name of ['roads', 'urban_areas']) {
  const src = await shapefile.open(process.argv[2] + '/ne_10m_' + name + '.shp')
  while (true) {
    const { value, done } = await src.read()
    if (done) break
    if (!value.geometry) continue
    const { type, coordinates } = value.geometry
    if (name === 'roads') {
      if (value.properties.featurecla !== 'Road' || value.properties.scalerank < 8) continue
      for (const line of type === 'LineString' ? [coordinates] : coordinates) addLine(6, line)
    } else {
      for (const poly of type === 'Polygon' ? [coordinates] : coordinates)
        for (const ring of poly) addLine(5, ring)
    }
  }
}
writeFileSync('public/maps/detail.gz', gzipSync(Buffer.concat(parts), { level: 9 }))
