# Florisa

Universo de recuerdos con efecto glass. Cada usuario crea álbumes y comparte cada uno con un enlace de invitación propio; quien entra por ese enlace solo ve ese álbum.

## Ejecutar

```
npm install
npm run dev        # API (puerto 3001) + web (Vite, 5173)
```

`.env` necesita `DATABASE_URL` (Postgres) y `JWT_SECRET`. Al arrancar, la API actualiza el esquema sola (solo agrega columnas, no borra datos).

Producción: `npm run build` y luego `npm start`. La API sirve también la carpeta `dist`.

## Qué hay

- **Login / registro**: fondo 3D animado (aurora + figuras de cristal) con React Three Fiber.
- **Álbumes**: libros 3D que se abren al pasar el cursor; color, descripción y portada elegibles.
- **Recuerdos**: foto o video corto (hasta 90 s / 60 MB), título, descripción, fecha, ubicación (enlace a Google Maps) y canción opcional.
- **Vistas**: galería, carrusel 3D e historia (línea del tiempo).
- **Invitaciones**: `/?invite=CODIGO`. El dueño puede copiar o compartir el enlace, generar uno nuevo y quitar personas. Los invitados pueden subir recuerdos y editar solo los suyos.

`_respaldo_v1/` guarda la versión anterior del código.
