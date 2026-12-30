import { useState } from 'react'
import { ChartNoAxesColumn, CalendarDays, ListFilter, Waypoints } from 'lucide-react'
import { Section, Select, Check } from './Fields'
import { modes, number, units, colorFor } from '../config'
import { last, type Trip, type Story } from '../types'
import { stats } from '../services/statistics'
export type Filters = {
  period: string
  start: string
  end: string
  modes: string[]
  min: number
  commutes: boolean
}
export function matches(t: Trip, f: Filters, unit: string) {
  const date = t.points[0].day
  return (
    (f.period === 'All dates' ||
      (f.period === 'Custom'
        ? (!f.start || date >= f.start) && (!f.end || date <= f.end)
        : date.startsWith(f.period))) &&
    f.modes.includes(t.mode) &&
    units(t.recorded + t.estimated, unit) >= f.min &&
    (!f.commutes || !t.commute)
  )
}
type Props = {
  years: string[]
  filters: Filters
  change: (f: Filters) => void
  available: Trip[]
  story: Story
  exclude: Set<number>
  skip: (ids: Set<number>) => void
  paint: (c: Story['colors']) => void
}
export function Dashboard({
  years,
  filters: f,
  change,
  available,
  story: { s, trips, colors },
  exclude,
  skip,
  paint,
}: Props) {
  const [limit, show] = useState(30)
  const data = stats(trips, s.estimates)
  const fmt = (d: number) => number(d, s.unit) + ' ' + s.unit
  const row = (name: string, value: string | number) => (
    <div key={name} className="row">
      <span>{name}</span>
      <strong>{value}</strong>
    </div>
  )
  return (
    <>
      <Section name="Date range" icon={<CalendarDays />} open>
        <Select
          name=""
          items={['All dates', ...years, 'Custom']}
          value={f.period}
          on={(period) => change({ ...f, period })}
        />
        {f.period === 'Custom' &&
          (['start', 'end'] as const).map((k) => (
            <label key={k}>
              {k === 'start' ? 'From' : 'To'}
              <input type="date" value={f[k]} onChange={(e) => change({ ...f, [k]: e.target.value })} />
            </label>
          ))}
        {data.start && (
          <p>
            {data.start} – {data.end}
          </p>
        )}
      </Section>
      <Section name="Travel statistics" icon={<ChartNoAxesColumn />} open>
        <div className="stat">
          <small>{data.estimated && s.estimates ? 'Estimated total' : 'Recorded total'}</small>
          <b>
            {number(data.total, s.unit)} <span>{s.unit}</span>
          </b>
          <div className="flex justify-between">
            {[
              [trips.length, 'Trips'],
              [data.cities, 'Cities'],
              [data.countries, 'Countries'],
            ].map(([n, label]) => (
              <div key={label}>
                <strong>{n}</strong>
                <small>{label}</small>
              </div>
            ))}
          </div>
        </div>
        {row('Recorded', fmt(data.recorded))}
        {row('Estimated' + (s.estimates ? '' : ' (off)'), fmt(data.estimated))}
        <details className="more">
          <summary>View breakdown</summary>
          <div className="sectionBody">
            {row('Longest journey', fmt(data.longest))}
            {row('Travel days', data.days)}
            {row('States / regions', data.states)}
            {row('Most visited', data.most ?? '—')}
            <h4>Transportation</h4>
            {Object.entries(data.modes).map(([k, v]) => row(k, fmt(v)))}
            <h4>Monthly distance</h4>
            {Object.entries(data.months).map(([k, v]) => row(k, fmt(v)))}
            <p>Locations use nearby GeoNames towns and may be approximate. Missing data may reduce counts.</p>
          </div>
        </details>
      </Section>
      <Section name="Trip filters" icon={<ListFilter />}>
        {modes.map((v) => (
          <Check
            key={v}
            name={v}
            value={f.modes.includes(v)}
            on={(on) => change({ ...f, modes: on ? [...f.modes, v] : f.modes.filter((m) => m !== v) })}
          />
        ))}
        <label>
          Minimum distance ({s.unit})
          <input
            type="number"
            min="0"
            value={f.min || ''}
            placeholder="0"
            onChange={(e) => change({ ...f, min: Math.max(0, +e.target.value) })}
          />
        </label>
        <Check
          name="Exclude repetitive commutes"
          value={f.commutes}
          on={(commutes) => change({ ...f, commutes })}
        />
      </Section>
      <Section name={'Trips (' + trips.length + '/' + available.length + ')'} icon={<Waypoints />} open>
        <div className="flex gap-4">
          <button onClick={() => skip(new Set())}>Select all</button>
          <button onClick={() => skip(new Set([...exclude, ...available.map((t) => t.id)]))}>
            Deselect all
          </button>
        </div>
        <div className="triplist">
          {available.slice(0, limit).map((t, i) => (
            <div key={t.id} className="trip">
              <input
                aria-label={'Include trip ' + (t.id + 1)}
                type="checkbox"
                checked={!exclude.has(t.id)}
                onChange={() => {
                  const n = new Set(exclude)
                  if (n.has(t.id)) n.delete(t.id)
                  else n.add(t.id)
                  skip(n)
                }}
              />
              <div>
                <strong>
                  {t.from && t.to ? t.from.city + ' → ' + t.to.city : t.mode + ' · ' + t.points[0].day}
                </strong>
                <small>
                  {t.mode} · {fmt(t.recorded + t.estimated)}
                  {t.gap && !t.road ? ' · Approx.' : ''}
                </small>
                <small>
                  {t.points[0].day}
                  {last(t.points).day !== t.points[0].day ? ' – ' + last(t.points).day : ''}
                </small>
              </div>
              <input
                type="color"
                aria-label={'Trip ' + (t.id + 1) + ' colour'}
                value={colors[t.id] ?? colorFor(i)}
                onChange={(e) => paint({ ...colors, [t.id]: e.target.value })}
              />
            </div>
          ))}
        </div>
        {limit < available.length && <button onClick={() => show(limit + 30)}>More trips</button>}
      </Section>
    </>
  )
}
