import { it, expect } from 'vitest'
import { parseTimeline } from '../src/services/timelineParser'
import { activityInput } from './input'
export const file = (s: string) => new File([s], 'test.json')
it('parses synthetic data', async () => {
  const { trips } = await parseTimeline(file(activityInput()))
  expect(trips.map((t) => t.mode)).toEqual(['Train', 'Flight', 'Driving'])
  expect(trips.reduce((n, t) => n + t.recorded, 0)).toBe(36)
})
import { km, greatCircle, wrap } from '../src/services/distanceCalculator'
import { stats, intersects } from '../src/services/statistics'
import { animation } from '../src/engine/animationEngine'
import { defaults, dimensions, MAX_FILE_SIZE_MB } from '../src/config'
import { validate, coordinates } from '../src/services/timelineParser'
import { vi } from 'vitest'
import { webConfig } from '../src/services/videoEncoder'
const parse = (v: unknown) => parseTimeline(file(JSON.stringify(v)))
const a = { latitudeE7: 125000000, longitudeE7: 770000000 },
  b = { lat: 12.51, lng: 77.01 }
const raw = [
  { ...a, timestampMs: '1609416000000' },
  { ...a, timestampMs: '1609416100000' },
  { ...b, timestampMs: '1609416500000' },
]
it('accepts legacy E7, raw signals, top-level arrays and overlapping sources', async () => {
  const { trips } = await parse({
    locations: raw,
    rawSignals: raw,
    timelineObjects: [
      {
        activitySegment: {
          startLocation: a,
          endLocation: b,
          duration: { startTimestampMs: raw[0].timestampMs, endTimestampMs: raw[2].timestampMs },
          distance: 1820,
          activityType: 'WALKING',
        },
      },
    ],
  })
  expect(trips).toHaveLength(1)
  expect(trips[0].recorded).toBe(1.82)
  expect(trips[0].estimated).toBe(0)
  expect(trips[0].mode).toBe('Walking')
  const { trips: other } = await parse(raw)
  expect(other[0].estimated).toBeCloseTo(1.55, 1)
  const d = await parse({
    rawSignals: raw.map((v) => ({ position: { LatLng: v, timestamp: v.timestampMs } })),
  })
  expect(d.trips[0].points).toHaveLength(2)
})
it('respects time zone offsets, missing paths, nearby days, and commutes', async () => {
  const data = await parse({
    semanticSegments: ['2024-12-31', '2025-01-01', '2025-01-02'].map((day) => ({
      startTime: day + 'T01:30:00+05:30',
      endTime: day + 'T02:00:00+05:30',
      activity: {
        start: { latLng: 'geo:12.5,77' },
        end: { latLng: '12.51°, 77.01°' },
        topCandidate: { type: 'IN_PASSENGER_VEHICLE' },
      },
    })),
  })
  const drives = data.trips.filter((t) => !t.gap)
  expect(drives).toHaveLength(3)
  expect(drives.every((t) => t.commute && t.mode === 'Driving')).toBe(true)
  expect(stats(drives).months).toHaveProperty('2024-12')
  expect(stats(drives).days).toBe(3)
  expect(data.trips.filter((t) => t.gap)).toHaveLength(2)
  expect(intersects(drives[0], [{ lat: 12.505, lng: 77.005, radius: 0.1 }])).toBe(true)
})
it('ignores impossible jumps and bad accuracy', async () => {
  expect(coordinates({ lat: 91, lng: 2 })).toBeUndefined()
  expect(coordinates({ lat: 1, lng: 2, accuracyMeters: 300 })).toBeUndefined()
  const t = await parse({ locations: [...raw, { lat: -10, lng: -72, timestampMs: 1609416200000 }] })
  expect(t.trips[0].estimated).toBeLessThan(2)
})
it('follows a short dateline arc with continuous camera and counter', async () => {
  const a = { lat: 35, lng: 177 },
    b = { lat: 34, lng: -177 }
  expect(Math.abs(greatCircle(a, b, 0.5).lng)).toBeGreaterThan(179)
  const { trips } = await parse([
    {
      startTime: '2025-03-22T20:00:00+12:00',
      endTime: '2025-03-22T00:00:00-10:00',
      activity: { start: a, end: b, topCandidate: { type: 'FLYING' } },
    },
  ])
  expect(trips[0].mode).toBe('Flight')
  const { frame, totals } = animation({ s: defaults, colors: {}, labels: {}, trips }, 9 / 16)
  let prev = frame(0)
  for (let i = 1; i <= 900; i++) {
    const v = frame(i / 900)
    expect(v.count).toBeGreaterThanOrEqual(prev.count)
    expect(Math.abs(v.cam.x - prev.cam.x)).toBeLessThan(0.2)
    expect(v.cam.span).toBeLessThan(12)
    prev = v
  }
  expect(prev.count).toBeCloseTo(km(a, b))
  expect(prev.count).toBe(totals.total)
  expect(wrap(prev.marker.x)).toBeCloseTo(-177)
})
it.each(['', '{}', '[]', '{"a":', 'oops', '{"locations":[],"__proto__":{"a":1}}', '{"locations":[]}}'])(
  'rejects invalid or unsupported input %s',
  async (s) => {
    await expect(parseTimeline(file(s))).rejects.toThrow()
  },
)
it('enforces size and extension', () => {
  expect(() => validate({ name: 'a.json', size: MAX_FILE_SIZE_MB * 1024 ** 2 + 1 } as File)).toThrow(
    /exceeds/,
  )
  expect(() => validate(new File(['{}'], 'x.jpg'))).toThrow(/json/)
})
it.each([5, 10, 20])(
  'streams a %i MiB synthetic export',
  async (n) => {
    const start = '{"locations":[' + raw.map((p) => JSON.stringify(p)).join(',')
    const entry = ',' + JSON.stringify(raw[2])
    const bytes = n * 1024 * 1024
    const data = (start + entry.repeat(Math.floor((bytes - start.length - 2) / entry.length)) + ']}').padEnd(
      bytes,
    )
    let calls = 0
    const result = await parseTimeline(file(data), () => calls++)
    expect(result.trips.length).toBe(1)
    expect(calls).toBeGreaterThan(1)
  },
  30000,
)
it('handles absent codecs and low resolution settings', async () => {
  vi.stubGlobal('VideoEncoder', undefined)
  expect(await webConfig(720, 720, 24)).toBeUndefined()
  expect(dimensions({ ...defaults, res: 720, low: true, ratio: '4:5' })).toEqual([720, 900])
  vi.unstubAllGlobals()
})
it('uses legacy visit tags, time offsets and direct paths for missing GPS', async () => {
  const { sensitive, trips } = await parse({
    semanticSegments: [
      {
        startTime: '2026-01-10T23:15:00+05:30',
        endTime: '2026-01-10T23:25:00+05:30',
        visit: { topCandidate: { placeLocation: 'geo:12.5,77', semanticType: 'HOME' } },
      },
      {
        startTime: '2026-01-10T23:25:00+05:30',
        endTime: '2026-01-11T00:25:00+05:30',
        timelinePath: [
          { point: 'geo:12.5,77', durationMinutesOffsetFromStartTime: '0' },
          { point: 'geo:12.9,77.4', durationMinutesOffsetFromStartTime: '60' },
        ],
      },
    ],
  })
  expect(sensitive.length).toBe(1)
  expect(trips[0].points.at(-1)?.day).toBe('2026-01-11')
  expect(trips[0].gap).toBe(true)
  expect(stats(trips, false).total).toBe(0)
})
it('handles legacy activity arrays in locations and estimates missing distances', async () => {
  const { trips } = await parse({ locations: raw.map((r) => ({ ...r, activity: [{ type: 'STILL' }] })) })
  expect(trips[0].estimated).toBeGreaterThan(0)
})
it('camera stays continuous across trip boundaries and ends on recorded distance', async () => {
  const { trips } = await parseTimeline(file(activityInput()))
  const engine = animation({ trips, s: defaults, labels: {}, colors: {} }, 9 / 16)
  let prev = engine.frame(0)
  for (let i = 1; i < 900; i++) {
    const now = engine.frame(i / 899)
    expect(now.count + 1e-8).toBeGreaterThanOrEqual(prev.count)
    expect(Math.abs(prev.cam.x - now.cam.x) / prev.cam.span).toBeLessThan(0.1)
    expect(Math.abs(prev.cam.y - now.cam.y) / prev.cam.span).toBeLessThan(0.1)
    prev = now
  }
  expect(prev.count).toBe(36)
})

import { planStreets } from '../src/services/streetMap'
it('keeps short local journeys on a wider offline map and plans bounded street coverage', async () => {
  const { trips } = await parse(raw)
  const { cam } = animation({ trips, s: defaults, colors: {}, labels: {} }, 9 / 16).frame(0.45)
  expect(cam.span).toBeGreaterThan(0.12)
  const repeated = Array.from({ length: 216 }, () => trips[0])
  const plan = planStreets(repeated, false)
  expect(plan).toEqual(planStreets(trips, false))
  expect(plan.length).toBeGreaterThan(0)
  expect(
    planStreets(
      trips.map((t) => ({ ...t, mode: 'Flight' })),
      false,
    ),
  ).toEqual([])
  const worldwide = repeated.map((t, i) => ({ ...t, points: t.points.map((p) => ({ ...p, lng: i - 180 })) }))
  expect(planStreets(worldwide, false)).toHaveLength(40)
  expect(planStreets(worldwide, true)).toHaveLength(16)
})
