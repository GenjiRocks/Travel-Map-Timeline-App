import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
export function Section({
  name,
  icon,
  children,
  open = false,
}: {
  name: string
  icon: ReactNode
  children: ReactNode
  open?: boolean
}) {
  return (
    <details open={open || undefined}>
      <summary>
        {icon}
        {name}
        <ChevronDown className="arrow" />
      </summary>
      <div className="sectionBody">{children}</div>
    </details>
  )
}
export function Check({ name, value, on }: { name: string; value: boolean; on: (b: boolean) => void }) {
  return (
    <label className="check">
      {name}
      <input type="checkbox" checked={value} onChange={(e) => on(e.target.checked)} />
    </label>
  )
}
export function Select({
  name,
  value,
  items,
  on,
}: {
  name: string
  value: string | number
  items: (string | number)[]
  on: (s: string) => void
}) {
  return (
    <label>
      {name}
      <select
        aria-label={name || 'Year or custom date range'}
        value={value}
        onChange={(e) => on(e.target.value)}
      >
        {items.map((item) => (
          <option key={item}>{item}</option>
        ))}
      </select>
    </label>
  )
}
