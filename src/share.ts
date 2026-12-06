/**
 * Compartir un recuerdo en WhatsApp, estados, Instagram, etc.
 * - Con canción: video vertical de 15 s (foto + música + fecha + lugar + mensaje) con la marca de Florisa.
 * - Sin canción: una imagen vertical con el mismo diseño.
 */
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { blobUrl, mediaPath } from './api'
import { COLORS, formatDate } from './lib'
import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import { CLIP_SECONDS } from './music'
import type { AlbumColor, Memory } from './types'

const W = 720
const H = 1280
const FPS = 30
/** se dibuja en 720×1280 y se exporta a 1080×1920 (Full HD vertical) */
const SCALE = 1.5
const OW = W * SCALE
const OH = H * SCALE

export type ShareInput = {
  memory: Memory
  albumColor?: AlbumColor
  /** p. ej. "Día 307 juntos" */
  badge?: string | null
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Corta un texto en líneas que quepan en `max` px (sin perder palabras) */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, maxLines: number) {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const test = line ? `${line} ${w}` : w
    if (ctx.measureText(test).width <= max || !line) line = test
    else {
      lines.push(line)
      line = w
    }
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) {
    // achica la letra en vez de cortar: quien llama vuelve a medir con otra fuente
    return null
  }
  return lines
}

/** Ajusta el tamaño de letra hasta que el texto quepa completo en `maxLines` */
function fitText(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, start: number, min: number, max: number, maxLines: number) {
  for (let px = start; px >= min; px -= 2) {
    ctx.font = font(px)
    const lines = wrap(ctx, text, max, maxLines)
    if (lines) return { px, lines }
  }
  ctx.font = font(min)
  return { px: min, lines: wrap(ctx, text, max, 99)! }
}

type Scene = {
  photo: HTMLImageElement
  /** fondo ya difuminado (se calcula una sola vez: difuminar en cada cuadro es lentísimo en Android) */
  bg: HTMLCanvasElement
  a: string
  b: string
  title: string
  note: string
  date: string
  place: string
  music: string
  badge: string
}

/** Dibuja un cuadro. `t` va de 0 a 1 a lo largo del video (para la imagen fija se usa t = 1). */
function draw(ctx: CanvasRenderingContext2D, s: Scene, t: number) {
  const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3)
  const { photo } = s
  const pr = photo.naturalWidth / photo.naturalHeight

  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(s.bg, 0, 0, W, H)

  // tarjeta de la foto (entera, sin recortar) con un acercamiento suave
  const boxW = W - 96
  const boxH = 700
  let pw = boxW
  let ph = boxW / pr
  if (ph > boxH) {
    ph = boxH
    pw = boxH * pr
  }
  const enter = ease(t * 5)
  const zoom = 1 + 0.05 * t
  const px = (W - pw) / 2
  // foto horizontal: un poco más arriba para que el texto quede justo debajo
  const py = 170 + (boxH - ph) * 0.3 + (1 - enter) * 40
  ctx.save()
  ctx.globalAlpha = enter
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.shadowBlur = 40
  ctx.shadowOffsetY = 18
  roundRect(ctx, px - 10, py - 10, pw + 20, ph + 20, 34)
  ctx.fillStyle = '#fff'
  ctx.fill()
  ctx.restore()
  ctx.save()
  ctx.globalAlpha = enter
  roundRect(ctx, px, py, pw, ph, 26)
  ctx.clip()
  const zw = pw * zoom
  const zh = ph * zoom
  ctx.drawImage(photo, px - (zw - pw) / 2, py - (zh - ph) / 2, zw, zh)
  ctx.restore()

  // arriba: fecha y "Día N juntos"
  const top = ease(t * 6 - 0.3)
  ctx.save()
  ctx.globalAlpha = top
  ctx.textAlign = 'center'
  ctx.fillStyle = '#fff'
  ctx.shadowColor = 'rgba(0,0,0,0.35)'
  ctx.shadowBlur = 12
  ctx.font = '600 30px Outfit, sans-serif'
  ctx.fillText(s.date, W / 2, 82)
  if (s.badge) {
    ctx.font = '500 24px Outfit, sans-serif'
    const bw2 = ctx.measureText(`♥  ${s.badge}`).width + 40
    ctx.shadowBlur = 0
    roundRect(ctx, (W - bw2) / 2, 100, bw2, 40, 20)
    ctx.fillStyle = 'rgba(255,255,255,0.22)'
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.fillText(`♥  ${s.badge}`, W / 2, 128)
  }
  ctx.restore()

  // abajo: título, mensaje, lugar y canción
  const info = ease(t * 4 - 0.35)
  const ix = 56
  const maxW = W - ix * 2
  let y = Math.round(py + ph) + 84 + (1 - info) * 30
  ctx.save()
  ctx.globalAlpha = info
  ctx.fillStyle = '#fff'
  ctx.shadowColor = 'rgba(0,0,0,0.4)'
  ctx.shadowBlur = 14
  if (s.title) {
    const f = fitText(ctx, s.title, (px) => `600 ${px}px "Cormorant Garamond", Georgia, serif`, 58, 34, maxW, 2)
    ctx.font = `600 ${f.px}px "Cormorant Garamond", Georgia, serif`
    for (const l of f.lines) {
      ctx.fillText(l, ix, y)
      y += f.px * 1.05
    }
    y += 6
  }
  if (s.note) {
    const f = fitText(ctx, `“${s.note}”`, (px) => `italic 400 ${px}px "Cormorant Garamond", Georgia, serif`, 34, 22, maxW, 3)
    ctx.font = `italic 400 ${f.px}px "Cormorant Garamond", Georgia, serif`
    for (const l of f.lines) {
      ctx.fillText(l, ix, y)
      y += f.px * 1.18
    }
    y += 8
  }
  ctx.shadowBlur = 0
  const chip = (icon: string, text: string) => {
    ctx.font = '500 23px Outfit, sans-serif'
    const f = fitText(ctx, text, (px) => `500 ${px}px Outfit, sans-serif`, 23, 16, maxW - 70, 1)
    ctx.font = `500 ${f.px}px Outfit, sans-serif`
    const tw = ctx.measureText(f.lines[0] ?? '').width
    roundRect(ctx, ix, y - 30, tw + 66, 44, 22)
    ctx.fillStyle = 'rgba(255,255,255,0.2)'
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.fillText(icon, ix + 16, y)
    ctx.fillText(f.lines[0] ?? '', ix + 50, y)
    y += 56
  }
  if (s.place) chip('📍', s.place)
  if (s.music) chip('♪', s.music)
  ctx.restore()

  // marca de agua de Florisa
  ctx.save()
  const orb = ctx.createLinearGradient(W / 2 - 110, H - 72, W / 2 - 80, H - 42)
  orb.addColorStop(0, '#ff9ac1')
  orb.addColorStop(1, '#a78bff')
  ctx.globalAlpha = 0.95
  ctx.fillStyle = orb
  ctx.beginPath()
  ctx.arc(W / 2 - 96, H - 58, 15, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'left'
  ctx.font = '600 34px "Cormorant Garamond", Georgia, serif'
  ctx.shadowColor = 'rgba(0,0,0,0.35)'
  ctx.shadowBlur = 10
  ctx.fillText('F L O R I S A', W / 2 - 70, H - 46)
  ctx.font = '400 17px Outfit, sans-serif'
  ctx.globalAlpha = 0.85
  ctx.textAlign = 'center'
  ctx.fillText('Guarda tu historia en Florisa', W / 2, H - 18)
  ctx.restore()
}

/** Fondo: la misma foto difuminada + velo de color */
function makeBackground(photo: HTMLImageElement, a: string, b: string) {
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  ctx.filter = 'blur(38px) saturate(1.3)'
  const k = Math.max(W / photo.naturalWidth, H / photo.naturalHeight) * 1.25
  const bw = photo.naturalWidth * k
  const bh = photo.naturalHeight * k
  ctx.drawImage(photo, (W - bw) / 2, (H - bh) / 2, bw, bh)
  ctx.filter = 'none'
  const veil = ctx.createLinearGradient(0, 0, W, H)
  veil.addColorStop(0, `${a}66`)
  veil.addColorStop(1, `${b}88`)
  ctx.fillStyle = veil
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = 'rgba(20, 8, 26, 0.28)'
  ctx.fillRect(0, 0, W, H)
  return c
}

async function buildScene({ memory, albumColor, badge }: ShareInput): Promise<Scene> {
  const photoUrl =
    (memory.has_photo && !memory.has_video ? await blobUrl(mediaPath(memory.id, 'photo')) : null) ??
    (await blobUrl(mediaPath(memory.id, 'thumb')))
  if (!photoUrl) throw new Error('No se pudo cargar la foto')
  await document.fonts?.ready
  const c = COLORS[albumColor ?? 'rose'] ?? COLORS.rose
  const photo = await loadImage(photoUrl)
  const a = c.a.startsWith('#') && c.a.length === 7 ? c.a : '#ff7aa8'
  const b = c.b.startsWith('#') && c.b.length === 7 ? c.b : '#a78bff'
  return {
    photo,
    bg: makeBackground(photo, a, b),
    a,
    b,
    title: memory.title,
    note: memory.note,
    date: formatDate(memory.date),
    place: memory.location,
    music: memory.has_music ? memory.music_title || 'Nuestra canción' : '',
    badge: badge ?? '',
  }
}

function pickMime() {
  const options = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ]
  return options.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ?? ''
}

/** La canción del recuerdo: su fragmento de 15 s con entrada y salida suaves, ya mezclado. */
async function renderClipAudio(memory: Memory, sampleRate: number) {
  const musicUrl = await blobUrl(mediaPath(memory.id, 'music'))
  if (!musicUrl) throw new Error('No se pudo cargar la canción')
  const dur = CLIP_SECONDS
  const off = new OfflineAudioContext(2, Math.round(sampleRate * dur), sampleRate)
  const buffer = await off.decodeAudioData(await (await fetch(musicUrl)).arrayBuffer())
  const start = Math.min(Math.max(0, memory.music_start ?? 0), Math.max(0, buffer.duration - dur))
  const src = off.createBufferSource()
  src.buffer = buffer
  const gain = off.createGain()
  gain.gain.setValueAtTime(0, 0)
  gain.gain.linearRampToValueAtTime(1, 0.8)
  gain.gain.setValueAtTime(1, dur - 1.2)
  gain.gain.linearRampToValueAtTime(0, dur)
  src.connect(gain).connect(off.destination)
  src.start(0, start, dur)
  return off.startRendering()
}

async function pickVideoConfig(): Promise<VideoEncoderConfig | null> {
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.420028', 'avc1.42002a']) {
    const cfg: VideoEncoderConfig = { codec, width: OW, height: OH, bitrate: 9_000_000, framerate: FPS, avc: { format: 'avc' } }
    const r = await VideoEncoder.isConfigSupported(cfg).catch(() => null)
    if (r?.supported) return cfg
  }
  return null
}

/**
 * Crea el MP4 cuadro por cuadro (WebCodecs): siempre dura exactamente 15 s, en 1080×1920,
 * y no depende de que el teléfono alcance a dibujar en tiempo real.
 */
async function encodeVideo(input: ShareInput, onProgress: (p: number) => void): Promise<File | null> {
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined' || typeof OfflineAudioContext === 'undefined') return null
  const vConfig = await pickVideoConfig()
  const sampleRate = 48000
  const aConfig: AudioEncoderConfig = { codec: 'mp4a.40.2', sampleRate, numberOfChannels: 2, bitrate: 192_000 }
  const aOk = await AudioEncoder.isConfigSupported(aConfig).catch(() => null)
  if (!vConfig || !aOk?.supported) return null

  const scene = await buildScene(input)
  const audio = await renderClipAudio(input.memory, sampleRate)
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: OW, height: OH, frameRate: FPS },
    audio: { codec: 'aac', sampleRate, numberOfChannels: 2 },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  })
  let failure: unknown = null
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (failure = e) })
  venc.configure(vConfig)
  const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => (failure = e) })
  aenc.configure(aConfig)

  // audio: en bloques de 0,1 s
  const step = sampleRate / 10
  const left = audio.getChannelData(0)
  const right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : left
  for (let i = 0; i < audio.length; i += step) {
    const n = Math.min(step, audio.length - i)
    const data = new Float32Array(n * 2)
    data.set(left.subarray(i, i + n), 0)
    data.set(right.subarray(i, i + n), n)
    const ad = new AudioData({ format: 'f32-planar', sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / sampleRate) * 1e6), data })
    aenc.encode(ad)
    ad.close()
  }

  // video: 450 cuadros (15 s a 30 fps)
  const canvas = document.createElement('canvas')
  canvas.width = OW
  canvas.height = OH
  const ctx = canvas.getContext('2d')!
  const total = CLIP_SECONDS * FPS
  for (let i = 0; i < total; i++) {
    if (failure) break
    draw(ctx, scene, i / (total - 1))
    const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) })
    venc.encode(frame, { keyFrame: i % (FPS * 2) === 0 })
    frame.close()
    if (venc.encodeQueueSize > 6) await new Promise<void>((r) => venc.addEventListener('dequeue', () => r(), { once: true }))
    if (i % 5 === 0) {
      onProgress(i / total)
      await new Promise((r) => setTimeout(r, 0))
    }
  }
  await Promise.all([venc.flush(), aenc.flush()])
  venc.close()
  aenc.close()
  if (failure) throw failure
  muxer.finalize()
  onProgress(1)
  return new File([muxer.target.buffer], `florisa-${slug(input.memory.title)}.mp4`, { type: 'video/mp4' })
}

/** Respaldo para teléfonos sin WebCodecs: graba el video en tiempo real. */
async function recordVideo(input: ShareInput, onProgress: (p: number) => void): Promise<File> {
  const scene = await buildScene(input)
  const { memory } = input
  const canvas = document.createElement('canvas')
  canvas.width = OW
  canvas.height = OH
  const ctx = canvas.getContext('2d')!
  draw(ctx, scene, 0)

  // música: el mismo fragmento de 15 s del recuerdo, con entrada y salida suaves
  const musicUrl = await blobUrl(mediaPath(memory.id, 'music'))
  if (!musicUrl) throw new Error('No se pudo cargar la canción')
  const audioCtx = new AudioContext()
  const buffer = await audioCtx.decodeAudioData(await (await fetch(musicUrl)).arrayBuffer())
  const dest = audioCtx.createMediaStreamDestination()
  const gain = audioCtx.createGain()
  gain.connect(dest)
  const src = audioCtx.createBufferSource()
  src.buffer = buffer
  src.connect(gain)

  const stream = new MediaStream([...canvas.captureStream(FPS).getVideoTracks(), ...dest.stream.getAudioTracks()])
  const mime = pickMime()
  const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 9_000_000, audioBitsPerSecond: 128_000 })
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const done = new Promise<void>((r) => (rec.onstop = () => r()))

  const dur = CLIP_SECONDS
  const start = Math.min(Math.max(0, memory.music_start ?? 0), Math.max(0, buffer.duration - dur))
  await audioCtx.resume()
  const t0 = audioCtx.currentTime + 0.05
  gain.gain.setValueAtTime(0, t0)
  gain.gain.linearRampToValueAtTime(1, t0 + 0.8)
  gain.gain.setValueAtTime(1, t0 + dur - 1.2)
  gain.gain.linearRampToValueAtTime(0, t0 + dur)
  src.start(t0, start, dur)
  rec.start()

  await new Promise<void>((resolve) => {
    const begin = performance.now()
    const tick = () => {
      const t = (performance.now() - begin) / 1000 / dur
      draw(ctx, scene, Math.min(1, t))
      onProgress(Math.min(1, t))
      if (t >= 1) resolve()
      else requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  rec.stop()
  await done
  src.disconnect()
  void audioCtx.close()
  const type = (mime || 'video/webm').split(';')[0]!
  const ext = type.includes('mp4') ? 'mp4' : 'webm'
  return new File([new Blob(chunks, { type })], `florisa-${slug(memory.title)}.${ext}`, { type })
}

async function renderImage(input: ShareInput): Promise<File> {
  const scene = await buildScene(input)
  const canvas = document.createElement('canvas')
  canvas.width = OW
  canvas.height = OH
  draw(canvas.getContext('2d')!, scene, 1)
  const blob = await new Promise<Blob>((r, j) => canvas.toBlob((b) => (b ? r(b) : j(new Error('No se pudo crear la imagen'))), 'image/jpeg', 0.92))
  return new File([blob], `florisa-${slug(input.memory.title)}.jpg`, { type: 'image/jpeg' })
}

const slug = (s: string) =>
  (s || 'recuerdo')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'recuerdo'

/** Crea el archivo para compartir: video si el recuerdo tiene canción, imagen si no. */
export async function createShareFile(input: ShareInput, onProgress: (p: number) => void) {
  if (!input.memory.has_music) return renderImage(input)
  try {
    const mp4 = await encodeVideo(input, onProgress)
    if (mp4) return mp4
  } catch (e) {
    console.warn('WebCodecs falló, se graba en tiempo real', e)
  }
  return typeof MediaRecorder !== 'undefined' ? recordVideo(input, onProgress) : renderImage(input)
}

function blobToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = reject
    r.readAsDataURL(blob)
  })
}

/**
 * Abre el menú de compartir del teléfono (WhatsApp, estados, Instagram, Telegram…).
 * Devuelve 'shared' o 'downloaded' (en una computadora sin menú de compartir se descarga).
 */
export async function shareFile(file: File, text: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  try {
    if (Capacitor.isNativePlatform()) {
      const saved = await Filesystem.writeFile({
        path: file.name,
        data: await blobToBase64(file),
        directory: Directory.Cache,
      })
      await Share.share({ title: 'Un recuerdo de Florisa', text, files: [saved.uri], dialogTitle: 'Compartir recuerdo' })
      return 'shared'
    }
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Un recuerdo de Florisa', text })
      return 'shared'
    }
  } catch (err) {
    if (err instanceof Error && /cancel|abort/i.test(`${err.name} ${err.message}`)) return 'cancelled'
    throw err
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
  return 'downloaded'
}
