import { useEffect, useRef, useState } from 'react'
import { CLIP_SECONDS, stopClip } from '../music'
import { Icon } from './ui'

const BARS = 90

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Lee la canción y saca la forma de onda (alturas de 0 a 1). */
async function waveform(src: string): Promise<{ peaks: number[]; duration: number }> {
  const buf = await (await fetch(src)).arrayBuffer()
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const ctx = new Ctx()
  try {
    const audio = await ctx.decodeAudioData(buf)
    const data = audio.getChannelData(0)
    const step = Math.floor(data.length / BARS)
    const peaks: number[] = []
    for (let i = 0; i < BARS; i++) {
      let max = 0
      for (let j = i * step; j < (i + 1) * step; j += 64) max = Math.max(max, Math.abs(data[j]!))
      peaks.push(max)
    }
    const top = Math.max(...peaks, 0.01)
    return { peaks: peaks.map((p) => Math.max(0.08, p / top)), duration: audio.duration }
  } finally {
    void ctx.close()
  }
}

/**
 * Elige qué 15 segundos de la canción suenan: se arrastra la ventana sobre la onda
 * y se escucha al instante.
 */
export function AudioTrimmer({ src, start, onChange }: { src: string; start: number; onChange: (s: number) => void }) {
  const [wave, setWave] = useState<{ peaks: number[]; duration: number } | null>(null)
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0)
  const audio = useRef<HTMLAudioElement | null>(null)
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; start: number } | null>(null)
  const startRef = useRef(start)
  startRef.current = start

  useEffect(() => {
    let alive = true
    setWave(null)
    waveform(src)
      .then((w) => alive && setWave(w))
      .catch(() => {
        // Si no se puede leer la onda, al menos usamos la duración
        const a = new Audio(src)
        a.addEventListener('loadedmetadata', () => alive && setWave({ peaks: Array(BARS).fill(0.5), duration: a.duration }))
      })
    return () => {
      alive = false
    }
  }, [src])

  useEffect(() => {
    const a = new Audio(src)
    a.preload = 'auto'
    audio.current = a
    let raf = 0
    const tick = () => {
      const s = startRef.current
      if (!a.paused) {
        if (a.currentTime >= s + CLIP_SECONDS || a.currentTime < s - 0.5) a.currentTime = s
        setPos(a.currentTime)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    a.addEventListener('play', () => setPlaying(true))
    a.addEventListener('pause', () => setPlaying(false))
    return () => {
      cancelAnimationFrame(raf)
      a.pause()
      audio.current = null
    }
  }, [src])

  const duration = wave?.duration ?? 0
  const clip = Math.min(CLIP_SECONDS, duration || CLIP_SECONDS)
  const maxStart = Math.max(0, duration - clip)
  const winW = duration ? (clip / duration) * 100 : 100
  const winX = duration ? (start / duration) * 100 : 0

  function setStart(s: number, play = false) {
    const v = Math.round(Math.max(0, Math.min(maxStart, s)) * 10) / 10
    startRef.current = v
    onChange(v)
    const a = audio.current
    if (a && (play || !a.paused)) {
      a.currentTime = v
      if (play) {
        stopClip()
        void a.play().catch(() => {})
      }
    }
  }

  function toggle() {
    const a = audio.current
    if (!a) return
    if (a.paused) {
      stopClip()
      if (a.currentTime < start || a.currentTime >= start + clip) a.currentTime = start
      void a.play().catch(() => {})
    } else a.pause()
  }

  function secondsAt(clientX: number) {
    const r = track.current!.getBoundingClientRect()
    return ((clientX - r.left) / r.width) * duration
  }

  return (
    <div className="trimmer">
      <button type="button" className="trimmer-play" onClick={toggle} aria-label={playing ? 'Pausar' : 'Escuchar fragmento'}>
        <Icon name={playing ? 'pause' : 'play'} size={16} />
      </button>
      <div className="trimmer-main">
        <div
          ref={track}
          className={`trimmer-track ${wave ? '' : 'loading'}`}
          onPointerDown={(e) => {
            if (!duration) return
            const onWindow = (e.target as HTMLElement).closest('.trimmer-window')
            if (!onWindow) setStart(secondsAt(e.clientX) - clip / 2)
            drag.current = { x: e.clientX, start: onWindow ? start : Math.max(0, secondsAt(e.clientX) - clip / 2) }
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              /* sin captura: igual funciona */
            }
          }}
          onPointerMove={(e) => {
            if (!drag.current || !duration) return
            const r = track.current!.getBoundingClientRect()
            setStart(drag.current.start + ((e.clientX - drag.current.x) / r.width) * duration)
          }}
          onPointerUp={() => {
            if (drag.current) setStart(startRef.current, true)
            drag.current = null
          }}
        >
          <div className="trimmer-bars" aria-hidden="true">
            {(wave?.peaks ?? Array(BARS).fill(0.3)).map((p, i) => {
              const t = ((i + 0.5) / BARS) * (duration || 1)
              const inside = t >= start && t <= start + clip
              const played = inside && playing && t <= pos
              return (
                <i key={i} className={played ? 'played' : inside ? 'in' : ''} style={{ height: `${Math.round(p * 100)}%` }} />
              )
            })}
          </div>
          {duration > 0 && (
            <div className="trimmer-window" style={{ left: `${winX}%`, width: `${winW}%` }}>
              <span className="trimmer-grip" />
              <span className="trimmer-grip right" />
            </div>
          )}
        </div>
        <div className="trimmer-info">
          <span>
            <Icon name="music" size={12} /> Suena de <b>{fmt(start)}</b> a <b>{fmt(start + clip)}</b>
          </span>
          <small className="muted">{wave ? 'Arrastra el recuadro para elegir 15 s' : 'Leyendo la canción…'}</small>
        </div>
      </div>
    </div>
  )
}
