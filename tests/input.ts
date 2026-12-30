// Exercise the file picker and parser without storing any Timeline files.
export function activityInput() {
  const hour = 3600000
  const point = (i: number) => ({ lat: i / 10, lng: 0 })
  return JSON.stringify({
    semanticSegments: ['IN_TRAIN', 'FLYING', 'DRIVING'].map((type, i) => ({
      startTime: new Date(Date.UTC(2000, 0, 1) + i * hour).toISOString(),
      endTime: new Date(Date.UTC(2000, 0, 1) + (i + 1) * hour).toISOString(),
      activity: { start: point(i), end: point(i + 1), distanceMeters: 12000, topCandidate: { type } },
    })),
  })
}
