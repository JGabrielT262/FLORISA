/**
 * Notificaciones de la app móvil.
 * - Con la app abierta: revisa cada 20 s si alguien subió algo o se unió y muestra una notificación nativa.
 * - Con la app cerrada: llegan por Firebase (push) cuando está configurado (VITE_PUSH=1 + google-services.json).
 */
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { PushNotifications } from '@capacitor/push-notifications'
import { listActivity, onThisDay, savePushToken } from './api'
import { isoOf } from './lib'
import type { ActivityItem, OnThisDayItem } from './types'

const POLL_MS = 20_000
const NOTIFY_KINDS = new Set(['upload', 'join'])
/** Lo que cuenta para el globito de la campana */
const BADGE_KINDS = new Set(['upload', 'join', 'edit', 'delete'])
const native = Capacitor.isNativePlatform()
const pushEnabled = native && import.meta.env.VITE_PUSH === '1'

/* ── contador de no leídas (para la campana) ── */
let unread = 0
const listeners = new Set<() => void>()
export const getUnread = () => unread
export function subscribeUnread(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
function setUnread(n: number) {
  unread = n
  for (const cb of listeners) cb()
}

const readKey = (uid: string) => `florisa-activity-read:${uid}`
const notifiedKey = (uid: string) => `florisa-activity-notified:${uid}`

/** Marca todo como visto (al abrir la actividad en el perfil) */
export function markActivityRead(userId: string) {
  localStorage.setItem(readKey(userId), new Date().toISOString())
  setUnread(0)
}

export function describe(a: ActivityItem) {
  const who = a.user_name.split(' ')[0]
  const album = a.album_name ?? 'tu álbum'
  if (a.kind === 'join') return { title: `${who} se unió a ${album}`, body: 'Ya pueden guardar recuerdos juntos 💞' }
  return {
    title: `${who} subió ${a.meta.video ? 'un video' : 'una foto'} a ${album}`,
    body: a.meta.title ? `“${a.meta.title}” ✨` : 'Entra a verlo 💌',
  }
}

/* ── "Un día como hoy": abrir los recuerdos desde una notificación ── */
let memoriesPending = false
const memoryListeners = new Set<() => void>()
/** La pantalla de inicio la escucha para abrir el visor de recuerdos */
export function onMemoriesRequested(cb: () => void) {
  memoryListeners.add(cb)
  if (memoriesPending) {
    memoriesPending = false
    cb()
  }
  return () => {
    memoryListeners.delete(cb)
  }
}
function requestMemories() {
  if (memoryListeners.size) for (const cb of memoryListeners) cb()
  else memoriesPending = true
}

/** Texto de la notificación de recuerdos, al estilo de Google Fotos */
export function describeMemories(list: OnThisDayItem[]) {
  const first = list[0]!
  const years = first.years_ago === 1 ? 'Hace 1 año' : `Hace ${first.years_ago} años`
  const more = list.length > 1 ? ` y ${list.length - 1} recuerdo${list.length > 2 ? 's' : ''} más` : ''
  return {
    title: `${years} · Un día como hoy 💫`,
    body: `${first.title ? `“${first.title}”` : 'Un recuerdo'} en ${first.album_name}${more}`,
  }
}

const MEMORY_HOUR = 10
const MEMORY_DAYS = 7
const memoriesKey = (uid: string) => `florisa-memories-notified:${uid}`
/** id fijo por día (AAAAMMDD) para no repetir ni duplicar avisos */
const dayId = (d: Date) => Number(isoOf(d).replace(/-/g, ''))

/**
 * Programa las notificaciones de "Un día como hoy" de esta semana a las 10:00.
 * Si hoy ya pasó esa hora y aún no se avisó, avisa ahora mismo (una vez por día).
 */
async function scheduleMemories(userId: string, onInApp: (text: string) => void) {
  const today = new Date()
  const list = await onThisDay(isoOf(today), MEMORY_DAYS)
  const byDay = new Map<number, OnThisDayItem[]>()
  for (const m of list) byDay.set(m.offset_days, [...(byDay.get(m.offset_days) ?? []), m])
  const doneToday = localStorage.getItem(memoriesKey(userId)) === isoOf(today)

  if (!native) {
    // en el navegador solo hay aviso dentro de la app, una vez al día
    const todays = byDay.get(0)
    if (todays && !doneToday) {
      localStorage.setItem(memoriesKey(userId), isoOf(today))
      onInApp(describeMemories(todays).title)
    }
    return
  }
  if (!(await ensureLocalPermission())) return

  const ids = Array.from({ length: MEMORY_DAYS }, (_, i) => {
    const d = new Date(today)
    d.setDate(d.getDate() + i)
    return dayId(d)
  })
  await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) }).catch(() => {})

  const notifications = []
  for (let i = 0; i < MEMORY_DAYS; i++) {
    const items = byDay.get(i)
    if (!items?.length) continue
    const at = new Date(today)
    at.setDate(at.getDate() + i)
    at.setHours(MEMORY_HOUR, 0, 0, 0)
    if (i === 0) {
      if (doneToday) continue
      // ya pasaron las 10: avisa en unos segundos (salvo de noche)
      if (at.getTime() <= Date.now()) {
        if (today.getHours() >= 22) continue
        at.setTime(Date.now() + 4000)
      }
      localStorage.setItem(memoriesKey(userId), isoOf(today))
    }
    notifications.push({
      id: ids[i]!,
      channelId: 'florisa-memories',
      ...describeMemories(items),
      schedule: { at, allowWhileIdle: true },
      extra: { memories: true, day: isoOf(at) },
    })
  }
  if (notifications.length) await LocalNotifications.schedule({ notifications })
}

let notifId = Math.floor(Date.now() / 1000) % 100000

async function ensureLocalPermission() {
  const p = await LocalNotifications.checkPermissions()
  if (p.display === 'granted') return true
  if (p.display === 'denied') return false
  return (await LocalNotifications.requestPermissions()).display === 'granted'
}

/**
 * Arranca las notificaciones para quien inició sesión. Devuelve la función para detenerlas.
 * `onOpenAlbum` se usa al tocar una notificación; `onInApp` muestra un aviso dentro de la app (navegador).
 */
export function startNotifications(
  userId: string,
  onOpenAlbum: (albumId: string) => void,
  onInApp: (text: string) => void,
) {
  let stopped = false
  const cleanups: (() => void)[] = []
  if (!localStorage.getItem(notifiedKey(userId))) localStorage.setItem(notifiedKey(userId), new Date().toISOString())
  if (!localStorage.getItem(readKey(userId))) localStorage.setItem(readKey(userId), new Date().toISOString())

  if (native) {
    void LocalNotifications.createChannel({
      id: 'florisa',
      name: 'Recuerdos compartidos',
      description: 'Cuando alguien sube una foto o se une a tu álbum',
      importance: 4,
      visibility: 1,
      vibration: true,
    }).catch(() => {})
    void LocalNotifications.createChannel({
      id: 'florisa-memories',
      name: 'Un día como hoy',
      description: 'Recuerdos de años anteriores en la misma fecha',
      importance: 4,
      visibility: 1,
      vibration: true,
    }).catch(() => {})
    void LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
      if (e.notification.extra?.memories) return requestMemories()
      const id = e.notification.extra?.albumId
      if (id) onOpenAlbum(String(id))
    }).then((h) => cleanups.push(() => void h.remove()))
  }

  if (pushEnabled) void setupPush(onOpenAlbum, cleanups)

  async function check() {
    if (stopped) return
    try {
      const readSince = localStorage.getItem(readKey(userId)) ?? undefined
      const items = await listActivity({ since: readSince, limit: 40 })
      setUnread(items.filter((a) => BADGE_KINDS.has(a.kind)).length)

      const notifiedSince = Date.parse(localStorage.getItem(notifiedKey(userId)) ?? '') || 0
      const fresh = items.filter((a) => NOTIFY_KINDS.has(a.kind) && Date.parse(a.created_at) > notifiedSince).reverse()
      if (!fresh.length) return
      localStorage.setItem(notifiedKey(userId), fresh[fresh.length - 1]!.created_at)
      // si Firebase ya avisa con la app en segundo plano, aquí solo avisamos con la app a la vista
      if (pushEnabled && document.visibilityState !== 'visible') return
      if (native) {
        if (!(await ensureLocalPermission())) return
        await LocalNotifications.schedule({
          notifications: fresh.slice(-5).map((a) => ({
            id: ++notifId,
            channelId: 'florisa',
            ...describe(a),
            extra: { albumId: a.album_id },
          })),
        })
      } else {
        for (const a of fresh.slice(-3)) onInApp(describe(a).title)
      }
    } catch {
      /* sin conexión: se reintenta en la siguiente vuelta */
    }
  }

  void check()
  // recuerdos del día: al entrar y cada vez que la app vuelve a primer plano (máx. una vez por hora)
  let memoriesAt = 0
  const memories = () => {
    if (stopped || Date.now() - memoriesAt < 3_600_000) return
    memoriesAt = Date.now()
    void scheduleMemories(userId, onInApp).catch(() => {
      memoriesAt = 0
    })
  }
  memories()
  const timer = setInterval(check, POLL_MS)
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return
    void check()
    memories()
  }
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    stopped = true
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisible)
    for (const c of cleanups) c()
  }
}

/** Notificaciones con la app cerrada (Firebase Cloud Messaging) */
async function setupPush(onOpenAlbum: (albumId: string) => void, cleanups: (() => void)[]) {
  try {
    let perm = await PushNotifications.checkPermissions()
    if (perm.receive === 'prompt') perm = await PushNotifications.requestPermissions()
    if (perm.receive !== 'granted') return
    await PushNotifications.createChannel({
      id: 'florisa',
      name: 'Recuerdos compartidos',
      description: 'Cuando alguien sube una foto o se une a tu álbum',
      importance: 4,
      visibility: 1,
      vibration: true,
    }).catch(() => {})
    const h1 = await PushNotifications.addListener('registration', (t) => void savePushToken(t.value).catch(() => {}))
    const h2 = await PushNotifications.addListener('pushNotificationActionPerformed', (e) => {
      const id = e.notification.data?.albumId
      if (id) onOpenAlbum(String(id))
    })
    cleanups.push(() => void h1.remove(), () => void h2.remove())
    await PushNotifications.register()
  } catch (err) {
    console.warn('No se pudieron activar las notificaciones push', err)
  }
}
