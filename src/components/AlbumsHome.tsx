import { motion } from 'framer-motion'
import { useState } from 'react'
import {
  albumCoverPath,
  colorVars,
  durationText,
  formatDate,
  KINDS,
  nextAnniversary,
  ROLE_LABEL,
  todayIso,
  useBlob,
  useMediaUrl,
} from '../lib'
import type { AlbumSummary, SessionUser } from '../types'
import { AlbumWizard } from './AlbumWizard'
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

function Highlight({ album, onOpen }: { album: AlbumSummary; onOpen: () => void }) {
  const d = album.details ?? {}
  const k = KINDS[album.kind]
  const anniv = nextAnniversary(album.start_date!)
  const who =
    album.kind === 'couple'
      ? [d.partner_a, d.partner_b].filter(Boolean).join(' y ')
      : album.kind === 'friends'
        ? d.group_name
        : album.name
  return (
    <motion.button
      type="button"
      className="highlight glass"
      style={colorVars(album.color)}
      onClick={onOpen}
      initial={{ opacity: 0, y: 20, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      whileHover={{ y: -4 }}
    >
      <span className="highlight-icon">
        <Icon name={k.icon} size={22} />
      </span>
      <span>
        <small className="muted">{who || album.name}</small>
        <strong>
          {durationText(album.start_date)} {k.togetherLabel}
        </strong>
        <small className="muted">
          {anniv.daysLeft === 0
            ? '¡Hoy es su aniversario! 🎉'
            : `${album.kind === 'couple' ? 'Aniversario' : 'Siguiente año'} en ${anniv.daysLeft} días`}
        </small>
      </span>
    </motion.button>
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

  return (
    <main className="page">
      <motion.header
        className="home-bar glass"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        <div className="home-bar-text">
          <h1>
            {greet}, <em>{user.name.split(' ')[0]}</em>
          </h1>
          <p className="muted">
            {albums?.length
              ? `${albums.length} ${albums.length === 1 ? 'álbum' : 'álbumes'} · ${totalMemories} ${
                  totalMemories === 1 ? 'recuerdo' : 'recuerdos'
                }`
              : 'Crea tu primer álbum: de pareja, familia o amigos.'}
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          <Icon name="plus" size={18} /> Nuevo álbum
        </button>
      </motion.header>

      {highlights.length > 0 && (
        <div className="highlights">
          {highlights.map((a) => (
            <Highlight key={a.id} album={a} onOpen={() => onOpen(a.id)} />
          ))}
        </div>
      )}

      {loading && !albums ? (
        <Spinner label="Abriendo tu universo…" />
      ) : (
        <>
          <section className="shelf">
            <h2 className="section-title">
              <Icon name="star" size={18} /> Mis álbumes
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
                <Icon name="heart" size={18} /> Compartidos conmigo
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
