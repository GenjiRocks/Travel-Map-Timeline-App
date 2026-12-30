import { useEffect, useRef, useState } from 'react'
import { Map as MapIcon } from 'lucide-react'
import { Modal } from './Modal'
import {
  downloadOsmTiles,
  downloadStreets,
  planOsmTiles,
  planStreets,
  type StreetTile,
  type TileIndex,
} from '../services/streetMap'
import type { Story } from '../types'

type Mode = 'osm' | 'vector'

export function StreetDetail({ story, change }: { story: Story; change: (tiles: StreetTile[]) => void }) {
  const { trips, s, streets } = story
  const [plan, show] = useState<TileIndex[]>([]),
    [mode, setMode] = useState<Mode>('osm'),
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
      const tiles =
        mode === 'osm'
          ? await downloadOsmTiles(plan, controller.signal, setProgress)
          : await downloadStreets(plan, controller.signal, setProgress)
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
  const hasGround = trips.some((t) => t.mode !== 'Flight')
  const activeOsm = enabled && streets!.some((t) => t.kind === 'raster')
  return (
    <>
      {enabled ? (
        <button className="secondary w-full" onClick={() => change([])}>
          <MapIcon />
          Remove street detail
        </button>
      ) : (
        <>
          <button
            className="primary w-full"
            disabled={!hasGround}
            onClick={() => {
              setMode('osm')
              show(planOsmTiles(trips, s.low))
            }}
          >
            <MapIcon />
            Load detailed OSM map
          </button>
          <button
            className="secondary w-full"
            disabled={!hasGround}
            onClick={() => {
              setMode('vector')
              show(planStreets(trips, s.low))
            }}
          >
            <MapIcon />
            Load street detail
          </button>
        </>
      )}
      <p>
        {enabled
          ? activeOsm
            ? 'Detailed OpenStreetMap tiles enabled for preview and export.'
            : 'Vector street detail enabled for downloaded areas in preview and export.'
          : 'Offline map · Load OpenStreetMap for buildings, street names, road shields and junctions.'}
      </p>
      {plan.length > 0 && (
        <Modal title={mode === 'osm' ? 'Load detailed OpenStreetMap?' : 'Load street detail?'} close={close}>
          <p>
            {mode === 'osm'
              ? `OpenStreetMap will receive requests for ${plan.length} detailed dark-styled map tiles (zoom ${plan[0].z ?? 14}) covering your selected trips. These requests reveal approximate areas and your IP address. Your Timeline file, exact GPS points and dates stay on this device.`
              : `OpenFreeMap will receive requests for ${plan.length} map tiles covering the busiest areas of your selected trips. These requests reveal approximate locations and your IP address. Your file, exact GPS points and dates stay on this device.`}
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
