import { parseTimeline } from '../services/timelineParser'
import { cityIndex } from '../services/reverseGeocoding'
import { last } from '../types'
self.onmessage = async ({ data: file }) => {
  try {
    const data = await parseTimeline(file, (n) => postMessage({ progress: n }))
    postMessage({ phase: 'Identifying places' })
    try {
      const lookup = await cityIndex()
      for (const t of data.trips) {
        t.from = lookup(t.points[0])
        t.to = lookup(last(t.points))
      }
    } catch {
      postMessage({ phase: 'Using coordinates without place names' })
    }
    postMessage({ data })
  } catch (e) {
    postMessage({ error: e instanceof Error ? e.message : 'Unable to read this file.' })
  }
}
