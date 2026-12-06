import { useEffect, useState, type CSSProperties } from 'react'
import { blobUrl, mediaPath, peekBlobUrl } from './api'
import type { AlbumColor, AlbumKind, AlbumSummary, MediaKind, Role } from './types'

/* ───────── Formato ───────── */

export function formatDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = {}) {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-MX', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...opts,
  })
}

export function monthKey(iso: string) {
  const [y, m] = iso.split('-').map(Number)
  const label = new Date(y, m - 1, 1).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function todayIso() {
  const d = new Date()
  const tz = d.getTimezoneOffset() * 60000
  return new Date(d.getTime() - tz).toISOString().slice(0, 10)
}

export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
}

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Creador',
  partner: 'Pareja',
  family: 'Familia',
  friend: 'Amistad',
}

export const COLORS: Record<AlbumColor, { label: string; a: string; b: string; glow: string; ink: string }> = {
  rose: { label: 'Rosa', a: '#ff9ec0', b: '#c78bff', glow: 'rgba(255,140,180,.45)', ink: '#b2386b' },
  lavender: { label: 'Lavanda', a: '#c3b5ff', b: '#8d7cff', glow: 'rgba(150,130,255,.45)', ink: '#5b45d6' },
  ocean: { label: 'Cielo', a: '#8fe3ff', b: '#7aa2ff', glow: 'rgba(110,180,255,.45)', ink: '#2c64c9' },
  gold: { label: 'Durazno', a: '#ffd99a', b: '#ff9f7a', glow: 'rgba(255,180,120,.45)', ink: '#b8592a' },
  mint: { label: 'Menta', a: '#a6f4d4', b: '#5ccfb8', glow: 'rgba(90,210,180,.45)', ink: '#1f8a74' },
  sunset: { label: 'Coral', a: '#ffb3a1', b: '#ff7fa3', glow: 'rgba(255,130,150,.45)', ink: '#c23d5c' },
}

export function colorVars(color: AlbumColor) {
  const c = COLORS[color] ?? COLORS.rose
  return { '--c-a': c.a, '--c-b': c.b, '--c-glow': c.glow, '--c-ink': c.ink } as CSSProperties
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
}

export function inviteLink(code: string) {
  const base = String(import.meta.env.VITE_APP_URL || window.location.origin).replace(/\/$/, '')
  return `${base}/?invite=${encodeURIComponent(code)}`
}

export function mapsLink(place: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`
}

/* ───────── Hooks ───────── */

/** URL local de un archivo protegido de la API (ruta tipo `/users/x/avatar?v=3`). */
export function useBlob(path: string | null | undefined) {
  const [state, setState] = useState<{ key: string; url: string | null } | null>(null)
  const key = path ?? ''
  useEffect(() => {
    if (!key) return
    let alive = true
    blobUrl(key).then((url) => alive && setState({ key, url }))
    return () => {
      alive = false
    }
  }, [key])
  // si ya está descargado se usa de inmediato (sin mostrar antes la versión borrosa)
  return (key ? peekBlobUrl(key) : null) ?? (state && state.key === key ? state.url : null)
}

export function useMediaUrl(id: string | null | undefined, kind: MediaKind, enabled = true) {
  return useBlob(id && enabled ? mediaPath(id, kind) : null)
}

export function useReducedMotion() {
  const [reduced, setReduced] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  )
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!mq) return
    const fn = () => setReduced(mq.matches)
    mq.addEventListener('change', fn)
    return () => mq.removeEventListener('change', fn)
  }, [])
  return reduced
}

/* ───────── Procesado de archivos en el navegador ───────── */

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('No se pudo leer la imagen'))
    img.src = src
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo procesar'))), 'image/jpeg', quality),
  )
}

function drawScaled(source: CanvasImageSource, w: number, h: number, max: number) {
  const scale = Math.min(1, max / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** Reduce la foto (máx 2200px) y genera una miniatura (máx 640px). */
export async function processPhoto(file: File) {
  if (file.type === 'image/gif') return { photo: file as Blob, thumb: null }
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    const big = drawScaled(img, img.naturalWidth, img.naturalHeight, 2200)
    const small = drawScaled(img, img.naturalWidth, img.naturalHeight, 640)
    const photo = file.size < 900_000 && img.naturalWidth <= 2200 ? file : await canvasToBlob(big, 0.86)
    return { photo, thumb: await canvasToBlob(small, 0.8) }
  } catch {
    return { photo: file as Blob, thumb: null }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Lee duración del video y saca un fotograma como portada. */
export function inspectVideo(file: File) {
  return new Promise<{ duration: number; thumb: Blob | null }>((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    video.src = url
    const done = (r: { duration: number; thumb: Blob | null }) => {
      URL.revokeObjectURL(url)
      resolve(r)
    }
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(1, (video.duration || 2) / 3)
    }
    video.onseeked = async () => {
      try {
        const c = drawScaled(video, video.videoWidth, video.videoHeight, 640)
        done({ duration: video.duration, thumb: await canvasToBlob(c, 0.8) })
      } catch {
        done({ duration: video.duration, thumb: null })
      }
    }
    video.onerror = () => done({ duration: 0, thumb: null })
    setTimeout(() => done({ duration: video.duration || 0, thumb: null }), 8000)
  })
}

/* ───────── Tipos de álbum ───────── */


export const KINDS: Record<
  AlbumKind,
  {
    label: string
    icon: string
    blurb: string
    defaultName: string
    startLabel: string
    togetherLabel: string
    color: AlbumColor
  }
> = {
  couple: {
    label: 'Pareja',
    icon: 'heart',
    blurb: 'Su historia de amor: aniversario, cómo se conocieron y el tiempo que llevan juntos.',
    defaultName: 'Nuestra historia',
    startLabel: 'Fecha de aniversario',
    togetherLabel: 'juntos',
    color: 'rose',
  },
  family: {
    label: 'Familia',
    icon: 'tree',
    blurb: 'Recuerdos familiares con un árbol genealógico que todos pueden completar.',
    defaultName: 'Nuestra familia',
    startLabel: 'Fecha especial de la familia (opcional)',
    togetherLabel: 'como familia',
    color: 'gold',
  },
  friends: {
    label: 'Amigos',
    icon: 'users',
    blurb: 'Las aventuras del grupo, desde cuándo son amigos y su frase.',
    defaultName: 'Los de siempre',
    startLabel: 'Amigos desde',
    togetherLabel: 'de amistad',
    color: 'ocean',
  },
  other: {
    label: 'Otro',
    icon: 'image',
    blurb: 'Un viaje, un proyecto, una mascota… cualquier historia que quieras guardar.',
    defaultName: 'Mi álbum',
    startLabel: 'Comenzó el (opcional)',
    togetherLabel: 'desde el inicio',
    color: 'lavender',
  },
}

/* ───────── Tiempo juntos ───────── */

function parseLocal(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}

export function elapsed(startIso: string, now = new Date()) {
  const start = parseLocal(startIso)
  let years = now.getFullYear() - start.getFullYear()
  let months = now.getMonth() - start.getMonth()
  let days = now.getDate() - start.getDate()
  if (days < 0) {
    months -= 1
    days += new Date(now.getFullYear(), now.getMonth(), 0).getDate()
  }
  if (months < 0) {
    years -= 1
    months += 12
  }
  const ms = now.getTime() - start.getTime()
  return {
    future: ms < 0,
    years,
    months,
    days,
    totalDays: Math.floor(ms / 86400000),
    hours: now.getHours(),
    minutes: now.getMinutes(),
    seconds: now.getSeconds(),
  }
}

export function nextAnniversary(startIso: string, now = new Date()) {
  const start = parseLocal(startIso)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let next = new Date(today.getFullYear(), start.getMonth(), start.getDate())
  if (next < today) next = new Date(today.getFullYear() + 1, start.getMonth(), start.getDate())
  const daysLeft = Math.round((next.getTime() - today.getTime()) / 86400000)
  return { date: next, daysLeft, number: next.getFullYear() - start.getFullYear() }
}

const MILESTONES = [100, 200, 300, 365, 500, 730, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 15000]

export function nextMilestone(startIso: string, now = new Date()) {
  const total = elapsed(startIso, now).totalDays
  const n = MILESTONES.find((m) => m > total)
  if (!n) return null
  const date = parseLocal(startIso)
  date.setDate(date.getDate() + n)
  return { days: n, inDays: n - total, date }
}

export function durationText(startIso: string | null | undefined) {
  if (!startIso) return ''
  const e = elapsed(startIso)
  if (e.future) return 'aún no empieza'
  const parts: string[] = []
  if (e.years) parts.push(`${e.years} ${e.years === 1 ? 'año' : 'años'}`)
  if (e.months) parts.push(`${e.months} ${e.months === 1 ? 'mes' : 'meses'}`)
  if (!e.years && (e.days || !parts.length)) parts.push(`${e.days} ${e.days === 1 ? 'día' : 'días'}`)
  return parts.join(' y ')
}

export function albumCoverPath(a: Pick<AlbumSummary, 'id' | 'has_cover' | 'cover_v' | 'cover_id'>) {
  if (a.has_cover) return `/albums/${a.id}/cover?v=${a.cover_v}`
  if (a.cover_id) return mediaPath(a.cover_id, 'thumb')
  return null
}

export function avatarPath(u: { id: string; has_avatar?: boolean; avatar_v?: number } | null | undefined) {
  return u?.has_avatar ? `/users/${u.id}/avatar?v=${u.avatar_v ?? 0}` : null
}

export function ageText(birth: string | null, death: string | null) {
  if (!birth) return ''
  const by = birth.slice(0, 4)
  if (death) return `${by} – ${death.slice(0, 4)}`
  const e = elapsed(birth)
  return `${by} · ${e.years} años`
}

export function isoOf(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
