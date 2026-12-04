import { useState } from 'react'
import { regenerateInvite, removeMember } from '../api'
import { avatarPath, colorVars, inviteLink, ROLE_LABEL } from '../lib'
import type { AlbumDetail } from '../types'
import { Avatar, Icon, Modal, useToast } from './ui'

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
  const isOwner = album.role === 'owner'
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
    if (!confirm(`¿Quitar a ${name} de este álbum? Ya no podrá verlo.`)) return
    await removeMember(album.id, userId)
    toast(`${name} ya no está en el álbum`)
    onChanged()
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
          </>
        )}

        <h3 className="section-title small">
          {album.members.length} {album.members.length === 1 ? 'persona' : 'personas'}
        </h3>
        <ul className="members">
          {album.members.map((m) => (
            <li key={m.id} className="member glass">
              <Avatar name={m.name} src={avatarPath(m)} />
              <span className="member-name">
                {m.name}
                {m.id === meId && <small className="muted"> (tú)</small>}
              </span>
              <span className="role-tag" style={colorVars(album.color)}>
                {ROLE_LABEL[m.role]}
              </span>
              {isOwner && m.role !== 'owner' && (
                <button type="button" className="icon-btn danger" onClick={() => kick(m.id, m.name)} title="Quitar">
                  <Icon name="close" size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>

        {!isOwner && (
          <button type="button" className="btn btn-ghost danger" onClick={leave}>
            <Icon name="logout" size={16} /> Salir del álbum
          </button>
        )}
      </div>
    </Modal>
  )
}
