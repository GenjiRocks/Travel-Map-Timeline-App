import { StreetDetail } from './StreetDetail'
import type { StreetTile } from '../services/streetMap'
import { Clapperboard, Palette, SlidersHorizontal, Type, MapPin, Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'
import { themes, type Settings } from '../config'
import { key, type Label, type Story } from '../types'
import { Check, Section, Select } from './Fields'
import { coordinates } from '../services/timelineParser'
export function SettingsPanel({
  story,
  update,
  setLabels,
  setStreets,
}: {
  story: Story
  update: (v: Partial<Settings>) => void
  setStreets: (tiles: StreetTile[]) => void
  setLabels: (v: Story['labels']) => void
}) {
  const { s, trips, labels } = story
  const [custom, setCustom] = useState(![15, 30, 45, 60, 90].includes(s.duration)),
    [name, setName] = useState(''),
    [pos, setPos] = useState(''),
    [limit, setLimit] = useState(30)
  const found = new Map<string, Label>()
  for (const t of trips)
    for (const p of [t.from, t.to]) if (p) found.set(key(p), labels[key(p)] ?? { ...p, name: p.city })
  for (const [id, p] of Object.entries(labels)) if (id.startsWith('custom')) found.set(id, p)
  function toggle(k: keyof Settings, name: string) {
    return <Check name={name} value={!!s[k]} on={(b) => update({ [k]: b })} />
  }
  function slider(k: 'width' | 'glow' | 'zoom' | 'speed', name: string, min: number, max: number, step = 1) {
    return (
      <label>
        {name} · {s[k]}
        <input
          type="range"
          value={s[k]}
          min={min}
          max={max}
          step={step}
          onChange={(e) => update({ [k]: +e.target.value })}
        />
      </label>
    )
  }
  const coords = coordinates(pos)
  return (
    <>
      <Section name="Video settings" icon={<Clapperboard />} open>
        <div className="fieldgrid">
          <Select
            name="Duration"
            items={['15s', '30s', '45s', '60s', '90s', 'Custom']}
            value={custom ? 'Custom' : s.duration + 's'}
            on={(v) => {
              setCustom(v === 'Custom')
              if (v !== 'Custom') update({ duration: parseInt(v) })
            }}
          />
          <Select
            name="Aspect ratio"
            items={['9:16', '16:9', '1:1', '4:5']}
            value={s.ratio}
            on={(ratio) => update({ ratio })}
          />
          {custom && (
            <label>
              Seconds (3–180)
              <input
                type="number"
                min="3"
                max="180"
                defaultValue={s.duration}
                onChange={(e) => {
                  if (e.target.value && e.target.validity.valid) update({ duration: +e.target.value })
                }}
                onBlur={(e) => (e.target.value = String(s.duration))}
              />
            </label>
          )}
          <Select
            name="Resolution"
            items={['720p', '1080p']}
            value={s.res + 'p'}
            on={(v) => update({ res: parseInt(v) })}
          />
          <Select
            name="Frame rate"
            items={['24 FPS', '30 FPS', '60 FPS']}
            value={s.fps + ' FPS'}
            on={(v) => update({ fps: parseInt(v) })}
          />
        </div>
        {toggle('low', 'Low Memory Mode')}
      </Section>
      <Section name="Map theme" icon={<Palette />} open>
        <StreetDetail story={story} change={setStreets} />
        <div className="themes">
          {themes.map((name, i) => (
            <button key={name} aria-pressed={name === s.theme} onClick={() => update({ theme: name })}>
              <div
                style={{
                  filter: [
                    'grayscale(.72) brightness(.58) contrast(1.18) sepia(.18)',
                    'none',
                    'hue-rotate(-35deg) saturate(.72)',
                    'brightness(1.48) hue-rotate(-45deg)',
                    'invert(1) grayscale(.8)',
                    'hue-rotate(78deg) saturate(2)',
                    'invert(1) sepia(.65)',
                  ][i],
                }}
              />
              {name}
            </button>
          ))}
        </div>
      </Section>
      <Section name="Routes & animation" icon={<SlidersHorizontal />}>
        <p>Set individual route colours under Trips.</p>
        {slider('width', 'Route thickness', 1, 10)}
        {slider('glow', 'Glow', 0, 22)}
        {slider('zoom', 'Camera tracking', 0, 1.6, 0.1)}
        {slider('speed', 'Mid-route speed', 0.5, 1.5, 0.1)}
        <Select
          name="Marker"
          value={s.marker}
          items={['Auto', 'Dot', 'Plane', 'None']}
          on={(marker) => update({ marker })}
        />
        {toggle('history', 'Previous routes')}
        {toggle('intro', 'Introduction')}
        {toggle('summary', 'Final summary')}
      </Section>
      <Section name="Text & overlays" icon={<Type />}>
        <label>
          Title
          <input maxLength={60} value={s.title} onChange={(e) => update({ title: e.target.value })} />
        </label>
        <label>
          Subtitle
          <input maxLength={80} value={s.subtitle} onChange={(e) => update({ subtitle: e.target.value })} />
        </label>
        <div className="fieldgrid">
          <Select
            name="Font"
            items={['Inter', 'Manrope', 'Georgia', 'monospace']}
            value={s.font}
            on={(font) => update({ font })}
          />
          <Select name="Distance unit" items={['km', 'mi']} value={s.unit} on={(unit) => update({ unit })} />
        </div>
        <label className="check">
          Text colour
          <input type="color" value={s.text} onChange={(e) => update({ text: e.target.value })} />
        </label>
        {toggle('distance', 'Distance counter')}
        {toggle('dates', 'Travel dates')}
        {toggle('cities', 'Location labels')}
        {toggle('stats', 'Travel statistics')}
        {toggle('bar', 'Progress bar')}
      </Section>
      <Section name="Location labels" icon={<MapPin />}>
        {[...found].slice(0, limit).map(([id, p]) => (
          <div className="flex items-center gap-2" key={id}>
            <input
              aria-label="Place name"
              maxLength={45}
              value={p.name}
              onChange={(e) => setLabels({ ...labels, [id]: { ...p, name: e.target.value } })}
            />
            <button
              aria-label={p.hidden ? 'Show label' : 'Hide label'}
              onClick={() => setLabels({ ...labels, [id]: { ...p, hidden: !p.hidden } })}
            >
              {p.hidden ? <EyeOff /> : <Eye />}
            </button>
          </div>
        ))}
        {found.size > limit && <button onClick={() => setLimit(limit + 30)}>More labels</button>}
        <label>
          Custom label
          <input
            placeholder="Place name"
            value={name}
            maxLength={45}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <input
          aria-label="Label coordinates"
          placeholder="Latitude, longitude"
          value={pos}
          onChange={(e) => setPos(e.target.value)}
        />
        <button
          disabled={!coords || !name.trim()}
          onClick={() => {
            if (coords) {
              setLabels({ ...labels, ['custom' + key(coords)]: { ...coords, name } })
              setName('')
              setPos('')
            }
          }}
        >
          Add label
        </button>
      </Section>
    </>
  )
}
