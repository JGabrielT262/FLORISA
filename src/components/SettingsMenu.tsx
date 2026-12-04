import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { colorVars, KINDS } from '../lib'
import type { AlbumSummary, SessionUser } from '../types'
import { Icon, Modal } from './ui'

export type SettingsAction =
  | { type: 'profile' }
  | { type: 'password' }
  | { type: 'invite'; albumId: string }
  | { type: 'new-album' }
  | { type: 'logout' }

/** Botón “Ajustes” de la barra superior: perfil, contraseña, invitar y salir. */
export function SettingsMenu({
  user,
  albums,
  currentAlbumId,
  onAction,
}: {
  user: SessionUser
  albums: AlbumSummary[] | null
  currentAlbumId: string | null
  onAction: (a: SettingsAction) => void
}) {
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const mine = (albums ?? []).filter((a) => a.role === 'owner')
  const current = currentAlbumId ? (albums ?? []).find((a) => a.id === currentAlbumId) : null

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  function run(a: SettingsAction) {
    setOpen(false)
    onAction(a)
  }

  function invite() {
    // Dentro de un álbum: invita a ese mismo. Si solo hay uno: directo. Si no: elegir.
    if (currentAlbumId) return run({ type: 'invite', albumId: currentAlbumId })
    if (mine.length === 1) return run({ type: 'invite', albumId: mine[0]!.id })
    setOpen(false)
    if (mine.length === 0) return onAction({ type: 'new-album' })
    setPicking(true)
  }

  return (
    <div className="settings" ref={wrap}>
      <button
        type="button"
        className={`settings-btn ${open ? 'active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Icon name="gear" size={18} />
        <span className="hide-sm">Ajustes</span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="settings-menu glass glass-strong"
            role="menu"
            initial={{ opacity: 0, y: -8, scale: 0.96, rotateX: -12 }}
            animate={{ opacity: 1, y: 0, scale: 1, rotateX: 0 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 380, damping: 28 }}
          >
            <div className="settings-head">
              <strong>{user.name}</strong>
              <small className="muted">{user.email}</small>
            </div>
            <button type="button" role="menuitem" onClick={() => run({ type: 'profile' })}>
              <span className="settings-ico">
                <Icon name="user" size={17} />
              </span>
              <span>
                Mi perfil
                <small>Foto, nombre, cumpleaños y tus historias</small>
              </span>
            </button>
            <button type="button" role="menuitem" onClick={invite}>
              <span className="settings-ico">
                <Icon name="link" size={17} />
              </span>
              <span>
                Invitar personas
                <small>
                  {current ? `Al álbum “${current.name}”` : 'Comparte el enlace de un álbum'}
                </small>
              </span>
            </button>
            <button type="button" role="menuitem" onClick={() => run({ type: 'password' })}>
              <span className="settings-ico">
                <Icon name="lock" size={17} />
              </span>
              <span>
                Cambiar contraseña
                <small>Protege tu cuenta</small>
              </span>
            </button>
            <button type="button" role="menuitem" onClick={() => run({ type: 'new-album' })}>
              <span className="settings-ico">
                <Icon name="plus" size={17} />
              </span>
              <span>
                Nuevo álbum
                <small>Pareja, familia o amigos</small>
              </span>
            </button>
            <hr />
            <button type="button" role="menuitem" className="danger" onClick={() => run({ type: 'logout' })}>
              <span className="settings-ico">
                <Icon name="logout" size={17} />
              </span>
              <span>Cerrar sesión</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <Modal open={picking} onClose={() => setPicking(false)} label="Elegir álbum para invitar">
        <div className="stack">
          <div className="modal-head">
            <span className="modal-icon">
              <Icon name="link" />
            </span>
            <div>
              <h2>¿A qué álbum invitas?</h2>
              <p className="muted">Quien reciba el enlace solo verá ese álbum.</p>
            </div>
          </div>
          <div className="pick-list">
            {mine.map((a) => {
              const k = KINDS[a.kind] ?? KINDS.other
              return (
                <button
                  key={a.id}
                  type="button"
                  className="pick-item glass"
                  style={colorVars(a.color)}
                  onClick={() => {
                    setPicking(false)
                    onAction({ type: 'invite', albumId: a.id })
                  }}
                >
                  <span className="settings-ico">
                    <Icon name={k.icon} size={17} />
                  </span>
                  <span>
                    {a.name}
                    <small>
                      {k.label} · {a.member_count} {a.member_count === 1 ? 'persona' : 'personas'}
                    </small>
                  </span>
                  <Icon name="next" size={16} />
                </button>
              )
            })}
          </div>
        </div>
      </Modal>
    </div>
  )
}
