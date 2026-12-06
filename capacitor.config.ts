import type { CapacitorConfig } from '@capacitor/cli'

// App móvil de Florisa: empaqueta la misma app web (carpeta dist) como app Android.
const config: CapacitorConfig = {
  appId: 'app.florisa.mobile',
  appName: 'Florisa',
  webDir: 'dist',
  backgroundColor: '#fbf3fa',
  android: {
    allowMixedContent: false,
  },
  plugins: {
    // íconos oscuros en las barras del sistema (el fondo de la app es claro)
    SystemBars: {
      style: 'LIGHT',
      initialViewportFitValueHint: 'auto',
    },
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#fbf3fa',
      showSpinner: false,
    },
  },
}

export default config
