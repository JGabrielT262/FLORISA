import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { getShareAll, listPeople, regenerateShareAll, removePerson, setPersonPerms, setShareAllPerms } from '../api'
import { avatarPath, colorVars, formatDate, inviteLink, KINDS, ROLE_LABEL } from '../lib'
import type { Perms, Person } from '../types'
import { PermsEditor, permsSummary } from './PermsEditor'
import { Avatar, Icon, Modal, Spinner, useToast } from './ui'

export type PeopleTab = 'invite' | 'people'

/**
 * Personas y permisos (desde el inicio o un álbum):
 * - "Invitar a todo": un enlace para ver todo tu contenido, también los álbumes que crees después.
 * - "Personas": quién ve tus álbumes y qué puede hacer en cada uno (o en todo a la vez).
 */
export function PeoplePanel({
  open,
  start = 'invite',
  onClose,
  onChanged,
}: {
  open: boolean
  start?: PeopleTab
  onClose: () => void
  onChanged: () => void
}) {
  const toast = useToast()
  const [tab, setTab] = useState<PeopleTab>(start)
  const [share, setShare] = useState<{ code: string; perms: Perms } | null>(null)
  const [people, setPeople] = useState<Person[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{ userId: string; albumId?: string } | null>(null)

  useEffect(() => {
    if (!open) return
    setTab(start)
    setOpenId(null)
    setConfirm(null)
    getShareAll().then(setShare).catch(() => toast('No se pudo cargar el enlace', 'error'))
    reloadPeople()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, start])

  function reloadPeople() {
    listPeople()
      .then(setPeople)
      .catch(() => setPeople([]))
  }

  const link = share ? inviteLink(share.code) : ''
  const message = `Te invito a ver todos nuestros recuerdos en Florisa 💫 ${link}`

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      const t = document.createElement('textarea')
      t.value = link
      document.body.appendChild(t)
      t.select()
      document.execCommand('copy')
      t.remove()
    }
    setCopied(true)
    toast('Enlace copiado')
    setTimeout(() => setCopied(false), 2000)
  }

  async function shareLink() {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Florisa', text: message, url: link })
      } catch {
        /* cancelado */
      }
    } else void copy()
  }

  async function regenerate() {
    if (!window.confirm('El enlace anterior dejará de funcionar. Quienes ya entraron siguen viendo tu contenido. ¿Continuar?')) return
    setShare(await regenerateShareAll())
    toast('Nuevo enlace generado')
  }

  async function saveInvitePerms(p: Perms) {
    const before = share
    setShare((s) => (s ? { ...s, perms: p } : s))
    try {
      await setShareAllPerms(p)
      toast('Permisos del enlace guardados')
    } catch (err) {
      setShare(before)
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    }
  }

  async function savePerms(person: Person, p: Perms, albumId?: string) {
    const key = `${person.id}:${albumId ?? 'all'}`
    setBusy(key)
    // se ve el cambio al instante
    setPeople((list) =>
      (list ?? []).map((x) =>
        x.id !== person.id
          ? x
          : albumId
            ? { ...x, albums: x.albums.map((a) => (a.album_id === albumId ? { ...a, perms: p } : a)) }
            : { ...x, all_perms: x.has_all ? p : x.all_perms, albums: x.albums.map((a) => ({ ...a, perms: p })) },
      ),
    )
    try {
      await setPersonPerms(person.id, p, albumId)
      toast(`Permisos de ${person.name.split(' ')[0]} guardados`)
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudieron guardar', 'error')
      reloadPeople()
    } finally {
      setBusy(null)
    }
  }

  async function remove(person: Person, albumId?: string) {
    setBusy(`${person.id}:${albumId ?? 'all'}`)
    try {
      await removePerson(person.id, albumId)
      toast(albumId ? `${person.name.split(' ')[0]} ya no está en ese álbum` : `${person.name.split(' ')[0]} ya no ve tu contenido`)
      setConfirm(null)
      reloadPeople()
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo quitar', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal open={open} onClose={onClose} label="Personas y permisos">
      <div className="stack ppanel">
        <div className="modal-head">
          <span className="modal-icon">
            <Icon name="users" />
          </span>
          <div>
            <h2>Personas y permisos</h2>
            <p className="muted">Comparte todo tu contenido y decide qué puede hacer cada quien.</p>
          </div>
        </div>

        <div className="people-tabs" role="tablist">
          {(
            [
              ['invite', 'link', 'Invitar a todo'],
              ['people', 'users', `Personas${people?.length ? ` (${people.length})` : ''}`],
            ] as const
          ).map(([id, icon, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`people-tab ${tab === id ? 'on' : ''}`}
              onClick={() => setTab(id)}
            >
              {tab === id && <motion.span layoutId="people-tab-pill" className="people-tab-pill" />}
              <span className="people-tab-label">
                <Icon name={icon} size={15} /> {label}
              </span>
            </button>
          ))}
        </div>

        {tab === 'invite' ? (
          <div className="stack people-invite">
            <div className="people-all-card">
              <span className="people-all-icon">
                <Icon name="infinity" size={22} />
              </span>
              <span>
                <b>Todo tu contenido</b>
                <small>Quien abra este enlace verá todos tus álbumes, también los que crees después.</small>
              </span>
            </div>
            {share ? (
              <>
                <div className="invite-link glass">
                  <Icon name="link" size={18} />
                  <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Enlace para ver todo" />
                  <button type="button" className="btn btn-primary btn-sm" onClick={copy}>
                    {copied ? <Icon name="check" size={16} /> : 'Copiar'}
                  </button>
                </div>
                <div className="invite-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={shareLink}>
                    <Icon name="share" size={16} /> Compartir
                  </button>
                  <a
                    className="btn btn-ghost btn-sm"
                    href={`https://wa.me/?text=${encodeURIComponent(message)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Icon name="whatsapp" size={16} /> WhatsApp
                  </a>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={regenerate}>
                    <Icon name="refresh" size={16} /> Nuevo enlace
                  </button>
                </div>
                <details className="perm-box glass">
                  <summary>
                    <Icon name="lock" size={16} />
                    <span>
                      <b>Qué podrán hacer quienes entren con este enlace</b>
                      <small className="muted">{permsSummary(share.perms)}</small>
                    </span>
                    <Icon name="chevron" size={16} />
                  </summary>
                  <PermsEditor value={share.perms} onChange={saveInvitePerms} />
                </details>
              </>
            ) : (
              <Spinner />
            )}
          </div>
        ) : !people ? (
          <Spinner label="Cargando personas…" />
        ) : people.length === 0 ? (
          <div className="people-empty glass">
            <Icon name="users" size={26} />
            <b>Aún no compartes tu contenido</b>
            <small>Envía el enlace de “Invitar a todo” o el de un álbum, y aquí podrás cambiar qué puede hacer cada persona.</small>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab('invite')}>
              <Icon name="link" size={15} /> Invitar a todo
            </button>
          </div>
        ) : (
          <ul className="people-list">
            {people.map((p) => {
              const expanded = openId === p.id
              const general = p.all_perms ?? p.albums[0]?.perms
              return (
                <li key={p.id} className={`pp-person glass ${expanded ? 'open' : ''}`}>
                  <button type="button" className="pp-head" onClick={() => setOpenId(expanded ? null : p.id)} aria-expanded={expanded}>
                    <Avatar name={p.name} size={42} src={avatarPath(p)} />
                    <span className="pp-name">
                      <strong>{p.name}</strong>
                      <small>
                        {p.has_all ? (
                          <span className="pp-all">
                            <Icon name="infinity" size={11} /> Ve todo tu contenido
                          </span>
                        ) : (
                          `${p.albums.length} ${p.albums.length === 1 ? 'álbum' : 'álbumes'}`
                        )}
                      </small>
                    </span>
                    <span className={`pp-chevron ${expanded ? 'up' : ''}`}>
                      <Icon name="chevron" size={16} />
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {expanded && (
                      <motion.div
                        className="pp-body"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.25 }}
                      >
                        {general && (
                          <section className="pp-block">
                            <h4>
                              <Icon name="lock" size={14} /> {p.has_all ? 'Permisos en todo tu contenido' : 'Permisos en todos sus álbumes'}
                            </h4>
                            <PermsEditor
                              value={general}
                              disabled={busy === `${p.id}:all`}
                              onChange={(np) => savePerms(p, np)}
                            />
                          </section>
                        )}
                        {p.albums.length > 0 && (
                          <section className="pp-block">
                            <h4>
                              <Icon name="image" size={14} /> Por álbum
                            </h4>
                            <ul className="pp-albums">
                              {p.albums.map((a) => {
                                const k = KINDS[a.kind] ?? KINDS.other
                                const key = `${p.id}:${a.album_id}`
                                const asking = confirm?.userId === p.id && confirm.albumId === a.album_id
                                return (
                                  <li key={a.album_id} className="pp-album" style={colorVars(a.color)}>
                                    <div className="pp-album-head">
                                      <span className="pp-album-icon">
                                        <Icon name={k.icon} size={14} />
                                      </span>
                                      <span className="pp-album-name">
                                        <b>{a.name}</b>
                                        <small>
                                          {ROLE_LABEL[a.role]} · desde {formatDate(a.joined_at, { month: 'short' })}
                                        </small>
                                      </span>
                                      {asking ? (
                                        <span className="pp-ask">
                                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirm(null)}>
                                            No
                                          </button>
                                          <button
                                            type="button"
                                            className="btn btn-sm btn-danger"
                                            disabled={busy === key}
                                            onClick={() => remove(p, a.album_id)}
                                          >
                                            Quitar
                                          </button>
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          className="icon-btn danger"
                                          title={`Quitar de ${a.name}`}
                                          onClick={() => setConfirm({ userId: p.id, albumId: a.album_id })}
                                        >
                                          <Icon name="trash" size={15} />
                                        </button>
                                      )}
                                    </div>
                                    <PermsEditor value={a.perms} disabled={busy === key} onChange={(np) => savePerms(p, np, a.album_id)} />
                                  </li>
                                )
                              })}
                            </ul>
                          </section>
                        )}
                        {confirm?.userId === p.id && !confirm.albumId ? (
                          <div className="pp-remove-ask">
                            <span>¿Quitarle el acceso a todo tu contenido?</span>
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirm(null)}>
                              No
                            </button>
                            <button type="button" className="btn btn-sm btn-danger" disabled={busy === `${p.id}:all`} onClick={() => remove(p)}>
                              Sí, quitar
                            </button>
                          </div>
                        ) : (
                          <button type="button" className="btn btn-ghost btn-sm danger pp-remove" onClick={() => setConfirm({ userId: p.id })}>
                            <Icon name="logout" size={15} /> Quitar de todo tu contenido
                          </button>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </Modal>
  )
}
