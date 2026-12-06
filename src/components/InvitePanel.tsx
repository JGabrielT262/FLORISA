import { useEffect, useState } from 'react'
import { regenerateInvite, removeMember, setInvitePerms, setMemberPerms, setMemberRole } from '../api'
import { avatarPath, colorVars, formatDate, inviteLink, ROLE_LABEL } from '../lib'
import type { AlbumDetail, Perms } from '../types'
import { PeoplePanel } from './PeoplePanel'
import { PermsEditor, permsSummary } from './PermsEditor'
import { Avatar, Icon, Modal, useToast } from './ui'

const DEFAULT_PERMS: Perms = { upload: true, edit: 'own', delete: 'own' }

type EditableRole = 'partner' | 'family' | 'friend'
const EDITABLE_ROLES: EditableRole[] = ['partner', 'family', 'friend']

export function InvitePanel({
  open,
  album,
  meId,
  onClose,
  onChanged,
  onLeft,
}: {
  open: boolean
  album: AlbumDetail
  meId: string
  onClose: () => void
  onChanged: () => void
  onLeft: () => void
}) {
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  const [confirmKick, setConfirmKick] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const isOwner = album.role === 'owner'
  const [openPerms, setOpenPerms] = useState<string | null>(null)
  const [everything, setEverything] = useState<'invite' | 'people' | null>(null)
  const [invitePerms, setInvitePermsState] = useState<Perms>(album.invite_perms ?? DEFAULT_PERMS)
  const [memberPerms, setMemberPermsState] = useState<Record<string, Perms>>({})
  useEffect(() => {
    if (album.invite_perms) setInvitePermsState(album.invite_perms)
    setMemberPermsState({})
  }, [album])
  useEffect(() => {
    if (!open) setOpenPerms(null)
  }, [open])

  async function saveInvitePerms(p: Perms) {
    const before = invitePerms
    setInvitePermsState(p)
    try {
      await setInvitePerms(album.id, p)
      toast('Permisos del enlace guardados')
      onChanged()
    } catch (err) {
      setInvitePermsState(before)
      toast(err instanceof Error ? err.message : 'No se pudo guardar')
    }
  }

  async function savePerms(userId: string, name: string, p: Perms) {
    setMemberPermsState((m) => ({ ...m, [userId]: p }))
    setBusy(userId)
    try {
      await setMemberPerms(album.id, userId, p)
      toast(`Permisos de ${name} guardados`)
      onChanged()
    } catch (err) {
      setMemberPermsState((m) => {
        const n = { ...m }
        delete n[userId]
        return n
      })
      toast(err instanceof Error ? err.message : 'No se pudieron guardar')
    } finally {
      setBusy(null)
    }
  }
  const link = album.invite_code ? inviteLink(album.invite_code) : ''
  const message = `Te invito a nuestro álbum “${album.name}” en Florisa 💫 ${link}`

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

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Florisa', text: message, url: link })
      } catch {
        /* cancelado */
      }
    } else copy()
  }

  async function regenerate() {
    if (!confirm('El enlace anterior dejará de funcionar. Quienes ya entraron siguen en el álbum. ¿Continuar?')) return
    await regenerateInvite(album.id)
    toast('Nuevo enlace generado')
    onChanged()
  }

  async function kick(userId: string, name: string) {
    setBusy(userId)
    try {
      await removeMember(album.id, userId)
      toast(`${name} ya no está en el álbum`)
      setConfirmKick(null)
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo quitar')
    } finally {
      setBusy(null)
    }
  }

  async function changeRole(userId: string, name: string, role: EditableRole) {
    setBusy(userId)
    try {
      await setMemberRole(album.id, userId, role)
      toast(`${name} ahora es ${ROLE_LABEL[role]}`)
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo cambiar el rol')
    } finally {
      setBusy(null)
    }
  }

  async function leave() {
    if (!confirm(`¿Salir de “${album.name}”? Necesitarás otra invitación para volver.`)) return
    await removeMember(album.id, 'me')
    toast('Saliste del álbum')
    onLeft()
  }

  return (
    <Modal open={open} onClose={onClose} label="Personas del álbum">
      <div className="stack">
        <div className="modal-head">
          <span className="modal-icon" style={colorVars(album.color)}>
            <Icon name="users" />
          </span>
          <div>
            <h2>{isOwner ? 'Invitar a este álbum' : 'Personas del álbum'}</h2>
            <p className="muted">
              {isOwner
                ? 'Quien abra el enlace crea su cuenta y solo verá este álbum.'
                : `Álbum de ${album.owner_name}`}
            </p>
          </div>
        </div>

        {isOwner && link && (
          <>
            <div className="invite-link glass">
              <Icon name="link" size={18} />
              <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Enlace de invitación" />
              <button type="button" className="btn btn-primary btn-sm" onClick={copy}>
                {copied ? <Icon name="check" size={16} /> : 'Copiar'}
              </button>
            </div>
            <div className="invite-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={share}>
                <Icon name="share" size={16} /> Compartir
              </button>
              <a
                className="btn btn-ghost btn-sm"
                href={`https://wa.me/?text=${encodeURIComponent(message)}`}
                target="_blank"
                rel="noreferrer"
              >
                WhatsApp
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
                  <small className="muted">{permsSummary(invitePerms)}</small>
                </span>
                <Icon name="chevron" size={16} />
              </summary>
              <PermsEditor value={invitePerms} onChange={saveInvitePerms} />
            </details>
          </>
        )}

        {isOwner && (
          <div className="invite-more">
            <button type="button" className="btn btn-glass btn-sm" onClick={() => setEverything('invite')}>
              <Icon name="infinity" size={15} /> Invitar a todo mi contenido
            </button>
            <button type="button" className="btn btn-glass btn-sm" onClick={() => setEverything('people')}>
              <Icon name="users" size={15} /> Personas de todos mis álbumes
            </button>
          </div>
        )}

        <h3 className="section-title small">
          {album.members.length} {album.members.length === 1 ? 'persona' : 'personas'}
        </h3>
        <ul className="members">
          {album.members.map((m) => {
            const editable = isOwner && m.role !== 'owner'
            const sure = confirmKick === m.id
            const p = memberPerms[m.id] ?? m.perms ?? DEFAULT_PERMS
            const showPerms = editable && openPerms === m.id
            return (
              <li key={m.id} className={`member glass${sure ? ' member-confirm' : ''}${showPerms ? ' member-open' : ''}`}>
                <Avatar name={m.name} src={avatarPath(m)} />
                <span className="member-name">
                  <strong>
                    {m.name}
                    {m.id === meId && <small className="muted"> (tú)</small>}
                  </strong>
                  <small className="muted">
                    {m.role === 'owner' ? 'Creó el álbum' : `Desde ${formatDate(m.joined_at, { month: 'short' })}`}
                    {m.memory_count !== undefined &&
                      ` · ${m.memory_count} ${m.memory_count === 1 ? 'recuerdo' : 'recuerdos'}`}
                  </small>
                  {m.role !== 'owner' && (editable || m.id === meId) && (
                    <small className="member-perms">{permsSummary(p)}</small>
                  )}
                </span>
                {sure ? (
                  <span className="member-actions">
                    <span className="member-ask">¿Quitar?</span>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmKick(null)}>
                      No
                    </button>
                    <button type="button" className="btn btn-sm btn-danger" disabled={busy === m.id} onClick={() => kick(m.id, m.name)}>
                      Sí, quitar
                    </button>
                  </span>
                ) : editable ? (
                  <span className="member-actions">
                    <select
                      className="role-select"
                      style={colorVars(album.color)}
                      value={m.role}
                      disabled={busy === m.id}
                      onChange={(e) => changeRole(m.id, m.name, e.target.value as EditableRole)}
                      aria-label={`Rol de ${m.name}`}
                    >
                      {EDITABLE_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={`icon-btn perm-btn${showPerms ? ' on' : ''}`}
                      onClick={() => setOpenPerms(showPerms ? null : m.id)}
                      title={`Permisos de ${m.name}`}
                      aria-expanded={showPerms}
                    >
                      <Icon name="lock" size={16} />
                    </button>
                    <button type="button" className="icon-btn danger" onClick={() => setConfirmKick(m.id)} title={`Quitar a ${m.name}`}>
                      <Icon name="trash" size={16} />
                    </button>
                  </span>
                ) : (
                  <span className="role-tag" style={colorVars(album.color)}>
                    {ROLE_LABEL[m.role]}
                  </span>
                )}
                {showPerms && !sure && (
                  <div className="member-perm-editor">
                    <PermsEditor value={p} disabled={busy === m.id} onChange={(np) => savePerms(m.id, m.name, np)} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {isOwner && album.members.length === 1 && (
          <p className="muted small-note">Aún no compartiste este álbum. Envía el enlace de arriba a quien quieras.</p>
        )}

        {!isOwner && (
          <button type="button" className="btn btn-ghost danger" onClick={leave}>
            <Icon name="logout" size={16} /> Salir del álbum
          </button>
        )}
      </div>
      <PeoplePanel
        open={everything !== null}
        start={everything ?? 'invite'}
        onClose={() => setEverything(null)}
        onChanged={onChanged}
      />
    </Modal>
  )
}
