import { useId } from 'react'

/**
 * Íconos ilustrados para las pestañas del álbum: dibujos a dos tonos con degradado
 * del color del álbum, que se animan al pasar el cursor y al quedar activos.
 */
export function TabIcon({ name }: { name: string }) {
  const id = useId().replace(/:/g, '')
  const g = `tg${id}`
  const h = `th${id}`
  const defs = (
    <defs>
      <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="var(--c-a, #ff8fb8)" />
        <stop offset="1" stopColor="var(--c-b, #b78cff)" />
      </linearGradient>
      <linearGradient id={h} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity=".95" />
        <stop offset="1" stopColor="#fff" stopOpacity=".55" />
      </linearGradient>
    </defs>
  )
  const fill = `url(#${g})`
  const soft = `url(#${h})`
  const heart = (x: number, y: number, s: number, f = '#fff') => (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path className="ti-heart" d="M0 2.2C-1.6.2-4 .9-4 3c0 2 2.4 3.4 4 4.8 1.6-1.4 4-2.8 4-4.8 0-2.1-2.4-2.8-4-.8Z" fill={f} />
    </g>
  )

  let art: React.ReactNode
  switch (name) {
    case 'gallery':
      art = (
        <>
          <g className="ti-back">
            <rect x="3.2" y="4.4" width="13" height="14" rx="2.2" transform="rotate(-10 9.7 11.4)" fill={soft} stroke="currentColor" strokeWidth="1.3" />
          </g>
          <g className="ti-front">
            <rect x="7.5" y="5.5" width="13.5" height="15" rx="2.2" fill="#fff" stroke="currentColor" strokeWidth="1.4" />
            <rect x="9.3" y="7.3" width="9.9" height="8.6" rx="1.2" fill={fill} />
            <path d="M9.3 14.4l3-2.8 2.2 2 1.6-1.3 3.1 2.6v1.1H9.3Z" fill="#fff" opacity=".85" />
            <circle cx="16.9" cy="9.6" r="1.15" fill="#fff" />
          </g>
        </>
      )
      break
    case 'carousel':
      art = (
        <>
          <path className="ti-side l" d="M2 7.5l4.6-1.3v11.6L2 16.5Z" fill={soft} stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <path className="ti-side r" d="M22 7.5l-4.6-1.3v11.6l4.6-1.3Z" fill={soft} stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <g className="ti-front">
            <rect x="6.8" y="4" width="10.4" height="14" rx="2" fill={fill} stroke="currentColor" strokeWidth="1.4" />
            {heart(12, 8.6, 0.72)}
          </g>
          <path className="ti-orbit" d="M4 20.2c2.4 1 5.1 1.5 8 1.5s5.6-.5 8-1.5" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" />
        </>
      )
      break
    case 'timeline':
      art = (
        <>
          <path className="ti-path" d="M3.5 19.5C7 19.5 6 13 10 12.6s4.4-6.6 10.5-7.6" stroke={fill} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeDasharray="2.6 2.6" />
          <circle cx="3.8" cy="19.4" r="2" fill="#fff" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="10" cy="12.6" r="2.1" fill={soft} stroke="currentColor" strokeWidth="1.3" />
          <g className="ti-pop">
            <circle cx="19.2" cy="5.6" r="3.9" fill={fill} stroke="currentColor" strokeWidth="1.3" />
            {heart(19.2, 3.4, 0.6)}
          </g>
        </>
      )
      break
    case 'map':
      art = (
        <>
          <path d="M2.5 7l5.5-2.2 7 2.4 6.5-2.4v13.6L16 20.6l-7-2.4-6.5 2.4Z" fill={soft} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M8 4.8v13.4M15 7.2v13.4" stroke="currentColor" strokeWidth="1" opacity=".45" />
          <path d="M4.5 15.5c2-.5 3-2.4 5.3-2" stroke="currentColor" strokeWidth="1" strokeDasharray="1.4 1.6" fill="none" opacity=".6" />
          <g className="ti-pop">
            <path d="M15.5 2.2a4.3 4.3 0 0 0-4.3 4.3c0 3.2 4.3 7.2 4.3 7.2s4.3-4 4.3-7.2a4.3 4.3 0 0 0-4.3-4.3Z" fill={fill} stroke="currentColor" strokeWidth="1.3" />
            {heart(15.5, 4.6, 0.55)}
          </g>
        </>
      )
      break
    case 'tree':
      art = (
        <>
          <path d="M12 21.5v-7M12 16.5l-3-2.4M12 15l3.2-2.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <g className="ti-pop">
            <circle cx="12" cy="8.6" r="6.2" fill={fill} stroke="currentColor" strokeWidth="1.3" />
            <circle cx="7" cy="12.4" r="3.2" fill={soft} stroke="currentColor" strokeWidth="1.2" />
            <circle cx="17" cy="12" r="3.2" fill={soft} stroke="currentColor" strokeWidth="1.2" />
            {heart(12, 6.3, 0.7)}
          </g>
        </>
      )
      break
    default:
      return null
  }

  return (
    <svg className={`tab-icon ti-${name}`} width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      {defs}
      {art}
    </svg>
  )
}
