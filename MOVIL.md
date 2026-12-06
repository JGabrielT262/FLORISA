# Florisa · App móvil (Android)

La app móvil es la misma app web empaquetada con Capacitor. Su diseño propio
(estados, perfil con actividad, campana) **solo** se activa en la versión móvil con
pantalla de teléfono: la versión de escritorio no cambia.

## Trabajar en ella

```
npm run dev:mobile
```

- En la PC: http://localhost:5190 (pon la ventana en tamaño teléfono).
- En tu celular (mismo Wi-Fi): http://IP-DE-TU-PC:5190
- Usa su propio servidor en el puerto 3011, así no choca con `npm run dev` (3001/5173).

## Compilar el APK

```
npm run apk
```

El APK queda en `android/app/build/outputs/apk/debug/app-debug.apk`.
La app instalada usa el servidor publicado (`VITE_API_URL` en `.env.apk`).

## Historial y notificaciones

- **Historial (Perfil → Actividad):** quién inició sesión, abrió un álbum, vio un recuerdo,
  subió, editó o borró algo, o se unió. Solo se ve la actividad de las personas con las que
  compartes álbumes.
- **Notificaciones con la app abierta o en segundo plano:** funcionan ya. Cuando alguien sube
  una foto o se une a un álbum compartido, llega una notificación nativa de Android.
- **Notificaciones con la app cerrada (push):** necesitan Firebase (gratis). Pasos:
  1. Entra a https://console.firebase.google.com y crea un proyecto (p. ej. "Florisa").
  2. Agrega una app **Android** con el paquete `app.florisa.mobile`.
  3. Descarga `google-services.json` y ponlo en `android/app/google-services.json`.
  4. En `.env.apk` cambia `VITE_PUSH=0` por `VITE_PUSH=1`.
  5. En Firebase → Configuración del proyecto → Cuentas de servicio → *Generar nueva clave
     privada*. Copia el contenido de ese JSON en la variable de entorno
     `FCM_SERVICE_ACCOUNT` del servidor (Vercel → Settings → Environment Variables).
     **Nunca** subas ese archivo al repositorio.
  6. Vuelve a publicar el servidor y compila el APK (`npm run apk`).
