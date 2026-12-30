import { useEffect, useRef, useState } from 'react'
import { Map as MapIcon } from 'lucide-react'
import { Modal } from './Modal'
import { downloadStreets, planFullStreets, type StreetTile, type TileIndex } from '../services/streetMap'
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
        className={enabled ? 'secondary w-full' : 'primary w-full'}
        disabled={!enabled && !trips.some((t) => t.mode !== 'Flight')}
        onClick={() => (enabled ? change([]) : show(planFullStreets(trips, s.low)))}
      >
        <MapIcon />
        {enabled ? 'Remove street detail' : 'Load street detail'}
      </button>
      <p>
        {enabled
          ? `Full multi-zoom street map loaded (${streets!.length} tiles) for preview and export.`
          : 'Offline map · Load full OpenFreeMap streets, buildings, parks and labels for all trips.'}
      </p>
      {plan.length > 0 && (
        <Modal title="Load street detail?" close={close}>
          <p>
            OpenFreeMap will receive requests for {plan.length} multi-zoom vector map tiles (regional base,
            highway corridors, and sharp city streets/buildings) covering all of your selected trips. These
            requests reveal approximate locations and your IP address. Your file, exact GPS points and dates
            stay on this device.
          </p>
          <p>
            Tiles stay in memory for this project and render cleanly at full resolution in preview and MP4
            export. Missing tiles for your current filters are fetched automatically before video export.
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
