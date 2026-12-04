import { motion } from 'framer-motion'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { createFamilyMember, deleteFamilyMember, listFamily, updateFamilyMember } from '../api'
import { ageText, processPhoto, useBlob } from '../lib'
import type { AlbumDetail, FamilyMember } from '../types'
import { Avatar, Icon, Modal, Spinner, useToast } from './ui'

const RELATIONS = [
  'Bisabuelo', 'Bisabuela', 'Abuelo', 'Abuela', 'Papá', 'Mamá', 'Tío', 'Tía', 'Hijo', 'Hija',
  'Hermano', 'Hermana', 'Primo', 'Prima', 'Nieto', 'Nieta', 'Sobrino', 'Sobrina', 'Esposo', 'Esposa', 'Yo',
]

function PersonCard({
  person,
  onEdit,
  onAddChild,
  depth,
}: {
  person: FamilyMember
  onEdit: () => void
  onAddChild: () => void
  depth: number
}) {
  const photo = useBlob(person.has_photo ? `/family/${person.id}/photo?v=${person.photo_v}` : null)
  return (
    <motion.div
      className={`person glass ${person.death_date ? 'remembered' : ''}`}
      initial={{ opacity: 0, y: 20, rotateX: -30 }}
      animate={{ opacity: 1, y: 0, rotateX: 0 }}
      transition={{ delay: depth * 0.08, type: 'spring', stiffness: 150, damping: 16 }}
      whileHover={{ y: -4, rotateX: 6 }}
    >
      <button type="button" className="person-main" onClick={onEdit} title="Ver / editar">
        <span className="person-photo">
          {photo ? <img src={photo} alt="" /> : <Avatar name={person.name} size={58} />}
        </span>
        {person.relation && <span className="person-rel">{person.relation}</span>}
        <strong>{person.name}</strong>
        {person.partner_name && (
          <small className="person-partner">
            <Icon name="heart" size={12} /> {person.partner_name}
          </small>
        )}
        {person.birth_date && <small className="muted">{ageText(person.birth_date, person.death_date)}</small>}
      </button>
      <button type="button" className="person-add" onClick={onAddChild} title={`Agregar hijo/a de ${person.name}`}>
        <Icon name="plus" size={14} />
      </button>
    </motion.div>
  )
}

function Branch({
  person,
  childrenOf,
  depth,
  onEdit,
  onAddChild,
}: {
  person: FamilyMember
  childrenOf: Map<string | null, FamilyMember[]>
  depth: number
  onEdit: (p: FamilyMember) => void
  onAddChild: (parent: FamilyMember) => void
}) {
  const kids = childrenOf.get(person.id) ?? []
  return (
    <li>
      <PersonCard person={person} depth={depth} onEdit={() => onEdit(person)} onAddChild={() => onAddChild(person)} />
      {kids.length > 0 && (
        <ul>
          {kids.map((k) => (
            <Branch
              key={k.id}
              person={k}
              childrenOf={childrenOf}
              depth={depth + 1}
              onEdit={onEdit}
              onAddChild={onAddChild}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

function PersonForm({
  albumId,
  people,
  person,
  parentId,
  canDelete,
  onDone,
  onClose,
}: {
  albumId: string
  people: FamilyMember[]
  person: FamilyMember | null
  parentId: string | null
  canDelete: boolean
  onDone: () => void
  onClose: () => void
}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const current = useBlob(person?.has_photo && !file ? `/family/${person.id}/photo?v=${person.photo_v}` : null)

  // No se puede elegir como padre a uno mismo ni a sus descendientes
  const blocked = useMemo(() => {
    const out = new Set<string>()
    if (!person) return out
    const walk = (id: string) => {
      out.add(id)
      people.filter((p) => p.parent_id === id).forEach((p) => walk(p.id))
    }
    walk(person.id)
    return out
  }, [people, person])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    form.delete('photo')
    setBusy(true)
    setError(null)
    try {
      if (file) {
        const { thumb, photo } = await processPhoto(file)
        form.set('photo', thumb ?? photo, 'photo.jpg')
      }
      if (person) await updateFamilyMember(person.id, form)
      else await createFamilyMember(albumId, form)
      toast(person ? 'Datos actualizados' : `${String(form.get('name'))} se unió al árbol 🌳`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!person || !confirm(`¿Quitar a ${person.name} del árbol? Sus hijos subirán un nivel.`)) return
    await deleteFamilyMember(person.id)
    toast('Persona quitada del árbol')
    onDone()
  }

  const photo = preview ?? current

  return (
    <form className="stack" onSubmit={submit}>
      <div className="modal-head">
        <label className="photo-pick" title="Cambiar foto">
          {photo ? <img src={photo} alt="" /> : <Icon name="camera" size={24} />}
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (!f) return
              setFile(f)
              setPreview(URL.createObjectURL(f))
            }}
          />
        </label>
        <div>
          <h2>{person ? person.name : 'Nueva persona'}</h2>
          <p className="muted">Toca el círculo para agregar una foto.</p>
        </div>
      </div>
      <div className="field-row">
        <label className="field">
          <span>Nombre</span>
          <input name="name" required maxLength={80} defaultValue={person?.name} autoFocus />
        </label>
        <label className="field">
          <span>Parentesco</span>
          <input name="relation" list="relations" maxLength={60} defaultValue={person?.relation} placeholder="Abuela, Papá…" />
          <datalist id="relations">
            {RELATIONS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>
      </div>
      <div className="field-row">
        <label className="field">
          <span>
            <Icon name="heart" size={14} /> Pareja / esposo(a)
          </span>
          <input name="partner_name" maxLength={80} defaultValue={person?.partner_name} />
        </label>
        <label className="field">
          <span>
            <Icon name="tree" size={14} /> Hijo/a de
          </span>
          <select name="parent_id" defaultValue={person?.parent_id ?? parentId ?? ''}>
            <option value="">— Raíz del árbol —</option>
            {people
              .filter((p) => !blocked.has(p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.partner_name ? ` y ${p.partner_name}` : ''}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="field-row">
        <label className="field">
          <span>
            <Icon name="cake" size={14} /> Nacimiento
          </span>
          <input name="birth_date" type="date" defaultValue={person?.birth_date ?? ''} />
        </label>
        <label className="field">
          <span>
            <Icon name="star" size={14} /> Fallecimiento (si aplica)
          </span>
          <input name="death_date" type="date" defaultValue={person?.death_date ?? ''} />
        </label>
      </div>
      <label className="field">
        <span>Algo que recordar</span>
        <textarea name="note" rows={2} maxLength={600} defaultValue={person?.note} placeholder="Su receta famosa, de dónde era…" />
      </label>
      {error && <p className="form-error">{error}</p>}
      <div className="row-end">
        {person && canDelete && (
          <button type="button" className="btn btn-text danger" onClick={remove}>
            <Icon name="trash" size={16} /> Quitar
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? <span className="spinner spinner-sm" /> : 'Guardar'}
        </button>
      </div>
    </form>
  )
}

export function FamilyTree({ album, meId }: { album: AlbumDetail; meId: string }) {
  const [people, setPeople] = useState<FamilyMember[] | null>(null)
  const [form, setForm] = useState<{ person: FamilyMember | null; parentId: string | null } | null>(null)

  const load = useCallback(() => listFamily(album.id).then(setPeople), [album.id])
  useEffect(() => {
    void load()
  }, [load])

  const childrenOf = useMemo(() => {
    const map = new Map<string | null, FamilyMember[]>()
    const ids = new Set(people?.map((p) => p.id))
    for (const p of people ?? []) {
      const key = p.parent_id && ids.has(p.parent_id) ? p.parent_id : null
      map.set(key, [...(map.get(key) ?? []), p])
    }
    return map
  }, [people])

  if (!people) return <Spinner label="Cargando el árbol…" />
  const roots = childrenOf.get(null) ?? []
  const generations = (() => {
    let max = 0
    const depth = (id: string, d: number): void => {
      max = Math.max(max, d)
      for (const c of childrenOf.get(id) ?? []) depth(c.id, d + 1)
    }
    roots.forEach((r) => depth(r.id, 1))
    return max
  })()

  return (
    <section className="family">
      <div className="family-head">
        <div>
          <h2 className="section-title">
            <Icon name="tree" size={20} /> Árbol genealógico
          </h2>
          <p className="muted">
            {people.length
              ? `${people.length} ${people.length === 1 ? 'persona' : 'personas'} · ${generations} ${generations === 1 ? 'generación' : 'generaciones'}`
              : 'Empiecen por los abuelos (o por ti) y vayan agregando hijos con el botón +.'}
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setForm({ person: null, parentId: null })}>
          <Icon name="plus" size={16} /> Agregar persona
        </button>
      </div>

      {people.length === 0 ? (
        <div className="glass empty">
          <span className="empty-orb">
            <Icon name="tree" size={34} />
          </span>
          <h2>Su árbol está por crecer</h2>
          <p className="muted">Cada persona puede tener foto, fechas, pareja y una nota para recordarla.</p>
        </div>
      ) : (
        <div className="tree-scroll">
          <ul className="ftree">
            {roots.map((r) => (
              <Branch
                key={r.id}
                person={r}
                childrenOf={childrenOf}
                depth={0}
                onEdit={(p) => setForm({ person: p, parentId: p.parent_id })}
                onAddChild={(parent) => setForm({ person: null, parentId: parent.id })}
              />
            ))}
          </ul>
        </div>
      )}

      <Modal open={Boolean(form)} onClose={() => setForm(null)} label="Persona del árbol">
        {form && (
          <PersonForm
            key={form.person?.id ?? `new-${form.parentId}`}
            albumId={album.id}
            people={people}
            person={form.person}
            parentId={form.parentId}
            canDelete={album.role === 'owner' || form.person?.created_by === meId}
            onClose={() => setForm(null)}
            onDone={() => {
              setForm(null)
              void load()
            }}
          />
        )}
      </Modal>
    </section>
  )
}
