import { Capacitor, registerPlugin } from '@capacitor/core'

type PickResult =
  | { cancelled: true }
  | { cancelled: false; name: string; mimeType: string; data: string }

interface MediaExifPlugin {
  requestAccess(): Promise<{ granted: boolean }>
  pickMedia(): Promise<PickResult>
}

const MediaExif = registerPlugin<MediaExifPlugin>('MediaExif')

/** En Android abre el selector nativo y conserva el GPS EXIF de la foto. */
export async function pickVisualNative(): Promise<File | null> {
  if (!Capacitor.isNativePlatform()) return null
  try {
    await MediaExif.requestAccess()
    const res = await MediaExif.pickMedia()
    if (!res || res.cancelled) return null
    const bin = atob(res.data)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new File([bytes], res.name || 'foto.jpg', { type: res.mimeType || 'image/jpeg' })
  } catch {
    return null
  }
}

export function canPickVisualNative() {
  return Capacitor.isNativePlatform()
}
