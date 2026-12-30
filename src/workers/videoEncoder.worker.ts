import { encode } from '../services/videoEncoder'
self.onmessage = async ({ data }) => {
  try {
    const blob = await encode(
      data.story,
      (frames, phase) => postMessage({ frames, phase }),
      undefined,
      data.software,
    )
    postMessage({ blob })
  } catch (e) {
    postMessage({ error: e instanceof Error ? e.message : 'Encoding failed. Try a smaller resolution.' })
  }
}
