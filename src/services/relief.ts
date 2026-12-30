import type { Trip } from '../types'
import { wrap } from './distanceCalculator'
import { resource } from './atlasCache'

export type ReliefTile = { west: number; north: number; image: ImageBitmap }
const columns = 24,
  rows = 12,
  side = 360 / columns

// Decode a bounded set of tiles from a single local file. Indexing is entirely
// on-device, even when the trip crosses multiple countries or the date line.
export async function reliefSource(low: boolean) {
  const response = await resource('relief.bin')
  if (!response.ok) throw Error('Relief unavailable')
  const archive = await response.blob()
  const index = new DataView(await archive.slice(0, columns * rows * 4).arrayBuffer())
  let offset = index.byteLength
  const pieces = Array.from({ length: columns * rows }, (_, i) => {
    const length = index.getUint32(i * 4, true)
    const piece = archive.slice(offset, offset + length, 'image/webp')
    offset += length
    return piece
  })
  const cache = new Map<number, Promise<ReliefTile>>()
  return async (trips: Trip[]) => {
    const scores = new Map<number, number>()
    for (const { points } of trips) {
      const step = Math.max(1, Math.floor(points.length / 24))
      for (let i = 0; i < points.length; i += step) {
        const p = points[i],
          x = (wrap(p.lng) + 180) / side,
          y = (90 - p.lat) / side
        for (let j = Math.max(0, Math.floor(y - 1)); j <= Math.min(rows - 1, Math.floor(y + 1)); j++) {
          for (let k = Math.floor(x - 1); k <= Math.floor(x + 1); k++) {
            const id = j * columns + ((k + columns) % columns)
            if (!pieces[id].size) continue
            const d = Math.hypot(k + 0.5 - x, j + 0.5 - y)
            scores.set(id, (scores.get(id) || 0) + 1 / (0.05 + d * d))
          }
        }
      }
    }
    const ids = [...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)!).slice(0, low ? 5 : 12)
    for (const id of cache.keys()) if (!ids.includes(id)) cache.delete(id)
    return Promise.all(
      ids.map((id) => {
        if (!cache.has(id))
          cache.set(
            id,
            createImageBitmap(pieces[id]).then((image) => ({
              image,
              west: (id % columns) * side - 180,
              north: 90 - Math.floor(id / columns) * side,
            })),
          )
        return cache.get(id)!
      }),
    )
  }
}
