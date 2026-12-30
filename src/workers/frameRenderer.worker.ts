import { renderer } from '../engine/frameRenderer'
import type { Story } from '../types'

let draw: ((t: number) => void) | undefined
let canvas: OffscreenCanvas | undefined

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      canvas = new OffscreenCanvas(data.width, data.height)
      draw = await renderer(canvas, data.story as Story)
      postMessage({ type: 'ready' })
    } else if (data.type === 'render') {
      if (!draw || !canvas) throw Error('Renderer worker not initialized.')
      draw(data.t)
      const bitmap = canvas.transferToImageBitmap()
      self.postMessage({ type: 'frame', index: data.index, bitmap }, { transfer: [bitmap] })
    }
  } catch (e) {
    postMessage({ type: 'error', error: e instanceof Error ? e.message : 'Frame render failed.' })
  }
}
