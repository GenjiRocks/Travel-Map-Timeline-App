// Keep the original Natural Earth 1:10m hillshade resolution. One archive
// avoids sending the selected geographical extent to the static host.
import sharp from 'sharp'
import { writeFileSync } from 'node:fs'
const { data, info } = await sharp(process.argv[2], { limitInputPixels: false })
  .greyscale()
  .raw()
  .toBuffer({ resolveWithObject: true })
if (info.width !== 21600 || info.height !== 10800) throw Error('Expected the full GRAY_HR_SR_OB_DR raster')
const tiles = [],
  side = 900
const index = Buffer.alloc(24 * 12 * 4)
for (let row = 0; row < 12; row++)
  for (let col = 0; col < 24; col++) {
    const pixels = Buffer.alloc(side * side)
    let active = false
    for (let y = 0; y < side; y++) {
      const start = (row * side + y) * info.width + col * side
      for (let x = 0; x < side; x++) {
        const v = data[start + x]
        // Normalize bathymetry and boost local contrast on land.
        const value = v < 112 ? 128 : Math.max(0, Math.min(255, 128 + (v - 155) * 2))
        pixels[y * side + x] = value
        if (Math.abs(value - 128) > 7) active = true
      }
    }
    const part = active
      ? await sharp(pixels, { raw: { width: side, height: side, channels: 1 } })
          .webp({ quality: 78, effort: 3 })
          .toBuffer()
      : Buffer.alloc(0)
    index.writeUInt32LE(part.length, tiles.length * 4)
    tiles.push(part)
  }
writeFileSync('public/maps/relief.bin', Buffer.concat([index, ...tiles]))
