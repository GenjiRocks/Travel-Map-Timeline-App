import type { Report } from './videoEncoder'
import type { Story } from '../types'
export async function generate(
  story: Story,
  report: Report,
  signal: AbortSignal,
  software = false,
): Promise<Blob> {
  if (typeof OffscreenCanvas === 'undefined')
    return (await import('./videoEncoder')).encode(story, report, signal, software)
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/videoEncoder.worker.ts', import.meta.url), {
      type: 'module',
    })
    const destroy = () => {
      worker.terminate()
      signal.removeEventListener('abort', abort)
    }
    function abort() {
      destroy()
      reject(new DOMException('Cancelled', 'AbortError'))
    }
    signal.addEventListener('abort', abort)
    worker.onerror = () => {
      destroy()
      reject(Error('Export worker stopped. Try Low Memory Mode at 720p.'))
    }
    worker.onmessage = ({ data }) => {
      if (data.blob) {
        destroy()
        resolve(data.blob)
      } else if (data.error) {
        destroy()
        reject(Error(data.error))
      } else report(data.frames, data.phase)
    }
    worker.postMessage({ story, software })
  })
}
