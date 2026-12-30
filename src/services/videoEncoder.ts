import { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny'
import { renderer } from '../engine/frameRenderer'
import { dimensions, credits } from '../config'
import type { Story } from '../types'
export type Report = (frames: number, phase: string) => void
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
  const canvas =
    typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const draw = await renderer(canvas, story)
  signal?.throwIfAborted()
  if (!config) return (await import('./softwareEncoder')).softwareEncode(canvas, draw, s, report, signal)
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target: new BufferTarget(),
  })
  const source = new EncodedVideoPacketSource('avc')
  output.addVideoTrack(source, { frameRate: s.fps })
  output.setMetadataTags({ comment: credits, creationTime: null })
  await output.start()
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
            report(count, count === frames ? 'Finalizing MP4' : 'Encoding video')
        })
        .catch((e) => {
          failure = e
        })
    },
    error(e) {
      failure = e
    },
  })
  try {
    encoder.configure(config)
    const stamp = (i: number) => Math.round((i * 1e6) / s.fps)
    for (let i = 0; i < frames; i++) {
      while (encoder.encodeQueueSize >= (s.low ? 2 : 5) && !failure) {
        signal?.throwIfAborted()
        await new Promise((r) => setTimeout(r, 3))
      }
      if (failure) throw failure
      signal?.throwIfAborted()
      await writes
      draw(i / (frames - 1))
      const frame = new VideoFrame(canvas, { timestamp: stamp(i), duration: stamp(i + 1) - stamp(i) })
      try {
        encoder.encode(frame, { keyFrame: i % (s.fps * 2) === 0 })
      } finally {
        frame.close()
      }
      if (signal && i % 4 === 0) await new Promise((r) => setTimeout(r, 0))
    }
    await encoder.flush()
    await writes
    if (failure || count !== frames) throw failure || Error('The encoder stopped early.')
    source.close()
    await output.finalize()
    return new Blob([output.target.buffer!], { type: 'video/mp4' })
  } finally {
    if (encoder.state !== 'closed') encoder.close()
    if (output.state === 'started') await output.cancel()
  }
}
