import { AnimatePresence, motion } from 'framer-motion'
import { lazy, Suspense, useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { primeMedia, sendMemory } from '../api'
import { inspectVideo, processPhoto, todayIso, useMediaUrl } from '../lib'
import type { Memory } from '../types'
import { reversePlace, type Place } from '../geo'
import { canPickVisualNative, pickVisualNative } from '../mediaExif'

const LocationPicker = lazy(() => import('./Maps').then((m) => ({ default: m.LocationPicker })))
import { Icon, Modal, useToast } from './ui'
import { AudioTrimmer } from './AudioTrimmer'
import { decodeSong, trimSong } from '../audioClip'
import { CLIP_SECONDS } from '../music'

const MAX_VIDEO_SECONDS = 90
const MAX_VIDEO_MB = 60

type Visual = { kind: 'photo' | 'video'; file: File; preview: string }

export function MemoryEditor({
  open,
  albumId,
  memory,
  onClose,
  onSaved,
}: {
  open: boolean
  albumId: string
  memory: Memory | null
  onClose: () => void
  onSaved: (m: Memory) => void
}) {
  return (
    <Modal open={open} onClose={onClose} wide label={memory ? 'Editar recuerdo' : 'Nuevo recuerdo'}>
      <EditorBody key={memory?.id ?? 'new'} albumId={albumId} memory={memory} onClose={onClose} onSaved={onSaved} />
    </Modal>
  )
}

function EditorBody({
  albumId,
  memory,
  onClose,
  onSaved,
}: {
  albumId: string
  memory: Memory | null
  onClose: () => void
  onSaved: (m: Memory) => void
}) {
  const toast = useToast()
  const [visual, setVisual] = useState<Visual | null>(null)
  const [music, setMusic] = useState<File | null>(null)
  const [musicTitle, setMusicTitle] = useState(memory?.music_title ?? '')
  const [removeMusic, setRemoveMusic] = useState(false)
  const [musicStart, setMusicStart] = useState(memory?.music_start ?? 0)
  const [musicFileUrl, setMusicFileUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!music) return setMusicFileUrl(null)
    const u = URL.createObjectURL(music)
    setMusicFileUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [music])
  const savedMusic = useMediaUrl(memory?.id, 'music', Boolean(memory?.has_music) && !music && !removeMusic)
  const musicSrc = musicFileUrl ?? (removeMusic ? null : savedMusic)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [date, setDate] = useState(memory?.date ?? todayIso())
  const [place, setPlace] = useState<Place | null>(
    memory && memory.lat !== null && memory.lng !== null
      ? { name: memory.location || 'Ubicación guardada', lat: memory.lat, lng: memory.lng }
      : null,
  )
  const [detecting, setDetecting] = useState(false)
  const placeRef = useRef(place)
  placeRef.current = place
  const [autoNote, setAutoNote] = useState<string | null>(null)

  const existingThumb = useMediaUrl(memory?.id, 'thumb', Boolean(memory?.has_thumb) && !visual)
  const existingVideo = useMediaUrl(memory?.id, 'video', Boolean(memory?.has_video) && !visual)

  useEffect(() => () => void (visual && URL.revokeObjectURL(visual.preview)), [visual])

  async function pickVisual(file: File | undefined) {
    if (!file) return
    setError(null)
    if (file.type.startsWith('video/')) {
      if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
        setError(`El video pesa más de ${MAX_VIDEO_MB} MB. Prueba uno más corto.`)
        return
      }
      const info = await inspectVideo(file)
      if (info.duration > MAX_VIDEO_SECONDS + 1) {
        setError(`Los videos pueden durar hasta ${MAX_VIDEO_SECONDS} segundos (este dura ${Math.round(info.duration)}).`)
        return
      }
      setVisual({ kind: 'video', file, preview: URL.createObjectURL(file) })
    } else if (file.type.startsWith('image/')) {
      setVisual({ kind: 'photo', file, preview: URL.createObjectURL(file) })
      void readPhotoMeta(file)
    } else {
      setError('Solo fotos o videos')
    }
  }

  /** Lee del archivo original la ubicación GPS y la fecha en que se tomó la foto. */
  async function readPhotoMeta(file: File) {
    setDetecting(true)
    setAutoNote(null)
    try {
      const exifr = (await import('exifr')).default
      const found: string[] = []
      // En Android a veces falla parse(file); ArrayBuffer + gps() es más fiable
      const buf = await file.arrayBuffer()
      const meta =
        (await exifr.parse(buf, { gps: true, exif: true, tiff: true, xmp: true, icc: false, iptc: false }).catch(() => null)) ||
        (await exifr.parse(file, { gps: true, exif: true, tiff: true }).catch(() => null))
      const gps = (await exifr.gps(buf).catch(() => null)) || (await exifr.gps(file).catch(() => null))
      const taken: unknown = meta?.DateTimeOriginal ?? meta?.CreateDate ?? meta?.ModifyDate
      if (taken instanceof Date && !Number.isNaN(taken.getTime())) {
        const iso = `${taken.getFullYear()}-${String(taken.getMonth() + 1).padStart(2, '0')}-${String(taken.getDate()).padStart(2, '0')}`
        setDate(iso)
        found.push('la fecha')
      }
      const lat = Number(gps?.latitude ?? meta?.latitude)
      const lng = Number(gps?.longitude ?? meta?.longitude)
      // Si ya eligieron un lugar a mano, se respeta
      const alreadyHadPlace = placeRef.current
      if (!alreadyHadPlace && Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
        setPlace({ name: 'Buscando nombre…', lat, lng })
        const label = await reversePlace(lat, lng).catch(() => `${lat.toFixed(5)}, ${lng.toFixed(5)}`)
        // Solo aplica si el usuario no cambió el lugar mientras buscábamos el nombre
        const current: Place | null = placeRef.current
        if (!current || current.lat === lat) {
          setPlace({ name: label, lat, lng })
          found.push('el lugar')
        }
      }
      if (found.length) setAutoNote(`Tomamos ${found.join(' y ')} de la foto`)
    } finally {
      setDetecting(false)
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    void pickVisual(e.dataTransfer.files[0])
  }

  async function openVisualPicker() {
    if (canPickVisualNative()) {
      const file = await pickVisualNative()
      if (file) void pickVisual(file)
      return
    }
    fileRef.current?.click()
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!memory && !visual) {
      setError('Agrega una foto o un video')
      return
    }
    const src = new FormData(e.currentTarget)
    const form = new FormData()
    for (const k of ['title', 'note'] as const) form.set(k, String(src.get(k) ?? ''))
    form.set('date', date)
    form.set('location', place?.name ?? '')
    form.set('lat', place ? String(place.lat) : '')
    form.set('lng', place ? String(place.lng) : '')
    form.set('music_title', musicTitle)
    form.set('music_start', String(musicStart))
    setBusy(true)
    setError(null)
    setProgress(0)
    try {
      if (visual?.kind === 'photo') {
        const { photo, thumb } = await processPhoto(visual.file)
        form.set('photo', photo, visual.file.name.replace(/\.\w+$/, '') + '.jpg')
        if (thumb) form.set('thumb', thumb, 'thumb.jpg')
      } else if (visual?.kind === 'video') {
        const { thumb } = await inspectVideo(visual.file)
        form.set('video', visual.file)
        if (thumb) form.set('thumb', thumb, 'thumb.jpg')
      }
      // Solo se guarda el fragmento elegido (15 s), no la canción entera
      if (hasMusic && musicSrc) {
        let song: AudioBuffer | null = null
        try {
          song = await decodeSong(musicSrc)
        } catch {
          if (music && music.size > 3.5 * 1024 * 1024) throw new Error('No pudimos leer esa canción. Prueba con un MP3.')
        }
        if (song && (music || song.duration > CLIP_SECONDS + 0.5)) {
          const clip = await trimSong(song, musicStart)
          form.set('music', clip, `${(musicTitle || 'cancion').slice(0, 60)}.wav`)
          form.set('music_start', '0')
        } else if (music) form.set('music', music)
      }
      if (removeMusic && !music) form.set('remove_music', '1')
      const saved = await sendMemory(memory ? { memoryId: memory.id } : { albumId }, form, setProgress)
      // Lo que acabamos de subir ya está en el navegador: se reusa al abrir
      for (const k of ['photo', 'video', 'thumb', 'music'] as const) {
        const f = form.get(k)
        if (f instanceof Blob) primeMedia(saved.id, k, f)
      }
      const t = form.get('thumb')
      if (!(t instanceof Blob) && form.get('photo') instanceof Blob) primeMedia(saved.id, 'thumb', form.get('photo') as Blob)
      toast(memory ? 'Recuerdo actualizado' : 'Recuerdo guardado ✨')
      onSaved(saved)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  const preview = visual?.preview ?? (memory?.has_video ? existingVideo : existingThumb)
  const previewKind = visual?.kind ?? (memory?.has_video ? 'video' : 'photo')
  const hasMusic = Boolean(music) || (Boolean(memory?.has_music) && !removeMusic)

  return (
    <form className="editor" onSubmit={submit}>
      <div
        className={`dropzone ${dragging ? 'over' : ''} ${preview ? 'has-preview' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => void openVisualPicker()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && void openVisualPicker()}
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/*,video/*"
          hidden
          onChange={(e) => void pickVisual(e.target.files?.[0])}
        />
        <AnimatePresence mode="wait">
          {preview ? (
            <motion.div
              key={preview}
              className="dropzone-preview"
              initial={{ opacity: 0, rotateY: -30, scale: 0.9 }}
              animate={{ opacity: 1, rotateY: 0, scale: 1 }}
              exit={{ opacity: 0, rotateY: 30 }}
            >
              {/* Fondo difuminado: la foto se ve completa sea vertical u horizontal */}
              {previewKind === 'video' ? (
                <video className="dropzone-bg" src={preview} muted loop autoPlay playsInline aria-hidden="true" />
              ) : (
                <img className="dropzone-bg" src={preview} alt="" aria-hidden="true" />
              )}
              {previewKind === 'video' ? (
                <video className="dropzone-main" src={preview} muted loop autoPlay playsInline />
              ) : (
                <img className="dropzone-main" src={preview} alt="Vista previa" />
              )}
              <span className="dropzone-change glass">
                <Icon name="refresh" size={16} /> Cambiar
              </span>
            </motion.div>
          ) : (
            <motion.div key="empty" className="dropzone-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <span className="dropzone-icon">
                <Icon name="upload" size={30} />
              </span>
              <strong>Arrastra una foto o video</strong>
              <small>o toca para elegir · videos de hasta {MAX_VIDEO_SECONDS} s</small>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="editor-fields">
        <h2>{memory ? 'Editar recuerdo' : 'Nuevo recuerdo'}</h2>

        <label className="field">
          <span>Título</span>
          <input name="title" maxLength={120} defaultValue={memory?.title} placeholder="Nuestra primera cita" />
        </label>

        <label className="field">
          <span>Descripción</span>
          <textarea
            name="note"
            maxLength={4000}
            rows={4}
            defaultValue={memory?.note}
            placeholder="¿Qué pasó ese día? ¿Qué sentiste?"
          />
        </label>

        <label className="field">
          <span>
            <Icon name="calendar" size={14} /> Fecha
          </span>
          <input
            name="date"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            max="2100-12-31"
          />
        </label>

        <div className="field">
          <span>
            <Icon name="pin" size={14} /> Ubicación
            {autoNote && <em className="auto-note">✦ {autoNote}</em>}
          </span>
          <Suspense fallback={<div className="locpick-search"><span className="spinner spinner-sm" /></div>}>
            <LocationPicker value={place} onChange={setPlace} detecting={detecting} />
          </Suspense>
        </div>

        <div className="field">
          <span>
            <Icon name="music" size={14} /> Música (opcional)
          </span>
          <div className={`music-pick glass ${hasMusic ? 'on' : ''}`}>
            <label className="btn btn-ghost btn-sm">
              <Icon name="upload" size={16} /> {hasMusic ? 'Cambiar' : 'Elegir canción'}
              <input
                type="file"
                accept="audio/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (!f) return
                  if (f.size > 20 * 1024 * 1024) {
                    setError('La canción pesa más de 20 MB')
                    return
                  }
                  setMusic(f)
                  setMusicStart(0)
                  setRemoveMusic(false)
                  if (!musicTitle) setMusicTitle(f.name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' '))
                }}
              />
            </label>
            {hasMusic && (
              <>
                <input
                  className="music-title"
                  value={musicTitle}
                  onChange={(e) => setMusicTitle(e.target.value)}
                  maxLength={160}
                  placeholder="Nombre de la canción"
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Quitar música"
                  onClick={() => {
                    setMusic(null)
                    setRemoveMusic(true)
                    setMusicTitle('')
                  }}
                >
                  <Icon name="trash" size={16} />
                </button>
              </>
            )}
            {!hasMusic && <small className="muted">Elige una canción y sus 15 segundos favoritos</small>}
          </div>
          {hasMusic && musicSrc && <AudioTrimmer src={musicSrc} start={musicStart} onChange={setMusicStart} />}
        </div>

        {error && (
          <p className="form-error">
            <Icon name="alert" size={16} /> {error}
          </p>
        )}

        {busy && (
          <div className="progress">
            <span style={{ width: `${Math.max(4, progress * 100)}%` }} />
            <small>{progress < 1 ? `Subiendo… ${Math.round(progress * 100)}%` : 'Guardando…'}</small>
          </div>
        )}

        <div className="row-end">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? <span className="spinner spinner-sm" /> : memory ? 'Guardar cambios' : 'Guardar recuerdo'}
          </button>
        </div>
      </div>
    </form>
  )
}
