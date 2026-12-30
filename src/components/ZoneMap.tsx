import { resource } from '../services/atlasCache'
import { useEffect, useRef, useState } from 'react'
import { Map as MapLibre, Marker, LngLatBounds, type GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { Coord, Trip } from '../types'
import { wrap } from '../services/distanceCalculator'

export default function ZoneMap({
  center,
  trips,
  select,
}: {
  center: Coord
  trips: Trip[]
  select: (v: string) => void
}) {
  const el = useRef<HTMLDivElement>(null),
    [error, setError] = useState(false)
  useEffect(() => {
    let map: MapLibre | undefined,
      alive = true,
      frame = 0
    try {
      const bounds = new LngLatBounds()
      const features = trips.map((t) => {
        let lon = center.lng
        const coordinates = t.points.map((p) => {
          lon += wrap(p.lng - lon)
          bounds.extend([lon, p.lat])
          return [lon, p.lat]
        })
        return {
          type: 'Feature' as const,
          properties: {},
          geometry: { type: 'LineString' as const, coordinates },
        }
      })
      map = new MapLibre({
        container: el.current!,
        center: [center.lng, center.lat],
        zoom: 5,
        attributionControl: false,
        style: {
          version: 8,
          sources: {
            earth: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
            routes: { type: 'geojson', data: { type: 'FeatureCollection', features }, lineMetrics: true },
          },
          layers: [
            { id: 'sea', type: 'background', paint: { 'background-color': '#14293a' } },
            {
              id: 'land',
              type: 'fill',
              source: 'earth',
              paint: { 'fill-color': '#1e1d1a', 'fill-outline-color': '#b07ea8' },
            },
            {
              id: 'trails',
              type: 'line',
              source: 'routes',
              paint: { 'line-width': 4, 'line-color': '#9c5c19' },
            },
            {
              id: 'highlight',
              type: 'line',
              source: 'routes',
              paint: { 'line-width': 2.2, 'line-color': '#e8941c' },
            },
          ],
        },
      })
      const marker = new Marker({ color: '#e8941c' }).setLngLat([center.lng, center.lat]).addTo(map)
      const current = map
      if (!bounds.isEmpty()) current.fitBounds(bounds, { padding: 32, duration: 0, maxZoom: 14 })
      map.on('load', async () => {
        try {
          const world = await (await resource('world.json')).json()
          if (!alive) return
          ;(current.getSource('earth') as GeoJSONSource).setData(world)
          if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
            let previous = 0
            function sweep(time: number) {
              if (!alive) return
              if (time - previous > 70) {
                previous = time
                current.setPaintProperty('highlight', 'line-gradient', [
                  'step',
                  ['line-progress'],
                  '#f4b042',
                  (time % 4500) / 4500,
                  'rgba(0,0,0,0)',
                ])
              }
              frame = requestAnimationFrame(sweep)
            }
            frame = requestAnimationFrame(sweep)
          }
        } catch {
          if (alive) setError(true)
        }
      })
      map.on('click', (e) => {
        marker.setLngLat(e.lngLat)
        select(e.lngLat.lat.toFixed(5) + ', ' + e.lngLat.wrap().lng.toFixed(5))
      })
      map.on('error', () => {
        if (alive) setError(true)
      })
    } catch {
      setError(true)
    }
    return () => {
      alive = false
      cancelAnimationFrame(frame)
      map?.remove()
    }
  }, [center, trips, select])
  return error ? (
    <p>WebGL is unavailable. Enter coordinates below.</p>
  ) : (
    <div ref={el} className="h-48 rounded-lg" />
  )
}
