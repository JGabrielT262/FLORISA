// Servidor para la versión móvil en desarrollo: puerto 3011 para no chocar con `npm run dev` (3001)
process.env.PORT = process.env.MOBILE_API_PORT || '3011'
await import('./index.ts')
