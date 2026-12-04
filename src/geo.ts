/* ───────── Geocodificación (Photon / OpenStreetMap, sin API key) ───────── */

export type Place = { name: string; lat: number; lng: number }

type PhotonFeature = {
  geometry: { coordinates: [number, number] }
  properties: Record<string, string | undefined>
}

function labelOf(p: PhotonFeature['properties']) {
  const main = p.name || [p.street, p.housenumber].filter(Boolean).join(' ')
  const area = p.city || p.town || p.village || p.district || p.county
  const parts = [main, area !== main ? area : undefined, p.state, p.country].filter(Boolean)
  return [...new Set(parts)].slice(0, 3).join(', ')
}

export type SearchResult = { name: string; title: string; detail: string; lat: number; lng: number }

/** fetch con límite de tiempo: un servicio caído nunca deja la pantalla esperando. */
async function fetchJson<T>(url: string | URL, ms: number, signal?: AbortSignal): Promise<T> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), ms)
  const stop = () => ctrl.abort()
  signal?.addEventListener('abort', stop)
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'Accept-Language': 'es' } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as T
  } finally {
    clearTimeout(t)
    signal?.removeEventListener('abort', stop)
  }
}

// Nominatim pide como máximo 1 consulta por segundo: se ponen en fila
let nominatimNext = 0
async function nominatimSlot() {
  const wait = Math.max(0, nominatimNext - Date.now())
  nominatimNext = Math.max(Date.now(), nominatimNext) + 1000
  if (wait) await new Promise((r) => setTimeout(r, wait))
}

type NominatimItem = {
  lat: string
  lon: string
  name?: string
  display_name: string
  address?: Record<string, string | undefined>
}

function nominatimArea(a: NominatimItem['address'] = {}) {
  return [a.city || a.town || a.village || a.municipality || a.county, a.state].filter(Boolean).join(', ')
}

function nominatimMain(it: NominatimItem) {
  const a = it.address ?? {}
  return (
    it.name ||
    [a.road || a.pedestrian || a.footway, a.house_number].filter(Boolean).join(' ') ||
    a.neighbourhood ||
    a.suburb ||
    it.display_name.split(',')[0]!
  )
}

async function photonSearch(q: string, near: { lat: number; lng: number } | null | undefined, signal?: AbortSignal) {
  const url = new URL('https://photon.komoot.io/api/')
  url.searchParams.set('q', q)
  url.searchParams.set('limit', '6')
  if (near) {
    url.searchParams.set('lat', String(near.lat))
    url.searchParams.set('lon', String(near.lng))
  }
  const data = await fetchJson<{ features: PhotonFeature[] }>(url, 3500, signal)
  return data.features.map((f) => ({
    name: labelOf(f.properties),
    detail: [f.properties.city || f.properties.county, f.properties.state, f.properties.country].filter(Boolean).join(', '),
    title: f.properties.name || f.properties.street || labelOf(f.properties),
    lat: f.geometry.coordinates[1],
    lng: f.geometry.coordinates[0],
  }))
}

async function nominatimSearch(q: string, signal?: AbortSignal): Promise<SearchResult[]> {
  await nominatimSlot()
  const url = new URL('https://nominatim.openstreetmap.org/search')
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('addressdetails', '1')
  url.searchParams.set('limit', '6')
  url.searchParams.set('q', q)
  const data = await fetchJson<NominatimItem[]>(url, 5000, signal)
  return data.map((it) => {
    const title = nominatimMain(it)
    const area = nominatimArea(it.address)
    return {
      title,
      detail: [area, it.address?.country].filter(Boolean).join(', '),
      name: [title, area].filter(Boolean).join(', '),
      lat: Number(it.lat),
      lng: Number(it.lon),
    }
  })
}

let photonDownUntil = 0

/** Busca lugares: Photon (rápido, cercano a ti) y si no responde, Nominatim. */
export async function searchPlaces(
  q: string,
  near?: { lat: number; lng: number } | null,
  signal?: AbortSignal,
): Promise<SearchResult[]> {
  if (Date.now() > photonDownUntil) {
    try {
      return await photonSearch(q, near, signal)
    } catch (err) {
      if (signal?.aborted) throw err
      photonDownUntil = Date.now() + 5 * 60_000 // caído: no lo esperamos por 5 min
    }
  }
  return nominatimSearch(q, signal)
}

/** Nombre del lugar en unas coordenadas: "Calle, Ciudad, Región". */
export async function reverseDetail(lat: number, lng: number, signal?: AbortSignal) {
  await nominatimSlot()
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat}&lon=${lng}`
  const it = await fetchJson<NominatimItem>(url, 4000, signal)
  const area = nominatimArea(it.address)
  const main = nominatimMain(it)
  return { main, area, label: [main, area].filter(Boolean).join(', ') }
}

export async function reversePlace(lat: number, lng: number): Promise<string> {
  try {
    return (await reverseDetail(lat, lng)).label || coordsLabel(lat, lng)
  } catch {
    return coordsLabel(lat, lng)
  }
}

export function coordsLabel(lat: number, lng: number) {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`
}

export function googleMapsLink(lat: number, lng: number) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
}

