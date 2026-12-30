import { useEffect, useRef, useState } from 'react'
import { Map as MapIcon } from 'lucide-react'
import { Modal } from './Modal'
import { downloadStreets, planStreets, type StreetTile, type TileIndex } from '../services/streetMap'
import type { Story } from '../types'

export function StreetDetail({ story, change }: { story: Story; change: (tiles: StreetTile[]) => void }) {
  const { trips, s, streets } = story
  const [plan, show] = useState<TileIndex[]>([]),
    [progress, setProgress] = useState<number>(),
    [error, setError] = useState('')
  const task = useRef<AbortController>(null)
  useEffect(() => () => task.current?.abort(), [])
  function close() {
    task.current?.abort()
    show([])
    setError('')
    setProgress(undefined)
  }
  async function download() {
    const controller = new AbortController()
    task.current = controller
    setError('')
    setProgress(0)
    try {
      const tiles = await downloadStreets(plan, controller.signal, setProgress)
      if (!controller.signal.aborted) {
        change(tiles)
        close()
      }
    } catch {
      if (controller.signal.aborted) return
      controller.abort()
      setProgress(undefined)
      setError(
        'Street detail could not be loaded. The offline map is still available. Check your connection or select fewer trips.',
      )
    }
  }
  const enabled = Boolean(streets?.length)
  return (
    <>
      <button
        className="secondary w-full"
        disabled={!enabled && !trips.some((t) => t.mode !== 'Flight')}
        onClick={() => (enabled ? change([]) : show(planStreets(trips, s.low)))}
      >
        <MapIcon />
        {enabled ? 'Remove street detail' : 'Load street detail'}
      </button>
      <p>
        {enabled
          ? 'Street detail enabled for downloaded areas in preview and export.'
          : 'Offline map · Add detailed roads and waterways for city trips.'}
      </p>
      {plan.length > 0 && (
        <Modal title="Load street detail?" close={close}>
          <p>
            OpenFreeMap will receive requests for {plan.length} map tiles covering the busiest areas of your
            selected trips. These requests reveal approximate locations and your IP address. Your file, exact
            GPS points and dates stay on this device.
          </p>
          <p>
            Tiles stay in memory for this project. Other areas use the offline atlas. Download again after
            changing your trip selection to cover different areas.
          </p>
          {error && <p role="alert">{error}</p>}
          {progress == null ? (
            <button className="primary" onClick={download}>
              Download map tiles
            </button>
          ) : (
            <>
              <progress value={progress} max={plan.length} />
              <p>
                Loading {progress} of {plan.length} tiles
              </p>
            </>
          )}
          <button onClick={close}>Cancel</button>
        </Modal>
      )}
    </>
  )
}
