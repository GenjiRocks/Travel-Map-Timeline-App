import { last, type Trip, type Point } from '../types'
import { distance, km, simplify } from './distanceCalculator'
export function roadCandidate(t: Trip) {
  return (
    !t.road &&
    t.mode !== 'Flight' &&
    t.mode !== 'Train' &&
    t.mode !== 'Walking' &&
    t.mode !== 'Cycling' &&
    (t.gap || t.points.length === 2)
  )
}
export async function reconstruct(t: Trip, endpoint: string, signal: AbortSignal): Promise<Trip> {
  const a = t.points[0],
    b = last(t.points)
  const url = new URL(endpoint)
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
  )
    throw Error('Use an HTTPS endpoint.')
  url.pathname =
    url.pathname.replace(/\/$/, '') + '/route/v1/driving/' + [a, b].map((p) => p.lng + ',' + p.lat).join(';')
  url.search = 'overview=full&geometries=geojson'
  const res = await fetch(url, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
  })
  if (!res.ok) throw Error('Routing service unavailable.')
  const raw = (await res.json()).routes?.[0]?.geometry?.coordinates
  if (!Array.isArray(raw) || raw.length > 100000 || raw.length < 2) throw Error('Missing route.')
  const path: Point[] = raw.map(([lng, lat], i) => {
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90)
      throw Error('Invalid route.')
    return { lng, lat, day: a.day, time: a.time + ((b.time - a.time) * i) / (raw.length - 1) }
  })
  if (km(a, path[0]) > 5 || km(b, last(path)) > 5) throw Error('Road too far away.')
  const p = [a, ...path, b]
  return { ...t, points: simplify(p), road: true, estimated: t.recorded ? 0 : distance(p) }
}
