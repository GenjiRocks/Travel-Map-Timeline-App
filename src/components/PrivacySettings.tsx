import { lazy, Suspense, useState, useRef, useEffect } from 'react'
import { ShieldCheck, Route, X } from 'lucide-react'
import { Check, Section, Select } from './Fields'
import type { Zone, Coord, Trip } from '../types'
import type { Settings } from '../config'
import { coordinates } from '../services/timelineParser'
import { reconstruct, roadCandidate } from '../services/routeReconstruction'
const Map = lazy(() => import('./ZoneMap'))
export type PrivacyOptions = { home: boolean; frequent: boolean; zones: Zone[] }
type Props = {
  center: Coord
  privacy: PrivacyOptions
  setPrivacy: (p: PrivacyOptions) => void
  s: Settings
  update: (v: Partial<Settings>) => void
  trips: Trip[]
  roads: (r: Trip[]) => void
}
export function PrivacySettings({ center, privacy: p, setPrivacy, s, update, trips, roads }: Props) {
  const [pos, setPos] = useState(''),
    [radius, setRadius] = useState(1),
    [map, setMap] = useState(false)
  const [endpoint, setEndpoint] = useState(''),
    [consent, setConsent] = useState(false),
    [message, msg] = useState(''),
    [active, start] = useState(false)
  const task = useRef<AbortController>(null)
  useEffect(() => () => task.current?.abort(), [])
  useEffect(() => {
    task.current?.abort()
    setConsent(false)
  }, [endpoint, p, s.connection, trips])
  const coord = coordinates(pos)
  const candidates = trips.filter(roadCandidate)
  async function route() {
    const controller = new AbortController()
    task.current = controller
    start(true)
    const result = []
    try {
      for (const t of candidates) {
        msg('Routing ' + (result.length + 1) + ' of ' + candidates.length)
        result.push(await reconstruct(t, endpoint, controller.signal))
      }
      msg('Roads loaded. Check the reconstructed routes before exporting.')
    } catch {
      msg('Routing stopped. Remaining connections are approximate.')
    } finally {
      if (result.length && !controller.signal.aborted) roads(result)
      start(false)
      setConsent(false)
    }
  }
  return (
    <>
      <Section name="Missing routes" icon={<Route />}>
        <Select
          name="Reconstruction"
          items={['Recorded routes only', 'Smooth connections', 'Road routing']}
          value={s.connection}
          on={(connection) => update({ connection })}
        />
        <p>
          Connections across gaps are approximate. Recorded routes only omits inferred trips between sparse
          samples.
        </p>
        <Check
          name="Include estimated distance"
          value={s.estimates}
          on={(estimates) => update({ estimates })}
        />
        {s.connection === 'Road routing' && (
          <>
            <label>
              OSRM base URL
              <input
                type="url"
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder="https://your-router.example"
              />
            </label>
            <p>
              {candidates.length} eligible connections. This sends their endpoints to the service above for
              driving directions. Until loaded, gaps use direct connections.
            </p>
            <Check name="I consent to sharing these coordinates" value={consent} on={setConsent} />
            {active ? (
              <button onClick={() => task.current?.abort()}>Cancel routing</button>
            ) : (
              <button disabled={!consent || !endpoint || !candidates.length} onClick={route}>
                Request road routes
              </button>
            )}
            <p role="status">{message}</p>
          </>
        )}
      </Section>
      <Section name="Privacy" icon={<ShieldCheck />}>
        <p>Maps are offline by default. Zones remove entire journeys that touch them.</p>
        <Check name="Hide home & work tags" value={p.home} on={(home) => setPrivacy({ ...p, home })} />
        <Check
          name="Hide frequent stops"
          value={p.frequent}
          on={(frequent) => setPrivacy({ ...p, frequent })}
        />
        <p>
          Home and work require Timeline tags. Frequent stops use three or more days. Both apply a 1 km
          radius.
        </p>
        <Check name="Hide travel dates" value={!s.dates} on={(v) => update({ dates: !v })} />
        {p.zones.map((z, i) => (
          <div key={i} className="flex justify-between">
            Zone {i + 1} · {z.radius} km{' '}
            <button
              aria-label="Remove zone"
              onClick={() => setPrivacy({ ...p, zones: p.zones.filter((v) => v !== z) })}
            >
              <X />
            </button>
          </div>
        ))}
        <button onClick={() => setMap(!map)}>{map ? 'Close map' : 'Pick zone on map'}</button>
        {map && (
          <Suspense fallback="Loading map…">
            <Map center={center} trips={trips} select={setPos} />
          </Suspense>
        )}
        <input
          aria-label="Privacy zone coordinates"
          placeholder="Latitude, longitude"
          value={pos}
          onChange={(e) => setPos(e.target.value)}
        />
        <Select
          name="Radius (km)"
          items={[0.25, 0.5, 1, 2, 5, 10, 25]}
          value={radius}
          on={(n) => setRadius(+n)}
        />
        <button
          disabled={!coord}
          onClick={() => {
            if (coord) {
              setPrivacy({ ...p, zones: [...p.zones, { ...coord, radius }] })
              setPos('')
            }
          }}
        >
          Add privacy zone
        </button>
      </Section>
    </>
  )
}
