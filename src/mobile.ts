import { useSyncExternalStore } from 'react'

/**
 * Versión móvil (npm run dev:mobile y el APK).
 * Su diseño propio solo se activa con pantalla de teléfono: en una pantalla de
 * computadora siempre se ve la versión de escritorio, intacta.
 */
export const MOBILE_BUILD = Boolean(import.meta.env.VITE_MOBILE)
const PHONE = '(max-width: 760px)'

const mq = typeof window !== 'undefined' && MOBILE_BUILD ? window.matchMedia(PHONE) : null

export function isMobileUi() {
  return Boolean(mq?.matches)
}

function subscribe(cb: () => void) {
  mq?.addEventListener('change', cb)
  return () => mq?.removeEventListener('change', cb)
}

/** true solo en la app móvil con pantalla de teléfono */
export function useMobileUi() {
  return useSyncExternalStore(subscribe, isMobileUi, () => false)
}

/** Pone/quita la clase `is-mobile-app` del documento (los estilos móviles cuelgan de ella) */
export function syncMobileClass() {
  if (!mq) return
  const apply = () => document.documentElement.classList.toggle('is-mobile-app', mq.matches)
  apply()
  mq.addEventListener('change', apply)
}
