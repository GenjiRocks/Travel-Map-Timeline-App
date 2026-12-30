import { useEffect, useRef, useState } from 'react'
import { Download, Film, LoaderCircle } from 'lucide-react'
import { Modal } from './Modal'
import { generate } from '../services/exportService'
import { dimensions } from '../config'
import type { Story } from '../types'
export function Export({ story, busy }: { story: Story; busy: (b: boolean) => void }) {
  const { s } = story,
    total = s.duration * s.fps
  const [open, show] = useState(false),
    [url, setUrl] = useState(''),
    [error, setError] = useState(''),
    [status, setStatus] = useState({ frames: 0, phase: '', eta: 0 })
  const task = useRef<AbortController>(null)
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  useEffect(() => () => task.current?.abort(), [])
  async function start(software = false) {
    const job = new AbortController()
    task.current = job
    busy(true)
    show(true)
    setError('')
    setStatus({ phase: 'Checking encoder', frames: 0, eta: 0 })
    const time = performance.now()
    try {
      const video = await generate(
        story,
        (frames, phase) =>
          setStatus({
            frames,
            phase,
            eta: frames ? Math.ceil(((performance.now() - time) * (total - frames)) / frames / 1000) : 0,
          }),
        job.signal,
        software,
      )
      if (!job.signal.aborted) setUrl(URL.createObjectURL(video))
    } catch (e) {
      if (!job.signal.aborted) setError((e as Error).message)
    }
  }
  function close() {
    task.current?.abort()
    busy(false)
    show(false)
    setUrl('')
  }
  return (
    <div className="export">
      <button disabled={!story.trips.length} className="primary w-full" onClick={() => start()}>
        <Film />
        Generate Video
      </button>
      <small>
        Silent MP4 · {dimensions(s).join(' × ')} · {s.fps} FPS
      </small>
      {open && (
        <Modal
          close={close}
          title={error ? 'Export unavailable' : url ? 'Your video is ready' : 'Generating video'}
        >
          {url ? (
            <>
              <video className="result" controls playsInline src={url} />
              <a
                className="primary flex items-center justify-center gap-2"
                download="Travel-Wrapped.mp4"
                href={url}
              >
                <Download size={18} />
                Download MP4
              </a>
            </>
          ) : error ? (
            <>
              <p role="alert">{error}</p>
              {s.res <= 720 && s.duration <= 60 && s.fps <= 30 && (
                <button className="secondary" onClick={() => start(true)}>
                  Retry with FFmpeg
                </button>
              )}
              <button onClick={close}>Back to settings</button>
            </>
          ) : (
            <>
              <p className="flex gap-2">
                <LoaderCircle className="spin" />
                {status.phase}
              </p>
              <progress max={total} value={status.frames} />
              <p>
                {status.frames} / {total} frames{' '}
                {status.eta > 0 ? ' · About ' + status.eta + 's remaining' : ''}
              </p>
              <button className="secondary" onClick={close}>
                Cancel generation
              </button>
            </>
          )}
        </Modal>
      )}
    </div>
  )
}
