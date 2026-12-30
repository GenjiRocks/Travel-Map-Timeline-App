import { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny'
import { renderer } from '../engine/frameRenderer'
import { dimensions, credits, targetCores } from '../config'
import type { Story } from '../types'
export type Report = (frames: number, phase: string) => void

type RenderPool = {
  size: number
  render: (index: number, t: number) => void
  onFrame: (cb: (index: number, bitmap: ImageBitmap) => void) => void
  onError: (cb: (err: Error) => void) => void
  destroy: () => void
}

async function createRenderPool(
  story: Story,
  width: number,
  height: number,
  size: number,
  signal?: AbortSignal,
): Promise<RenderPool | undefined> {
  if (size < 2 || typeof Worker !== 'function' || typeof OffscreenCanvas === 'undefined') return
  const workers: Worker[] = []
  const free: Worker[] = []
  const pending: Array<{ index: number; t: number }> = []
  let frameCb: ((index: number, bitmap: ImageBitmap) => void) | undefined
  let errorCb: ((err: Error) => void) | undefined
  let dead = false
  const destroy = () => {
    if (dead) return
    dead = true
    for (const w of workers) w.terminate()
    workers.length = 0
    free.length = 0
    pending.length = 0
  }
  const dispatch = () => {
    while (!dead && free.length && pending.length) {
      const worker = free.pop()!
      const job = pending.shift()!
      worker.postMessage({ type: 'render', index: job.index, t: job.t })
    }
  }
  try {
    await Promise.all(
      Array.from({ length: size }, () => {
        const w = new Worker(new URL('../workers/frameRenderer.worker.ts', import.meta.url), {
          type: 'module',
        })
        workers.push(w)
        return new Promise<void>((resolve, reject) => {
          w.onerror = () => {
            const err = Error('Render worker failed.')
            if (!dead && errorCb) errorCb(err)
            reject(err)
          }
          w.onmessage = ({ data }) => {
            if (dead) {
              if (data.bitmap) data.bitmap.close()
              return
            }
            if (data.type === 'ready') {
              free.push(w)
              resolve()
            } else if (data.type === 'frame') {
              free.push(w)
              dispatch()
              frameCb?.(data.index, data.bitmap as ImageBitmap)
            } else if (data.type === 'error') {
              const err = Error(data.error || 'Frame render failed.')
              errorCb?.(err)
              reject(err)
            }
          }
          if (signal?.aborted) {
            reject(new DOMException('Cancelled', 'AbortError'))
            return
          }
          w.postMessage({ type: 'init', story, width, height })
        })
      }),
    )
    return {
      size,
      render(index: number, t: number) {
        pending.push({ index, t })
        dispatch()
      },
      onFrame(cb) {
        frameCb = cb
      },
      onError(cb) {
        errorCb = cb
      },
      destroy,
    }
  } catch {
    destroy()
    return undefined
  }
}

export async function webConfig(width: number, height: number, framerate: number) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return
  for (const profile of ['6400', '4d00', '4200']) {
    const codec = 'avc1.' + profile + (framerate > 30 ? '2a' : '28')
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: Math.round(width * height * framerate * 0.18),
      framerate,
      avc: { format: 'avc' },
      latencyMode: 'realtime',
    }
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return config
    } catch {
      /* Probe next H.264 profile. */
    }
  }
}

export async function encode(story: Story, report: Report, signal?: AbortSignal, software = false) {
  const { s } = story,
    [w, h] = dimensions(s),
    frames = s.fps * s.duration
  const config = software ? undefined : await webConfig(w, h, s.fps)
  if (!config && (s.res > 720 || s.fps > 30 || s.duration > 60 || typeof WebAssembly === 'undefined'))
    throw Error(
      'H.264 encoding is unavailable for these settings. Try 720p, 30 FPS and 60 seconds or less, or use Chrome with H.264 support.',
    )
  report(0, 'Preparing map')
  const requestedWorkers = s.low ? 1 : targetCores(12)
  let pool = config ? await createRenderPool(story, w, h, requestedWorkers, signal) : undefined
  signal?.throwIfAborted()
  let canvas: OffscreenCanvas | HTMLCanvasElement | undefined
  let draw: ((t: number) => void) | undefined
  if (!pool) {
    canvas =
      typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    draw = await renderer(canvas, story)
    signal?.throwIfAborted()
  }
  if (!config) {
    pool?.destroy()
    return (await import('./softwareEncoder')).softwareEncode(canvas!, draw!, s, report, signal)
  }
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target: new BufferTarget(),
  })
  const source = new EncodedVideoPacketSource('avc')
  output.addVideoTrack(source, { frameRate: s.fps })
  output.setMetadataTags({ comment: credits, creationTime: null })
  await output.start()
  const label = pool ? `Encoding video (${pool.size} workers)` : 'Encoding video'
  let writes = Promise.resolve(),
    failure: unknown,
    count = 0
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      const packet = EncodedPacket.fromEncodedChunk(chunk)
      writes = writes
        .then(() => source.add(packet, meta))
        .then(() => {
          count++
          if (count % 3 === 0 || count === frames)
            report(count, count === frames ? 'Finalizing MP4' : label)
        })
        .catch((e) => {
          failure = e
        })
    },
    error(e) {
      failure = e
    },
  })
  const ready = new Map<number, ImageBitmap>()
  try {
    encoder.configure(config)
    const stamp = (i: number) => Math.round((i * 1e6) / s.fps)
    const denom = Math.max(1, frames - 1)
    if (pool) {
      let wake: (() => void) | undefined
      const notify = () => {
        if (wake) {
          const fn = wake
          wake = undefined
          fn()
        }
      }
      pool.onFrame((idx, bitmap) => {
        ready.set(idx, bitmap)
        notify()
      })
      pool.onError((err) => {
        failure = err
        notify()
      })
      const windowSize = Math.min(frames, pool.size * 2)
      let submitted = 0
      const submitMore = () => {
        while (submitted < frames && submitted - nextToEncode < windowSize && !failure) {
          pool!.render(submitted, submitted / denom)
          submitted++
        }
      }
      let nextToEncode = 0
      submitMore()
      while (nextToEncode < frames) {
        if (failure) throw failure
        signal?.throwIfAborted()
        while (encoder.encodeQueueSize >= Math.max(4, pool.size * 2) && !failure) {
          signal?.throwIfAborted()
          await new Promise((r) => setTimeout(r, 2))
        }
        if (failure) throw failure
        const bitmap = ready.get(nextToEncode)
        if (!bitmap) {
          await new Promise<void>((r) => {
            wake = r
          })
          continue
        }
        ready.delete(nextToEncode)
        const frame = new VideoFrame(bitmap, {
          timestamp: stamp(nextToEncode),
          duration: stamp(nextToEncode + 1) - stamp(nextToEncode),
        })
        try {
          encoder.encode(frame, { keyFrame: nextToEncode % (s.fps * 2) === 0 })
        } finally {
          frame.close()
          bitmap.close()
        }
        nextToEncode++
        submitMore()
      }
    } else {
      for (let i = 0; i < frames; i++) {
        while (encoder.encodeQueueSize >= (s.low ? 2 : 5) && !failure) {
          signal?.throwIfAborted()
          await new Promise((r) => setTimeout(r, 3))
        }
        if (failure) throw failure
        signal?.throwIfAborted()
        draw!(i / denom)
        const frame = new VideoFrame(canvas!, { timestamp: stamp(i), duration: stamp(i + 1) - stamp(i) })
        try {
          encoder.encode(frame, { keyFrame: i % (s.fps * 2) === 0 })
        } finally {
          frame.close()
        }
        if (signal && i % 4 === 0) await new Promise((r) => setTimeout(r, 0))
      }
    }
    await encoder.flush()
    await writes
    if (failure || count !== frames) throw failure || Error('The encoder stopped early.')
    source.close()
    await output.finalize()
    return new Blob([output.target.buffer!], { type: 'video/mp4' })
  } finally {
    for (const bmp of ready.values()) bmp.close()
    ready.clear()
    pool?.destroy()
    pool = undefined
    if (encoder.state !== 'closed') encoder.close()
    if (output.state === 'started') await output.cancel()
  }
}
