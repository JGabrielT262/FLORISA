import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useMobileUi } from '../mobile'
import { colorVars, KINDS } from '../lib'
import type { AlbumSummary, SessionUser } from '../types'
import { Icon, Modal } from './ui'

export type SettingsAction =
  | { type: 'profile' }
  | { type: 'password' }
  | { type: 'invite'; albumId: string }
  | { type: 'new-album' }
  | { type: 'invite-all' }
  | { type: 'people' }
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
  const sheet = useRef<HTMLDivElement>(null)
  const mobileUi = useMobileUi()
  const mine = (albums ?? []).filter((a) => a.role === 'owner')
  const current = currentAlbumId ? (albums ?? []).find((a) => a.id === currentAlbumId) : null

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      const t = e.target as Node
      if (!wrap.current?.contains(t) && !sheet.current?.contains(t)) setOpen(false)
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
    setOpen(false)
    if (mine.length === 0) return onAction({ type: 'new-album' })
    // se elige: todo el contenido o un álbum
    setPicking(true)
  }

  const items: ReactNode = (
    <>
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
      <button type="button" role="menuitem" onClick={() => run({ type: 'people' })}>
        <span className="settings-ico">
          <Icon name="users" size={17} />
        </span>
        <span>
          Personas y permisos
          <small>Quién ve tu contenido y qué puede hacer</small>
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
    </>
  )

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

      {!mobileUi && (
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
            {items}
          </motion.div>
        )}
      </AnimatePresence>
      )}
      {mobileUi &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                key="m-settings"
                className="m-settings-scrim"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
              >
                <motion.div
                  ref={sheet}
                  className="m-settings settings-menu"
                  role="menu"
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', stiffness: 360, damping: 34 }}
                  drag="y"
                  dragConstraints={{ top: 0, bottom: 0 }}
                  dragElastic={{ top: 0, bottom: 0.6 }}
                  onDragEnd={(_, info) => info.offset.y > 90 && setOpen(false)}
                >
                  <span className="m-settings-grab" aria-hidden />
                  {items}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}

      <Modal open={picking} onClose={() => setPicking(false)} label="Elegir álbum para invitar">
        <div className="stack">
          <div className="modal-head">
            <span className="modal-icon">
              <Icon name="link" />
            </span>
            <div>
              <h2>¿Qué quieres compartir?</h2>
              <p className="muted">Todo tu contenido, o solo un álbum.</p>
            </div>
          </div>
          <div className="pick-list">
            <button
              type="button"
              className="pick-item pick-all glass"
              onClick={() => {
                setPicking(false)
                onAction({ type: 'invite-all' })
              }}
            >
              <span className="settings-ico">
                <Icon name="infinity" size={17} />
              </span>
              <span>
                Todo mi contenido
                <small>
                  {mine.length} {mine.length === 1 ? 'álbum' : 'álbumes'} · también los que crees después
                </small>
              </span>
              <Icon name="next" size={16} />
            </button>
            <small className="pick-sep">O solo un álbum</small>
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
