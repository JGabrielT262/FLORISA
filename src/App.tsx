import { AnimatePresence, motion } from 'framer-motion'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { acceptInvite, getToken, listAlbums, me, peekInvite, setToken } from './api'
import { Background } from './Background'
import { AlbumsHome } from './components/AlbumsHome'
import { AlbumView } from './components/AlbumView'
import { AuthScreen } from './components/AuthScreen'
import { Profile } from './components/Profile'
import { SettingsMenu, type SettingsAction } from './components/SettingsMenu'
import { Avatar, Icon, Spinner, ToastProvider, Tilt, useToast } from './components/ui'
import { avatarPath, COLORS, ROLE_LABEL } from './lib'
import type { AlbumColor, AlbumSummary, InviteInfo, Role, SessionUser } from './types'

type Route =
  | { name: 'home'; create?: boolean }
  | { name: 'profile'; password?: boolean }
  | { name: 'album'; id: string; invite?: boolean }

function parseRoute(): Route {
  const m = window.location.pathname.match(/^\/album\/([0-9a-f-]{36})/i)
  if (m) return { name: 'album', id: m[1]! }
  return window.location.pathname.startsWith('/perfil') ? { name: 'profile' } : { name: 'home' }
}

function readInviteCode() {
  const params = new URLSearchParams(window.location.search)
  const fromQuery = params.get('invite')
  const fromPath = window.location.pathname.match(/^\/invite\/([A-Za-z0-9]+)/)?.[1]
  return (fromQuery || fromPath || '').trim().toUpperCase() || null
}

function InviteAccept({
  code,
  invite,
  user,
  onDone,
}: {
  code: string
  invite: InviteInfo | null
  user: SessionUser
  onDone: (albumId: string | null) => void
}) {
  const toast = useToast()
  const [role, setRole] = useState<Role>('partner')
  const [busy, setBusy] = useState(false)
  const c = invite ? COLORS[invite.color] ?? COLORS.rose : COLORS.rose
  return (
    <main className="page center">
      <motion.div initial={{ opacity: 0, y: 30, rotateX: 20 }} animate={{ opacity: 1, y: 0, rotateX: 0 }}>
        <Tilt className="glass glass-strong accept-card" max={6}>
          {invite ? (
            <>
              <span className="modal-icon big" style={{ background: `linear-gradient(135deg, ${c.a}, ${c.b})` }}>
                <Icon name="heart" size={28} />
              </span>
              <p className="eyebrow">Hola {user.name.split(' ')[0]}, {invite.owner_name} te invitó a</p>
              <h1 className="display">{invite.name}</h1>
              <p className="muted">
                {invite.memory_count} recuerdos · {invite.member_count} personas
              </p>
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
              <button
                type="button"
                className="btn btn-primary btn-block"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    const { albumId } = await acceptInvite(code, role)
                    toast(`¡Bienvenido a “${invite.name}”!`)
                    onDone(albumId)
                  } catch (err) {
                    toast(err instanceof Error ? err.message : 'No se pudo unir', 'error')
                    setBusy(false)
                  }
                }}
              >
                {busy ? <span className="spinner spinner-sm" /> : 'Unirme al álbum'}
              </button>
              <button type="button" className="btn btn-ghost btn-block" onClick={() => onDone(null)}>
                Ahora no
              </button>
            </>
          ) : (
            <>
              <Icon name="alert" size={32} />
              <h2>Invitación no válida</h2>
              <p className="muted">El enlace pudo haber cambiado. Pide uno nuevo a quien te invitó.</p>
              <button type="button" className="btn btn-primary btn-block" onClick={() => onDone(null)}>
                Ir a mis álbumes
              </button>
            </>
          )}
        </Tilt>
      </motion.div>
    </main>
  )
}

function Shell() {
  const [booting, setBooting] = useState(true)
  const [user, setUser] = useState<SessionUser | null>(null)
  const [route, setRoute] = useState<Route>(parseRoute)
  const [albums, setAlbums] = useState<AlbumSummary[] | null>(null)
  const [loadingAlbums, setLoadingAlbums] = useState(false)
  const [inviteCode, setInviteCode] = useState<string | null>(readInviteCode)
  const [invite, setInvite] = useState<InviteInfo | null>(null)
  const [tint, setTint] = useState<AlbumColor | null>(null)
  const [nonce, setNonce] = useState(0)

  const navigate = useCallback((r: Route) => {
    const path = r.name === 'album' ? `/album/${r.id}` : r.name === 'profile' ? '/perfil' : '/'
    window.history.pushState({}, '', path)
    setRoute(r)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  useEffect(() => {
    const onPop = () => setRoute(parseRoute())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const refreshAlbums = useCallback(async () => {
    setLoadingAlbums(true)
    try {
      setAlbums(await listAlbums())
    } finally {
      setLoadingAlbums(false)
    }
  }, [])

  useEffect(() => {
    ;(async () => {
      const code = inviteCode
      if (code) {
        if (window.location.search || window.location.pathname.startsWith('/invite')) {
          window.history.replaceState({}, '', '/')
        }
        peekInvite(code)
          .then(setInvite)
          .catch(() => setInvite(null))
      }
      if (getToken()) {
        try {
          const data = await me()
          setUser(data.user)
        } catch {
          setToken(null)
        }
      }
      setBooting(false)
    })()
    // Solo al arrancar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (user && route.name !== 'album') void refreshAlbums()
  }, [user, route.name, refreshAlbums])

  function logout() {
    setToken(null)
    setUser(null)
    setAlbums(null)
    navigate({ name: 'home' })
  }

  const onSettings = (a: SettingsAction) => {
    setNonce((n) => n + 1)
    if (a.type === 'logout') logout()
    else if (a.type === 'profile') navigate({ name: 'profile' })
    else if (a.type === 'password') navigate({ name: 'profile', password: true })
    else if (a.type === 'new-album') navigate({ name: 'home', create: true })
    else navigate({ name: 'album', id: a.albumId, invite: true })
  }

  const activeTint = route.name === 'album' ? tint : null
  const bgColors: [string, string] = activeTint ? [COLORS[activeTint].a, COLORS[activeTint].b] : ['#ffb3cf', '#bcaeff']
  const onColor = useCallback((c: AlbumColor) => setTint(c), [])

  let screen: ReactNode
  let key = 'boot'
  if (booting) {
    screen = <Spinner label="Encendiendo las estrellas…" />
  } else if (!user) {
    key = 'auth'
    screen = (
      <AuthScreen
        invite={invite}
        inviteCode={inviteCode}
        onAuthed={(u, joined) => {
          setUser(u)
          setInviteCode(null)
          if (joined) navigate({ name: 'album', id: joined })
        }}
      />
    )
  } else if (inviteCode) {
    key = 'accept'
    screen = (
      <InviteAccept
        code={inviteCode}
        invite={invite}
        user={user}
        onDone={(albumId) => {
          setInviteCode(null)
          navigate(albumId ? { name: 'album', id: albumId } : { name: 'home' })
        }}
      />
    )
  } else if (route.name === 'album') {
    key = `album-${route.id}`
    screen = (
      <AlbumView
        key={`${route.id}-${route.invite ? 'i' : ''}-${nonce}`}
        albumId={route.id}
        startInvite={route.invite}
        user={user}
        onBack={() => navigate({ name: 'home' })}
        onGone={() => navigate({ name: 'home' })}
        onColor={onColor}
      />
    )
  } else if (route.name === 'profile') {
    key = 'profile'
    screen = (
      <Profile
        key={`${route.password ? 'pw' : 'p'}-${nonce}`}
        startPassword={route.password}
        user={user}
        albums={albums}
        onUser={setUser}
        onOpenAlbum={(id) => navigate({ name: 'album', id })}
        onLogout={logout}
      />
    )
  } else {
    key = 'home'
    screen = (
      <AlbumsHome
        key={`home-${route.create ? 'c' : ''}-${nonce}`}
        startCreate={route.create}
        user={user}
        albums={albums}
        loading={loadingAlbums}
        onOpen={(id) => navigate({ name: 'album', id })}
        onCreated={(id) => navigate({ name: 'album', id })}
      />
    )
  }

  return (
    <>
      <Background mode={user ? 'app' : 'login'} colors={bgColors} />
      {user && (
        <motion.nav className="topbar glass" initial={{ y: -60, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
          <button type="button" className="brand-mark small" onClick={() => navigate({ name: 'home' })}>
            <span className="brand-orb" />
            <span className="brand-word">Florisa</span>
          </button>
          <div className="topbar-right">
            <button
              type="button"
              className={`topbar-user ${route.name === 'profile' ? 'active' : ''}`}
              onClick={() => navigate({ name: 'profile' })}
              title="Mi perfil"
            >
              <Avatar name={user.name} size={32} src={avatarPath(user)} />
              <span className="hide-sm">{user.name}</span>
            </button>
            <SettingsMenu
              user={user}
              albums={albums}
              currentAlbumId={route.name === 'album' ? route.id : null}
              onAction={onSettings}
            />
          </div>
        </motion.nav>
      )}
      <AnimatePresence mode="wait">
        <motion.div
          key={key}
          className="screen"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
        >
          {screen}
        </motion.div>
      </AnimatePresence>
    </>
  )
}

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  )
}
