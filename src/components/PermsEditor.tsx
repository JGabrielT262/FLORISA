import type { Perms, Scope } from '../types'
import { Icon } from './ui'

const SCOPES: [Scope, string][] = [
  ['none', 'Nada'],
  ['own', 'Lo suyo'],
  ['all', 'Todo'],
]

/** Resumen corto: “Sube · edita lo suyo · no borra”. */
export function permsSummary(p: Perms) {
  const s = (v: Scope, verb: string) => (v === 'all' ? `${verb} todo` : v === 'own' ? `${verb} lo suyo` : `no ${verb}`)
  return [p.upload ? 'sube recuerdos' : 'solo mira', s(p.edit, 'edita'), s(p.delete, 'borra')].join(' · ')
}

/** Elegir qué puede hacer alguien: subir recuerdos, y editar o borrar nada, lo suyo o todo. */
export function PermsEditor({
  value,
  onChange,
  disabled,
}: {
  value: Perms
  onChange: (p: Perms) => void
  disabled?: boolean
}) {
  const row = (key: 'edit' | 'delete', icon: string, label: string, hint: string) => (
    <div className="perm-row">
      <span className="perm-label">
        <Icon name={icon} size={16} />
        <span>
          <b>{label}</b>
          <small className="muted">{hint}</small>
        </span>
      </span>
      <span className="perm-seg" role="radiogroup" aria-label={label}>
        {SCOPES.map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value[key] === v}
            className={value[key] === v ? 'on' : ''}
            disabled={disabled}
            onClick={() => value[key] !== v && onChange({ ...value, [key]: v })}
          >
            {l}
          </button>
        ))}
      </span>
    </div>
  )

  return (
    <div className="perms">
      <div className="perm-row">
        <span className="perm-label">
          <Icon name="upload" size={16} />
          <span>
            <b>Subir recuerdos</b>
            <small className="muted">Fotos, videos y canciones</small>
          </span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={value.upload}
          aria-label="Subir recuerdos"
          className={`perm-switch ${value.upload ? 'on' : ''}`}
          disabled={disabled}
          onClick={() => onChange({ ...value, upload: !value.upload })}
        >
          <i />
        </button>
      </div>
      {row('edit', 'edit', 'Editar fotos y videos', 'Cambiar fotos, textos y música')}
      {row('delete', 'trash', 'Borrar fotos y videos', 'Solo recuerdos, nunca el álbum')}
      <p className="perm-note">
        <Icon name="lock" size={13} /> Borrar el álbum completo solo lo puede hacer quien lo creó.
      </p>
    </div>
  )
}
