import { credits } from '../config'
import { FFmpeg } from '@ffmpeg/ffmpeg'
import core from '@ffmpeg/core?url'
import wasm from '@ffmpeg/core/wasm?url'
import type { Settings } from '../config'
import type { Report } from './videoEncoder'
function jpeg(canvas: HTMLCanvasElement | OffscreenCanvas) {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 })
  return new Promise<Blob>((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(Error('Cannot capture frame.'))), 'image/jpeg', 0.95),
  )
}
export async function softwareEncode(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  draw: (n: number) => void,
  s: Settings,
  report: Report,
  signal?: AbortSignal,
) {
  const ff = new FFmpeg(),
    total = s.fps * s.duration
  const stop = () => ff.terminate()
  signal?.addEventListener('abort', stop)
  const run = async (args: string[]) => {
    if ((await ff.exec(args)) !== 0)
      throw Error('Software encoding failed. Try Chrome with H.264 hardware support.')
  }
  try {
    report(0, 'Loading local FFmpeg')
    await ff.load({ coreURL: new URL(core, location.href).href, wasmURL: new URL(wasm, location.href).href })
    let list = ''
    for (let i = 0; i < total; i += s.fps) {
      for (let j = 0; j < s.fps; j++) {
        signal?.throwIfAborted()
        draw((i + j) / (total - 1))
        const blob = await jpeg(canvas)
        await ff.writeFile(j + '.jpg', new Uint8Array(await blob.arrayBuffer()))
      }
      const part = 'part' + i + '.mp4'
      await run([
        '-framerate',
        String(s.fps),
        '-i',
        '%d.jpg',
        '-an',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '18',
        '-pix_fmt',
        'yuv420p',
        part,
      ])
      list += "file '" + part + "'\n"
      for (let j = 0; j < s.fps; j++) await ff.deleteFile(j + '.jpg')
      report(i + s.fps, 'Encoding with FFmpeg')
    }
    await ff.writeFile('parts.txt', new TextEncoder().encode(list))
    await run([
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      'parts.txt',
      '-an',
      '-c',
      'copy',
      '-metadata',
      'comment=' + credits,
      '-movflags',
      'faststart',
      'out.mp4',
    ])
    return new Blob([(await ff.readFile('out.mp4')) as Uint8Array<ArrayBuffer>], { type: 'video/mp4' })
  } finally {
    signal?.removeEventListener('abort', stop)
    stop()
  }
}
