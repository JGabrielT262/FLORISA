import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'

/** Pide permiso de ubicación (en Android muestra el diálogo del sistema). */
export async function ensureLocationPermission() {
  if (!Capacitor.isNativePlatform()) return true
  try {
    let status = await Geolocation.checkPermissions()
    if (status.location === 'granted' || status.coarseLocation === 'granted') return true
    status = await Geolocation.requestPermissions()
    return status.location === 'granted' || status.coarseLocation === 'granted'
  } catch {
    return false
  }
}

/** Posición actual del dispositivo (nativo o navegador). */
export async function getDevicePosition(): Promise<{ lat: number; lng: number } | null> {
  const allowed = await ensureLocationPermission()
  if (!allowed) return null
  try {
    if (Capacitor.isNativePlatform()) {
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 60_000,
      })
      return { lat: pos.coords.latitude, lng: pos.coords.longitude }
    }
    if (!navigator.geolocation) return null
    const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 60_000,
      })
    })
    return { lat: pos.coords.latitude, lng: pos.coords.longitude }
  } catch {
    return null
  }
}
