// Cache only allowlisted, public map files. The database never receives a project.
const names = [
  'earth.webp',
  'relief.bin',
  'europe.webp',
  'cities.gz',
  'lines.gz',
  'detail.gz',
  'landmarks.gz',
  'world.json',
] as const
const database = 'travel-wrapped-atlas-v1'
function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(database, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('files')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function cached(file: string): Promise<Blob | undefined> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files')
    const read = tx.objectStore('files').get(file)
    read.onsuccess = () => resolve(read.result)
    read.onerror = () => reject(read.error)
    db.close()
  })
}
export async function resource(file: string) {
  if (!names.some((n) => n === file)) throw Error('Unknown map asset.')
  const saved = await cached(file).catch(() => undefined)
  if (saved) return new Response(saved)
  return fetch('/maps/' + file)
}
export async function saveAtlas() {
  const files = await Promise.all(
    names.map(async (n) => {
      const response = await resource(n)
      if (!response.ok) throw Error('Download failed.')
      return response.blob()
    }),
  )
  const db = await open()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite')
    names.forEach((n, i) => tx.objectStore('files').put(files[i], n))
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    db.close()
  })
}
export function clearAtlas() {
  if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase(database)
}
