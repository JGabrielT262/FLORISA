/* ───────── Música de los recuerdos ─────────
 * Un solo reproductor para toda la app: al cambiar de canción, la anterior se
 * desvanece mientras la nueva entra (crossfade). Cada recuerdo suena solo su
 * fragmento de 15 s y vuelve a empezar con un fundido suave.
 */
import { useSyncExternalStore } from 'react'
import { Capacitor } from '@capacitor/core'
import { blobUrl, mediaPath } from './api'

export const CLIP_SECONDS = 15
const MAX_VOL = 0.85

type Track = {
  audio: HTMLAudioElement
  memoryId: string
  owner: string
  start: number
  end: number
  target: number
  raf: number
  looping: boolean
  dead: boolean
}

let current: Track | null = null
let paused = false
let token = 0
let pendingOwner: string | null = null
const listeners = new Set<() => void>()
let snapshot = { memoryId: null as string | null, owner: null as string | null, playing: false }

function emit() {
  snapshot = {
    memoryId: current?.memoryId ?? null,
    owner: current?.owner ?? null,
    playing: Boolean(current && !paused && !current.audio.paused),
  }
  listeners.forEach((l) => l())
}

/** Lleva el volumen a `to` en `ms`, y al terminar ejecuta `done`. */
function fade(t: Track, to: number, ms: number, done?: () => void) {
  // una canción que ya se está apagando nunca vuelve a subir (evita que siga sonando de fondo)
  if (t.dead && to > 0) return
  cancelAnimationFrame(t.raf)
  const from = t.audio.volume
  const t0 = performance.now()
  const step = (now: number) => {
    const k = ms <= 0 ? 1 : Math.min(1, (now - t0) / ms)
    // curva suave (ease-in-out) para que el cambio no se note
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2
    t.audio.volume = Math.max(0, Math.min(1, from + (to - from) * e))
    if (k < 1) t.raf = requestAnimationFrame(step)
    else done?.()
  }
  t.raf = requestAnimationFrame(step)
}

function retire(t: Track, ms: number) {
  t.dead = true
  fade(t, 0, ms, () => {
    t.audio.pause()
    t.audio.removeAttribute('src')
    t.audio.load()
  })
}

/** Reproduce el fragmento de un recuerdo con fundido de entrada (y salida de la canción anterior). */
export async function playClip(owner: string, memoryId: string, start = 0, fadeMs = 900) {
  if (current && current.memoryId === memoryId && !current.dead) {
    current.owner = owner
    if (paused || current.audio.paused) resume()
    emit()
    return
  }
  const my = ++token
  pendingOwner = owner
  const url = await blobUrl(mediaPath(memoryId, 'music'))
  if (!url || my !== token) return
  pendingOwner = null

  const audio = new Audio(url)
  audio.preload = 'auto'
  audio.volume = 0
  const t: Track = {
    audio,
    memoryId,
    owner,
    start: Math.max(0, start),
    end: Math.max(0, start) + CLIP_SECONDS,
    target: MAX_VOL,
    raf: 0,
    looping: false,
    dead: false,
  }

  const old = current
  current = t
  paused = false
  if (old) retire(old, fadeMs)

  audio.addEventListener('loadedmetadata', () => {
    if (audio.duration && t.start >= audio.duration - 1) t.start = 0
    t.end = Math.min(t.start + CLIP_SECONDS, audio.duration || t.start + CLIP_SECONDS)
    audio.currentTime = t.start
  })
  // Al final del fragmento: fundido, vuelve al inicio y fundido de entrada
  audio.addEventListener('timeupdate', () => {
    if (t.dead || t.looping || paused) return
    if (audio.currentTime >= t.end - 0.9) {
      t.looping = true
      fade(t, 0, 800, () => {
        audio.currentTime = t.start
        t.looping = false
        if (!t.dead && !paused) fade(t, t.target, 800)
      })
    }
  })
  audio.addEventListener('play', emit)
  audio.addEventListener('pause', emit)
  audio.addEventListener('ended', () => {
    if (t.dead) return
    audio.currentTime = t.start
    void audio.play().catch(() => {})
  })

  try {
    audio.currentTime = t.start
  } catch {
    /* se fija al cargar */
  }
  try {
    await audio.play()
    if (current === t && !t.dead) fade(t, t.target, fadeMs)
    else audio.pause()
  } catch {
    // El navegador bloquea el audio hasta que la persona toque la página
    if (current === t) {
      current = null
      paused = false
    }
  }
  emit()
}

/* ── Precarga: las canciones que vienen se descargan antes, una por una ── */
let preloadChain: Promise<unknown> = Promise.resolve()
const preloaded = new Set<string>()
export function preloadMusic(ids: (string | null | undefined)[]) {
  for (const id of ids) {
    if (!id || preloaded.has(id)) continue
    preloaded.add(id)
    preloadChain = preloadChain.then(() => blobUrl(mediaPath(id, 'music'))).catch(() => {})
  }
}

/** Apaga la música con fundido. Si se da `owner`, solo si esa parte de la app la estaba tocando. */
export function stopClip(owner?: string, fadeMs = 700) {
  const who = current?.owner ?? pendingOwner
  if (owner && who !== owner) return
  token++
  pendingOwner = null
  if (!current) return
  const t = current
  current = null
  paused = false
  retire(t, fadeMs)
  emit()
}

export function pauseClip() {
  if (!current) return
  const t = current
  paused = true
  fade(t, 0, 350, () => t.audio.pause())
  emit()
}

export function resume() {
  if (!current) return
  const t = current
  paused = false
  void t.audio
    .play()
    .then(() => {
      if (!t.dead && current === t && !paused) fade(t, t.target, 500)
      else if (t.dead || current !== t) t.audio.pause()
    })
    .catch(() => {})
  emit()
}

/* ── Al salir de la app (botón de inicio, otra app, pantalla apagada) ──
   La música se pausa al instante (sin fundido: en segundo plano las animaciones se congelan
   y el fundido nunca terminaba) y al volver se reanuda donde iba, con fundido de entrada. */
let pausedByBackground = false

function goBackground() {
  if (!current || paused || current.audio.paused) return
  pausedByBackground = true
  const t = current
  paused = true
  cancelAnimationFrame(t.raf)
  t.audio.pause()
  emit()
}

function goForeground() {
  if (!pausedByBackground) return
  pausedByBackground = false
  if (!current || current.dead) return
  current.audio.volume = 0
  resume()
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => (document.hidden ? goBackground() : goForeground()))
  // Capacitor (Android) avisa también con estos eventos
  document.addEventListener('pause', goBackground)
  document.addEventListener('resume', goForeground)
  window.addEventListener('pagehide', goBackground)
}
if (Capacitor.isNativePlatform()) {
  void import('@capacitor/app').then(({ App }) =>
    App.addListener('appStateChange', ({ isActive }) => (isActive ? goForeground() : goBackground())),
  )
}

/** Posición dentro del fragmento (0 a 1), para la barra del reproductor. */
export function clipProgress() {
  if (!current) return 0
  const { audio, start, end } = current
  return Math.max(0, Math.min(1, (audio.currentTime - start) / Math.max(1, end - start)))
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useMusic() {
  return useSyncExternalStore(subscribe, () => snapshot)
}

/* ── Escuchar al pasar el cursor: espera un instante para no sonar con cada roce ── */
let hoverTimer = 0
export function hoverStart(memoryId: string, start = 0) {
  clearTimeout(hoverTimer)
  hoverTimer = window.setTimeout(() => void playClip('hover', memoryId, start, 700), 260)
}
export function hoverEnd() {
  clearTimeout(hoverTimer)
  stopClip('hover', 600)
}
