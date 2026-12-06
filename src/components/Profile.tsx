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
  elapsed,
  useBlob,
  useMediaUrl,
} from '../lib'
import type { AlbumSummary, SessionUser, UserStats } from '../types'
import { useMobileUi } from '../mobile'
import { MobileProfile } from './MobileProfile'
import { Avatar, Icon, Spinner, useToast } from './ui'

export function StoryCard({ album, onOpen, index }: { album: AlbumSummary; onOpen: () => void; index: number }) {
  const cover = useBlob(albumCoverPath(album))
  const thumb = useMediaUrl(album.preview_ids[0], 'thumb', !cover && Boolean(album.preview_ids[0]))
  const img = cover ?? thumb
  const k = KINDS[album.kind]
  const d = album.details ?? {}
  const started = album.start_date && album.start_date <= todayIso()
  const anniv = started && album.kind !== 'family' ? nextAnniversary(album.start_date!) : null
  const total = started ? elapsed(album.start_date!).totalDays : 0
  const who =
    album.kind === 'couple'
      ? [d.partner_a, d.partner_b].filter(Boolean).join(' & ')
      : album.kind === 'family'
        ? d.surname
          ? `Familia ${d.surname}`
          : ''
        : d.group_name || ''
  return (
    <motion.button
      type="button"
      className="pstory glass"
      style={colorVars(album.color)}
      onClick={onOpen}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.25 + 0.08 * index }}
      whileHover={{ y: -4 }}
    >
      <span className="pstory-img">
        {img ? <img src={img} alt="" draggable={false} /> : <span className="pstory-img-empty" />}
        <span className="pstory-kind">
          <Icon name={k.icon} size={12} /> {k.label}
        </span>
      </span>
      <span className="pstory-body">
        <strong className="pstory-title">{album.name}</strong>
        {who && <small className="pstory-who">{who}</small>}
        {started ? (
          <span className="pstory-days">
            <b>{total.toLocaleString('es')}</b> días {k.togetherLabel}
            <small>{durationText(album.start_date)}</small>
          </span>
        ) : (
          <span className="pstory-days">
            <b>{album.memory_count}</b> {album.memory_count === 1 ? 'recuerdo' : 'recuerdos'}
          </span>
        )}
        <span className="pstory-chips">
          {anniv && (
            <span className="pstory-chip">
              <Icon name="gift" size={12} />
              {anniv.daysLeft === 0 ? '¡Hoy es su aniversario!' : `Aniversario en ${anniv.daysLeft} días`}
            </span>
          )}
          <span className="pstory-chip">
            <Icon name="image" size={12} /> {album.memory_count}
          </span>
          <span className="pstory-chip">
            <Icon name="users" size={12} /> {album.member_count}
          </span>
        </span>
      </span>
    </motion.button>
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
  const mobile = useMobileUi()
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
  const photos = (albums ?? []).flatMap((a) => a.preview_ids.map((id) => ({ id, album: a }))).slice(0, 8)
  const stories = (albums ?? []).filter((a) => a.kind !== 'other' || a.start_date)
  const statItems: [string, string, number | undefined][] = [
    ['grid', 'Álbumes', stats?.albums],
    ['sparkle', 'Recuerdos', stats?.memories],
    ['video', 'Videos', stats?.videos],
    ['users', 'Personas', stats?.people],
    ['pin', 'Lugares', stats?.places],
  ]

  const editForm = (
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
  )
  const pwForm = (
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
  )

  if (mobile) return (
    <MobileProfile
      user={user}
      albums={albums}
      stats={statItems}
      photos={photos}
      stories={stories}
      busy={busy}
      editing={editing}
      pwOpen={pwOpen}
      editForm={editForm}
      pwForm={pwForm}
      onEdit={() => setEditing(true)}
      onPassword={() => setPwOpen((v) => !v)}
      onLogout={onLogout}
      onPickAvatar={() => avatarInput.current?.click()}
      avatarInput={
        <input
          ref={avatarInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => e.target.files?.[0] && uploadAvatar(e.target.files[0])}
        />
      }
      onOpenAlbum={onOpenAlbum}
    />
  )

  return (
    <main className="page profile">
      <motion.section
        className="phero glass"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <ProfileBanner ids={photos.slice(0, 5).map((p) => p.id)} />
        <div className="phero-main">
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
          editForm
        ) : (
          <div className="profile-info">
            <h1 className="phero-name">{user.name}</h1>
            {user.bio ? <p className="lead">{user.bio}</p> : <p className="muted">Agrega una frase sobre ti ✨</p>}
            <ul className="phero-meta">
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
            <div className="phero-actions">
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
            {pwOpen && pwForm}
          </div>
        )}
        </div>
      </motion.section>

      <section className="pstats glass">
        {statItems.map(([icon, label, value], i) => (
          <motion.div
            key={label}
            className="pstat"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 + i * 0.06 }}
          >
            <span className="pstat-icon">
              <Icon name={icon} size={18} />
            </span>
            <span className="pstat-text">
              <strong>{value ?? '–'}</strong>
              <small>{label}</small>
            </span>
          </motion.div>
        ))}
      </section>

      <section className="psection">
        <h2 className="section-title">
          <Icon name="infinity" size={20} /> Mis historias
          {stories.length > 0 && <span className="title-count">{stories.length}</span>}
        </h2>
        {!albums ? (
          <Spinner />
        ) : stories.length === 0 ? (
          <p className="muted">
            Crea un álbum de pareja, familia o amigos y aquí verás el tiempo que llevan juntos.
          </p>
        ) : (
          <div className="pstories">
            {stories.map((a, i) => (
              <StoryCard key={a.id} album={a} index={i} onOpen={() => onOpenAlbum(a.id)} />
            ))}
          </div>
        )}
      </section>

      {photos.length >= 3 && (
        <section className="psection">
          <h2 className="section-title">
            <Icon name="camera" size={20} /> Tus últimas fotos
          </h2>
          <div className="pphotos">
            {photos.map((p, i) => (
              <motion.button
                type="button"
                key={p.id}
                className="pphoto glass"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.3 + i * 0.04 }}
                whileHover={{ y: -4 }}
                onClick={() => onOpenAlbum(p.album.id)}
                title={p.album.name}
              >
                <ProfileThumb id={p.id} />
              </motion.button>
            ))}
          </div>
        </section>
      )}
    </main>
  )
}

export function ProfileThumb({ id }: { id: string }) {
  const url = useMediaUrl(id, 'thumb')
  return url ? <img src={url} alt="" draggable={false} /> : <span className="pphoto-empty" />
}

export function ProfileBanner({ ids }: { ids: string[] }) {
  return (
    <div className="phero-banner" aria-hidden="true">
      {ids.map((id) => (
        <ProfileThumb key={id} id={id} />
      ))}
      <span className="phero-banner-fade" />
    </div>
  )
}
