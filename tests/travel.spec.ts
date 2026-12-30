import { activityInput } from './input'
function activityFile() {
  return { name: 'activities.json', mimeType: 'application/json', buffer: Buffer.from(activityInput()) }
}
import { test, expect } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
test('real default MP4 from upload, local traffic only', async ({ page }, info) => {
  const remote: string[] = []
  page.on('request', (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith('http://127.0.0.1:4187/'))
      remote.push(new URL(req.url()).origin)
  })
  page.on('pageerror', (e) => console.log(e.message))
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(activityFile())
  await expect(page.getByText('36 km').first()).toBeVisible({ timeout: 15000 })
  await page.getByText('Generate Video').click()
  const download = page.getByText('Download MP4')
  await expect(download.or(page.getByRole('alert'))).toBeVisible({ timeout: 200000 })
  if (!(await download.isVisible())) throw Error(await page.getByRole('alert').innerText())
  const event = page.waitForEvent('download')
  await download.click()
  const f = info.outputPath('export.mp4')
  await (await event).saveAs(f)
  expect(remote).toEqual([])
  const result = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f]).toString(),
  )
  expect(result.streams).toHaveLength(1)
  expect(result.streams[0]).toMatchObject({
    codec_name: 'h264',
    width: 1080,
    height: 1920,
    nb_frames: '900',
    r_frame_rate: '30/1',
  })
  expect(Number(result.format.duration)).toBeCloseTo(30, 2)
  expect(result.format.format_name).toContain('mp4')
  expect(result.format.tags.comment).toContain('GeoNames')
  const check = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-i', f, '-vf', 'blackdetect=d=0.01:pix_th=0.02', '-f', 'null', '-'],
    { encoding: 'utf8' },
  )
  expect(check.status).toBe(0)
  expect(check.stderr).not.toContain('black_start')
})
test('software fallback produces silent H.264 without WebCodecs', async ({ page }, info) => {
  await page.route('**/videoEncoder.worker-*.js', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: 'self.VideoEncoder=undefined;' + (await response.text()) })
  })
  page.on('pageerror', (e) => console.log(e.message))
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(activityFile())
  await page.getByLabel('Resolution').selectOption('720p')
  await page.getByLabel('Frame rate').selectOption('24 FPS')
  await page.getByLabel('Aspect ratio').selectOption('1:1')
  await page.getByLabel('Duration').selectOption('Custom')
  await page.getByLabel(/Seconds/).fill('3')
  await page.getByText('Generate Video').click()
  const download = page.getByText('Download MP4')
  await expect(download.or(page.getByRole('alert'))).toBeVisible({ timeout: 120000 })
  if (!(await download.isVisible())) throw Error(await page.getByRole('alert').innerText())
  const event = page.waitForEvent('download')
  await download.click()
  const f = info.outputPath('fallback.mp4')
  await (await event).saveAs(f)
  const data = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', f]).toString(),
  )
  expect(data.streams).toHaveLength(1)
  expect(data.streams[0]).toMatchObject({
    codec_name: 'h264',
    width: 720,
    height: 720,
    nb_frames: '72',
    r_frame_rate: '24/1',
  })
})
test('file errors, real upload, privacy filtering, caption edits, cancellation and clearing', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  const picker = page.locator('input[type=file]')
  const file = (data: string) => ({
    name: 'private.json',
    mimeType: 'application/json',
    buffer: Buffer.from(data),
  })
  await picker.setInputFiles(file('{'))
  await expect(page.getByRole('alert')).toContainText('Invalid')
  await picker.setInputFiles(file('{"locations":[]}'))
  await expect(page.getByRole('alert')).toContainText('No usable')
  await picker.setInputFiles(activityFile())
  await expect(page.getByText('activities.json')).toBeVisible()
  await page.getByText('Deselect all').click()
  await expect(page.getByText('Generate Video')).toBeDisabled()
  await page.getByText('Select all', { exact: true }).click()
  await page.getByText('Text & overlays').click()
  await page.getByLabel('Title', { exact: true }).fill('Summer holiday')
  await page.getByText('Generate Video').click()
  await expect(page.getByText('Cancel generation')).toBeVisible()
  await page.getByText('Cancel generation').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page
    .locator('summary')
    .getByText('Privacy', { exact: true })
    .or(page.locator('summary').filter({ hasText: 'Privacy' }))
    .first()
    .click()
  await page.getByText('Pick zone on map').click()
  await expect(page.locator('.maplibregl-canvas')).toBeVisible()
  await page.getByLabel('Privacy zone coordinates').fill('0.1, 0')
  await page.getByText('Add privacy zone').click()
  await expect(page.getByText('Trips (1/1)')).toBeVisible()
  await page.getByLabel('Remove zone').click()
  await expect(page.getByText('Trips (3/3)')).toBeVisible()
  await page.getByText('Clear My Data').click()
  await expect(page.getByText('Browse files')).toBeVisible()
  expect(errors).toEqual([])
})
test('mobile drag and drop, cached geography and memory mode', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 810 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Privacy' }).click()
  await page.getByText('Save atlas').click()
  await expect(page.getByText('Atlas saved.')).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    const locations = [
      { lat: 12, lng: 77, timestampMs: 1700000000000 },
      { lat: 12.1, lng: 77.1, timestampMs: 1700000600000 },
    ]
    data.items.add(new File([JSON.stringify({ locations })], 'history.json', { type: 'application/json' }))
    return data
  })
  await page.locator('.upload').dispatchEvent('drop', { dataTransfer: transfer })
  await expect(page.getByText('history.json')).toBeVisible()
  await expect(page.getByLabel('Low Memory Mode')).toBeChecked()
  await expect(page.getByText('Generate Video')).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByLabel('Seek').fill('1')
  await page.getByText('Clear My Data').click()
  await expect(page.getByText('Browse files')).toBeVisible()
})
test('road route requests require consent and date filters update trips', async ({ page }) => {
  const remote: string[] = []
  await page.route('https://router.invalid/**', async (route) => {
    remote.push(route.request().url())
    await route.fulfill({
      json: {
        routes: [
          {
            geometry: {
              coordinates: [
                [77, 12],
                [77.1, 12.2],
                [77.3, 12.35],
              ],
            },
          },
        ],
      },
      headers: { 'access-control-allow-origin': '*' },
    })
  })
  await page.goto('/')
  const segments = ['2024', '2025'].map((year) => ({
    startTime: year + '-04-30T10:00:00Z',
    endTime: year + '-04-30T12:00:00Z',
    activity: { start: 'geo:12,77', end: 'geo:12.35,77.3', activityType: 'DRIVING' },
  }))
  await page.locator('input[type=file]').setInputFiles({
    name: 'sample.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(segments)),
  })
  await page.getByLabel('Year or custom date range').selectOption('2025')
  await expect(page.getByText('Trips (1/1)')).toBeVisible()
  await page.getByText('Missing routes').click()
  await page.getByLabel('Reconstruction').selectOption('Road routing')
  await page.getByLabel('OSRM base URL').fill('https://router.invalid')
  const button = page.getByText('Request road routes')
  await expect(button).toBeDisabled()
  expect(remote).toHaveLength(0)
  await page.getByLabel('I consent').check()
  await button.click()
  await expect(page.getByText(/Roads loaded/)).toBeVisible()
  expect(remote).toHaveLength(1)
})
test('close-up map stays local until consent and works after a provider failure', async ({ page }) => {
  const requests: string[] = []
  await page.route('https://tiles.openfreemap.org/**', async (route) => {
    requests.push(route.request().url())
    await route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const locations = [
    [2.3, 48.85],
    [2.33, 48.862],
    [2.366, 48.86],
    [2.39, 48.88],
  ].map(([lng, lat], i) => ({ lat, lng, timestampMs: 1700000000000 + i * 600000 }))
  await page.locator('input[type=file]').setInputFiles({
    name: 'local.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ locations })),
  })
  await page.getByText('Load street detail').click()
  await expect(page.getByText('Download map tiles')).toBeVisible()
  expect(requests).toHaveLength(0)
  await page.getByText('Download map tiles').click()
  await expect(page.getByRole('alert')).toContainText('offline map')
  expect(requests).toEqual(['https://tiles.openfreemap.org/planet'])
  await page.getByText('Cancel', { exact: true }).click()
  await page.getByLabel('Seek').fill('0.6')
  await expect(page.locator('.screen .spin')).toHaveCount(0)
  await expect(page.getByText('Generate Video')).toBeEnabled()
})
