import { motion } from 'framer-motion'
import type { CSSProperties } from 'react'
import { colorVars, KINDS } from '../lib'
import type { AlbumSummary } from '../types'

const PETALS = [0, 72, 144, 216, 288]

/** Pantalla de carga del álbum en el celular: emblema animado de Florisa + esqueleto del álbum */
export function AlbumLoader({ preview }: { preview?: Pick<AlbumSummary, 'name' | 'color' | 'kind'> | null }) {
  const style = (preview ? colorVars(preview.color) : {}) as CSSProperties
  return (
    <main className="aload" style={style} role="status" aria-label="Abriendo álbum">
      <motion.div
        className="aload-center"
        initial={{ opacity: 0, scale: 0.92, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="aload-emblem">
          <span className="aload-halo" />
          <svg viewBox="0 0 108 108" className="aload-svg" aria-hidden>
            <defs>
              <linearGradient id="aload-heart" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="var(--c-a, #ff7eaa)" />
                <stop offset="1" stopColor="var(--c-b, #b8338a)" />
              </linearGradient>
            </defs>
            <g className="aload-orbit">
              <ellipse cx="54" cy="54" rx="44" ry="15" transform="rotate(-20 54 54)" fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="1.4" />
            </g>
            <g className="aload-orbit-dot">
              <circle cx="98" cy="54" r="3" fill="url(#aload-heart)" />
            </g>
            {PETALS.map((a, i) => (
              <g key={a} transform={`rotate(${a} 54 54)`}>
                <ellipse className="aload-petal" style={{ animationDelay: `${i * 0.12}s` }} cx="54" cy="38" rx="9.5" ry="14" />
              </g>
            ))}
            <circle cx="54" cy="54" r="10.5" fill="#fff" />
            <path
              className="aload-heart"
              d="M54 61.5 C46.8 56.4 45.2 52.8 46 50.3 C46.9 47.4 50.8 46.6 54 49.8 C57.2 46.6 61.1 47.4 62 50.3 C62.8 52.8 61.2 56.4 54 61.5Z"
              fill="url(#aload-heart)"
            />
          </svg>
        </div>
        <small className="aload-kicker">
          Abriendo álbum{preview && KINDS[preview.kind] ? ` · ${KINDS[preview.kind].label}` : ''}
        </small>
        <h2 className="aload-name">{preview?.name ?? 'Tu álbum'}</h2>
        <span className="aload-bar">
          <i />
        </span>
      </motion.div>

      <div className="aload-skel" aria-hidden>
        <span className="aload-sk aload-sk-head" />
        <div className="aload-sk-grid">
          <span className="aload-sk" />
          <span className="aload-sk" />
        </div>
      </div>
    </main>
  )
}
