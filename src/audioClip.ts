/* ───────── Recorte de la canción ─────────
 * Antes de subir, se corta solo el fragmento elegido (15 s) con un fundido suave
 * al inicio y al final, y se guarda como WAV mono liviano (~650 KB). Así nunca
 * se sube la canción entera (que pesa varios MB y el servidor la rechaza).
 */
import { CLIP_SECONDS } from './music'

const RATE = 22050
const FADE = 0.6

function getCtx() {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  return new Ctx()
}

/** Decodifica la canción. */
export async function decodeSong(src: string): Promise<AudioBuffer> {
  const buf = await (await fetch(src)).arrayBuffer()
  const ctx = getCtx()
  try {
    return await ctx.decodeAudioData(buf)
  } finally {
    void ctx.close()
  }
}

function toWav(samples: Float32Array, rate: number): Blob {
  const bytes = 44 + samples.length * 2
  const view = new DataView(new ArrayBuffer(bytes))
  const str = (o: number, s: string) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  view.setUint32(4, bytes - 8, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  str(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  let o = 44
  for (let i = 0; i < samples.length; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]!))
    view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Blob([view], { type: 'audio/wav' })
}

/** Corta `seconds` desde `start` y devuelve un WAV pequeño con fundidos. */
export async function trimSong(src: string | AudioBuffer, start: number, seconds = CLIP_SECONDS): Promise<Blob> {
  const audio = typeof src === 'string' ? await decodeSong(src) : src
  const from = Math.max(0, Math.min(start, Math.max(0, audio.duration - seconds)))
  const len = Math.min(seconds, audio.duration - from)
  const off = new OfflineAudioContext(1, Math.ceil(len * RATE), RATE)
  const node = off.createBufferSource()
  node.buffer = audio
  const gain = off.createGain()
  const fade = Math.min(FADE, len / 4)
  gain.gain.setValueAtTime(0, 0)
  gain.gain.linearRampToValueAtTime(1, fade)
  gain.gain.setValueAtTime(1, Math.max(fade, len - fade))
  gain.gain.linearRampToValueAtTime(0, len)
  node.connect(gain).connect(off.destination)
  node.start(0, from, len)
  const out = await off.startRendering()
  return toWav(out.getChannelData(0), RATE)
}
