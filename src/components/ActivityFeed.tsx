import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useState, type CSSProperties } from 'react'
import { listActivity } from '../api'
import { avatarPath, COLORS, useMediaUrl } from '../lib'
import type { ActivityItem, ActivityKind } from '../types'
import { Avatar, Icon, Spinner } from './ui'

/** Qué se muestra por cada tipo de acción */
const KIND: Record<ActivityKind, { icon: string; tone: string }> = {
  upload: { icon: 'upload', tone: 'pink' },
  edit: { icon: 'edit', tone: 'violet' },
  delete: { icon: 'trash', tone: 'coral' },
  join: { icon: 'heart', tone: 'pink' },
  view_memory: { icon: 'eye', tone: 'sky' },
  open_album: { icon: 'image', tone: 'sky' },
  open_app: { icon: 'sparkle', tone: 'mint' },
  login: { icon: 'login', tone: 'mint' },
}

const FILTERS = [
  { id: 'all', label: 'Todo', kinds: null },
  { id: 'up', label: 'Subidas', kinds: ['upload', 'edit', 'delete', 'join'] },
  { id: 'seen', label: 'Vistas', kinds: ['view_memory', 'open_album'] },
  { id: 'in', label: 'Entradas', kinds: ['login', 'open_app'] },
] as const

function action(a: ActivityItem) {
  const album = a.album_name ? <em>{a.album_name}</em> : 'un álbum'
  const title = a.meta.title ? <b>“{a.meta.title}”</b> : null
  switch (a.kind) {
    case 'upload':
      return <>subió {a.meta.video ? 'un video' : 'una foto'} a {album}</>
    case 'edit':
      return <>editó {title ?? 'un recuerdo'} en {album}</>
    case 'delete':
      return <>borró {title ?? 'un recuerdo'} de {album}</>
    case 'join':
      return <>se unió a {album}</>
    case 'view_memory':
      return <>vio {title ?? 'un recuerdo'} en {album}</>
    case 'open_album':
      return <>abrió el álbum {album}</>
    case 'open_app':
      return <>abrió Florisa</>
    case 'login':
      return <>inició sesión en Florisa</>
  }
}

function when(iso: string) {
  const d = new Date(iso)
  const mins = Math.round((Date.now() - d.getTime()) / 60000)
  if (mins < 1) return 'ahora'
  if (mins < 60) return `hace ${mins} min`
  const hrs = Math.round(mins / 60)
  if (hrs < 6) return `hace ${hrs} h`
  return d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })
}

function dayLabel(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const y = new Date()
  y.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Hoy'
  if (d.toDateString() === y.toDateString()) return 'Ayer'
  return d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
}

function Thumb({ id }: { id: string }) {
  const url = useMediaUrl(id, 'thumb')
  return <span className="act-thumb">{url ? <img src={url} alt="" draggable={false} /> : null}</span>
}

export function ActivityFeed({ onOpenAlbum }: { onOpenAlbum: (id: string) => void }) {
  const [items, setItems] = useState<ActivityItem[] | null>(null)
  const [more, setMore] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all')

  useEffect(() => {
    listActivity({ limit: 40 })
      .then((r) => {
        setItems(r)
        setMore(r.length === 40)
      })
      .catch(() => setItems([]))
  }, [])

  async function loadMore() {
    if (!items?.length) return
    setLoadingMore(true)
    try {
      const r = await listActivity({ before: items[items.length - 1]!.id, limit: 40 })
      setItems([...items, ...r])
      setMore(r.length === 40)
    } finally {
      setLoadingMore(false)
    }
  }

  if (!items) return <Spinner label="Cargando actividad…" />

  const kinds = FILTERS.find((f) => f.id === filter)!.kinds as readonly string[] | null
  const shown = kinds ? items.filter((a) => kinds.includes(a.kind)) : items
  const groups: { label: string; list: ActivityItem[] }[] = []
  for (const a of shown) {
    const label = dayLabel(a.created_at)
    const g = groups[groups.length - 1]
    if (g?.label === label) g.list.push(a)
    else groups.push({ label, list: [a] })
  }

  return (
    <div className="act">
      <div className="act-filters" role="tablist">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className={`act-filter ${filter === f.id ? 'on' : ''}`}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="act-empty glass">
          <span className="act-empty-icon">
            <Icon name="bell" size={26} />
          </span>
          <b>Todavía no hay actividad</b>
          <small>Aquí verás cuando las personas con las que compartes un álbum suban fotos, lo abran o vean tus recuerdos.</small>
        </div>
      ) : (
        <AnimatePresence initial={false}>
          {groups.map((g) => (
            <section key={g.label} className="act-day">
              <h3 className="act-day-title">{g.label}</h3>
              <ol className="act-list">
                {g.list.map((a, i) => {
                  const k = KIND[a.kind] ?? KIND.open_app
                  const c = a.album_color ? COLORS[a.album_color] : null
                  return (
                    <motion.li
                      key={a.id}
                      initial={{ opacity: 0, x: -14 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: Math.min(i, 8) * 0.035 }}
                    >
                      <button
                        type="button"
                        className="act-item glass"
                        disabled={!a.album_id}
                        onClick={() => a.album_id && onOpenAlbum(a.album_id)}
                        style={c ? ({ '--act-a': c.a, '--act-b': c.b } as CSSProperties) : undefined}
                      >
                        <span className="act-who">
                          <Avatar
                            name={a.user_name}
                            size={42}
                            src={avatarPath({ id: a.user_id, has_avatar: a.has_avatar, avatar_v: a.avatar_v })}
                          />
                          <span className={`act-badge t-${k.tone}`}>
                            <Icon name={k.icon} size={11} />
                          </span>
                        </span>
                        <span className="act-text">
                          <span className="act-line">
                            <strong>{a.user_name.split(' ')[0]}</strong> {action(a)}
                          </span>
                          <small className="act-time">
                            <Icon name="clock" size={11} /> {when(a.created_at)}
                          </small>
                        </span>
                        {a.memory_id && a.memory_exists && <Thumb id={a.memory_id} />}
                      </button>
                    </motion.li>
                  )
                })}
              </ol>
            </section>
          ))}
        </AnimatePresence>
      )}

      {more && shown.length > 0 && (
        <button type="button" className="btn btn-glass btn-sm act-more" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? <span className="spinner spinner-sm" /> : 'Ver más'}
        </button>
      )}
    </div>
  )
}
