import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useId, useState, type ReactNode } from 'react'
import {
  albumCoverPath,
  elapsed,
  formatDate,
  isoOf,
  KINDS,
  nextAnniversary,
  nextMilestone,
  todayIso,
  useBlob,
} from '../lib'
import type { AlbumDetail } from '../types'
import { Icon } from './ui'

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

/** ¿El álbum tiene historia que contar (nombres, fecha, datos)? */
export function hasStory(album: AlbumDetail) {
  const d = album.details ?? {}
  return Boolean(
    album.start_date ||
      d.partner_a ||
      d.partner_b ||
      d.group_name ||
      d.surname ||
      d.how_met ||
      d.motto ||
      d.first_place ||
      d.our_song ||
      d.nickname ||
      d.origin,
  )
}

function Unit({ value, label, i }: { value: number; label: string; i: number }) {
  return (
    <motion.div
      className="unit"
      initial={{ opacity: 0, y: 20, rotateX: -50 }}
      animate={{ opacity: 1, y: 0, rotateX: 0 }}
      transition={{ delay: 0.25 + i * 0.06, type: 'spring', stiffness: 160, damping: 16 }}
    >
      <span className="unit-num">
        <motion.strong key={value} initial={{ y: -8, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
          {String(value).padStart(2, '0')}
        </motion.strong>
      </span>
      <small>{label}</small>
    </motion.div>
  )
}

export function Ring({ fraction, size, stroke, children }: { fraction: number; size: number; stroke: number; children: ReactNode }) {
  const r = 50 - stroke / 2 - 2
  const c = 2 * Math.PI * r
  const gid = `rg${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--c-a)' }} />
            <stop offset="0.55" style={{ stopColor: 'var(--c-b)' }} />
            <stop offset="1" style={{ stopColor: 'var(--c-ink)' }} />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r={r} className="ring-bg" style={{ strokeWidth: stroke }} />
        <motion.circle
          cx="50"
          cy="50"
          r={r}
          className="ring-fg"
          style={{ strokeWidth: stroke, stroke: `url(#${gid})` }}
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - Math.max(0.02, fraction)) }}
          transition={{ duration: 1.6, ease: 'easeOut', delay: 0.3 }}
        />
      </svg>
      <div className="ring-label">{children}</div>
    </div>
  )
}

/** “JESUS TOVAR” → “Jesus Tovar” (solo si viene todo en mayúsculas) */
export function niceName(name?: string) {
  const n = (name ?? '').trim()
  if (!n || n !== n.toUpperCase()) return n
  return n.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, sp: string, c: string) => sp + c.toUpperCase())
}

export function HeartEmblem({ a, b }: { a?: string; b?: string }) {
  const gid = `he${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  return (
    <div className="emblem" aria-hidden="true">
      <span className="emblem-glow" />
      <span className="emblem-float f1">♥</span>
      <span className="emblem-float f2">♥</span>
      <span className="emblem-float f3">♥</span>
      <motion.svg
        className="emblem-heart"
        viewBox="0 0 120 108"
        animate={{ scale: [1, 1.07, 1, 1.04, 1] }}
        transition={{ duration: 1.8, repeat: Infinity, repeatDelay: 0.8, ease: 'easeInOut' }}
      >
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffb8d4" />
            <stop offset="0.55" stopColor="#ff7fb0" />
            <stop offset="1" stopColor="#d9468f" />
          </linearGradient>
        </defs>
        <path
          fill={`url(#${gid})`}
          stroke="rgba(255,255,255,.9)"
          strokeWidth="3"
          d="M60 102S8 72 6 38C5 18 19 6 35 6c11 0 19 6 25 15C66 12 74 6 85 6c16 0 30 12 29 32-2 34-54 64-54 64z"
        />
        <path fill="rgba(255,255,255,.45)" d="M24 22c-6 4-9 11-8 18 0 3 4 3 5 0 1-6 4-10 8-13 3-2 0-7-5-5z" />
      </motion.svg>
      <span className="emblem-text">
        {initials(a)}
        <em>&amp;</em>
        {initials(b)}
      </span>
    </div>
  )
}

function initials(name?: string) {
  return (name ?? '').trim().charAt(0).toUpperCase() || '·'
}

/** Portada principal del álbum: nombre, quiénes son, tiempo juntos en vivo y datos de su historia. */
export function Together({
  album,
  top,
  actions,
  stats,
}: {
  album: AlbumDetail
  top: ReactNode
  actions: ReactNode
  stats: ReactNode
}) {
  const now = useNow()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('florisa-hero-collapsed') === '1')
  function toggle() {
    setCollapsed((v) => {
      localStorage.setItem('florisa-hero-collapsed', v ? '0' : '1')
      return !v
    })
  }
  const cover = useBlob(albumCoverPath(album))
  const d = album.details ?? {}
  const kind = album.kind
  const k = KINDS[kind] ?? KINDS.other
  const start = album.start_date
  const started = Boolean(start && start <= todayIso())

  const e = started ? elapsed(start!, now) : null
  const anniv = started ? nextAnniversary(start!, now) : null
  const milestone = started ? nextMilestone(start!, now) : null
  const soon = anniv && anniv.daysLeft <= 30

  const facts: { icon: string; label: string; value: string }[] = []
  if (d.nickname) facts.push({ icon: 'sparkle', label: 'De cariño', value: d.nickname })
  if (d.first_place)
    facts.push({ icon: 'pin', label: kind === 'couple' ? 'Primera cita' : 'Se conocieron en', value: d.first_place })
  if (d.our_song) facts.push({ icon: 'music', label: 'Nuestra canción', value: d.our_song })
  if (d.origin) facts.push({ icon: 'pin', label: 'De dónde somos', value: d.origin })
  const quote = d.how_met || d.motto

  const who =
    kind === 'family' && d.surname ? (
      <p className="story-who">
        <Icon name="tree" size={18} /> Familia {d.surname}
      </p>
    ) : kind === 'friends' && d.group_name ? (
      <p className="story-who">
        <Icon name="users" size={18} /> {d.group_name}
      </p>
    ) : null

  const sinceLabel = kind === 'couple' ? 'Juntos desde el' : kind === 'friends' ? 'Amigos desde el' : 'Desde el'
  const annivLabel = kind === 'couple' ? 'aniversario' : kind === 'friends' ? 'año de amistad' : 'año juntos'

  return (
    <motion.header
      className={`story-hero glass ${soon ? 'soon' : ''} ${collapsed ? 'collapsed' : ''}`}
      initial={{ opacity: 0, y: 30, rotateX: 10 }}
      animate={{ opacity: 1, y: 0, rotateX: 0 }}
      transition={{ type: 'spring', stiffness: 100, damping: 18 }}
    >
      {cover && <span className="story-cover" style={{ backgroundImage: `url(${cover})` }} aria-hidden="true" />}
      <span className="story-glow" aria-hidden="true" />

      <div className="story-top">
        <div className="story-top-left">
          {top}
          <span className="kind-pill">
            <Icon name={k.icon} size={13} /> {k.label}
          </span>
          {collapsed && (
            <motion.span className="story-mini" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
              <b>{album.name}</b>
              {e && (
                <small>
                  <Icon name="infinity" size={13} /> {e.totalDays.toLocaleString('es-MX')} días
                </small>
              )}
            </motion.span>
          )}
        </div>
        <div className="story-top-right">
          {actions}
          <button
            type="button"
            className={`collapse-btn ${collapsed ? 'is-collapsed' : ''}`}
            onClick={toggle}
            aria-expanded={!collapsed}
            title={collapsed ? 'Mostrar panel' : 'Minimizar panel'}
          >
            <Icon name="chevron" size={18} />
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
      {!collapsed && (
      <motion.div
        key="board"
        className="story-board-wrap"
        initial={{ height: 0, opacity: 0 }}
        animate={{ height: 'auto', opacity: 1 }}
        exit={{ height: 0, opacity: 0 }}
        transition={{ duration: 0.35, ease: [0.4, 0, 0.2, 1] }}
      >
      <div className={`story-board ${e ? '' : 'single'}`}>
        <section className="sb-card sb-id">
          {kind === 'couple' && (d.partner_a || d.partner_b) ? (
            <div className="couple-head">
              <HeartEmblem a={d.partner_a} b={d.partner_b} />
              <div className="couple-text">
                <h1 className="album-name">{album.name}</h1>
                <p className="couple-names">
                  <span>{niceName(d.partner_a) || '—'}</span>
                  <em>&amp;</em>
                  <span>{niceName(d.partner_b) || '—'}</span>
                </p>
              </div>
            </div>
          ) : (
            <>
              <h1 className="album-name">{album.name}</h1>
              {who}
            </>
          )}
          {album.description && <p className="story-desc">{album.description}</p>}
          <ul className="sb-list">
            {start && (
              <li>
                <span className="fact-icon">
                  <Icon name="calendar" size={14} />
                </span>
                <span>
                  <small>{started ? sinceLabel.replace(/ el$/, '') : 'Empieza'}</small>
                  {formatDate(start)}
                </span>
              </li>
            )}
            {facts.map((f, i) => (
              <motion.li
                key={f.label}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.3 + i * 0.06 }}
              >
                <span className="fact-icon">
                  <Icon name={f.icon} size={14} />
                </span>
                <span>
                  <small>{f.label}</small>
                  {f.value}
                </span>
              </motion.li>
            ))}
          </ul>
          {quote && (
            <blockquote className="story-quote">
              <Icon name="quote" size={16} />
              {quote}
            </blockquote>
          )}
          {stats}
        </section>

        {e && (
          <motion.section
            className="sb-card sb-clock"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
          >
            <header className="sb-head">
              <span className="fact-icon">
                <Icon name="clock" size={14} />
              </span>
              <b>Tiempo {k.togetherLabel}</b>
              <span className="sb-live">
                <i /> en vivo
              </span>
            </header>
            <div className="units">
              <Unit i={0} value={e.years} label={e.years === 1 ? 'año' : 'años'} />
              <Unit i={1} value={e.months} label={e.months === 1 ? 'mes' : 'meses'} />
              <Unit i={2} value={e.days} label={e.days === 1 ? 'día' : 'días'} />
              <Unit i={3} value={e.hours} label="horas" />
              <Unit i={4} value={e.minutes} label="minutos" />
              <Unit i={5} value={e.seconds} label="segundos" />
            </div>
            <p className="sb-total">
              <Icon name="infinity" size={16} /> {e.totalDays.toLocaleString('es-MX')}{' '}
              {e.totalDays === 1 ? 'día' : 'días'} {k.togetherLabel}
            </p>
          </motion.section>
        )}

        {e && anniv && (
          <motion.section
            className="sb-card sb-anniv"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25 }}
          >
            <header className="sb-head">
              <span className="fact-icon">
                <Icon name="gift" size={14} />
              </span>
              <b>{kind === 'couple' ? 'Aniversario' : 'Próximo año'}</b>
            </header>
            <div className="sb-ring">
              <span className="orb-halo" aria-hidden="true" />
              <Ring fraction={1 - anniv.daysLeft / 365} size={150} stroke={7}>
                {anniv.daysLeft === 0 ? (
                  <strong className="orb-days">🎉</strong>
                ) : (
                  <>
                    <strong className="orb-days">{anniv.daysLeft}</strong>
                    <small className="orb-unit">{anniv.daysLeft === 1 ? 'día' : 'días'}</small>
                  </>
                )}
              </Ring>
            </div>
            <div className={`orb-next ${soon ? 'soon' : ''}`}>
              {anniv.daysLeft === 0 ? (
                <b>¡Hoy cumplen {anniv.number}!</b>
              ) : (
                <>
                  <b>{soon ? '¡Ya casi!' : `Faltan ${anniv.daysLeft} días`}</b>
                  <small>
                    {anniv.number}.º {annivLabel} · {formatDate(isoOf(anniv.date), { year: undefined })}
                  </small>
                </>
              )}
            </div>
            {milestone && (
              <p className="sb-milestone">
                <Icon name="flag" size={13} /> Meta: {milestone.days.toLocaleString('es-MX')} días en{' '}
                {milestone.inDays}
              </p>
            )}
          </motion.section>
        )}
      </div>
      </motion.div>
      )}
      </AnimatePresence>
    </motion.header>
  )
}
