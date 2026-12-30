import { km } from '../services/distanceCalculator'
import { useMemo, useState, useEffect } from 'react'
import { FileJson, Trash2 } from 'lucide-react'
import { type Project, type Story, type Trip } from '../types'
import { defaults, type Settings, modes, colorFor } from '../config'
import { Dashboard, matches, type Filters } from './Dashboard'
import { Preview } from './Preview'
import { SettingsPanel } from './Settings'
import { PrivacySettings, type PrivacyOptions } from './PrivacySettings'
import { frequent, intersects } from '../services/statistics'
import { Export } from './Export'
import { releaseAtlas } from '../services/mapService'
import './editor.css'
export default function Editor({ project, clear }: { project: Project; clear: () => void }) {
  const [streets, setStreets] = useState<NonNullable<Story['streets']>>([])
  const [s, set] = useState({ ...defaults, low: matchMedia('(max-width: 720px)').matches })
  const [f, filter] = useState<Filters>({
    period: 'All dates',
    start: '',
    end: '',
    modes: [...modes],
    min: 0,
    commutes: false,
  })
  const [excluded, skip] = useState(new Set<number>()),
    [colors, paint] = useState<Story['colors']>(() =>
      Object.fromEntries(project.trips.map((t) => [t.id, colorFor(t.id)])),
    ),
    [labels, setLabels] = useState<Story['labels']>({})
  const [privacy, setPrivacy] = useState<PrivacyOptions>({ home: false, frequent: false, zones: [] })
  const [routes, setRoutes] = useState<Record<number, Trip>>({}),
    [busy, block] = useState(false)
  useEffect(() => () => releaseAtlas(), [])
  const years = useMemo(
    () => [...new Set(project.trips.map((t) => t.points[0].day.slice(0, 4)))].sort().reverse(),
    [project],
  )
  const zones = useMemo(
    () => [
      ...privacy.zones,
      ...[
        ...(privacy.home ? project.sensitive : []),
        ...(privacy.frequent ? frequent(project.trips) : []),
      ].map((c) => ({ ...c, radius: 1 })),
    ],
    [privacy, project],
  )
  const available = useMemo(
    () =>
      project.trips
        .map((t) => (s.connection === 'Road routing' ? (routes[t.id] ?? t) : t))
        .filter(
          (t) =>
            matches(t, f, s.unit) &&
            (!t.gap || s.connection !== 'Recorded routes only') &&
            !intersects(t, zones),
        ),
    [project, s.connection, s.unit, routes, zones, f],
  )
  const trips = useMemo(() => available.filter((t) => !excluded.has(t.id)), [available, excluded])
  const story = useMemo(
    () => ({
      s,
      trips,
      colors,
      streets,
      labels: Object.fromEntries(
        Object.entries(labels).filter(([, l]) => !zones.some((z) => km(z, l) <= z.radius)),
      ),
    }),
    [s, trips, colors, labels, zones, streets],
  )
  function update(v: Partial<Settings>) {
    if ('low' in v) releaseAtlas()
    set({ ...s, ...v })
  }
  return (
    <main className="workspace">
      <aside className="panel left">
        <div className="file">
          <FileJson />
          <div>
            <strong>{project.name}</strong>
            <small>
              {(project.size / 1024).toLocaleString('en-US', { maximumFractionDigits: 1 })} KB · On device
            </small>
          </div>
        </div>
        <Dashboard
          filters={f}
          change={filter}
          years={years}
          story={story}
          available={available}
          exclude={excluded}
          skip={skip}
          paint={paint}
        />
        <PrivacySettings
          s={s}
          update={update}
          center={project.trips[0].points[0]}
          privacy={privacy}
          setPrivacy={setPrivacy}
          trips={trips}
          roads={(list) => setRoutes({ ...routes, ...Object.fromEntries(list.map((t) => [t.id, t])) })}
        />
        <button className="clear" onClick={clear}>
          <Trash2 />
          Clear My Data
        </button>
      </aside>
      <Preview story={story} blocked={busy} />
      <aside className="panel right">
        <div className="rightScroll">
          <SettingsPanel
            story={{ s, trips, colors, labels, streets }}
            setStreets={setStreets}
            update={update}
            setLabels={setLabels}
          />
        </div>
        <Export story={story} busy={block} setStreets={setStreets} />
      </aside>
    </main>
  )
}
