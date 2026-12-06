import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    {
      // En la app Android, sin viewport-fit=cover: Android coloca la app entre la barra
      // de estado y los botones de navegación (no se mete debajo). La web no cambia.
      name: 'florisa-mobile-viewport',
      transformIndexHtml: (html) =>
        mode === 'apk' || mode === 'mobile' ? html.replace(', viewport-fit=cover', '') : html,
    },
  ],
  server: {
    proxy: {
      // la versión móvil usa su propio servidor (3011)
      '/api': `http://localhost:${process.env.API_PORT || (mode === 'mobile' ? 3011 : 3001)}`,
    },
  },
}))
