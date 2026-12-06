import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useState, type ReactNode } from 'react'
import { avatarPath, formatDate, isoOf, nextAnniversary } from '../lib'
import { markActivityRead } from '../notify'
import type { AlbumSummary, SessionUser } from '../types'
import { ActivityFeed } from './ActivityFeed'
import { ProfileBanner, ProfileThumb, StoryCard } from './Profile'
import { Avatar, Icon } from './ui'

type Tab = 'activity' | 'stories' | 'photos'

/** Perfil de la app móvil: portada, acciones rápidas, cifras y pestañas (Actividad · Historias · Fotos) */
export function MobileProfile({
  user,
  albums,
  stats,
  photos,
  stories,
  busy,
  editing,
  pwOpen,
  editForm,
  pwForm,
  onEdit,
  onPassword,
  onLogout,
  onPickAvatar,
  avatarInput,
  onOpenAlbum,
}: {
  user: SessionUser
  albums: AlbumSummary[] | null
  stats: [string, string, number | undefined][]
  photos: { id: string; album: AlbumSummary }[]
  stories: AlbumSummary[]
  busy: boolean
  editing: boolean
  pwOpen: boolean
  editForm: ReactNode
  pwForm: ReactNode
  onEdit: () => void
  onPassword: () => void
  onLogout: () => void
  onPickAvatar: () => void
  avatarInput: ReactNode
  onOpenAlbum: (id: string) => void
}) {
  const [tab, setTab] = useState<Tab>('activity')
  const bday = user.birthday ? nextAnniversary(user.birthday) : null

  // al mirar la actividad, la campana queda en cero
  useEffect(() => {
    if (tab === 'activity') markActivityRead(user.id)
  }, [tab, user.id])

  const tabs: [Tab, string, string][] = [
    ['activity', 'bell', 'Actividad'],
    ['stories', 'infinity', 'Historias'],
    ['photos', 'camera', 'Fotos'],
  ]

  return (
    <main className="page mprofile">
      <motion.section className="mp-card glass" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}>
        <div className="mp-cover">
          <ProfileBanner ids={photos.slice(0, 5).map((p) => p.id)} />
          <span className="mp-cover-shine" aria-hidden />
        </div>

        <div className="mp-id">
          <div className="mp-avatar">
            <span className="mp-avatar-ring" aria-hidden />
            <Avatar name={user.name} size={104} src={avatarPath(user)} />
            <button type="button" className="mp-avatar-edit" onClick={onPickAvatar} disabled={busy} aria-label="Cambiar foto de perfil">
              {busy ? <span className="spinner spinner-sm" /> : <Icon name="camera" size={16} />}
            </button>
            {avatarInput}
          </div>

          {editing ? (
            <div className="mp-edit">{editForm}</div>
          ) : (
            <>
              <h1 className="mp-name">{user.name}</h1>
              {user.bio ? (
                <p className="mp-bio">{user.bio}</p>
              ) : (
                <button type="button" className="mp-bio mp-bio-empty" onClick={onEdit}>
                  <Icon name="edit" size={13} /> Agrega una frase sobre ti
                </button>
              )}
              <div className="mp-chips">
                {user.birthday && (
                  <span className="mp-chip">
                    <Icon name="cake" size={13} /> {formatDate(user.birthday, { year: undefined })}
                    {bday && (bday.daysLeft === 0 ? ' · ¡hoy! 🎂' : ` · en ${bday.daysLeft} d`)}
                  </span>
                )}
                {user.created_at && (
                  <span className="mp-chip">
                    <Icon name="star" size={13} /> Desde {formatDate(isoOf(new Date(user.created_at)), { day: undefined })}
                  </span>
                )}
                <span className="mp-chip">
                  <Icon name="mail" size={13} /> {user.email}
                </span>
              </div>
            </>
          )}
        </div>

        {!editing && (
          <div className="mp-actions">
            <button type="button" className="mp-action" onClick={onEdit}>
              <span className="mp-action-icon t-pink">
                <Icon name="edit" size={18} />
              </span>
              Editar
            </button>
            <button type="button" className={`mp-action ${pwOpen ? 'on' : ''}`} onClick={onPassword}>
              <span className="mp-action-icon t-violet">
                <Icon name="lock" size={18} />
              </span>
              Contraseña
            </button>
            <button type="button" className="mp-action" onClick={() => setTab('activity')}>
              <span className="mp-action-icon t-sky">
                <Icon name="bell" size={18} />
              </span>
              Actividad
            </button>
            <button type="button" className="mp-action" onClick={onLogout}>
              <span className="mp-action-icon t-coral">
                <Icon name="logout" size={18} />
              </span>
              Salir
            </button>
          </div>
        )}
        <AnimatePresence>{pwOpen && !editing && <div className="mp-pw">{pwForm}</div>}</AnimatePresence>
      </motion.section>

      <section className="mp-stats">
        {stats.map(([icon, label, value], i) => (
          <motion.div
            key={label}
            className="mp-stat glass"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 + i * 0.05 }}
          >
            <span className={`mp-stat-icon s${i}`}>
              <Icon name={icon} size={15} />
            </span>
            <b>{value ?? '–'}</b>
            <small>{label}</small>
          </motion.div>
        ))}
      </section>

      <div className="mp-tabs glass" role="tablist">
        {tabs.map(([id, icon, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`mp-tab ${tab === id ? 'on' : ''}`}
            onClick={() => setTab(id)}
          >
            {tab === id && <motion.span layoutId="mp-tab-pill" className="mp-tab-pill" />}
            <span className="mp-tab-label">
              <Icon name={icon} size={16} /> {label}
            </span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          className="mp-panel"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.22 }}
        >
          {tab === 'activity' && <ActivityFeed onOpenAlbum={onOpenAlbum} />}
          {tab === 'stories' &&
            (stories.length ? (
              <div className="pstories">
                {stories.map((a, i) => (
                  <StoryCard key={a.id} album={a} index={i} onOpen={() => onOpenAlbum(a.id)} />
                ))}
              </div>
            ) : (
              <p className="muted mp-empty">Crea un álbum de pareja, familia o amigos y aquí verás el tiempo que llevan juntos.</p>
            ))}
          {tab === 'photos' &&
            (photos.length ? (
              <div className="mp-photos">
                {photos.map((p, i) => (
                  <motion.button
                    type="button"
                    key={p.id}
                    className="mp-photo"
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: i * 0.03 }}
                    onClick={() => onOpenAlbum(p.album.id)}
                  >
                    <ProfileThumb id={p.id} />
                  </motion.button>
                ))}
              </div>
            ) : (
              <p className="muted mp-empty">{albums?.length ? 'Sube tu primer recuerdo para verlo aquí.' : 'Aún no tienes álbumes.'}</p>
            ))}
        </motion.div>
      </AnimatePresence>
    </main>
  )
}
