import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet'
import 'maplibre-gl/dist/maplibre-gl.css'
import { motion } from 'framer-motion'
import { setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { blobUrl, mediaPath } from '../api'
import { formatDate } from '../lib'
import type { Memory } from '../types'
import { Icon } from './ui'
import { Capacitor } from '@capacitor/core'
import { getDevicePosition } from '../deviceLocation'
import { coordsLabel, reverseDetail, searchPlaces, type Place } from '../geo'
import { MOBILE_BUILD } from '../mobile'

/* ───────── Mapa base ───────── */

// El worker de MapLibre se sirve como archivo propio (Vite no lo resuelve solo)
setWorkerUrl(workerUrl)

// OpenFreeMap: mapas vectoriales gratis, sin clave y sin límite de uso
const STYLE = 'https://tiles.openfreemap.org/styles/liberty'
const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> · © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>'

const pinIcon = L.divIcon({
  className: 'fl-pin',
  html: '<span class="fl-pin-dot"><svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.2 3 4.5 6.6 4.5c2.1 0 3.6 1.2 4.4 2.6.8-1.4 2.3-2.6 4.4-2.6 3.6 0 5.7 3.7 4.2 7.2C19.5 16.4 12 21 12 21z"/></svg></span>',
  iconSize: [40, 48],
  iconAnchor: [20, 46],
})

const glLayers = new WeakMap<L.Map, L.MaplibreGL>()

type GLFeature = { properties: Record<string, unknown>; sourceLayer?: string }

/**
 * Nombre al instante leyendo lo que el propio mapa ya dibujó en el centro
 * (un lugar, un parque o la calle), sin preguntar a ningún servicio.
 */
function nameAtCenter(map: L.Map): string | null {
  const gl = glLayers.get(map)?.getMaplibreMap()
  if (!gl || !gl.isStyleLoaded()) return null
  const c = map.getCenter()
  const p = gl.project([c.lng, c.lat])
  const nameOf = (f: GLFeature) => {
    const n = (f.properties['name:es'] ?? f.properties['name:latin'] ?? f.properties.name) as string | undefined
    return n && n.trim() ? n.trim() : null
  }
  for (const r of [14, 36]) {
    const feats = gl.queryRenderedFeatures([
      [p.x - r, p.y - r],
      [p.x + r, p.y + r],
    ]) as unknown as GLFeature[]
    const poi = feats.find((f) => (f.sourceLayer === 'poi' || f.sourceLayer === 'park') && nameOf(f))
    if (poi) return nameOf(poi)
    const street = feats.find((f) => f.sourceLayer === 'transportation_name' && nameOf(f))
    if (street) return nameOf(street)
  }
  return null
}

function useLeaflet(
  ref: React.RefObject<HTMLDivElement | null>,
  opts: L.MapOptions & { center: [number, number]; zoom: number },
) {
  const [map, setMap] = useState<L.Map | null>(null)
  useEffect(() => {
    if (!ref.current) return
    const m = L.map(ref.current, { zoomControl: true, attributionControl: true, ...opts })
    const light = MOBILE_BUILD || Capacitor.isNativePlatform()
    const gl = maplibreGL({
      style: STYLE,
      attributionControl: false,
      // Menos DPI en móvil = menos GPU / menos calor
      ...(light ? { pixelRatio: 1 } : {}),
    } as Parameters<typeof maplibreGL>[0]).addTo(m)
    glLayers.set(m, gl)
    m.attributionControl?.setPrefix(false).addAttribution(ATTRIBUTION)
    // Dentro de modales animados el tamaño cambia: recalcular
    const ro = new ResizeObserver(() => m.invalidateSize())
    ro.observe(ref.current)
    // la animación de entrada (escala) no avisa al ResizeObserver: volver a medir al terminar
    const refit = () => {
      m.invalidateSize()
      gl.getMaplibreMap()?.resize()
    }
    const timers = [setTimeout(refit, 450), setTimeout(refit, 1100)]
    setMap(m)
    return () => {
      timers.forEach(clearTimeout)
      ro.disconnect()
      m.remove()
      setMap(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return map
}

/* ───────── Selector de ubicación (editor) ───────── */

const DEFAULT_CENTER: [number, number] = [-7.22, -79.43] // Norte del Perú

/** Campo del editor: muestra el lugar elegido y abre el mapa a pantalla completa. */
export function LocationPicker({
  value,
  onChange,
  detecting,
}: {
  value: Place | null
  onChange: (p: Place | null) => void
  detecting?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="locpick">
      {value ? (
        <div className="locpick-chosen">
          <span className="fact-icon">
            <Icon name="pin" size={14} />
          </span>
          <span className="locpick-name">
            <b>{value.name}</b>
            <small>
              {value.lat.toFixed(5)}, {value.lng.toFixed(5)}
            </small>
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
            Cambiar
          </button>
          <button type="button" className="icon-btn" onClick={() => onChange(null)} aria-label="Quitar ubicación">
            <Icon name="close" size={15} />
          </button>
        </div>
      ) : (
        <button type="button" className="locpick-open" onClick={() => setOpen(true)} disabled={detecting}>
          <span className="fact-icon">
            {detecting ? <span className="spinner spinner-sm" /> : <Icon name="pin" size={15} />}
          </span>
          <span className="locpick-name">
            <b>{detecting ? 'Leyendo la ubicación de la foto…' : 'Elegir en el mapa'}</b>
            <small>Busca un lugar o mueve el mapa y marca el punto exacto</small>
          </span>
          <Icon name="next" size={16} />
        </button>
      )}
      {open &&
        createPortal(
          <MapChooser
            initial={value}
            onClose={() => setOpen(false)}
            onPick={(p) => {
              onChange(p)
              setOpen(false)
            }}
          />,
          document.body,
        )}
    </div>
  )
}

/** Mapa a pantalla completa: se navega libremente y el punto es el centro (pin fijo). */
/** "Calle, Ciudad, Región" → "Ciudad, Región" */
function areaOf(label: string) {
  return label.split(',').slice(1).map((x) => x.trim()).filter(Boolean).join(', ')
}

const LAST_PLACE_KEY = 'florisa-last-place'

function readLastPlace(): Place | null {
  try {
    const p = JSON.parse(localStorage.getItem(LAST_PLACE_KEY) ?? 'null') as Place | null
    return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.name ? p : null
  } catch {
    return null
  }
}

function saveLastPlace(p: Place) {
  try {
    localStorage.setItem(LAST_PLACE_KEY, JSON.stringify(p))
  } catch {
    /* sin espacio */
  }
}

function MapChooser({
  initial,
  onClose,
  onPick,
}: {
  initial: Place | null
  onClose: () => void
  onPick: (p: Place) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  // Arranca en: el lugar ya elegido → el último lugar usado → el norte del Perú
  const [start] = useState<Place | null>(() => initial ?? readLastPlace())
  const map = useLeaflet(ref, {
    center: start ? [start.lat, start.lng] : DEFAULT_CENTER,
    zoom: start ? 16 : 6,
    zoomControl: false,
  })
  const [center, setCenter] = useState<{ lat: number; lng: number }>(
    start ? { lat: start.lat, lng: start.lng } : { lat: DEFAULT_CENTER[0], lng: DEFAULT_CENTER[1] },
  )
  const [name, setName] = useState<string | null>(start?.name ?? null)
  const [touched, setTouched] = useState(Boolean(start))
  const [moving, setMoving] = useState(false)
  const [resolving, setResolving] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Awaited<ReturnType<typeof searchPlaces>>>([])
  const [searching, setSearching] = useState(false)
  const [locating, setLocating] = useState(false)
  const presetName = useRef<string | null>(null)
  const areaRef = useRef(start ? areaOf(start.name) : '')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      if (results.length) setResults([])
      else onClose()
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [initial, onClose, results.length])

  // El centro del mapa es el punto elegido
  useEffect(() => {
    if (!map) return
    L.control.zoom({ position: 'bottomright' }).addTo(map)
    let timer: ReturnType<typeof setTimeout>
    let seq = 0
    const onStart = () => setMoving(true)
    const onEnd = () => {
      setMoving(false)
      const c = map.getCenter()
      setCenter({ lat: c.lat, lng: c.lng })
      clearTimeout(timer)
      const my = ++seq
      if (presetName.current) {
        setName(presetName.current)
        areaRef.current = areaOf(presetName.current)
        presetName.current = null
        setResolving(false)
        return
      }
      const withArea = (main: string, area = areaRef.current) => [main, area].filter(Boolean).join(', ')
      // 1) Al instante: lo que el mapa ya muestra en ese punto
      const local = nameAtCenter(map)
      if (local) {
        setName(withArea(local))
        setResolving(false)
      } else {
        setName(null)
        setResolving(true)
        // Si el mapa aún está dibujando esa zona, se vuelve a leer al terminar
        glLayers.get(map)?.getMaplibreMap().once('idle', () => {
          if (my !== seq) return
          const later = nameAtCenter(map)
          if (later) {
            setName(withArea(later))
            setResolving(false)
          }
        })
      }
      // 2) En segundo plano: ciudad y región exactas (máx. 4 s)
      timer = setTimeout(async () => {
        try {
          const d = await reverseDetail(c.lat, c.lng)
          if (my !== seq) return
          if (d.area) areaRef.current = d.area
          const seen = nameAtCenter(map)
          setName(seen ? withArea(seen, d.area) : d.label)
        } catch {
          if (my !== seq) return
          const seen = nameAtCenter(map)
          setName(seen ? withArea(seen) : coordsLabel(c.lat, c.lng))
        } finally {
          if (my === seq) setResolving(false)
        }
      }, 600)
    }
    const onUser = () => setTouched(true)
    map.on('movestart', onStart)
    map.on('moveend', onEnd)
    map.on('dragstart zoomstart', onUser)
    return () => {
      clearTimeout(timer)
      map.off('movestart', onStart)
      map.off('moveend', onEnd)
      map.off('dragstart zoomstart', onUser)
    }
  }, [map])

  // Búsqueda con espera
  useEffect(() => {
    const q = query.trim()
    if (q.length < 3) {
      setResults([])
      return
    }
    const ctrl = new AbortController()
    const t = setTimeout(async () => {
      setSearching(true)
      try {
        setResults((await searchPlaces(q, center, ctrl.signal)).slice(0, 5))
      } catch {
        /* cancelado o sin red */
      } finally {
        setSearching(false)
      }
    }, 400)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  function goTo(lat: number, lng: number, label: string | null, zoom = 16, instant = false) {
    if (!map) return
    presetName.current = label
    setTouched(true)
    if (instant) map.setView([lat, lng], zoom, { animate: false })
    else map.flyTo([lat, lng], zoom, { duration: 1.1 })
  }

  async function myLocation(auto = false) {
    setLocating(true)
    try {
      const pos = await getDevicePosition()
      if (!pos) return
      // Si mientras tanto ya movieron el mapa o buscaron, no los interrumpimos
      if (auto && userMoved.current) return
      goTo(pos.lat, pos.lng, null, 17, auto)
    } finally {
      setLocating(false)
    }
  }

  // Al abrir sin lugar elegido: ir directo a donde estás
  const userMoved = useRef(false)
  useEffect(() => {
    if (!map || initial) return
    const mark = () => (userMoved.current = true)
    map.on('dragstart zoomstart', mark)
    myLocation(true)
    return () => void map.off('dragstart zoomstart', mark)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map])

  // No hace falta esperar al nombre exacto para poder elegir
  const ready = touched && !moving && Boolean(name)

  return (
    <motion.div
      className="mapchooser"
      role="dialog"
      aria-label="Elegir ubicación"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <motion.div
        className="mapchooser-card"
        initial={{ opacity: 0, scale: 0.96, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 26 }}
      >
        <div ref={ref} className="fl-map" />

        <span className={`mapchooser-pin ${moving ? 'lift' : ''}`} aria-hidden="true">
          <span className="fl-pin-dot">
            <svg viewBox="0 0 24 24">
              <path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.2 3 4.5 6.6 4.5c2.1 0 3.6 1.2 4.4 2.6.8-1.4 2.3-2.6 4.4-2.6 3.6 0 5.7 3.7 4.2 7.2C19.5 16.4 12 21 12 21z" />
            </svg>
          </span>
          <span className="mapchooser-shadow" />
        </span>

        <div className="mapchooser-top">
          <div className="mapchooser-search">
            <Icon name="pin" size={17} />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Busca un lugar: ciudad, parque, restaurante…"
              aria-label="Buscar lugar"
            />
            {searching && <span className="spinner spinner-sm" />}
            {query && (
              <button type="button" className="icon-btn" onClick={() => (setQuery(''), setResults([]))} aria-label="Borrar">
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
          <button type="button" className="mapchooser-round" onClick={onClose} aria-label="Cerrar">
            <Icon name="close" size={18} />
          </button>
          {results.length > 0 && (
            <ul className="mapchooser-results">
              {results.map((r, i) => (
                <li key={`${r.lat},${r.lng},${i}`}>
                  <button
                    type="button"
                    onClick={() => {
                      userMoved.current = true
                      goTo(r.lat, r.lng, r.name, 15)
                      setQuery('')
                      setResults([])
                    }}
                  >
                    <Icon name="pin" size={15} />
                    <span>
                      <b>{r.title}</b>
                      <small>{r.detail}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <button type="button" className="mapchooser-locate" onClick={() => myLocation()} disabled={locating}>
          {locating ? <span className="spinner spinner-sm" /> : <Icon name="sparkle" size={16} />} Mi ubicación
        </button>

        <div className="mapchooser-bar">
          <span className="fact-icon">
            {resolving || moving ? <span className="spinner spinner-sm" /> : <Icon name="pin" size={15} />}
          </span>
          <span className="locpick-name">
            <b>
              {locating && !touched
                ? 'Buscando dónde estás…'
                : !touched
                ? 'Mueve el mapa y deja el pin donde fue'
                : moving
                  ? 'Eligiendo punto…'
                  : resolving
                    ? 'Buscando el nombre…'
                    : name}
            </b>
            <small>
              {center.lat.toFixed(5)}, {center.lng.toFixed(5)}
            </small>
          </span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!ready}
            onClick={() => {
              if (!name) return
              const p = { name, lat: center.lat, lng: center.lng }
              saveLastPlace(p)
              onPick(p)
            }}
          >
            <Icon name="check" size={17} /> Usar este lugar
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}

/* ───────── Mini mapa (visor) ───────── */

export function MiniMap({ lat, lng }: { lat: number; lng: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const map = useLeaflet(ref, {
    center: [lat, lng],
    zoom: 15,
    zoomControl: false,
    dragging: true,
    scrollWheelZoom: false,
  })
  useEffect(() => {
    if (!map) return
    const m = L.marker([lat, lng], { icon: pinIcon }).addTo(map)
    map.setView([lat, lng], 15)
    return () => void m.remove()
  }, [map, lat, lng])
  return <div ref={ref} className="fl-map" />
}

/* ───────── Mapa del álbum ───────── */

function photoIcon(url: string | null, active = false) {
  return L.divIcon({
    className: `fl-photo ${active ? 'active' : ''}`,
    html: `<span class="fl-photo-frame">${url ? `<img src="${url}" alt="">` : ''}</span><span class="fl-photo-tip"></span>`,
    iconSize: [58, 70],
    iconAnchor: [29, 68],
  })
}

export function AlbumMap({ memories, onOpen }: { memories: Memory[]; onOpen: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const placed = memories.filter((m) => m.lat !== null && m.lng !== null)
  const map = useLeaflet(ref, { center: DEFAULT_CENTER, zoom: 5, scrollWheelZoom: true })
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen

  useEffect(() => {
    if (!map) return
    const layer = L.layerGroup().addTo(map)
    let alive = true
    for (const m of placed) {
      const marker = L.marker([m.lat!, m.lng!], { icon: photoIcon(null), riseOnHover: true })
        .bindTooltip(
          `<b>${escapeHtml(m.title || 'Recuerdo')}</b><br><small>${escapeHtml(formatDate(m.date))}${
            m.location ? ' · ' + escapeHtml(m.location) : ''
          }</small>`,
          { direction: 'top', offset: [0, -66], className: 'fl-tip' },
        )
        .on('click', () => onOpenRef.current(m.id))
        .addTo(layer)
      if (m.has_thumb)
        void blobUrl(mediaPath(m.id, 'thumb')).then((url) => alive && url && marker.setIcon(photoIcon(url)))
    }
    fitAll()
    return () => {
      alive = false
      layer.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, placed.map((m) => `${m.id}:${m.lat}:${m.lng}`).join('|')])

  function fitAll() {
    if (!map) return
    if (placed.length === 1) map.setView([placed[0]!.lat!, placed[0]!.lng!], 14)
    else if (placed.length > 1)
      map.fitBounds(L.latLngBounds(placed.map((m) => [m.lat!, m.lng!] as [number, number])), {
        padding: [80, 80],
        maxZoom: 15,
      })
  }

  return (
    <section className="album-map">
      <div className="album-map-frame">
        <div ref={ref} className="fl-map" />
        <span className="album-map-vignette" aria-hidden />
        {placed.length > 1 && (
          <button type="button" className="album-map-fit" onClick={fitAll} title="Ver todos los lugares">
            <Icon name="pin" size={16} /> Ver todos
          </button>
        )}
        {placed.length === 0 && (
          <div className="album-map-empty glass">
            <Icon name="pin" size={22} />
            <span>Agrega un lugar a tus recuerdos para verlos aquí</span>
          </div>
        )}
      </div>
    </section>
  )
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}
