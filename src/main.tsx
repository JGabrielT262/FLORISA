import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { syncMobileClass } from './mobile'

// Versión móvil (dev:mobile y APK) con pantalla de teléfono: activa sus estilos propios
syncMobileClass()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
