import { AnimatePresence, motion, useAnimationControls } from 'framer-motion'
import { useState, type FormEvent } from 'react'
import { login, register, setToken } from '../api'
import { COLORS, ROLE_LABEL } from '../lib'
import type { InviteInfo, Role, SessionUser } from '../types'
import { Icon, Tilt } from './ui'

type Tab = 'login' | 'register'

function strength(pw: string) {
  let s = 0
  if (pw.length >= 6) s++
  if (pw.length >= 10) s++
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++
  if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) s++
  return s
}

const STRENGTH_LABEL = ['Muy corta', 'Débil', 'Aceptable', 'Buena', 'Excelente']

export function AuthScreen({
  invite,
  inviteCode,
  onAuthed,
}: {
  invite: InviteInfo | null
  inviteCode: string | null
  onAuthed: (user: SessionUser, joinedAlbumId: string | null) => void
}) {
  const [tab, setTab] = useState<Tab>(inviteCode ? 'register' : 'login')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showPw, setShowPw] = useState(false)
  const [pw, setPw] = useState('')
  const [role, setRole] = useState<Role>('partner')
  const shake = useAnimationControls()

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(null)
    try {
      const common = {
        email: String(form.get('email')),
        password: String(form.get('password')),
        ...(inviteCode ? { inviteCode, role } : {}),
      }
      const data =
        tab === 'login' ? await login(common) : await register({ ...common, name: String(form.get('name')) })
      setToken(data.token)
      onAuthed(data.user, data.joinedAlbumId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo continuar')
      shake.start({ x: [0, -12, 10, -6, 4, 0], transition: { duration: 0.45 } })
    } finally {
      setBusy(false)
    }
  }

  const s = strength(pw)
  const inviteColor = invite ? COLORS[invite.color] ?? COLORS.rose : null

  return (
    <main className="auth">
      <motion.section
        className="auth-hero"
        initial={{ opacity: 0, x: -30 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }}
      >
        <div className="brand-mark">
          <span className="brand-orb" />
          <span className="brand-word">FLORISA</span>
        </div>
        <h1 className="auth-title">
          Un universo
          <br />
          <em>de recuerdos</em> compartidos
        </h1>
        <p className="auth-lead">
          Crea álbumes, guarda fotos y videos con su fecha, lugar y canción, e invita solo a quien tú quieras a cada
          uno.
        </p>
        <ul className="auth-features">
          {[
            ['image', 'Fotos y videos cortos'],
            ['music', 'Una canción por recuerdo'],
            ['link', 'Invitaciones privadas por álbum'],
          ].map(([icon, text], i) => (
            <motion.li
              key={text}
              className="glass chip"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 + i * 0.12 }}
            >
              <Icon name={icon} size={16} /> {text}
            </motion.li>
          ))}
        </ul>
      </motion.section>

      <motion.div
        className="auth-card-wrap"
        initial={{ opacity: 0, y: 40, rotateX: 25 }}
        animate={{ opacity: 1, y: 0, rotateX: 0 }}
        transition={{ type: 'spring', stiffness: 120, damping: 18, delay: 0.15 }}
      >
        <Tilt className="auth-card glass glass-strong" max={5}>
          <motion.div animate={shake}>
            {invite && inviteColor && (
              <div
                className="invite-banner"
                style={{ background: `linear-gradient(135deg, ${inviteColor.a}33, ${inviteColor.b}33)` }}
              >
                <span className="invite-banner-icon" style={{ background: inviteColor.a }}>
                  <Icon name="heart" size={18} />
                </span>
                <div>
                  <small>{invite.owner_name} te invitó a</small>
                  <strong>“{invite.name}”</strong>
                  <small>
                    {invite.scope === 'all' ? (
                      <>
                        {invite.album_count ?? 0} álbumes · {invite.memory_count} recuerdos
                      </>
                    ) : (
                      <>
                        {invite.memory_count} recuerdos · {invite.member_count}{' '}
                        {invite.member_count === 1 ? 'persona' : 'personas'}
                      </>
                    )}
                  </small>
                </div>
              </div>
            )}
            {inviteCode && !invite && (
              <p className="form-error">Esta invitación no es válida o ya fue cambiada. Pide un enlace nuevo.</p>
            )}

            <div className="tabs" role="tablist">
              {(['login', 'register'] as Tab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  className={tab === t ? 'active' : ''}
                  onClick={() => {
                    setTab(t)
                    setError(null)
                  }}
                >
                  {tab === t && <motion.span layoutId="tab-pill" className="tab-pill" />}
                  <span>{t === 'login' ? 'Entrar' : 'Crear cuenta'}</span>
                </button>
              ))}
            </div>

            <form className="auth-form" onSubmit={onSubmit}>
              <AnimatePresence initial={false}>
                {tab === 'register' && (
                  <motion.div
                    key="name"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                  >
                    <label className="float-field">
                      <Icon name="heart" size={18} />
                      <input name="name" required maxLength={80} placeholder=" " autoComplete="name" />
                      <span>Tu nombre</span>
                    </label>
                  </motion.div>
                )}
              </AnimatePresence>

              <label className="float-field">
                <Icon name="sparkle" size={18} />
                <input name="email" type="email" required placeholder=" " autoComplete="email" />
                <span>Correo electrónico</span>
              </label>

              <label className="float-field">
                <Icon name="star" size={18} />
                <input
                  name="password"
                  type={showPw ? 'text' : 'password'}
                  required
                  minLength={6}
                  placeholder=" "
                  value={pw}
                  onChange={(e) => setPw(e.target.value)}
                  autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                />
                <span>Contraseña</span>
                <button
                  type="button"
                  className="pw-toggle"
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  <Icon name={showPw ? 'eyeOff' : 'eye'} size={18} />
                </button>
              </label>

              {tab === 'register' && pw && (
                <div className="pw-meter" data-level={s}>
                  <div>
                    {[0, 1, 2, 3].map((i) => (
                      <span key={i} className={i < s ? 'on' : ''} />
                    ))}
                  </div>
                  <small>{STRENGTH_LABEL[s]}</small>
                </div>
              )}

              {inviteCode && invite && (
                <div className="role-pick">
                  <small>¿Qué eres para {invite.owner_name}?</small>
                  <div>
                    {(['partner', 'family', 'friend'] as Role[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        className={`chip ${role === r ? 'active' : ''}`}
                        onClick={() => setRole(r)}
                      >
                        {ROLE_LABEL[r]}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <AnimatePresence>
                {error && (
                  <motion.p
                    className="form-error"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                  >
                    <Icon name="alert" size={16} /> {error}
                  </motion.p>
                )}
              </AnimatePresence>

              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? (
                  <span className="spinner spinner-sm" />
                ) : inviteCode && invite ? (
                  tab === 'login' ? (
                    'Entrar y unirme al álbum'
                  ) : (
                    'Crear cuenta y unirme'
                  )
                ) : tab === 'login' ? (
                  'Entrar a mi universo'
                ) : (
                  'Crear mi universo'
                )}
              </button>
            </form>

            <p className="auth-switch">
              {tab === 'login' ? '¿Primera vez aquí?' : '¿Ya tienes cuenta?'}{' '}
              <button type="button" onClick={() => setTab(tab === 'login' ? 'register' : 'login')}>
                {tab === 'login' ? 'Crea tu cuenta' : 'Entra'}
              </button>
            </p>
          </motion.div>
        </Tilt>
      </motion.div>
    </main>
  )
}
