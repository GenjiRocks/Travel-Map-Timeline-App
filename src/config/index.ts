export const MAX_FILE_SIZE_MB = 20
export function targetCores(max = 16) {
  return Math.max(1, Math.min(max, Math.round((globalThis.navigator?.hardwareConcurrency || 4) * 0.8)))
}
export const modes = ['Walking', 'Cycling', 'Driving', 'Train', 'Flight', 'Other'] as const
export const themes = [
  'Dark OSM',
  'Cinematic Dark',
  'Dark Terrain',
  'Satellite-style',
  'Light Minimal',
  'Neon Night',
  'Classic Travel Map',
]
export const palette = [
  '#20edff',
  '#27ffa0',
  '#ffda49',
  '#ff615e',
  '#b393ff',
  '#ff67bc',
  '#ff953e',
  '#20e8c4',
]
export function colorFor(i: number) {
  if (i < palette.length) return palette[i]
  const h = (i * 137.508) % 360
  return (
    '#' +
    [0, 8, 4]
      .map((n) => {
        const k = (n + h / 30) % 12
        return Math.round(255 * (0.62 - 0.37 * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  )
}
export const defaults = {
  duration: 30,
  res: 1080,
  fps: 30,
  ratio: '9:16',
  title: 'My Travel Story',
  subtitle: '',
  font: 'Inter',
  text: '#ffffff',
  width: 4,
  glow: 12,
  theme: themes[0],
  zoom: 0.65,
  speed: 0.7,
  marker: 'Auto',
  unit: 'km',
  distance: true,
  dates: true,
  cities: true,
  stats: true,
  bar: true,
  history: true,
  intro: true,
  summary: true,
  estimates: true,
  low: false,
  connection: 'Smooth connections',
}
export type Settings = typeof defaults
export function dimensions(s: Settings, preview = false) {
  const [x, y] = s.ratio.split(':').map(Number)
  const short = preview
    ? s.low
      ? 270
      : Math.min(540, Math.round(innerWidth * (devicePixelRatio || 1)))
    : s.res
  return [x, y].map((z) => Math.round((z * short) / Math.min(x, y) / 2) * 2)
}
export const units = (km: number, unit: string) => km * (unit === 'mi' ? 0.621371192 : 1)
export const number = (km: number, unit: string) =>
  units(km, unit).toLocaleString('en-US', { maximumFractionDigits: 2 })

export const credits =
  'Adapted from Natural Earth, NASA Earth Observatory night lights (Joshua Stevens, Suomi NPP VIIRS data from Miguel Román, NASA GSFC) and GeoNames (https://www.geonames.org, CC BY 4.0 https://creativecommons.org/licenses/by/4.0/).'
