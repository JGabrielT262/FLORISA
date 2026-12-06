import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createAlbum, updateAlbum } from '../api'
import {
  albumCoverPath,
  COLORS,
  colorVars,
  durationText,
  formatDate,
  KINDS,
  nextAnniversary,
  processPhoto,
  todayIso,
  useBlob,
} from '../lib'
import type { AlbumColor, AlbumDetail, AlbumDetails, AlbumKind, SessionUser } from '../types'
import { useMobileUi } from '../mobile'
import { Icon, Modal, useToast } from './ui'

const STEPS = ['Tipo', 'Detalles', 'Su historia'] as const

function BookPreview({
  name,
  color,
  cover,
  kind,
  subtitle,
}: {
  name: string
  color: AlbumColor
  cover: string | null
  kind: AlbumKind
  subtitle: string
}) {
  return (
    <div className="preview-stage">
      <div className="book preview-book" style={colorVars(color)}>
        <span className="book-back" />
        <span className="book-pages" />
        <span className="book-inner">
          <span className="book-inner-text">Aquí vivirán sus recuerdos…</span>
        </span>
        <span className="book-cover">
          <span className="book-cover-front">
            {cover ? <img src={cover} alt="" /> : <span className="book-cover-pattern" />}
            <span className="book-cover-shade" />
            <span className="book-kind">
              <Icon name={KINDS[kind].icon} size={14} /> {KINDS[kind].label}
            </span>
            <span className="book-cover-glass">
              <span className="book-title">{name || KINDS[kind].defaultName}</span>
              {subtitle && <span className="book-dates">{subtitle}</span>}
            </span>
          </span>
          <span className="book-cover-inside" />
        </span>
        <span className="book-spine" />
      </div>
      <div className="preview-shadow" />
    </div>
  )
}

function Field({ label, icon, children, hint }: { label: string; icon?: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>
        {icon && <Icon name={icon} size={14} />} {label}
      </span>
      {children}
      {hint && <small className="hint">{hint}</small>}
    </label>
  )
}

export function AlbumWizard({
  open,
  onClose,
  user,
  initial,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  user: SessionUser
  initial?: AlbumDetail
  onSaved: (id: string) => void
}) {
  return (
    <Modal open={open} onClose={onClose} wide label={initial ? 'Editar álbum' : 'Nuevo álbum'}>
      <WizardBody key={initial?.id ?? 'new'} user={user} initial={initial} onClose={onClose} onSaved={onSaved} />
    </Modal>
  )
}

function WizardBody({
  user,
  initial,
  onClose,
  onSaved,
}: {
  user: SessionUser
  initial?: AlbumDetail
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const toast = useToast()
  const editing = Boolean(initial)
  const [step, setStep] = useState(editing ? 1 : 0)
  const [kind, setKind] = useState<AlbumKind>(initial?.kind ?? 'couple')
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [color, setColor] = useState<AlbumColor>(initial?.color ?? 'rose')
  const [startDate, setStartDate] = useState(initial?.start_date ?? '')
  const [details, setDetails] = useState<AlbumDetails>(
    initial?.details ?? { partner_a: user.name.split(' ')[0] },
  )
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [coverPreview, setCoverPreview] = useState<string | null>(null)
  const [removeCover, setRemoveCover] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const coverInput = useRef<HTMLInputElement>(null)

  const existingCover = useBlob(initial && !removeCover && !coverFile ? albumCoverPath(initial) : null)
  const cover = coverPreview ?? existingCover

  useEffect(() => () => void (coverPreview && URL.revokeObjectURL(coverPreview)), [coverPreview])

  const set = (k: keyof AlbumDetails) => (e: { target: { value: string } }) =>
    setDetails((d) => ({ ...d, [k]: e.target.value }))

  function chooseKind(k: AlbumKind) {
    setKind(k)
    const defaults = Object.values(KINDS).map((x) => x.defaultName)
    if (!name || defaults.includes(name)) setName(KINDS[k].defaultName)
    if (!editing) setColor(KINDS[k].color)
  }

  const subtitle =
    kind === 'couple' && (details.partner_a || details.partner_b)
      ? [details.partner_a, details.partner_b].filter(Boolean).join(' & ')
      : kind === 'family' && details.surname
        ? `Familia ${details.surname}`
        : kind === 'friends' && details.group_name
          ? details.group_name
          : startDate
            ? `Desde ${formatDate(startDate, { day: undefined, month: 'short' })}`
            : ''

  async function submit() {
    if (!name.trim()) {
      setStep(1)
      setError('Ponle un nombre a tu álbum')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const form = new FormData()
      form.set('name', name.trim())
      form.set('description', description)
      form.set('color', color)
      form.set('kind', kind)
      form.set('start_date', startDate)
      form.set('details', JSON.stringify(details))
      if (coverFile) {
        const { photo } = await processPhoto(coverFile)
        form.set('cover', photo, 'cover.jpg')
      } else if (removeCover) form.set('remove_cover', '1')
      if (initial) {
        await updateAlbum(initial.id, form)
        toast('Álbum actualizado')
        onSaved(initial.id)
      } else {
        const { id } = await createAlbum(form)
        toast('¡Álbum creado! Ya puedes agregar recuerdos e invitar')
        onSaved(id)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  const mobileUi = useMobileUi()
  const k = KINDS[kind]
  const anniv = kind === 'couple' && startDate && startDate <= todayIso() ? nextAnniversary(startDate) : null

  return (
    <div className="wizard" style={colorVars(color)}>
      <aside className="wizard-side">
        <BookPreview name={name} color={color} cover={cover} kind={kind} subtitle={subtitle} />
        <div className="wizard-summary">
          {startDate && (
            <p className="together-mini">
              <Icon name="infinity" size={16} />
              {startDate > todayIso()
                ? `Empieza el ${formatDate(startDate)}`
                : `${durationText(startDate)} ${k.togetherLabel}`}
            </p>
          )}
          {anniv && (
            <p className="muted small">
              {anniv.daysLeft === 0
                ? `¡Hoy cumplen ${anniv.number} ${anniv.number === 1 ? 'año' : 'años'}!`
                : `Aniversario #${anniv.number} en ${anniv.daysLeft} días`}
            </p>
          )}
        </div>
      </aside>

      <div className="wizard-main">
        {mobileUi && (
          <motion.div className="wz-hero" layout>
            <span className="wz-hero-shine" aria-hidden="true" />
            <span className="wz-hero-cover" style={cover ? { backgroundImage: `url(${cover})` } : undefined}>
              {!cover && (
                <span className="kind-art">
                  <KindArt kind={kind} />
                </span>
              )}
            </span>
            <span className="wz-hero-text">
              <span className="wz-hero-kind">
                <Icon name={k.icon} size={11} /> {k.label}
              </span>
              <strong>{name.trim() || k.defaultName}</strong>
              <small>
                {startDate
                  ? startDate > todayIso()
                    ? `Empieza el ${formatDate(startDate)}`
                    : `${durationText(startDate)} ${k.togetherLabel}`
                  : editing
                    ? 'Editando tu álbum'
                    : 'Así se verá tu nuevo álbum'}
              </small>
            </span>
          </motion.div>
        )}
        <ol className="steps" style={{ '--step': step } as CSSProperties}>
          {STEPS.map((label, i) => (
            <li key={label}>
              <button
                type="button"
                className={i === step ? 'active' : i < step ? 'done' : ''}
                onClick={() => (editing || i < step) && setStep(i)}
                disabled={!editing && i > step}
              >
                <span className="step-dot">{i < step ? <Icon name="check" size={14} /> : i + 1}</span>
                {label}
              </button>
            </li>
          ))}
        </ol>

        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            className="wizard-step"
            initial={{ opacity: 0, x: 40, rotateY: -12 }}
            animate={{ opacity: 1, x: 0, rotateY: 0 }}
            exit={{ opacity: 0, x: -40, rotateY: 12 }}
            transition={{ type: 'spring', stiffness: 220, damping: 26 }}
          >
            {step === 0 && (
              <>
                <h2>¿Qué historia quieres guardar?</h2>
                <p className="muted">Según el tipo, el álbum tendrá secciones especiales.</p>
                <div className="kind-grid">
                  {(Object.keys(KINDS) as AlbumKind[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={`kind-card ${kind === key ? 'active' : ''}`}
                      style={colorVars(KINDS[key].color)}
                      onClick={() => chooseKind(key)}
                    >
                      <span className={`kind-icon ${mobileUi ? 'kind-art' : ''}`}>
                        {mobileUi ? <KindArt kind={key} /> : <Icon name={KINDS[key].icon} size={26} />}
                      </span>
                      <strong>{KINDS[key].label}</strong>
                      <small>{KINDS[key].blurb}</small>
                      <span className="kind-extra">
                        {key === 'couple' && '💞 Contador de aniversario'}
                        {key === 'family' && '🌳 Árbol genealógico'}
                        {key === 'friends' && '✨ Tiempo de amistad'}
                        {key === 'other' && '📷 Libre'}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {step === 1 && (
              <>
                <h2>Detalles del álbum</h2>
                <Field label="Nombre" icon="star">
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={80}
                    placeholder={k.defaultName}
                    autoFocus
                  />
                </Field>
                <Field label="Descripción" icon="quote">
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={400}
                    rows={3}
                    placeholder="Unas palabras que den la bienvenida a quien abra este álbum"
                  />
                </Field>
                <div className="field">
                  <span>
                    <Icon name="camera" size={14} /> Portada
                  </span>
                  <div className="cover-pick">
                    <button
                      type="button"
                      className="cover-thumb"
                      onClick={() => coverInput.current?.click()}
                      style={cover ? { backgroundImage: `url(${cover})` } : undefined}
                    >
                      {!cover && <Icon name="upload" size={22} />}
                    </button>
                    <div>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => coverInput.current?.click()}>
                        {cover ? 'Cambiar foto' : 'Subir foto de portada'}
                      </button>
                      {cover && (
                        <button
                          type="button"
                          className="btn btn-text btn-sm"
                          onClick={() => {
                            setCoverFile(null)
                            setCoverPreview(null)
                            setRemoveCover(true)
                          }}
                        >
                          Quitar
                        </button>
                      )}
                      <small className="hint">Si no eliges una, usaremos su último recuerdo.</small>
                    </div>
                    <input
                      ref={coverInput}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (!f) return
                        setCoverFile(f)
                        setCoverPreview(URL.createObjectURL(f))
                        setRemoveCover(false)
                      }}
                    />
                  </div>
                </div>
                <div className="field">
                  <span>
                    <Icon name="sparkle" size={14} /> Color
                  </span>
                  <div className="swatches">
                    {(Object.keys(COLORS) as AlbumColor[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`swatch ${color === c ? 'active' : ''}`}
                        style={{ background: `linear-gradient(135deg, ${COLORS[c].a}, ${COLORS[c].b})` }}
                        onClick={() => setColor(c)}
                        aria-label={COLORS[c].label}
                        title={COLORS[c].label}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <h2>
                  {kind === 'couple' && 'Su historia de amor'}
                  {kind === 'family' && 'Su familia'}
                  {kind === 'friends' && 'Su grupo'}
                  {kind === 'other' && 'Un poco más'}
                </h2>
                <p className="muted">Todo es opcional y se puede cambiar después.</p>

                {kind === 'couple' && (
                  <>
                    <div className="field-row">
                      <Field label="Tú" icon="user">
                        <input value={details.partner_a ?? ''} onChange={set('partner_a')} maxLength={80} />
                      </Field>
                      <Field label="Tu pareja" icon="heart">
                        <input
                          value={details.partner_b ?? ''}
                          onChange={set('partner_b')}
                          maxLength={80}
                          placeholder="Su nombre"
                        />
                      </Field>
                    </div>
                    <div className="field-row">
                      <Field label={k.startLabel} icon="calendar" hint="Con esto contamos el tiempo que llevan juntos">
                        <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                      </Field>
                      <Field label="Cómo se dicen de cariño" icon="sparkle">
                        <input
                          value={details.nickname ?? ''}
                          onChange={set('nickname')}
                          maxLength={80}
                          placeholder="Mi vida, amor…"
                        />
                      </Field>
                    </div>
                    <Field label="¿Cómo se conocieron?" icon="quote">
                      <textarea value={details.how_met ?? ''} onChange={set('how_met')} rows={3} maxLength={300} />
                    </Field>
                    <div className="field-row">
                      <Field label="Primera cita" icon="pin">
                        <input
                          value={details.first_place ?? ''}
                          onChange={set('first_place')}
                          maxLength={120}
                          placeholder="Lugar"
                        />
                      </Field>
                      <Field label="Nuestra canción" icon="music">
                        <input value={details.our_song ?? ''} onChange={set('our_song')} maxLength={120} />
                      </Field>
                    </div>
                  </>
                )}

                {kind === 'family' && (
                  <>
                    <div className="field-row">
                      <Field label="Apellido de la familia" icon="tree">
                        <input
                          value={details.surname ?? ''}
                          onChange={set('surname')}
                          maxLength={80}
                          placeholder="García López"
                        />
                      </Field>
                      <Field label="De dónde viene la familia" icon="pin">
                        <input value={details.origin ?? ''} onChange={set('origin')} maxLength={120} />
                      </Field>
                    </div>
                    <Field label="Lema o frase familiar" icon="quote">
                      <input value={details.motto ?? ''} onChange={set('motto')} maxLength={200} />
                    </Field>
                    <Field label={k.startLabel} icon="calendar" hint="Por ejemplo, la boda de los abuelos">
                      <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                    </Field>
                    <p className="callout">
                      <Icon name="tree" size={18} /> Dentro del álbum encontrarás la pestaña <b>Árbol</b> para armar el
                      árbol genealógico con fotos, fechas y parentescos. Todos los invitados pueden ayudar.
                    </p>
                  </>
                )}

                {kind === 'friends' && (
                  <>
                    <div className="field-row">
                      <Field label="Nombre del grupo" icon="users">
                        <input
                          value={details.group_name ?? ''}
                          onChange={set('group_name')}
                          maxLength={80}
                          placeholder="Los inseparables"
                        />
                      </Field>
                      <Field label={k.startLabel} icon="calendar">
                        <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                      </Field>
                    </div>
                    <Field label="¿Dónde se conocieron?" icon="pin">
                      <input value={details.first_place ?? ''} onChange={set('first_place')} maxLength={120} />
                    </Field>
                    <Field label="Frase del grupo" icon="quote">
                      <input value={details.motto ?? ''} onChange={set('motto')} maxLength={200} />
                    </Field>
                  </>
                )}

                {kind === 'other' && (
                  <>
                    <Field label={k.startLabel} icon="calendar">
                      <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                    </Field>
                    <Field label="Frase" icon="quote">
                      <input value={details.motto ?? ''} onChange={set('motto')} maxLength={200} />
                    </Field>
                  </>
                )}
              </>
            )}
          </motion.div>
        </AnimatePresence>

        {error && (
          <p className="form-error">
            <Icon name="alert" size={16} /> {error}
          </p>
        )}

        <div className="wizard-foot">
          {step > 0 ? (
            <button type="button" className="btn btn-ghost" onClick={() => setStep(step - 1)}>
              <Icon name="back" size={16} /> Atrás
            </button>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancelar
            </button>
          )}
          <div className="row-end">
            {editing && step < 2 && (
              <button type="button" className="btn btn-ghost" onClick={submit} disabled={busy}>
                Guardar
              </button>
            )}
            {step < 2 ? (
              <button type="button" className="btn btn-primary" onClick={() => setStep(step + 1)}>
                Siguiente <Icon name="next" size={16} />
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
                {busy ? <span className="spinner spinner-sm" /> : editing ? 'Guardar cambios' : 'Crear álbum'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Ilustraciones de cada tipo de álbum (app móvil) */
function KindArt({ kind }: { kind: AlbumKind }) {
  if (kind === 'couple')
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path d="M18 38S6 30.5 6 21.5a6.6 6.6 0 0 1 12-3.8 6.6 6.6 0 0 1 12 3.8C30 30.5 18 38 18 38z" fill="#fff" opacity=".55" />
        <path d="M31 42s-12-7.5-12-16.5a6.6 6.6 0 0 1 12-3.8 6.6 6.6 0 0 1 12 3.8C43 34.5 31 42 31 42z" fill="#fff" />
        <path d="M25 25.5a3 3 0 0 1 3-3" stroke="var(--c-b)" strokeWidth="2" strokeLinecap="round" fill="none" opacity=".7" />
      </svg>
    )
  if (kind === 'family')
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path d="M24 7 6 21.5h4.5V40a2 2 0 0 0 2 2h23a2 2 0 0 0 2-2V21.5H42z" fill="#fff" />
        <path d="M24 36s-7-4.6-7-9.6a3.8 3.8 0 0 1 7-2.1 3.8 3.8 0 0 1 7 2.1c0 5-7 9.6-7 9.6z" fill="var(--c-b)" />
        <rect x="31" y="9" width="4.5" height="8" rx="1" fill="#fff" opacity=".6" />
      </svg>
    )
  if (kind === 'friends')
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="12.5" cy="18" r="5" fill="#fff" opacity=".6" />
        <circle cx="35.5" cy="18" r="5" fill="#fff" opacity=".6" />
        <path d="M2.5 38c0-6.6 4.4-11 10-11 2.4 0 4.4.7 6 2A15 15 0 0 0 12 38z" fill="#fff" opacity=".6" />
        <path d="M45.5 38c0-6.6-4.4-11-10-11-2.4 0-4.4.7-6 2A15 15 0 0 1 36 38z" fill="#fff" opacity=".6" />
        <circle cx="24" cy="15.5" r="6.5" fill="#fff" />
        <path d="M11.5 41c0-8 5.6-13.5 12.5-13.5S36.5 33 36.5 41z" fill="#fff" />
      </svg>
    )
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M17 15.5 19.6 11h8.8l2.6 4.5" fill="#fff" />
      <rect x="5" y="15" width="38" height="26" rx="7" fill="#fff" />
      <circle cx="24" cy="28" r="7.5" fill="var(--c-b)" />
      <circle cx="24" cy="28" r="3.2" fill="#fff" opacity=".85" />
      <path d="M40 3.5l1.3 3.2 3.2 1.3-3.2 1.3L40 12.5l-1.3-3.2-3.2-1.3 3.2-1.3z" fill="#fff" />
    </svg>
  )
}
