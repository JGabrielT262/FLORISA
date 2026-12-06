import { motion } from 'framer-motion'
import { useState } from 'react'
import {
  albumCoverPath,
  colorVars,
  durationText,
  elapsed,
  formatDate,
  KINDS,
  nextAnniversary,
  nextMilestone,
  ROLE_LABEL,
  todayIso,
  useBlob,
  useMediaUrl,
} from '../lib'
import type { AlbumSummary, SessionUser } from '../types'
import { AlbumWizard } from './AlbumWizard'
import { useMobileUi } from '../mobile'
import { StoriesBar } from './Stories'
import { Icon, Spinner, Tilt } from './ui'

function Thumb({ id, className }: { id: string | undefined; className?: string }) {
  const url = useMediaUrl(id, 'thumb', Boolean(id))
  return url ? <img className={className} src={url} alt="" draggable={false} /> : <span className={`${className} thumb-empty`} />
}

export function AlbumBook({ album, index, onOpen }: { album: AlbumSummary; index: number; onOpen: () => void }) {
  const cover = useBlob(albumCoverPath(album))
  const pages = album.preview_ids.filter((id) => id !== album.cover_id).slice(0, 3)
  const k = KINDS[album.kind] ?? KINDS.other
  const started = album.start_date && album.start_date <= todayIso()
  return (
    <motion.div
      className="book-slot"
      initial={{ opacity: 0, y: 60, rotateY: -40, rotateX: 10 }}
      animate={{ opacity: 1, y: 0, rotateY: 0, rotateX: 0 }}
      transition={{ type: 'spring', stiffness: 90, damping: 16, delay: 0.08 * index }}
    >
      <Tilt className="book-tilt" max={14} glare={false} onClick={onOpen}>
        <button type="button" className="book" style={colorVars(album.color)} aria-label={`Abrir álbum ${album.name}`}>
          <span className="book-back" />
          <span className="book-pages" />
          <span className="book-inner">
            <span className="book-inner-grid">
              {pages.map((id) => (
                <Thumb key={id} id={id} className="book-inner-photo" />
              ))}
            </span>
            <span className="book-inner-text">
              {album.memory_count} {album.memory_count === 1 ? 'recuerdo' : 'recuerdos'}
            </span>
          </span>
          <span className="book-cover">
            <span className="book-cover-front">
              {cover ? <img src={cover} alt="" draggable={false} /> : <span className="book-cover-pattern" />}
              <span className="book-cover-shade" />
              <span className="book-kind">
                <Icon name={k.icon} size={13} /> {k.label}
              </span>
              <span className="book-cover-glass">
                <span className="book-title">{album.name}</span>
                <span className="book-dates">
                  {started
                    ? `${durationText(album.start_date)} ${k.togetherLabel}`
                    : album.first_date
                      ? `${formatDate(album.first_date, { month: 'short', day: undefined })}${
                          album.last_date !== album.first_date
                            ? ` — ${formatDate(album.last_date, { month: 'short', day: undefined })}`
                            : ''
                        }`
                      : 'Recién creado'}
                </span>
              </span>
            </span>
            <span className="book-cover-inside" />
          </span>
          <span className="book-spine" />
        </button>
      </Tilt>
      <div className="book-meta">
        <span className="role-tag" style={colorVars(album.color)}>
          {album.role === 'owner' ? 'Tuyo' : ROLE_LABEL[album.role]}
        </span>
        <span>
          <Icon name="image" size={14} /> {album.memory_count}
        </span>
        <span>
          <Icon name="users" size={14} /> {album.member_count}
        </span>
        {album.role !== 'owner' && <span className="muted">de {album.owner_name}</span>}
      </div>
    </motion.div>
  )
}

function Highlight({ album, onOpen, index }: { album: AlbumSummary; onOpen: () => void; index: number }) {
  const d = album.details ?? {}
  const k = KINDS[album.kind]
  const anniv = nextAnniversary(album.start_date!)
  const total = elapsed(album.start_date!).totalDays
  const milestone = nextMilestone(album.start_date!)
  const photo = album.preview_ids[0] ?? album.cover_id ?? undefined
  const yearLen = 365
  const progress = Math.min(1, Math.max(0, (yearLen - anniv.daysLeft) / yearLen))
  const R = 30
  const C = 2 * Math.PI * R
  const who =
    album.kind === 'couple'
      ? [d.partner_a, d.partner_b].filter(Boolean).join(' y ')
      : album.kind === 'friends'
        ? d.group_name
        : album.name
  return (
    <motion.button
      type="button"
      className="hl glass"
      style={colorVars(album.color)}
      onClick={onOpen}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.15 + index * 0.08, type: 'spring', stiffness: 120, damping: 18 }}
      whileHover={{ y: -4 }}
    >
      <span className="hl-photo">
        <Thumb id={photo} className="hl-img" />
        <span className="hl-photo-icon">
          <Icon name={k.icon} size={16} />
        </span>
      </span>
      <span className="hl-body">
        <small className="hl-who">{who || album.name}</small>
        <span className="hl-days">
          <b>{total.toLocaleString('es')}</b> días {k.togetherLabel}
        </span>
        <small className="muted">{durationText(album.start_date)}</small>
        {milestone && (
          <span className="hl-chip">
            <Icon name="flag" size={12} /> {milestone.days} días en {milestone.inDays}{' '}
            {milestone.inDays === 1 ? 'día' : 'días'}
          </span>
        )}
      </span>
      <span className="hl-ring" title={`${album.kind === 'couple' ? 'Aniversario' : 'Siguiente año'} en ${anniv.daysLeft} días`}>
        <svg viewBox="0 0 72 72" aria-hidden>
          <circle cx="36" cy="36" r={R} className="hl-ring-bg" />
          <circle
            cx="36"
            cy="36"
            r={R}
            className="hl-ring-fg"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - progress)}
          />
        </svg>
        <span className="hl-ring-text">
          {anniv.daysLeft === 0 ? (
            <b>¡Hoy!</b>
          ) : (
            <>
              <b>{anniv.daysLeft}</b>
              <small>{anniv.daysLeft === 1 ? 'día' : 'días'}</small>
            </>
          )}
        </span>
        <small className="hl-ring-label">{album.kind === 'couple' ? 'aniversario' : 'próximo año'}</small>
      </span>
    </motion.button>
  )
}

const TILTS = [-9, 6, -3, 10, -6]

function HeroCollage({ items, onOpen }: { items: { id: string; album: AlbumSummary }[]; onOpen: (albumId: string) => void }) {
  if (!items.length)
    return (
      <div className="home-collage empty" aria-hidden>
        <span className="home-orb" />
      </div>
    )
  return (
    <div className={`home-collage n${items.length}`}>
      {items.map((it, i) => (
        <motion.button
          type="button"
          key={it.id}
          className="home-polaroid"
          style={{ ...colorVars(it.album.color), zIndex: items.length - i }}
          initial={{ opacity: 0, y: 40, rotate: 0, scale: 0.8 }}
          animate={{ opacity: 1, y: 0, rotate: TILTS[i % TILTS.length], scale: 1 }}
          whileHover={{ rotate: 0, scale: 1.08, zIndex: 20 }}
          transition={{ type: 'spring', stiffness: 110, damping: 14, delay: 0.1 + i * 0.07 }}
          onClick={() => onOpen(it.album.id)}
          title={it.album.name}
        >
          <Thumb id={it.id} className="home-polaroid-img" />
        </motion.button>
      ))}
    </div>
  )
}

function RecentStrip({ items, onOpen }: { items: { id: string; album: AlbumSummary }[]; onOpen: (albumId: string) => void }) {
  return (
    <section className="shelf recent">
      <h2 className="section-title">
        <Icon name="clock" size={18} /> Lo más reciente
      </h2>
      <div className="recent-row">
        {items.map((it, i) => (
          <motion.button
            type="button"
            key={it.id}
            className="recent-card glass"
            style={colorVars(it.album.color)}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 * i }}
            whileHover={{ y: -5 }}
            onClick={() => onOpen(it.album.id)}
          >
            <Thumb id={it.id} className="recent-img" />
            <span className="recent-label">
              <Icon name={KINDS[it.album.kind].icon} size={12} /> <span>{it.album.name}</span>
            </span>
          </motion.button>
        ))}
      </div>
    </section>
  )
}

export function AlbumsHome({
  user,
  albums,
  loading,
  onOpen,
  onCreated,
  startCreate,
}: {
  startCreate?: boolean
  user: SessionUser
  albums: AlbumSummary[] | null
  loading: boolean
  onOpen: (id: string) => void
  onCreated: (id: string) => void
}) {
  const [creating, setCreating] = useState(Boolean(startCreate))
  const mine = albums?.filter((a) => a.role === 'owner') ?? []
  const shared = albums?.filter((a) => a.role !== 'owner') ?? []
  const totalMemories = albums?.reduce((n, a) => n + a.memory_count, 0) ?? 0
  const highlights = (albums ?? [])
    .filter((a) => a.start_date && a.start_date <= todayIso() && a.kind !== 'family')
    .slice(0, 3)
  const [hour] = useState(() => new Date().getHours())
  const greet = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches'
  const today = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
  const totalVideos = albums?.reduce((n, a) => n + a.video_count, 0) ?? 0
  const peopleCount = (albums ?? []).reduce((n, a) => n + Math.max(0, a.member_count - 1), 0)
  const byRecent = [...(albums ?? [])].sort((a, b) => (b.last_date ?? b.created_at).localeCompare(a.last_date ?? a.created_at))
  const latest = byRecent.find((a) => a.memory_count > 0) ?? byRecent[0]
  // fotos recientes de todos los álbumes, alternando para que no sea siempre el mismo
  const recent: { id: string; album: AlbumSummary }[] = []
  for (let i = 0; i < 4; i++) for (const a of byRecent) if (a.preview_ids[i]) recent.push({ id: a.preview_ids[i]!, album: a })
  const collage = recent.slice(0, 4)
  const stats = [
    { icon: 'grid', n: albums?.length ?? 0, one: 'álbum', many: 'álbumes' },
    { icon: 'image', n: totalMemories, one: 'recuerdo', many: 'recuerdos' },
    { icon: 'video', n: totalVideos, one: 'video', many: 'videos' },
    { icon: 'users', n: peopleCount, one: 'invitado', many: 'invitados' },
  ] as const

  const isMobileApp = useMobileUi()

  return (
    <main className="page home-page">
      {/* App móvil: lo más reciente arriba, como estados */}
      {isMobileApp && albums && albums.length > 0 && (
        <StoriesBar albums={byRecent} onCreate={() => setCreating(true)} onOpenAlbum={onOpen} />
      )}
      <motion.header
        className="home-hero glass"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        <span className="home-hero-glow" aria-hidden />
        <div className="home-hero-text">
          <span className="home-date">{today}</span>
          <h1>
            {greet}, <em>{user.name.split(' ')[0]!.toLowerCase()}</em>
          </h1>
          <p className="home-lead">
            {albums?.length
              ? latest?.last_date
                ? `Tu último recuerdo es del ${formatDate(latest.last_date)} en “${latest.name}”.`
                : 'Tus álbumes te esperan. Sube el primer recuerdo.'
              : 'Crea tu primer álbum: de pareja, familia o amigos, y empieza a guardar recuerdos.'}
          </p>
          {Boolean(albums?.length) && (
            <div className="home-stats">
              {stats.map((s, i) => (
                <motion.span
                  key={s.icon}
                  className="home-stat"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.2 + i * 0.06 }}
                >
                  <span className="home-stat-icon">
                    <Icon name={s.icon} size={16} />
                  </span>
                  <b>{s.n}</b>
                  <small>{s.n === 1 ? s.one : s.many}</small>
                </motion.span>
              ))}
            </div>
          )}
          <div className="home-actions">
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={18} /> Nuevo álbum
            </button>
            {latest && (
              <button type="button" className="btn btn-glass home-continue" onClick={() => onOpen(latest.id)}>
                <Icon name="next" size={16} /> <span>Seguir en {latest.name}</span>
              </button>
            )}
          </div>
        </div>
        <HeroCollage items={collage} onOpen={onOpen} />
      </motion.header>

      {highlights.length > 0 && (
        <div className="hls">
          {highlights.map((a, i) => (
            <Highlight key={a.id} album={a} index={i} onOpen={() => onOpen(a.id)} />
          ))}
        </div>
      )}

      {!isMobileApp && recent.length >= 3 && <RecentStrip items={recent.slice(0, 10)} onOpen={onOpen} />}

      {loading && !albums ? (
        <Spinner label="Abriendo tu universo…" />
      ) : (
        <>
          <section className="shelf">
            <h2 className="section-title">
              <Icon name="star" size={18} /> Mis álbumes {mine.length > 0 && <span className="title-count">{mine.length}</span>}
            </h2>
            <div className="books">
              {mine.map((a, i) => (
                <AlbumBook key={a.id} album={a} index={i} onOpen={() => onOpen(a.id)} />
              ))}
              <motion.div
                className="book-slot"
                initial={{ opacity: 0, y: 40 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08 * mine.length }}
              >
                <button type="button" className="book-new glass" onClick={() => setCreating(true)}>
                  <span className="book-new-plus">
                    <Icon name="plus" size={30} />
                  </span>
                  <strong>Crear álbum</strong>
                  <small>Pareja, familia, amigos o lo que quieras</small>
                  <span className="book-new-kinds">
                    <Icon name="heart" size={16} />
                    <Icon name="tree" size={16} />
                    <Icon name="users" size={16} />
                  </span>
                </button>
              </motion.div>
            </div>
          </section>

          {shared.length > 0 && (
            <section className="shelf">
              <h2 className="section-title">
                <Icon name="heart" size={18} /> Compartidos conmigo <span className="title-count">{shared.length}</span>
              </h2>
              <div className="books">
                {shared.map((a, i) => (
                  <AlbumBook key={a.id} album={a} index={i} onOpen={() => onOpen(a.id)} />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <AlbumWizard
        open={creating}
        user={user}
        onClose={() => setCreating(false)}
        onSaved={(id) => {
          setCreating(false)
          onCreated(id)
        }}
      />
    </main>
  )
}
