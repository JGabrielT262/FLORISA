import type {
  ActivityItem,
  OnThisDayItem,
  Person,
  AlbumDetail,
  FamilyMember,
  UserStats,
  AlbumSummary,
  InviteInfo,
  MediaKind,
  Perms,
  Memory,
  Role,
  SessionUser,
} from './types'

const TOKEN_KEY = 'florisa-token'

/** En el APK no hay proxy: las llamadas van al servidor publicado (VITE_API_URL). En la web queda vacío. */
export const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

export function getToken() {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
  if (!token) clearMediaCache()
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  let res: Response
  try {
    res = await fetch(`${API_BASE}/api${path}`, { ...init, headers })
  } catch {
    throw new ApiError(0, 'No hay conexión con el servidor')
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const fallback =
      res.status === 404
        ? 'No se pudo conectar con Florisa. Espera un momento e inténtalo de nuevo.'
        : res.status === 401
          ? 'Sesión expirada. Vuelve a entrar.'
          : `Error ${res.status}`
    throw new ApiError(res.status, data.error || fallback)
  }
  return data as T
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
})

/* Auth */

export type AuthPayload = { token: string; user: SessionUser; joinedAlbumId: string | null }

export const register = (body: {
  name: string
  email: string
  password: string
  inviteCode?: string
  role?: Role
}) => request<AuthPayload>('/auth/register', json('POST', body))

export const login = (body: { email: string; password: string; inviteCode?: string; role?: Role }) =>
  request<AuthPayload>('/auth/login', json('POST', body))

export const me = () => request<{ user: SessionUser }>('/me')

/* Historial y notificaciones */

export const listActivity = (q: { since?: string; before?: string; limit?: number } = {}) => {
  const p = new URLSearchParams()
  if (q.since) p.set('since', q.since)
  if (q.before) p.set('before', q.before)
  if (q.limit) p.set('limit', String(q.limit))
  return request<ActivityItem[]>(`/activity?${p}`)
}

/** Recuerdos de "un día como hoy" desde `from` (fecha local AAAA-MM-DD) y los `days` días siguientes */
export const onThisDay = (from: string, days = 1) =>
  request<OnThisDayItem[]>(`/memories/on-this-day?from=${from}&days=${days}`)

/** Deja constancia de que viste un recuerdo (para el historial de quienes comparten el álbum) */
export const markSeen = (memoryId: string) => request<void>(`/memories/${memoryId}/seen`, json('POST')).catch(() => {})

export const savePushToken = (token: string, platform = 'android') =>
  request<void>('/push/token', json('POST', { token, platform }))

/* Compartir todo mi contenido y administrar a las personas */

export const getShareAll = () => request<{ code: string; perms: Perms }>('/me/share')
export const regenerateShareAll = () => request<{ code: string; perms: Perms }>('/me/share/regenerate', json('POST'))
export const setShareAllPerms = (perms: Perms) => request<Perms>('/me/share/perms', json('PUT', perms))
export const listPeople = () => request<Person[]>('/me/people')
export const setPersonPerms = (userId: string, perms: Perms, albumId?: string) =>
  request<void>(`/me/people/${userId}`, json('PATCH', { perms, albumId }))
export const removePerson = (userId: string, albumId?: string) =>
  request<void>(`/me/people/${userId}${albumId ? `?albumId=${albumId}` : ''}`, json('DELETE'))

/* Invitaciones */

export const peekInvite = (code: string) => request<InviteInfo>(`/invites/${encodeURIComponent(code)}`)

export const acceptInvite = (code: string, role: Role) =>
  request<{ albumId: string }>(`/invites/${encodeURIComponent(code)}/accept`, json('POST', { role }))

/* Álbumes */

export const listAlbums = () => request<AlbumSummary[]>('/albums')
export const getAlbum = (id: string) => request<AlbumDetail>(`/albums/${id}`)

export const createAlbum = (form: FormData) => request<{ id: string }>('/albums', { method: 'POST', body: form })

export function updateAlbum(id: string, body: FormData | Record<string, unknown>) {
  blobCache.delete(`/albums/${id}/cover`)
  return request<{ ok: true }>(
    `/albums/${id}`,
    body instanceof FormData ? { method: 'PATCH', body } : json('PATCH', body),
  )
}

/* Perfil */

export const myStats = () => request<UserStats>('/me/stats')
export const updateMe = (form: FormData) => request<{ user: SessionUser }>('/me', { method: 'PATCH', body: form })
export const changePassword = (current: string, next: string) =>
  request<{ ok: true }>('/me/password', json('POST', { current, next }))

/* Árbol genealógico */

export const listFamily = (albumId: string) => request<FamilyMember[]>(`/albums/${albumId}/family`)
export const createFamilyMember = (albumId: string, form: FormData) =>
  request<FamilyMember>(`/albums/${albumId}/family`, { method: 'POST', body: form })
export const updateFamilyMember = (id: string, form: FormData) =>
  request<FamilyMember>(`/family/${id}`, { method: 'PUT', body: form })
export const deleteFamilyMember = (id: string) => request<void>(`/family/${id}`, json('DELETE'))

export const deleteAlbum = (id: string) => request<void>(`/albums/${id}`, json('DELETE'))

export const regenerateInvite = (id: string) =>
  request<{ inviteCode: string }>(`/albums/${id}/invite/regenerate`, json('POST'))

export const removeMember = (albumId: string, userId: string | 'me') =>
  request<void>(`/albums/${albumId}/members/${userId}`, json('DELETE'))

export const setMemberRole = (albumId: string, userId: string, role: 'partner' | 'family' | 'friend') =>
  request<void>(`/albums/${albumId}/members/${userId}`, json('PATCH', { role }))

export const setMemberPerms = (albumId: string, userId: string, perms: Perms) =>
  request<void>(`/albums/${albumId}/members/${userId}`, json('PATCH', { perms }))

export const setInvitePerms = (albumId: string, perms: Perms) =>
  request<Perms>(`/albums/${albumId}/invite/perms`, json('PUT', perms))

/* Recuerdos */

export const listMemories = (albumId: string) => request<Memory[]>(`/albums/${albumId}/memories`)


export const deleteMemory = (id: string) => request<void>(`/memories/${id}`, json('DELETE'))

/* Archivos (con caché en memoria para no descargarlos dos veces) */

const blobCache = new Map<string, Promise<string | null>>()
/** URLs ya listas: permiten mostrar la foto en el primer cuadro, sin pasar por la versión borrosa */
const ready = new Map<string, string>()

/** La URL local de un archivo si ya está descargado (o null), sin esperar. */
export function peekBlobUrl(path: string) {
  return ready.get(path) ?? null
}

function clearMediaCache() {
  for (const p of blobCache.values()) p.then((u) => u && URL.revokeObjectURL(u))
  blobCache.clear()
  ready.clear()
  // al cerrar sesión, lo guardado en el teléfono también se borra
  if (typeof caches !== 'undefined') {
    void caches.delete(MEDIA_CACHE).catch(() => {})
    void caches.delete('florisa-music-v1').catch(() => {})
  }
}

/* Fotos, miniaturas y música guardadas en el dispositivo: cada archivo se descarga
   una sola vez y después abre al instante, incluso al volver a abrir la app. */
const MEDIA_CACHE = 'florisa-media-v1'
const KEEP = /^\/memories\/[^/]+\/(photo|thumb|music)$/
/** cada cuánto se revisa (en segundo plano) si un archivo guardado cambió */
const RECHECK_MS = 6 * 60 * 60 * 1000
const checked = new Set<string>()

if (typeof caches !== 'undefined') void caches.delete('florisa-music-v1').catch(() => {})

async function openMediaCache() {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(MEDIA_CACHE)
  } catch {
    return null
  }
}

function store(cache: Cache | null, url: string, blob: Blob) {
  void cache
    ?.put(url, new Response(blob, { headers: { 'Content-Type': blob.type || 'application/octet-stream', 'X-Saved-At': String(Date.now()) } }))
    .catch(() => {})
}

/** Revisa en segundo plano si el archivo guardado cambió (sin bajarlo si es el mismo). */
async function recheck(path: string, url: string, token: string, cache: Cache, size: number) {
  const ctrl = new AbortController()
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal })
    if (!res.ok) {
      ctrl.abort()
      if (res.status === 404) void cache.delete(url)
      return
    }
    const len = Number(res.headers.get('Content-Length') || 0)
    if (len && len === size) {
      ctrl.abort()
      store(cache, url, (await cache.match(url).then((r) => r?.blob())) ?? new Blob())
      return
    }
    const blob = await res.blob()
    store(cache, url, blob)
    if (blob.size !== size) {
      blobCache.delete(path) // la próxima vez se ve la nueva
      ready.delete(path)
    }
  } catch {
    /* sin conexión: se queda la guardada */
  }
}

async function keptBlobUrl(path: string, token: string) {
  const url = `${API_BASE}/api${path}`
  const cache = await openMediaCache()
  const hit = await cache?.match(url).catch(() => undefined)
  if (hit && cache) {
    const blob = await hit.blob()
    const savedAt = Number(hit.headers.get('X-Saved-At') || 0)
    if (!checked.has(path) && Date.now() - savedAt > RECHECK_MS) {
      checked.add(path)
      void recheck(path, url, token, cache, blob.size)
    }
    return URL.createObjectURL(blob)
  }
  checked.add(path)
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) return null
  const blob = await res.blob()
  store(cache, url, blob)
  return URL.createObjectURL(blob)
}

/** Deja un archivo guardado en el teléfono sin cargarlo en memoria (para precargar muchos). */
export async function warmMedia(path: string) {
  const token = getToken()
  if (!token || !KEEP.test(path) || blobCache.has(path)) return
  const url = `${API_BASE}/api${path}`
  const cache = await openMediaCache()
  if (!cache || (await cache.match(url).catch(() => undefined))) return
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    if (res.ok) store(cache, url, await res.blob())
  } catch {
    /* sin conexión */
  }
}

/** Descarga un archivo protegido y devuelve una URL local (con caché por ruta + versión). */
export function blobUrl(path: string): Promise<string | null> {
  const cached = blobCache.get(path)
  if (cached) return cached
  const token = getToken()
  if (!token) return Promise.resolve(null)
  const p = (KEEP.test(path)
    ? keptBlobUrl(path, token)
    : fetch(`${API_BASE}/api${path}`, { headers: { Authorization: `Bearer ${token}` } }).then(async (res) =>
        res.ok ? URL.createObjectURL(await res.blob()) : null,
      )
  )
    .catch(() => null)
    .then((u) => {
      if (!u) blobCache.delete(path)
      else if (blobCache.get(path) === p) ready.set(path, u)
      return u
    })
  blobCache.set(path, p)
  return p
}

export const mediaPath = (id: string, kind: MediaKind) => `/memories/${id}/${kind}`

function forgetMedia(id: string, kind: MediaKind) {
  const path = mediaPath(id, kind)
  blobCache.get(path)?.then((u) => u && URL.revokeObjectURL(u))
  blobCache.delete(path)
  ready.delete(path)
  if (KEEP.test(path)) void openMediaCache().then((c) => c?.delete(`${API_BASE}/api${path}`))
}

/** Guarda en caché el archivo recién subido: al abrir el recuerdo no hay que descargarlo otra vez. */
export function primeMedia(id: string, kind: MediaKind, blob: Blob) {
  forgetMedia(id, kind)
  const url = URL.createObjectURL(blob)
  blobCache.set(mediaPath(id, kind), Promise.resolve(url))
  ready.set(mediaPath(id, kind), url)
}

/** Sube un recuerdo mostrando el progreso (útil para videos). */
export function sendMemory(
  target: { albumId: string } | { memoryId: string },
  form: FormData,
  onProgress: (fraction: number) => void,
) {
  const isNew = 'albumId' in target
  // Solo se olvida lo que de verdad cambia (editar el título no vuelve a bajar la foto)
  if (!isNew) {
    const id = target.memoryId
    if (form.has('photo') || form.has('video')) for (const k of ['photo', 'video', 'thumb'] as const) forgetMedia(id, k)
    if (form.has('thumb')) forgetMedia(id, 'thumb')
    if (form.has('music') || form.has('remove_music')) forgetMedia(id, 'music')
  }
  const url = isNew ? `${API_BASE}/api/albums/${target.albumId}/memories` : `${API_BASE}/api/memories/${target.memoryId}`
  return new Promise<Memory>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(isNew ? 'POST' : 'PUT', url)
    const token = getToken()
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
    xhr.onload = () => {
      let data: { error?: string } = {}
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        /* vacío */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as Memory)
      else if (xhr.status === 413)
        reject(new ApiError(413, "El archivo es muy pesado para subirlo (máx. ~4 MB). Prueba con un video más corto o una foto más ligera."))
      else reject(new ApiError(xhr.status, data.error || `No se pudo guardar (error ${xhr.status})`))
    }
    xhr.onerror = () => reject(new ApiError(0, 'Se perdió la conexión al subir'))
    xhr.send(form)
  })
}
