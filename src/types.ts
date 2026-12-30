import type { modes, Settings } from './config'
export type Mode = (typeof modes)[number]
export type Coord = { lat: number; lng: number }
export type Point = Coord & { time: number; day: string }
export type Place = Coord & { city: string; state: string; country: string; pop: number }
export type Trip = {
  id: number
  points: Point[]
  days: string[]
  mode: Mode
  recorded: number
  estimated: number
  gap: boolean
  commute: boolean
  from?: Place
  to?: Place
  road?: boolean
}
export type Data = { trips: Trip[]; sensitive: Coord[] }
export type Zone = Coord & { radius: number }
export type Project = Data & { name: string; size: number }
export type Label = Coord & { name: string; hidden?: boolean }
export type Story = {
  streets?: import('./services/streetMap').StreetTile[]
  trips: Trip[]
  s: Settings
  colors: Record<number, string>
  labels: Record<string, Label>
}
export const last = <T>(a: T[]) => a[a.length - 1]
export const key = (p: Coord) => p.lat.toFixed(3) + ',' + p.lng.toFixed(3)
