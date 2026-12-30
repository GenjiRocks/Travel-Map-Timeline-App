import { JSONParser } from '@streamparser/json'
import { MAX_FILE_SIZE_MB } from '../config'
import type { Point, Coord, Mode } from '../types'
import { detectTrips, type Activity } from './tripDetector'
type RecordData = Record<string, any>
export function validate(file: File) {
  if (!/\.json$/i.test(file.name)) throw Error('Choose a .json file exported from Google Maps Timeline.')
  if (!file.size) throw Error('This file is empty. Choose a Timeline export with location history.')
  if (file.size > MAX_FILE_SIZE_MB * 1024 ** 2)
    throw Error('This file exceeds the ' + MAX_FILE_SIZE_MB + ' MB limit.')
}
export function coordinates(v: any, depth = 0): Coord | undefined {
  if (!v || depth > 6) return
  if (typeof v === 'string') {
    const m = v
      .trim()
      .match(/^(?:geo:)?\s*(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)\s*°?(?:,[-.\d]+)?$/i)
    if (m) return coordinates({ lat: +m[1], lng: +m[2] })
  } else if (typeof v === 'object') {
    if ((v.accuracy ?? v.accuracyMeters ?? 0) > 150) return
    const lat = v.latitude ?? v.lat ?? (v.latitudeE7 ?? v.latE7) / 1e7
    const lng = v.longitude ?? v.lng ?? v.lon ?? (v.longitudeE7 ?? v.lngE7) / 1e7
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)
      return { lat, lng }
    return coordinates(
      v.point ?? v.position ?? v.latLng ?? v.LatLng ?? v.location ?? v.placeLocation ?? v.waypoint,
      depth + 1,
    )
  }
}
function stamp(raw: any) {
  if (typeof raw === 'string' && !/^\d+$/.test(raw))
    return Date.parse(/^\d{4}-\d\d-\d\dT[\d:.]+$/.test(raw) ? raw + 'Z' : raw)
  const n = Number(raw)
  return n > 0 && n < 1e11 ? n * 1000 : n
}
function point(v: any, raw: any, offset = 0): Point | undefined {
  const c = coordinates(v),
    time = stamp(raw)
  if (!c || !Number.isFinite(time) || time <= 0 || time >= 253402214400000) return
  const day =
    typeof raw === 'string' && /^\d{4}-\d\d-\d\d/.test(raw) && !offset
      ? raw.slice(0, 10)
      : new Date(time + offset * 60000).toISOString().slice(0, 10)
  return { ...c, time, day }
}
function mode(v: unknown): Mode {
  const s = String(v).toLowerCase()
  return /fly|flight|airplane|aircraft/.test(s)
    ? 'Flight'
    : /walk|foot|run|hik/.test(s)
      ? 'Walking'
      : /bicy|cycl|biking/.test(s)
        ? 'Cycling'
        : /train|rail|subway|metro|tram/.test(s)
          ? 'Train'
          : /car|driv|vehicle|motor|bus|taxi|passenger/.test(s)
            ? 'Driving'
            : 'Other'
}
const list = (v: any): RecordData[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [])
export async function parseTimeline(
  file: File,
  progress = (n: number) => {
    void n
  },
) {
  validate(file)
  const activities: Activity[] = [],
    samples: Point[] = [],
    sensitive: Coord[] = []
  function read(v: RecordData) {
    const a = v.activitySegment ?? (Array.isArray(v.activity) ? undefined : v.activity),
      visit = v.placeVisit ?? v.visit
    const d = a?.duration ?? visit?.duration ?? v.duration ?? v
    const start =
      d.startTime ??
      d.startTimestamp ??
      d.startTimestampMs ??
      v.timestamp ??
      v.timestampMs ??
      v.position?.timestamp ??
      v.position?.timestampMs ??
      v.time ??
      a?.startTime
    const end = d.endTime ?? d.endTimestamp ?? d.endTimestampMs ?? a?.endTime
    const zone = /([+-])(\d{2}):(\d{2})$/.exec(String(start))
    const fromIso = zone ? (zone[1] === '-' ? -1 : 1) * (+zone[2] * 60 + +zone[3]) : 0
    const so = Number(v.startTimeTimezoneUtcOffsetMinutes ?? fromIso) || 0,
      eo =
        Number(
          v.endTimeTimezoneUtcOffsetMinutes ??
            (typeof end === 'string' && /[+-]\d\d:\d\d$/.test(end) ? 0 : so),
        ) || 0
    const add = (p?: Point) => {
      if (p) samples.push(p)
    }
    if (a) {
      const from = point(a.startLocation ?? a.start, start, so),
        to = point(a.endLocation ?? a.end, end, eo)
      const w = list(a.simplifiedRawPath?.points ?? a.waypointPath?.waypoints ?? a.transitPath?.transitStops)
      const path = w
        .map((p, i) =>
          point(
            p,
            p.timestamp ??
              p.timestampMs ??
              stamp(start) + ((stamp(end) - stamp(start)) * (i + 1)) / (w.length + 1),
          ),
        )
        .filter(Boolean) as Point[]
      const s = stamp(start),
        e = stamp(end)
      if (s > 0 && e > s && Number.isFinite(e))
        activities.push({
          s,
          e,
          from,
          to,
          path,
          mode: mode(
            a.activityType ??
              a.topCandidate?.type ??
              a.topCandidate?.activityType ??
              a.type ??
              a.activities?.[0]?.activityType,
          ),
          km:
            Number(a.distanceMeters ?? a.distance ?? a.waypointPath?.distanceMeters ?? v.distanceMeters) /
            1000,
        })
      else {
        add(from)
        path.forEach(add)
        add(to)
      }
    }
    if (visit) {
      const loc = visit.topCandidate ?? visit
      const p = point(loc, start, so)
      add(p)
      add(point(loc, end, eo))
      if (p && /home|work/i.test(String(loc.semanticType ?? visit.placeType))) sensitive.push(p)
    }
    const path = list(v.timelinePath ?? a?.timelinePath)
    path.forEach((p, i) => {
      const t =
        p.time ??
        p.timestamp ??
        p.timestampMs ??
        stamp(start) +
          (p.durationMinutesOffsetFromStartTime != null
            ? Number(p.durationMinutesOffsetFromStartTime) * 60000
            : ((stamp(end) - stamp(start)) * i) / Math.max(1, path.length - 1))
      add(point(p, t, typeof t === 'string' && /[+-]\d\d:\d\d$/.test(t) ? 0 : so))
    })
    if ((!a && !visit) || v.position || v.latitudeE7 != null) add(point(v, start, so))
  }
  const parser = new JSONParser({
    paths: [
      '$.*',
      '$.locations.*',
      '$.rawSignals.*',
      '$.semanticSegments.*',
      '$.timelineObjects.*',
      '$.timelinePath.*',
    ],
    keepStack: false,
  })
  // Top-level array entries and members of known Timeline collections.
  parser.onValue = ({ value, parent, key }) => {
    if (Array.isArray(parent) && value && typeof value === 'object' && !Array.isArray(value)) {
      read(value)
      if (typeof key === 'number') delete parent[key]
    }
  }
  const chunkSize = 256 * 1024
  let bytes = 0
  try {
    while (bytes < file.size) {
      const value = new Uint8Array(await file.slice(bytes, bytes + chunkSize).arrayBuffer())
      parser.write(
        !bytes && value[0] === 239 && value[1] === 187 && value[2] === 191 ? value.subarray(3) : value,
      )
      bytes += value.length
      progress(bytes / file.size)
    }
    if (!parser.isEnded) parser.end()
  } catch {
    throw Error('Invalid or incomplete JSON. Export your Timeline again and choose the original .json file.')
  }
  const trips = detectTrips(activities, samples)
  if (!trips.length)
    throw Error(
      'No usable journeys found. Choose a Timeline export with at least two distinct, timestamped locations.',
    )
  return { trips, sensitive }
}
