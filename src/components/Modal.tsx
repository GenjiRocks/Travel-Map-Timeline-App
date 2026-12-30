import { clearAtlas, saveAtlas } from '../services/atlasCache'
import { useEffect, useState, useRef, type ReactNode } from 'react'
import { X, Smartphone, ShieldCheck, Globe2 } from 'lucide-react'
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="modalBody">
        <div className="flex items-center justify-between gap-4">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Guide() {
  return (
    <>
      <p>Save your history as a JSON file from the phone that records your Timeline.</p>
      <h3>
        <Smartphone />
        Android
      </h3>
      <p>Settings → Location → Location Services → Timeline → Export Timeline data.</p>
      <h3>
        <Smartphone />
        iPhone
      </h3>
      <p>Google Maps → Profile picture → Settings → Export Timeline data.</p>
      <p>
        Menu names may vary by device and app version. Save to Files or Downloads. Choose{' '}
        <strong>Browse files</strong> here and select <strong>Timeline.json</strong> from that folder.
      </p>
      <p className="note">
        Check that the export is yours before choosing it. Your file stays on your device.
      </p>
    </>
  )
}
export function Privacy() {
  const [status, set] = useState('')
  return (
    <>
      <h3>
        <ShieldCheck />
        On-device processing
      </h3>
      <p>Your Timeline file is processed directly on your device. You control what appears in your video.</p>
      <p>
        Maps and place names use bundled data by default. Optional street detail requests reveal approximate
        areas to OpenFreeMap. Optional road routing sends endpoints to your chosen service. Both require your
        consent.
      </p>
      <p>
        Use privacy zones to exclude sensitive journeys. Check your video before sharing it. Clear My Data
        removes the project from memory. Files you download remain on your device.
      </p>
      <h3>Offline atlas</h3>
      <p>
        Optionally cache about 26 MB of public geography in this browser. The site itself still needs to load.
        No travel history is saved.
      </p>
      <div className="flex justify-between">
        <button
          disabled={status === 'Saving…'}
          onClick={() => {
            set('Saving…')
            saveAtlas()
              .then(() => set('Atlas saved.'))
              .catch(() => set('Browser storage unavailable.'))
          }}
        >
          Save atlas
        </button>
        <button
          disabled={status === 'Saving…'}
          onClick={() => {
            clearAtlas()
            set('Cache cleared.')
          }}
        >
          Clear cache
        </button>
      </div>
      <p role="status">{status}</p>
      <h3>
        <Globe2 />
        Map credits
      </h3>
      <p>
        Optional street detail from <a href="https://openfreemap.org/">OpenFreeMap</a> ©{' '}
        <a href="https://openmaptiles.org/">OpenMapTiles</a>, data from{' '}
        <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>. Relief, boundaries and roads from{' '}
        <a href="https://www.naturalearthdata.com/">Natural Earth</a>. Night lights adapted from NASA Earth
        Observatory images by Joshua Stevens, using Suomi NPP VIIRS data from Miguel Román, NASA GSFC.
        Locations adapted from <a href="https://www.geonames.org/">GeoNames</a> under{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
      </p>
    </>
  )
}
