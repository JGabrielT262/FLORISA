import { AnimatePresence, motion } from 'framer-motion'
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { acceptInvite, getToken, listAlbums, me, peekInvite, setToken } from './api'
import { Background } from './Background'
import { AlbumsHome } from './components/AlbumsHome'
import { AlbumView, prefetchAlbum, type AlbumViewMode } from './components/AlbumView'
import { AuthScreen } from './components/AuthScreen'
import { Profile } from './components/Profile'
import { SettingsMenu, type SettingsAction } from './components/SettingsMenu'
import { PeoplePanel, type PeopleTab } from './components/PeoplePanel'
import { Avatar, Icon, Spinner, ToastProvider, Tilt, useToast } from './components/ui'
import { TabIcon } from './components/TabIcons'
import { avatarPath, COLORS, ROLE_LABEL } from './lib'
import type { AlbumColor, AlbumSummary, InviteInfo, Role, SessionUser } from './types'
import { MOBILE_BUILD, useMobileUi } from './mobile'
import { getUnread, startNotifications, subscribeUnread } from './notify'
import { useSyncExternalStore } from 'react'

const ALBUM_VIEWS = [
  ['gallery', 'grid', 'Galería'],
  ['carousel', 'orbit', 'Carrusel 3D'],
  ['timeline', 'timeline', 'Historia'],
  ['map', 'pin', 'Mapa'],
] as const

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
                {invite.scope === 'all'
                  ? `${invite.album_count ?? 0} álbumes · ${invite.memory_count} recuerdos · también los que cree después`
                  : `${invite.memory_count} recuerdos · ${invite.member_count} personas`}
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
                {busy ? <span className="spinner spinner-sm" /> : invite.scope === 'all' ? 'Ver todo su contenido' : 'Unirme al álbum'}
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
  const [peoplePanel, setPeoplePanel] = useState<PeopleTab | null>(null)
  const [albumView, setAlbumView] = useState<AlbumViewMode>('gallery')
  const [albumQuery, setAlbumQuery] = useState('')
  const [albumChrome, setAlbumChrome] = useState<{ kind: string; show: boolean } | null>(null)
  const [activeMonth, setActiveMonth] = useState<string | null>(null)
  const onAlbumChrome = useCallback((c: { kind: string; show: boolean } | null) => setAlbumChrome(c), [])
  const onActiveMonth = useCallback((m: string | null) => {
    setActiveMonth((prev) => (prev === m ? prev : m))
  }, [])
  const changeAlbumView = useCallback((v: AlbumViewMode) => {
    setAlbumView((prev) => {
      if (prev === v) return prev
      // Evita desalineaciones visuales del selector al cambiar con scroll profundo.
      window.scrollTo({ top: 0, behavior: 'auto' })
      return v
    })
  }, [])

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

  const albumId = route.name === 'album' ? route.id : null
  useEffect(() => {
    setAlbumView('gallery')
    setAlbumQuery('')
    setActiveMonth(null)
    if (!albumId) setAlbumChrome(null)
  }, [albumId])

  // App móvil: notificaciones en tiempo real de los álbumes compartidos
  const notifToast = useToast()
  const mobileUi = useMobileUi()
  // celular: los álbumes se cargan en segundo plano para que abrirlos sea instantáneo
  useEffect(() => {
    if (!mobileUi || !albums?.length) return
    const t = window.setTimeout(() => albums.slice(0, 8).forEach((a) => prefetchAlbum(a.id)), 600)
    return () => clearTimeout(t)
  }, [mobileUi, albums])
  const unread = useSyncExternalStore(subscribeUnread, getUnread)
  const userId = user?.id
  useEffect(() => {
    if (!userId || !MOBILE_BUILD) return
    return startNotifications(
      userId,
      (id) => navigate({ name: 'album', id }),
      (text) => notifToast(text),
    )
  }, [userId, navigate, notifToast])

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
    else if (a.type === 'invite-all') setPeoplePanel('invite')
    else if (a.type === 'people') setPeoplePanel('people')
    else navigate({ name: 'album', id: a.albumId, invite: true })
  }

  const activeTint = route.name === 'album' ? tint : null
  const bgColors: [string, string] = activeTint ? [COLORS[activeTint].a, COLORS[activeTint].b] : ['#ffb3cf', '#bcaeff']
  const onColor = useCallback((c: AlbumColor) => setTint(c), [])
  const albumTabs = [
    ...ALBUM_VIEWS,
    ...(albumChrome?.kind === 'family' ? ([['tree', 'tree', 'Árbol']] as const) : []),
  ] as const
  const tabIndex = Math.max(
    0,
    albumTabs.findIndex(([v]) => v === albumView),
  )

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
        preview={albums?.find((a) => a.id === route.id) ?? null}
        startInvite={route.invite}
        user={user}
        onBack={() => navigate({ name: 'home' })}
        onGone={() => navigate({ name: 'home' })}
        onColor={onColor}
        view={albumView}
        query={albumQuery}
        onChrome={onAlbumChrome}
        onActiveMonth={onActiveMonth}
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
      {mobileUi ? (
        // En el celular: fondo de color fijo y liviano (el 3D se ve borroso y pesa en Android)
        <div className="m-bg" aria-hidden style={{ '--mb-a': bgColors[0], '--mb-b': bgColors[1] } as CSSProperties}>
          <i className="m-bg-orb a" />
          <i className="m-bg-orb b" />
          <i className="m-bg-orb c" />
          <i className="m-bg-orb d" />
        </div>
      ) : (
        <Background mode={user ? 'app' : 'login'} colors={bgColors} />
      )}
      {user && (
        <motion.nav
          className={`topbar glass ${albumChrome?.show ? 'topbar-album' : ''}`}
          initial={{ y: -60, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
        >
          <button type="button" className="brand-mark small" onClick={() => navigate({ name: 'home' })}>
            <span className="brand-orb" />
            <span className="brand-word">FLORISA</span>
            {albumChrome?.show && (
              <span
                className={`topbar-month${albumView === 'gallery' && activeMonth ? ' on' : ''}`}
                title="Mes en vista"
                aria-hidden={!(albumView === 'gallery' && activeMonth)}
              >
                <AnimatePresence initial={false}>
                  {albumView === 'gallery' && activeMonth && (
                    <motion.span
                      key={activeMonth}
                      className="topbar-month-text"
                      initial={{ opacity: 0, y: 14 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -14 }}
                      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                    >
                      {activeMonth.replace(' de ', ' ')}
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
            )}
          </button>
          {albumChrome?.show && (
            <div className="topbar-views">
              <div
                className="segmented topbar-segmented"
                style={
                  {
                    ['--tab-count' as string]: String(albumTabs.length),
                    ['--tab-index' as string]: String(tabIndex),
                  } as CSSProperties
                }
              >
                <span className="topbar-tab-indicator" aria-hidden="true" />
                {albumTabs.map(([v, , label]) => (
                  <button
                    key={v}
                    type="button"
                    className={albumView === v ? 'active' : ''}
                    onClick={() => changeAlbumView(v)}
                  >
                    <span>
                      <TabIcon name={v} /> <span className="hide-sm">{label}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="topbar-right">
            {mobileUi && (
              <button
                type="button"
                className="topbar-bell"
                onClick={() => navigate({ name: 'profile' })}
                aria-label={unread ? `${unread} novedades` : 'Actividad'}
              >
                <Icon name="bell" size={19} />
                {unread > 0 && <span className="topbar-bell-dot">{unread > 9 ? '9+' : unread}</span>}
              </button>
            )}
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
          {...(mobileUi
            ? // celular: la pantalla nueva sube y se enfoca; la anterior se aleja suavemente
              {
                initial: { opacity: 0, y: 14 },
                animate: { opacity: 1, y: 0, transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] } },
                exit: { opacity: 0, transition: { duration: 0.1 } },
              }
            : {
                initial: { opacity: 0 },
                animate: { opacity: 1 },
                exit: { opacity: 0 },
                transition: { duration: 0.35 },
              })}
        >
          {screen}
        </motion.div>
      </AnimatePresence>
      {user && (
        <PeoplePanel
          open={peoplePanel !== null}
          start={peoplePanel ?? 'invite'}
          onClose={() => setPeoplePanel(null)}
          onChanged={() => void refreshAlbums()}
        />
      )}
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
