import { motion } from 'framer-motion'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { changePassword, myStats, updateMe } from '../api'
import {
  albumCoverPath,
  avatarPath,
  colorVars,
  durationText,
  formatDate,
  isoOf,
  KINDS,
  nextAnniversary,
  processPhoto,
  todayIso,
  useBlob,
} from '../lib'
import type { AlbumSummary, SessionUser, UserStats } from '../types'
import { Avatar, Icon, Spinner, Tilt, useToast } from './ui'

function StoryCard({ album, onOpen, index }: { album: AlbumSummary; onOpen: () => void; index: number }) {
  const cover = useBlob(albumCoverPath(album))
  const k = KINDS[album.kind]
  const d = album.details ?? {}
  const started = album.start_date && album.start_date <= todayIso()
  const anniv = started && album.kind !== 'family' ? nextAnniversary(album.start_date!) : null
  const who =
    album.kind === 'couple'
      ? [d.partner_a, d.partner_b].filter(Boolean).join(' & ')
      : album.kind === 'family'
        ? d.surname
          ? `Familia ${d.surname}`
          : ''
        : d.group_name || ''
  return (
    <motion.div
      initial={{ opacity: 0, y: 30, rotateX: 20 }}
      animate={{ opacity: 1, y: 0, rotateX: 0 }}
      transition={{ delay: 0.1 * index }}
    >
      <Tilt className="story glass" max={8} onClick={onOpen} style={colorVars(album.color)}>
        <span className="story-cover" style={cover ? { backgroundImage: `url(${cover})` } : undefined}>
          <span className="kind-pill">
            <Icon name={k.icon} size={13} /> {k.label}
          </span>
        </span>
        <span className="story-body">
          <strong>{album.name}</strong>
          {who && <small className="muted">{who}</small>}
          {started ? (
            <span className="story-time">
              <Icon name="infinity" size={15} /> {durationText(album.start_date)} {k.togetherLabel}
            </span>
          ) : (
            <span className="muted small">{album.memory_count} recuerdos</span>
          )}
          {anniv && (
            <small className="muted">
              {anniv.daysLeft === 0 ? '¡Hoy es su aniversario! 🎉' : `Aniversario en ${anniv.daysLeft} días`}
            </small>
          )}
        </span>
      </Tilt>
    </motion.div>
  )
}

export function Profile({
  user,
  albums,
  onUser,
  onOpenAlbum,
  onLogout,
  startPassword,
}: {
  startPassword?: boolean
  user: SessionUser
  albums: AlbumSummary[] | null
  onUser: (u: SessionUser) => void
  onOpenAlbum: (id: string) => void
  onLogout: () => void
}) {
  const toast = useToast()
  const [stats, setStats] = useState<UserStats | null>(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pwOpen, setPwOpen] = useState(Boolean(startPassword))
  const avatarInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    myStats().then(setStats).catch(() => setStats(null))
  }, [])

  async function uploadAvatar(file: File) {
    setBusy(true)
    try {
      const { thumb, photo } = await processPhoto(file)
      const form = new FormData()
      form.set('avatar', thumb ?? photo, 'avatar.jpg')
      const { user: u } = await updateMe(form)
      onUser(u)
      toast('Foto de perfil actualizada')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo subir', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const src = new FormData(e.currentTarget)
    const form = new FormData()
    for (const k of ['name', 'bio', 'birthday']) form.set(k, String(src.get(k) ?? ''))
    setBusy(true)
    try {
      const { user: u } = await updateMe(form)
      onUser(u)
      setEditing(false)
      toast('Perfil guardado')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function savePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    if (f.get('next') !== f.get('confirm')) {
      toast('Las contraseñas nuevas no coinciden', 'error')
      return
    }
    try {
      await changePassword(String(f.get('current')), String(f.get('next')))
      toast('Contraseña cambiada')
      setPwOpen(false)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo cambiar', 'error')
    }
  }

  const bday = user.birthday ? nextAnniversary(user.birthday) : null
  const stories = (albums ?? []).filter((a) => a.kind !== 'other' || a.start_date)
  const statItems: [string, string, number | undefined][] = [
    ['image', 'Álbumes', stats?.albums],
    ['sparkle', 'Recuerdos subidos', stats?.memories],
    ['video', 'Videos', stats?.videos],
    ['users', 'Personas en tu universo', stats?.people],
    ['pin', 'Lugares', stats?.places],
  ]

  return (
    <main className="page profile">
      <motion.section
        className="profile-hero glass glass-strong"
        initial={{ opacity: 0, y: 30, rotateX: 12 }}
        animate={{ opacity: 1, y: 0, rotateX: 0 }}
      >
        <div className="profile-avatar">
          <Avatar name={user.name} size={128} src={avatarPath(user)} />
          <button
            type="button"
            className="avatar-edit"
            onClick={() => avatarInput.current?.click()}
            disabled={busy}
            aria-label="Cambiar foto de perfil"
          >
            {busy ? <span className="spinner spinner-sm" /> : <Icon name="camera" size={18} />}
          </button>
          <input
            ref={avatarInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => e.target.files?.[0] && uploadAvatar(e.target.files[0])}
          />
        </div>

        {editing ? (
          <form className="profile-form" onSubmit={saveProfile}>
            <div className="field-row">
              <label className="field">
                <span>Nombre</span>
                <input name="name" defaultValue={user.name} required maxLength={80} />
              </label>
              <label className="field">
                <span>
                  <Icon name="cake" size={14} /> Cumpleaños
                </span>
                <input name="birthday" type="date" defaultValue={user.birthday ?? ''} max={todayIso()} />
              </label>
            </div>
            <label className="field">
              <span>Sobre ti</span>
              <textarea
                name="bio"
                rows={2}
                maxLength={300}
                defaultValue={user.bio}
                placeholder="Algo que quieras que vean quienes comparten álbumes contigo"
              />
            </label>
            <div className="row-end">
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Guardar
              </button>
            </div>
          </form>
        ) : (
          <div className="profile-info">
            <h1 className="display">{user.name}</h1>
            {user.bio ? <p className="lead">{user.bio}</p> : <p className="muted">Agrega una frase sobre ti ✨</p>}
            <ul className="profile-meta">
              <li>
                <Icon name="mail" size={15} /> {user.email}
              </li>
              {user.birthday && (
                <li>
                  <Icon name="cake" size={15} /> {formatDate(user.birthday, { year: undefined })}
                  {bday && (bday.daysLeft === 0 ? ' · ¡Feliz cumpleaños! 🎂' : ` · faltan ${bday.daysLeft} días`)}
                </li>
              )}
              {user.created_at && (
                <li>
                  <Icon name="star" size={15} /> En Florisa desde {formatDate(isoOf(new Date(user.created_at)), { day: undefined })}
                </li>
              )}
            </ul>
            <div className="profile-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing(true)}>
                <Icon name="edit" size={16} /> Editar perfil
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPwOpen((v) => !v)}>
                <Icon name="lock" size={16} /> Contraseña
              </button>
              <button type="button" className="btn btn-text btn-sm" onClick={onLogout}>
                <Icon name="logout" size={16} /> Cerrar sesión
              </button>
            </div>
            {pwOpen && (
              <motion.form
                className="pw-form glass"
                onSubmit={savePassword}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
              >
                <input name="current" type="password" placeholder="Contraseña actual" required autoComplete="current-password" />
                <input name="next" type="password" placeholder="Nueva (mín. 6)" minLength={6} required autoComplete="new-password" />
                <input name="confirm" type="password" placeholder="Repite la nueva" minLength={6} required autoComplete="new-password" />
                <button type="submit" className="btn btn-primary btn-sm">
                  Cambiar
                </button>
              </motion.form>
            )}
          </div>
        )}
      </motion.section>

      <section className="stats">
        {statItems.map(([icon, label, value], i) => (
          <motion.div
            key={label}
            className="stat glass"
            initial={{ opacity: 0, y: 20, rotateY: -25 }}
            animate={{ opacity: 1, y: 0, rotateY: 0 }}
            transition={{ delay: 0.2 + i * 0.07 }}
          >
            <span className="stat-icon">
              <Icon name={icon} size={20} />
            </span>
            <strong>{value ?? '–'}</strong>
            <small>{label}</small>
          </motion.div>
        ))}
      </section>

      <section>
        <h2 className="section-title">
          <Icon name="infinity" size={20} /> Mis historias
        </h2>
        {!albums ? (
          <Spinner />
        ) : stories.length === 0 ? (
          <p className="muted">
            Crea un álbum de pareja, familia o amigos y aquí verás el tiempo que llevan juntos.
          </p>
        ) : (
          <div className="stories">
            {stories.map((a, i) => (
              <StoryCard key={a.id} album={a} index={i} onOpen={() => onOpenAlbum(a.id)} />
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
