# Travel-Map-Timeline-App

## Travel Wrapped

Turn a Google Maps Timeline export into a silent travel film. React, TypeScript, Tailwind and Vite build a static site. Processing and rendering run on the viewer's device. No app server, keys, accounts or database services are required.

### Run locally

Use Node 24 with npm. On a machine with nvm, run `nvm use 24` first.

```sh
npm ci
npm run dev
```

Open [localhost on port 5173](http://localhost:5173). Choose **Browse files** to open your own Timeline export. To make and serve a production build locally, run the following commands.

```sh
npm run build
npm run preview
```

The output is `dist/`. Serve it over HTTPS or localhost so WebCodecs and workers have the right browser context. Opening the HTML file directly from disk will fail.

### Make a video

1. On Android open Settings → Location → Location Services → Timeline → Export Timeline data. On iPhone open Google Maps → Profile picture → Settings → Export Timeline data. Menus vary by version. Save the export in Files or Downloads.
2. Choose or drop the original Timeline.json. The limit is 20 MiB. Change `MAX_FILE_SIZE_MB` in `src/config/index.ts` to change that limit. Larger settings need additional device testing.
3. Select a departure year or custom dates. Check **Trip filters**, **Trips** and **Missing routes**. Trip checkboxes remove journeys from both the movie and totals. Trip colour swatches are editable.
4. Review **Privacy** before exporting. Select zones on the WebGL map or enter latitude and longitude. Zones exclude whole intersecting journeys. The two automatic controls use recorded home/work tags and stops on at least three distinct days. These are heuristics. Review the remaining shapes, dates and text yourself.
5. Pick a theme, adjust the title and labels, and scrub through the preview. Choose **Generate Video** and leave the tab open. Preview the result and choose **Download MP4**. Closing the result discards its temporary URL.
6. Choose **Clear My Data** to discard the project and any optional atlas cache. Downloads already saved to the device remain in place.

### Browser support

Chrome on desktop was used for the end-to-end tests. Recent Chromium-based browsers with H.264 WebCodecs encoding are the preferred target. Firefox, Safari, mobile devices and embedded webviews depend on their actual codec, worker, Canvas and WebAssembly support. Those environments have not been validated on physical devices. The zone picker needs WebGL2. Manual coordinates remain available without it.

- Defaults are H.264 MP4, 1080 × 1920, 30 FPS, 30 seconds and 900 frames. The video has no audio track. The resolution setting controls the short edge. The long edge is rounded to an even number. Custom duration accepts whole seconds from 3 to 180.
- The encoder checks AVC profiles and uses WebCodecs with Mediabunny, bounded queues and explicit frame disposal. The fallback uses the local single-threaded FFmpeg.wasm core on one second of JPEGs at a time and concatenates H.264 segments. It is limited to 720p, at most 30 FPS and up to 60 seconds. The core downloads on demand and is about 32 MB before compression. It works without SharedArrayBuffer.
- Low Memory Mode is enabled on narrow phones. It reduces preview resolution, cartographic detail, glow cost and encoder queue size. The final compressed output must still fit in memory, so long or high-FPS exports can exceed device limits. Try 720p, 24 FPS and a shorter duration. Hardware acceleration depends on the browser and driver.

### Privacy and map data

Your Timeline file is processed directly on your device. You control what appears in your video.

The app has no analytics or upload API. The File API reads 256 KiB slices in a worker. Only parsed journeys are returned to the editor. No project or private coordinate data is stored in IndexedDB. **Privacy → Save atlas** caches a fixed allowlist of public map files only. The page and JavaScript must still be loaded. Browser HTTP caches may retain static app resources.

Maps and geocoding run offline by default. For detailed city roads and waterways, select **Map theme → Load street detail → Download map tiles**. This explicitly requests tiles from [OpenFreeMap](https://openfreemap.org/). The provider receives your IP address and approximate areas for the selected trips. Only coarse tile indices are sent. The app holds the tiles in project memory for preview and export, with up to 40 tiles per request (16 in Low Memory Mode), prioritizing frequently visited areas. Other areas use the offline map. Remove and reload street detail to cover a different selection.

The optional **Road routing** control needs a user-specified OSRM base URL, consent and an explicit request. Use an HTTPS service that accepts browser CORS requests and permits this use. A local development router may also run on localhost. Each eligible gap or two-point driving/unknown segment sends its two endpoints in a URL. The operator may log those coordinates. No Timeline file, timestamp or place label is sent. Check any routing data attribution requirements before sharing. There is no built-in road graph. Failures leave approximate connections.

### Interpretation and limits

- `src/services/timelineParser.ts` supports modern semanticSegments, timelinePath, rawSignals, legacy timelineObjects, locations and array-based exports. It reads decimal coordinates, degree strings, geo URIs, E7 coordinates, ISO offsets and timestamp milliseconds. Unusable points and unsupported records are skipped. Malformed files are rejected. Fields vary across Google releases.
- `tripDetector.ts` merges timestamped samples into non-overlapping activity intervals, discards later overlapping activity records, filters poor accuracy and implausible jumps, separates stops and flags gaps. It uses plausible activity metres first and Haversine segment sums otherwise. Values derived from GPS are listed as estimates. Repeated endpoints and potential flights are inferred. Gaps, duplicate sources, sparse data and noise can still skew results. A recorded activity with only endpoints has no known street geometry.
- Date filters and monthly distance use departure dates. Travel days count distinct sample dates on selected journeys. A trip crossing midnight is selected as a unit. Raw timestamps without local offsets use UTC. Cities, regions and countries are inferred from nearby GeoNames settlements at trip endpoints. Rural, coastal and border locations can be wrong or absent. Edits correct the on-screen labels while the statistics keep their original geographic classification.
- The preview and export share a deterministic camera and route engine. Canvas draws a regional, latitude-scaled projection, wrapped longitudes and great-circle flight segments over cached relief and vectors. The WebGL MapLibre picker displays route geometry for privacy review. The six styles are colour treatments of bundled geography. Satellite-style uses relief and night lights. Regional views use 60-pixel-per-degree hillshade with vector coastlines, roads and settlement lights. The app loads the same terrain archive everywhere and decodes nearby sections on device. The offline atlas is sparse at city scale. Optional street detail adds finer vector geometry where available. Polar or very long routes can distort. Europe has a higher-resolution inset. Lots of short journeys in a short movie can advance by more than one trip per frame.
- The intro, path animation and summary scale with duration. Mid-route speed changes easing within the allotted time. Export frames use explicit microsecond timestamps. The MP4 includes geographic source credits and no embedded GPS tags. Visible travel paths, captions and counters can reveal personal information.

### Tests

Use a local Google Chrome installation and put FFmpeg and FFprobe on PATH for video inspection. For an installed Playwright Chromium build set `CHROME_CHANNEL=chromium`. Codec availability varies by build.

```sh
npm test
npm run build
npm run e2e
```

Vitest creates synthetic exports in memory, including 5, 10 and 20 MiB fixtures. Playwright serves the production build on port 4187 with the security headers, tests uploads, cancellation, responsive controls, cache and consent, downloads two actual MP4 files, checks their streams with FFprobe and runs black-frame detection on the default video. The routing test intercepts a fictional endpoint. Test inputs are generated in memory. Generated videos are under ignored `test-results/`.

### GitHub and Vercel

1. Keep private inputs, reference videos and local exports outside the repository or under ignored `private/`. Never put private files into `public/`. Vite copies that directory into the build. Check `git status --short --untracked-files=all` before staging.
2. When publication is authorized, commit the reviewed app files and lockfile to a GitHub repository and push the intended branch. Review the staged contents with `git diff --cached --stat` first.
3. In Vercel, choose **Add New → Project**, import that repository, select **Vite**, and leave the root at the repository root. Choose Node 24, install with `npm ci`, build with `npm run build` and use `dist` as the output directory. No environment variables are required.
4. Deploy and open the HTTPS preview. Choose a Timeline file, generate a video and check the download before promoting it. The app uses a single root URL. No fallback rewrite is needed. `vercel.json` sets caching, WebAssembly content type, CSP, COOP and COEP. Keep workers and atlas files same-origin.

### Data and software credits

The generated, self-hosted atlas is included. No data preparation is needed to run the site.

- Optional street detail from [OpenFreeMap](https://openfreemap.org/) © [OpenMapTiles](https://openmaptiles.org/), data from [OpenStreetMap](https://www.openstreetmap.org/copyright).
- [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) provides public-domain relief, rivers, roads, boundaries and geographical points. Countries and land also use the Natural Earth-derived world-atlas package.
- Night lights are adapted from the [2016 NASA Black Marble grayscale map](https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/). NASA Earth Observatory images by Joshua Stevens, using Suomi NPP VIIRS data from Miguel Román, NASA GSFC.
- Town names, population, state and country codes are filtered and compressed from [GeoNames](https://www.geonames.org/export/) cities1000 and admin1CodesASCII under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- To regenerate the atlas, unpack the Natural Earth GRAY_HR_SR_OB_DR relief, 10m roads, urban_areas, admin_1_states_provinces_lines, rivers_lake_centerlines and geography_regions_points, and the two GeoNames text files in an external folder. Place BlackMarble_2016_3km_gray.jpg there as night.jpg. Run `node scripts/atlas.mjs /path/to/folder` and `node scripts/detail.mjs /path/to/folder`, then `node scripts/relief.mjs /path/to/folder/GRAY_HR_SR_OB_DR.tif`. Change the cache version in atlasCache.ts when replacing the bundled data.
- See `public/licenses/` for Inter, Manrope, MapLibre GL JS, Mediabunny and GPL notices. The fallback includes the unmodified [FFmpeg.wasm core](https://github.com/ffmpegwasm/ffmpeg.wasm) from @ffmpeg/core 0.12.10 with libx264. Keep license notices and make the corresponding source and build instructions available when redistributing the core.
