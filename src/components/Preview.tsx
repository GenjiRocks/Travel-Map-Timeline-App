import { useEffect, useRef, useState } from 'react'
import { RotateCcw, Play, Pause, Maximize, LoaderCircle } from 'lucide-react'
import { renderer } from '../engine/frameRenderer'
import { dimensions } from '../config'
import type { Story } from '../types'
const clock = (t: number) =>
  [Math.floor(t / 60), Math.floor(t % 60)].map((n) => String(n).padStart(2, '0')).join(':')
export function Preview({ story, blocked }: { story: Story; blocked: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    view = useRef<HTMLDivElement>(null),
    current = useRef(0)
  const [t, setT] = useState(0),
    [play, setPlay] = useState(!matchMedia('(prefers-reduced-motion: reduce)').matches),
    [loading, load] = useState(true),
    [error, setError] = useState(''),
    [expanded, expand] = useState(false)
  const { s, trips } = story,
    [w, h] = dimensions(s, true)
  const fn = useRef<(n: number) => void>(undefined)
  function seek(n: number) {
    current.current = n
    setT(n)
    fn.current?.(n)
  }
  useEffect(() => {
    let stop = false
    fn.current = undefined
    if (!canvas.current) return
    load(true)
    setError('')
    renderer(canvas.current, story)
      .then((draw) => {
        if (!stop) {
          fn.current = draw
          draw(current.current)
          load(false)
        }
      })
      .catch((e) => {
        if (!stop) {
          load(false)
          setError(e.message)
        }
      })
    return () => {
      stop = true
      fn.current = undefined
    }
  }, [story, w, h])
  useEffect(() => {
    if (!play || blocked || loading || !trips.length) return
    let id = 0,
      prev = performance.now()
    function tick(now: number) {
      const dt = now - prev
      if (dt >= 1000 / (s.low ? 18 : 30) - 2) {
        seek(Math.min(1, current.current + Math.min(dt, 100) / (1000 * s.duration)))
        prev = now
        if (current.current === 1) {
          setPlay(false)
          return
        }
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [play, blocked, loading, s.duration, s.low, trips])
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') expand(false)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
  function toggle() {
    if (t === 1) seek(0)
    setPlay(!play)
  }
  return (
    <section ref={view} className={'preview ' + (expanded ? 'expanded' : '')}>
      {trips.length ? (
        <>
          <div className="screen">
            <canvas
              aria-label="Travel video preview"
              key={w + 'x' + h}
              ref={canvas}
              width={w}
              height={h}
              onClick={toggle}
              style={{ aspectRatio: w / h }}
            />
            {loading && <LoaderCircle className="spin absolute" />}
            {error && <p className="absolute error">{error}</p>}
          </div>
          <div className="transport">
            <button onClick={() => seek(0)} aria-label="Restart">
              <RotateCcw />
            </button>
            <button className="play" aria-label={play ? 'Pause' : 'Play'} onClick={toggle}>
              {play ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
            </button>
            <small>{clock(t * s.duration)}</small>
            <input
              type="range"
              min={0}
              max={1}
              step={0.0001}
              value={t}
              onChange={(e) => seek(+e.target.value)}
              aria-label="Seek"
            />
            <small>{clock(s.duration)}</small>
            <button
              aria-label="Fullscreen"
              onClick={() => {
                if (document.fullscreenElement) document.exitFullscreen()
                else if (view.current?.requestFullscreen)
                  view.current.requestFullscreen().catch(() => expand(!expanded))
                else expand(!expanded)
              }}
            >
              <Maximize />
            </button>
          </div>
        </>
      ) : (
        <div className="empty">No trips selected. Check your filters and privacy settings.</div>
      )}
    </section>
  )
}
