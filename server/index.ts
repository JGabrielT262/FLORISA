import 'dotenv/config'
import bcrypt from 'bcryptjs'
import cors from 'cors'
import express, { type NextFunction, type Request, type Response } from 'express'
import jwt from 'jsonwebtoken'
import multer from 'multer'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'

const { Pool } = pg
const PORT = Number(process.env.PORT || 3001)
const JWT_SECRET = process.env.JWT_SECRET
const DATABASE_URL = process.env.DATABASE_URL

const onVercel = Boolean(process.env.VERCEL)

if (!DATABASE_URL || !JWT_SECRET) {
  console.error('Missing DATABASE_URL or JWT_SECRET in .env')
  if (!onVercel) process.exit(1)
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: DATABASE_URL?.includes('localhost') ? undefined : { rejectUnauthorized: false },
  // La base está lejos (cada viaje ~180 ms y abrir conexión ~1,3 s):
  // se mantienen abiertas en vez de cerrarlas a los 10 s
  // shortcut: en Vercel pocas conexiones (serverless), subir max si sale de Hobby
  max: onVercel ? 2 : 16,
  idleTimeoutMillis: onVercel ? 10_000 : 0,
  keepAlive: !onVercel,
  connectionTimeoutMillis: 20_000,
})
pool.on('error', (err) => console.warn('Conexión a la base reiniciada:', err.message))

/** Abre varias conexiones de antemano y las mantiene vivas. */
function warmPool(n = 6) {
  return Promise.all(Array.from({ length: n }, () => pool.query('SELECT 1').catch(() => null)))
}
if (!onVercel) setInterval(() => void warmPool(3), 4 * 60_000).unref()

/* ───────── Cachés en memoria (evitan viajes a la base) ───────── */

type CachedFile = { data: Buffer; mime: string; etag: string }
const MEDIA_BUDGET = Number(process.env.MEDIA_CACHE_MB || 256) * 1024 * 1024
const mediaCache = new Map<string, CachedFile>() // orden de inserción = LRU
let mediaBytes = 0

function mediaGet(key: string) {
  const hit = mediaCache.get(key)
  if (hit) {
    mediaCache.delete(key)
    mediaCache.set(key, hit)
  }
  return hit
}
function mediaPut(key: string, file: CachedFile) {
  mediaDrop(key)
  if (file.data.length > MEDIA_BUDGET / 4) return
  mediaCache.set(key, file)
  mediaBytes += file.data.length
  for (const [k, v] of mediaCache) {
    if (mediaBytes <= MEDIA_BUDGET) break
    mediaCache.delete(k)
    mediaBytes -= v.data.length
  }
}
function mediaDrop(key: string) {
  const old = mediaCache.get(key)
  if (old) {
    mediaCache.delete(key)
    mediaBytes -= old.data.length
  }
}
function forgetMemoryFiles(id: string) {
  for (const k of ['photo', 'video', 'music', 'thumb']) mediaDrop(`m:${id}:${k}`)
}

// Permisos: quién es miembro de qué álbum (se borra ante cualquier cambio de miembros)
const roleCache = new Map<string, { role: Role | null; perms: Perms; at: number }>()

/* Qué puede hacer cada invitado: subir recuerdos, y editar/borrar nada, solo lo suyo o todo */
type Scope = 'none' | 'own' | 'all'
type Perms = { upload: boolean; edit: Scope; delete: Scope }
const DEFAULT_PERMS: Perms = { upload: true, edit: 'own', delete: 'own' }
const OWNER_PERMS: Perms = { upload: true, edit: 'all', delete: 'all' }
const SCOPES = ['none', 'own', 'all'] as const
function readPerms(v: unknown): Perms {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const scope = (x: unknown, d: Scope) => (SCOPES.includes(x as Scope) ? (x as Scope) : d)
  return {
    upload: typeof o.upload === 'boolean' ? o.upload : DEFAULT_PERMS.upload,
    edit: scope(o.edit, DEFAULT_PERMS.edit),
    delete: scope(o.delete, DEFAULT_PERMS.delete),
  }
}
const allows = (scope: Scope, mine: boolean) => scope === 'all' || (scope === 'own' && mine)
const ROLE_TTL = 5 * 60_000
function forgetRoles() {
  roleCache.clear()
}
// A qué álbum pertenece cada recuerdo (no cambia nunca)
const memoryOwner = new Map<string, { album_id: string; created_by: string }>()

/* ───────────────────────── Esquema ───────────────────────── */

const ROLES = ['owner', 'partner', 'family', 'friend'] as const
const JOIN_ROLES = ['partner', 'family', 'friend'] as const
const COLORS = ['rose', 'lavender', 'ocean', 'gold', 'mint', 'sunset'] as const
const KINDS = ['couple', 'family', 'friends', 'other'] as const
const DETAIL_KEYS = [
  'partner_a', 'partner_b', 'how_met', 'our_song', 'first_place',
  'group_name', 'motto', 'surname', 'origin', 'nickname',
] as const

type Role = (typeof ROLES)[number]

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS albums (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      invite_code TEXT NOT NULL UNIQUE,
      created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE albums ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
    ALTER TABLE albums ADD COLUMN IF NOT EXISTS color TEXT NOT NULL DEFAULT 'rose';
    ALTER TABLE albums ADD COLUMN IF NOT EXISTS cover_memory_id UUID;

    CREATE TABLE IF NOT EXISTS album_members (
      album_id UUID NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      PRIMARY KEY (album_id, user_id)
    );
    ALTER TABLE album_members ADD COLUMN IF NOT EXISTS joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    ALTER TABLE album_members ADD COLUMN IF NOT EXISTS perms JSONB;
    ALTER TABLE albums ADD COLUMN IF NOT EXISTS invite_perms JSONB;
    ALTER TABLE album_members DROP CONSTRAINT IF EXISTS album_members_role_check;
    ALTER TABLE album_members ADD CONSTRAINT album_members_role_check
      CHECK (role IN ('owner', 'partner', 'family', 'friend'));

    CREATE TABLE IF NOT EXISTS memories (
      id UUID PRIMARY KEY,
      album_id UUID NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
      created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      memory_date DATE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS x REAL;
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS y REAL;
    ALTER TABLE memories ALTER COLUMN x DROP NOT NULL;
    ALTER TABLE memories ALTER COLUMN y DROP NOT NULL;
    ALTER TABLE memories ALTER COLUMN title SET DEFAULT '';
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS location TEXT NOT NULL DEFAULT '';
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS music_title TEXT NOT NULL DEFAULT '';
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS photo BYTEA;
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS photo_mime TEXT;
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS video BYTEA;
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS video_mime TEXT;
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS music BYTEA;
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS music_mime TEXT;
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS music_start REAL NOT NULL DEFAULT 0;
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS thumb BYTEA;
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS thumb_mime TEXT;
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
    ALTER TABLE memories ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;

    CREATE INDEX IF NOT EXISTS memories_album_idx ON memories(album_id);
    CREATE INDEX IF NOT EXISTS album_members_user_idx ON album_members(user_id);

    ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS birthday DATE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar BYTEA;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_mime TEXT;

    ALTER TABLE albums ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'other';
    ALTER TABLE albums ADD COLUMN IF NOT EXISTS start_date DATE;
    ALTER TABLE albums ADD COLUMN IF NOT EXISTS details JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE albums ADD COLUMN IF NOT EXISTS cover BYTEA;
    ALTER TABLE albums ADD COLUMN IF NOT EXISTS cover_mime TEXT;

    CREATE TABLE IF NOT EXISTS family_members (
      id UUID PRIMARY KEY,
      album_id UUID NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
      parent_id UUID REFERENCES family_members(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      relation TEXT NOT NULL DEFAULT '',
      partner_name TEXT NOT NULL DEFAULT '',
      birth_date DATE,
      death_date DATE,
      note TEXT NOT NULL DEFAULT '',
      photo BYTEA,
      photo_mime TEXT,
      created_by UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS family_members_album_idx ON family_members(album_id);

    -- Historial: qué hizo cada persona en los álbumes compartidos
    CREATE TABLE IF NOT EXISTS activity (
      id BIGSERIAL PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      album_id UUID REFERENCES albums(id) ON DELETE CASCADE,
      memory_id UUID,
      kind TEXT NOT NULL,
      meta JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS activity_album_idx ON activity(album_id, id DESC);
    CREATE INDEX IF NOT EXISTS activity_user_idx ON activity(user_id, id DESC);

    -- Teléfonos que reciben notificaciones (app Android)
    CREATE TABLE IF NOT EXISTS push_tokens (
      token TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      platform TEXT NOT NULL DEFAULT 'android',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS push_tokens_user_idx ON push_tokens(user_id);

    -- Invitar a "todo mi contenido": un enlace por persona que da acceso a todos sus álbumes (también los futuros)
    CREATE TABLE IF NOT EXISTS account_invites (
      owner_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      code TEXT NOT NULL UNIQUE,
      perms JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS account_shares (
      owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      member_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'family',
      perms JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (owner_id, member_id)
    );
  `)
}

/* ───────────────────────── Utilidades ───────────────────────── */

const MB = 1024 * 1024

const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  heic: 'image/heic', heif: 'image/heif', avif: 'image/avif',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4v: 'video/x-m4v', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg',
  oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
}

/** Tipo real del archivo: el que manda el navegador o, si viene genérico, el de su extensión. */
function realMime(file: { mimetype: string; originalname: string }) {
  if (file.mimetype && file.mimetype !== 'application/octet-stream') return file.mimetype
  const ext = file.originalname.split('.').pop()?.toLowerCase() ?? ''
  return EXT_MIME[ext] ?? file.mimetype
}

const FIELD_KIND: Record<string, string> = {
  photo: 'image/',
  thumb: 'image/',
  cover: 'image/',
  avatar: 'image/',
  video: 'video/',
  music: 'audio/',
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 60 * MB, files: 4 },
  fileFilter: (_req, file, cb) => {
    file.mimetype = realMime(file)
    const prefix = FIELD_KIND[file.fieldname]
    if (prefix && file.mimetype.startsWith(prefix)) cb(null, true)
    else cb(new HttpError(400, `Archivo no permitido en “${file.fieldname}”`))
  },
})
const mediaUpload = upload.fields([
  { name: 'photo', maxCount: 1 },
  { name: 'video', maxCount: 1 },
  { name: 'music', maxCount: 1 },
  { name: 'thumb', maxCount: 1 },
])

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

type AuthedRequest = Request & { userId?: string }

function signToken(userId: string) {
  return jwt.sign({ sub: userId }, JWT_SECRET!, { expiresIn: '30d' })
}

function auth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No autenticado' })
    return
  }
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET!) as { sub: string }
    req.userId = payload.sub
    next()
  } catch {
    res.status(401).json({ error: 'Tu sesión expiró, vuelve a entrar' })
  }
}

function newInviteCode() {
  // 10 caracteres sin ambigüedades (sin 0/O/1/I)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.randomBytes(10)
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

function str(v: unknown, max = 2000) {
  return String(v ?? '')
    .trim()
    .slice(0, max)
}

function isUuid(v: string) {
  return /^[0-9a-f-]{36}$/i.test(v)
}

function isDate(v: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(v)
}

async function memberAccess(userId: string, albumId: string) {
  if (!isUuid(albumId)) return { role: null, perms: DEFAULT_PERMS }
  const key = `${userId}:${albumId}`
  const hit = roleCache.get(key)
  if (hit && Date.now() - hit.at < ROLE_TTL) return hit
  const { rows } = await pool.query(
    `SELECT role, perms FROM album_members WHERE album_id = $1 AND user_id = $2`,
    [albumId, userId],
  )
  const role = (rows[0]?.role as Role | undefined) ?? null
  const perms = role === 'owner' ? OWNER_PERMS : readPerms(rows[0]?.perms)
  const entry = { role, perms, at: Date.now() }
  roleCache.set(key, entry)
  return entry
}

async function membership(userId: string, albumId: string) {
  return (await memberAccess(userId, albumId)).role
}

async function requireMember(userId: string, albumId: string) {
  const role = await membership(userId, albumId)
  if (!role) throw new HttpError(404, 'Álbum no encontrado')
  return role
}

async function requireOwner(userId: string, albumId: string) {
  const role = await requireMember(userId, albumId)
  if (role !== 'owner') throw new HttpError(403, 'Solo quien creó el álbum puede hacer esto')
}

/** Alguien entró a un álbum con la invitación: queda en el historial y se avisa a los demás */
async function onJoined(userId: string, albumId: string) {
  await logActivity(userId, 'join', albumId)
  const [who, album] = await Promise.all([nameOf(userId), albumNameOf(albumId)])
  await notifySoon(albumId, userId, `${who} se unió a ${album}`, 'Ya pueden ver y guardar recuerdos juntos 💞', {
    albumId,
    kind: 'join',
  })
}

/** Enlace de "todo mi contenido": queda compartido todo (también lo que se cree después) */
async function joinAccountByCode(userId: string, code: string, role: Role) {
  const { rows } = await pool.query(`SELECT owner_id, perms FROM account_invites WHERE code = $1`, [code])
  const ownerId = rows[0]?.owner_id as string | undefined
  if (!ownerId) return undefined
  if (ownerId === userId) throw new HttpError(400, 'Este es tu propio enlace')
  const perms = JSON.stringify(readPerms(rows[0]?.perms))
  await pool.query(
    `INSERT INTO account_shares (owner_id, member_id, role, perms) VALUES ($1, $2, $3, $4)
     ON CONFLICT (owner_id, member_id) DO UPDATE SET perms = EXCLUDED.perms`,
    [ownerId, userId, role, perms],
  )
  const { rows: added } = await pool.query(
    `INSERT INTO album_members (album_id, user_id, role, perms)
     SELECT a.id, $2, $3, $4 FROM albums a WHERE a.created_by = $1
     ON CONFLICT (album_id, user_id) DO NOTHING
     RETURNING album_id`,
    [ownerId, userId, role, perms],
  )
  forgetRoles()
  for (const r of added) void onJoined(userId, r.album_id).catch(() => {})
  const { rows: first } = await pool.query(
    `SELECT id FROM albums WHERE created_by = $1 ORDER BY created_at DESC LIMIT 1`,
    [ownerId],
  )
  return { albumId: (first[0]?.id as string | undefined) ?? null, all: true as const }
}

async function addMemberByCode(userId: string, code: string, roleIn: unknown) {
  const role = JOIN_ROLES.includes(roleIn as (typeof JOIN_ROLES)[number])
    ? (roleIn as Role)
    : 'partner'
  const { rows } = await pool.query(`SELECT id, invite_perms FROM albums WHERE invite_code = $1`, [
    code.trim().toUpperCase(),
  ])
  const albumId = rows[0]?.id as string | undefined
  if (!albumId) {
    const all = await joinAccountByCode(userId, code.trim().toUpperCase(), role)
    if (all) return all.albumId
    throw new HttpError(404, 'Esta invitación ya no es válida')
  }
  // Quien entra con el enlace recibe los permisos que el dueño eligió para la invitación
  await pool.query(
    `INSERT INTO album_members (album_id, user_id, role, perms) VALUES ($1, $2, $3, $4)
     ON CONFLICT (album_id, user_id) DO NOTHING`,
    [albumId, userId, role, JSON.stringify(readPerms(rows[0]?.invite_perms))],
  )
  forgetRoles()
  return albumId
}

function fileFrom(req: Request, name: string) {
  const files = req.files
  if (!files || Array.isArray(files)) return undefined
  return files[name]?.[0]
}

const MEMORY_COLUMNS = `
  m.id, m.album_id, m.title, m.note, m.location, m.music_title, m.music_start, m.lat, m.lng,
  m.memory_date::text AS date,
  (m.photo IS NOT NULL) AS has_photo,
  (m.video IS NOT NULL) AS has_video,
  (m.music IS NOT NULL) AS has_music,
  (m.thumb IS NOT NULL OR m.photo IS NOT NULL) AS has_thumb,
  m.created_by, m.created_at, u.name AS author_name,
  (u.avatar IS NOT NULL) AS author_has_avatar, COALESCE(octet_length(u.avatar), 0) AS author_avatar_v`

async function memoryById(id: string) {
  const { rows } = await pool.query(
    `SELECT ${MEMORY_COLUMNS} FROM memories m JOIN users u ON u.id = m.created_by WHERE m.id = $1`,
    [id],
  )
  return rows[0]
}

/* ───────────────────────── Historial y notificaciones ───────────────────────── */

type ActivityKind = 'login' | 'open_app' | 'open_album' | 'view_memory' | 'upload' | 'edit' | 'delete' | 'join'

/** Acciones de "ver": se guardan como mucho una vez cada 20 min por persona y destino */
const QUIET_KINDS = new Set<ActivityKind>(['open_app', 'open_album', 'view_memory'])
const QUIET_MS = 20 * 60 * 1000
const recentSeen = new Map<string, number>()

async function logActivity(
  userId: string,
  kind: ActivityKind,
  albumId: string | null = null,
  memoryId: string | null = null,
  meta: Record<string, unknown> = {},
) {
  try {
    if (QUIET_KINDS.has(kind)) {
      const key = `${userId}:${kind}:${albumId}:${memoryId}`
      const last = recentSeen.get(key)
      if (last && Date.now() - last < QUIET_MS) return
      recentSeen.set(key, Date.now())
      if (recentSeen.size > 5000) recentSeen.clear()
      // también entre instancias (Vercel): no repetir si ya hay una igual reciente
      await pool.query(
        `INSERT INTO activity (user_id, kind, album_id, memory_id, meta)
         SELECT $1, $2, $3, $4, $5
         WHERE NOT EXISTS (
           SELECT 1 FROM activity WHERE user_id = $1 AND kind = $2
             AND album_id IS NOT DISTINCT FROM $3::uuid AND memory_id IS NOT DISTINCT FROM $4::uuid
             AND created_at > NOW() - INTERVAL '20 minutes')`,
        [userId, kind, albumId, memoryId, JSON.stringify(meta)],
      )
      return
    }
    await pool.query(
      `INSERT INTO activity (user_id, kind, album_id, memory_id, meta) VALUES ($1, $2, $3, $4, $5)`,
      [userId, kind, albumId, memoryId, JSON.stringify(meta)],
    )
  } catch (err) {
    console.warn('No se pudo guardar la actividad:', err)
  }
}

/* Notificaciones push (Firebase Cloud Messaging). Se activan al definir FCM_SERVICE_ACCOUNT
   (el JSON de la cuenta de servicio de Firebase, tal cual o en base64). */
type FcmAccount = { project_id: string; client_email: string; private_key: string }
let fcmAccount: FcmAccount | null | undefined
function readFcmAccount() {
  if (fcmAccount !== undefined) return fcmAccount
  const raw = process.env.FCM_SERVICE_ACCOUNT?.trim()
  fcmAccount = null
  if (raw) {
    try {
      fcmAccount = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')) as FcmAccount
    } catch {
      console.warn('FCM_SERVICE_ACCOUNT no es un JSON válido: notificaciones push desactivadas')
    }
  }
  return fcmAccount
}

let fcmToken: { value: string; exp: number } | null = null
async function fcmAccessToken(acc: FcmAccount) {
  if (fcmToken && fcmToken.exp > Date.now() + 60_000) return fcmToken.value
  const now = Math.floor(Date.now() / 1000)
  const assertion = jwt.sign(
    {
      iss: acc.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    },
    acc.private_key,
    { algorithm: 'RS256' },
  )
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  })
  const j = (await r.json()) as { access_token?: string; expires_in?: number }
  if (!j.access_token) throw new Error('Firebase no entregó el token de acceso')
  fcmToken = { value: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 }
  return fcmToken.value
}

/** Avisa a los demás miembros del álbum (no a quien hizo la acción) */
async function notifyAlbum(albumId: string, actorId: string, title: string, body: string, data: Record<string, string>) {
  const acc = readFcmAccount()
  if (!acc) return
  const { rows } = await pool.query(
    `SELECT t.token FROM push_tokens t
     JOIN album_members m ON m.user_id = t.user_id AND m.album_id = $1
     WHERE t.user_id <> $2`,
    [albumId, actorId],
  )
  if (!rows.length) return
  const access = await fcmAccessToken(acc)
  await Promise.all(
    rows.map(async ({ token }: { token: string }) => {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${acc.project_id}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: {
            token,
            notification: { title, body },
            data,
            android: { priority: 'high', notification: { channel_id: 'florisa', color: '#d63f7b', sound: 'default' } },
          },
        }),
      })
      // teléfono que ya no existe o desinstaló la app: se olvida
      if (r.status === 404 || r.status === 400) await pool.query(`DELETE FROM push_tokens WHERE token = $1`, [token])
    }),
  )
}

/** Lanza la notificación sin hacer esperar más de 2.5 s a quien subió */
async function notifySoon(albumId: string, actorId: string, title: string, body: string, data: Record<string, string>) {
  const job = notifyAlbum(albumId, actorId, title, body, data).catch((err) => console.warn('Push falló:', err))
  await Promise.race([job, new Promise((r) => setTimeout(r, 2500))])
}

async function nameOf(userId: string) {
  const { rows } = await pool.query(`SELECT name FROM users WHERE id = $1`, [userId])
  return String(rows[0]?.name ?? 'Alguien').split(' ')[0]!
}

async function albumNameOf(albumId: string) {
  const { rows } = await pool.query(`SELECT name FROM albums WHERE id = $1`, [albumId])
  return String(rows[0]?.name ?? 'tu álbum')
}

/* ───────────────────────── App ───────────────────────── */

const app = express()
app.use(cors())
app.use(express.json({ limit: '1mb' }))

app.get('/api/health', async (_req, res) => {
  await pool.query('SELECT 1')
  res.json({ ok: true, app: 'florisa' })
})

/* Auth */

app.post('/api/auth/register', async (req, res) => {
  const email = str(req.body.email, 200).toLowerCase()
  const password = String(req.body.password ?? '')
  const name = str(req.body.name, 80)
  const inviteCode = str(req.body.inviteCode, 40)

  if (!email || !password || !name) throw new HttpError(400, 'Nombre, correo y contraseña son obligatorios')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Ese correo no parece válido')
  if (password.length < 6) throw new HttpError(400, 'La contraseña debe tener al menos 6 caracteres')

  const existing = await pool.query(`SELECT id FROM users WHERE email = $1`, [email])
  if (existing.rowCount) throw new HttpError(409, 'Ese correo ya está registrado, mejor entra')

  const userId = crypto.randomUUID()
  const hash = await bcrypt.hash(password, 10)
  await pool.query(`INSERT INTO users (id, email, password_hash, name) VALUES ($1, $2, $3, $4)`, [
    userId,
    email,
    hash,
    name,
  ])

  const joinedAlbumId = inviteCode ? await addMemberByCode(userId, inviteCode, req.body.role) : null
  if (joinedAlbumId) await onJoined(userId, joinedAlbumId)

  res.status(201).json({ token: signToken(userId), user: { id: userId, email, name }, joinedAlbumId })
})

app.post('/api/auth/login', async (req, res) => {
  const email = str(req.body.email, 200).toLowerCase()
  const password = String(req.body.password ?? '')
  const inviteCode = str(req.body.inviteCode, 40)
  const { rows } = await pool.query(
    `SELECT id, email, name, password_hash FROM users WHERE email = $1`,
    [email],
  )
  const user = rows[0] as { id: string; email: string; name: string; password_hash: string } | undefined
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HttpError(401, 'Correo o contraseña incorrectos')
  }
  const joinedAlbumId = inviteCode ? await addMemberByCode(user.id, inviteCode, req.body.role) : null
  if (joinedAlbumId) await onJoined(user.id, joinedAlbumId)
  void logActivity(user.id, 'login')
  res.json({
    token: signToken(user.id),
    user: { id: user.id, email: user.email, name: user.name },
    joinedAlbumId,
  })
})

const USER_COLUMNS = `id, email, name, bio, birthday::text AS birthday, created_at,
  (avatar IS NOT NULL) AS has_avatar, COALESCE(octet_length(avatar), 0) AS avatar_v`

async function userById(id: string) {
  const { rows } = await pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id])
  return rows[0]
}

app.get('/api/me', auth, async (req: AuthedRequest, res) => {
  const user = await userById(req.userId!)
  if (!user) throw new HttpError(401, 'Usuario no encontrado')
  void logActivity(req.userId!, 'open_app')
  res.json({ user })
})

app.get('/api/me/stats', auth, async (req: AuthedRequest, res) => {
  const { rows } = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM album_members WHERE user_id = $1) AS albums,
       (SELECT COUNT(*)::int FROM album_members WHERE user_id = $1 AND role = 'owner') AS own_albums,
       (SELECT COUNT(*)::int FROM memories WHERE created_by = $1) AS memories,
       (SELECT COUNT(*)::int FROM memories WHERE created_by = $1 AND video IS NOT NULL) AS videos,
       (SELECT COUNT(DISTINCT m2.user_id)::int FROM album_members m1
          JOIN album_members m2 ON m2.album_id = m1.album_id AND m2.user_id <> $1
          WHERE m1.user_id = $1) AS people,
       (SELECT COUNT(DISTINCT NULLIF(location, ''))::int FROM memories WHERE created_by = $1) AS places`,
    [req.userId],
  )
  res.json(rows[0])
})

const avatarUpload = upload.fields([{ name: 'avatar', maxCount: 1 }])

app.patch('/api/me', auth, avatarUpload, async (req: AuthedRequest, res) => {
  const name = str(req.body.name, 80)
  const bio = req.body.bio === undefined ? null : str(req.body.bio, 300)
  const birthday = req.body.birthday === undefined ? undefined : str(req.body.birthday, 10)
  if (birthday && !isDate(birthday)) throw new HttpError(400, 'Fecha de cumpleaños inválida')
  const avatar = fileFrom(req, 'avatar')
  const removeAvatar = req.body.remove_avatar === '1'
  await pool.query(
    `UPDATE users SET
       name = COALESCE(NULLIF($2, ''), name),
       bio = COALESCE($3, bio),
       birthday = CASE WHEN $4::boolean THEN $5::date ELSE birthday END,
       avatar = CASE WHEN $6::boolean THEN NULL WHEN $7::bytea IS NOT NULL THEN $7 ELSE avatar END,
       avatar_mime = CASE WHEN $6::boolean THEN NULL WHEN $7::bytea IS NOT NULL THEN $8 ELSE avatar_mime END
     WHERE id = $1`,
    [
      req.userId,
      name,
      bio,
      birthday !== undefined,
      birthday || null,
      removeAvatar,
      avatar?.buffer ?? null,
      avatar?.mimetype ?? null,
    ],
  )
  res.json({ user: await userById(req.userId!) })
})

app.post('/api/me/password', auth, async (req: AuthedRequest, res) => {
  const current = String(req.body.current ?? '')
  const next = String(req.body.next ?? '')
  if (next.length < 6) throw new HttpError(400, 'La nueva contraseña debe tener al menos 6 caracteres')
  const { rows } = await pool.query(`SELECT password_hash FROM users WHERE id = $1`, [req.userId])
  if (!rows[0] || !(await bcrypt.compare(current, rows[0].password_hash))) {
    throw new HttpError(400, 'La contraseña actual no es correcta')
  }
  await pool.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [req.userId, await bcrypt.hash(next, 10)])
  res.json({ ok: true })
})

app.get('/api/users/:id/avatar', auth, async (req: AuthedRequest, res) => {
  const id = str(req.params.id, 40)
  if (!isUuid(id)) throw new HttpError(404, 'No encontrado')
  const { rows } = await pool.query(
    `SELECT avatar, avatar_mime FROM users u
     WHERE u.id = $1 AND avatar IS NOT NULL AND (
       u.id = $2 OR EXISTS (
         SELECT 1 FROM album_members a1 JOIN album_members a2 ON a2.album_id = a1.album_id
         WHERE a1.user_id = $2 AND a2.user_id = $1))`,
    [id, req.userId],
  )
  if (!rows[0]) throw new HttpError(404, 'Sin foto')
  res.setHeader('Content-Type', rows[0].avatar_mime || 'image/jpeg')
  res.setHeader('Cache-Control', 'private, max-age=86400')
  res.send(rows[0].avatar)
})

/* Invitaciones */

app.get('/api/invites/:code', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT a.name, a.color, a.kind, u.name AS owner_name,
            (SELECT COUNT(*)::int FROM album_members WHERE album_id = a.id) AS member_count,
            (SELECT COUNT(*)::int FROM memories WHERE album_id = a.id) AS memory_count
     FROM albums a JOIN users u ON u.id = a.created_by
     WHERE a.invite_code = $1`,
    [str(req.params.code, 40).toUpperCase()],
  )
  if (rows[0]) return res.json(rows[0])
  // ¿es un enlace de "todo mi contenido"?
  const { rows: acc } = await pool.query(
    `SELECT u.name AS owner_name,
            (SELECT COUNT(*)::int FROM albums WHERE created_by = ai.owner_id) AS album_count,
            (SELECT COUNT(*)::int FROM memories m JOIN albums a ON a.id = m.album_id WHERE a.created_by = ai.owner_id) AS memory_count,
            (SELECT COUNT(*)::int FROM account_shares WHERE owner_id = ai.owner_id) + 1 AS member_count
     FROM account_invites ai JOIN users u ON u.id = ai.owner_id
     WHERE ai.code = $1`,
    [str(req.params.code, 40).toUpperCase()],
  )
  if (!acc[0]) throw new HttpError(404, 'Esta invitación ya no es válida')
  res.json({ ...acc[0], name: `Todo el contenido de ${acc[0].owner_name}`, color: 'rose', kind: 'other', scope: 'all' })
})

app.post('/api/invites/:code/accept', auth, async (req: AuthedRequest, res) => {
  const code = str(req.params.code, 40)
  const { rows } = await pool.query(`SELECT 1 FROM albums WHERE invite_code = $1`, [code.trim().toUpperCase()])
  const albumId = await addMemberByCode(req.userId!, code, req.body.role)
  // el enlace de un álbum avisa aquí; el de "todo" ya avisó por cada álbum
  if (rows[0] && albumId) await onJoined(req.userId!, albumId)
  res.json({ albumId })
})

/* Compartir todo mi contenido y administrar a las personas */

async function accountInvite(ownerId: string) {
  const { rows } = await pool.query(`SELECT code, perms FROM account_invites WHERE owner_id = $1`, [ownerId])
  if (rows[0]) return { code: rows[0].code as string, perms: readPerms(rows[0].perms) }
  const code = newInviteCode()
  await pool.query(
    `INSERT INTO account_invites (owner_id, code, perms) VALUES ($1, $2, $3) ON CONFLICT (owner_id) DO NOTHING`,
    [ownerId, code, JSON.stringify(DEFAULT_PERMS)],
  )
  return accountInvite(ownerId)
}

app.get('/api/me/share', auth, async (req: AuthedRequest, res) => {
  res.json(await accountInvite(req.userId!))
})

app.post('/api/me/share/regenerate', auth, async (req: AuthedRequest, res) => {
  await accountInvite(req.userId!)
  const code = newInviteCode()
  await pool.query(`UPDATE account_invites SET code = $2 WHERE owner_id = $1`, [req.userId, code])
  res.json(await accountInvite(req.userId!))
})

app.put('/api/me/share/perms', auth, async (req: AuthedRequest, res) => {
  await accountInvite(req.userId!)
  const perms = readPerms(req.body)
  await pool.query(`UPDATE account_invites SET perms = $2 WHERE owner_id = $1`, [req.userId, JSON.stringify(perms)])
  res.json(perms)
})

/** Todas las personas que ven mis álbumes, con qué ve cada una y sus permisos */
app.get('/api/me/people', auth, async (req: AuthedRequest, res) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.name, (u.avatar IS NOT NULL) AS has_avatar, COALESCE(octet_length(u.avatar), 0) AS avatar_v,
            s.perms AS all_perms, (s.member_id IS NOT NULL) AS has_all,
            COALESCE(json_agg(json_build_object(
              'album_id', a.id, 'name', a.name, 'color', a.color, 'kind', a.kind,
              'role', m.role, 'perms', m.perms, 'joined_at', m.joined_at
            ) ORDER BY a.created_at DESC) FILTER (WHERE a.id IS NOT NULL), '[]') AS albums
     FROM users u
     LEFT JOIN account_shares s ON s.owner_id = $1 AND s.member_id = u.id
     LEFT JOIN album_members m ON m.user_id = u.id AND m.role <> 'owner'
       AND m.album_id IN (SELECT id FROM albums WHERE created_by = $1)
     LEFT JOIN albums a ON a.id = m.album_id
     WHERE u.id <> $1 AND (s.member_id IS NOT NULL OR m.album_id IS NOT NULL)
     GROUP BY u.id, s.perms, s.member_id
     ORDER BY u.name`,
    [req.userId],
  )
  res.json(
    rows.map((r) => ({
      ...r,
      all_perms: r.has_all ? readPerms(r.all_perms) : null,
      albums: (r.albums as { perms: unknown }[]).map((a) => ({ ...a, perms: readPerms(a.perms) })),
    })),
  )
})

/** Cambia los permisos de una persona: en un álbum (albumId) o en todo mi contenido */
app.patch('/api/me/people/:userId', auth, async (req: AuthedRequest, res) => {
  const target = str(req.params.userId, 40)
  const albumId = req.body.albumId ? str(req.body.albumId, 40) : null
  const perms = JSON.stringify(readPerms(req.body.perms))
  if (albumId) {
    const { rowCount } = await pool.query(
      `UPDATE album_members SET perms = $3::jsonb
       WHERE album_id = $1 AND user_id = $2 AND role <> 'owner'
         AND album_id IN (SELECT id FROM albums WHERE created_by = $4)`,
      [albumId, target, perms, req.userId],
    )
    if (!rowCount) throw new HttpError(404, 'Esa persona no está en el álbum')
  } else {
    await pool.query(`UPDATE account_shares SET perms = $3::jsonb WHERE owner_id = $1 AND member_id = $2`, [
      req.userId,
      target,
      perms,
    ])
    await pool.query(
      `UPDATE album_members SET perms = $3::jsonb
       WHERE user_id = $2 AND role <> 'owner' AND album_id IN (SELECT id FROM albums WHERE created_by = $1)`,
      [req.userId, target, perms],
    )
  }
  forgetRoles()
  res.status(204).end()
})

/** Quita a una persona de un álbum (albumId) o de todo mi contenido */
app.delete('/api/me/people/:userId', auth, async (req: AuthedRequest, res) => {
  const target = str(req.params.userId, 40)
  const albumId = typeof req.query.albumId === 'string' ? str(req.query.albumId, 40) : null
  if (albumId) {
    await pool.query(
      `DELETE FROM album_members WHERE album_id = $1 AND user_id = $2 AND role <> 'owner'
         AND album_id IN (SELECT id FROM albums WHERE created_by = $3)`,
      [albumId, target, req.userId],
    )
  } else {
    await pool.query(`DELETE FROM account_shares WHERE owner_id = $1 AND member_id = $2`, [req.userId, target])
    await pool.query(
      `DELETE FROM album_members WHERE user_id = $2 AND role <> 'owner'
         AND album_id IN (SELECT id FROM albums WHERE created_by = $1)`,
      [req.userId, target],
    )
  }
  forgetRoles()
  res.status(204).end()
})

/* Álbumes */

const ALBUM_SUMMARY = `
  a.id, a.name, a.description, a.color, a.created_at, m.role,
  a.kind, a.start_date::text AS start_date, a.details,
  (a.cover IS NOT NULL) AS has_cover, COALESCE(octet_length(a.cover), 0) AS cover_v,
  u.name AS owner_name,
  (SELECT COUNT(*)::int FROM album_members WHERE album_id = a.id) AS member_count,
  (SELECT COUNT(*)::int FROM memories WHERE album_id = a.id) AS memory_count,
  (SELECT COUNT(*)::int FROM memories WHERE album_id = a.id AND video IS NOT NULL) AS video_count,
  (SELECT MIN(memory_date)::text FROM memories WHERE album_id = a.id) AS first_date,
  (SELECT MAX(memory_date)::text FROM memories WHERE album_id = a.id) AS last_date,
  -- La portada solo se elige a mano (nunca automática)
  (SELECT id FROM memories WHERE id = a.cover_memory_id AND album_id = a.id) AS cover_id,
  ARRAY(
    SELECT id FROM memories WHERE album_id = a.id AND (thumb IS NOT NULL OR photo IS NOT NULL)
    ORDER BY memory_date DESC, created_at DESC LIMIT 4
  ) AS preview_ids`

app.get('/api/albums', auth, async (req: AuthedRequest, res) => {
  const { rows } = await pool.query(
    `SELECT ${ALBUM_SUMMARY}
     FROM album_members m
     JOIN albums a ON a.id = m.album_id
     JOIN users u ON u.id = a.created_by
     WHERE m.user_id = $1
     ORDER BY a.created_at DESC`,
    [req.userId],
  )
  res.json(rows)
})

const albumUpload = upload.fields([{ name: 'cover', maxCount: 1 }])

function parseDetails(raw: unknown) {
  let obj: Record<string, unknown> = {}
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw)
    } catch {
      obj = {}
    }
  } else if (raw && typeof raw === 'object') obj = raw as Record<string, unknown>
  const out: Record<string, string> = {}
  for (const k of DETAIL_KEYS) {
    const v = str(obj[k], 300)
    if (v) out[k] = v
  }
  return out
}

function readAlbumFields(body: Record<string, unknown>) {
  const kind = KINDS.includes(body.kind as (typeof KINDS)[number]) ? (body.kind as string) : null
  const color = COLORS.includes(body.color as (typeof COLORS)[number]) ? (body.color as string) : null
  const startRaw = body.start_date === undefined ? undefined : str(body.start_date, 10)
  if (startRaw && !isDate(startRaw)) throw new HttpError(400, 'Fecha de inicio inválida')
  return {
    name: str(body.name, 80),
    description: body.description === undefined ? null : str(body.description, 400),
    kind,
    color,
    startDate: startRaw,
    details: body.details === undefined ? null : parseDetails(body.details),
  }
}

app.post('/api/albums', auth, albumUpload, async (req: AuthedRequest, res) => {
  const f = readAlbumFields(req.body)
  const cover = fileFrom(req, 'cover')
  const id = crypto.randomUUID()
  await pool.query(
    `INSERT INTO albums (id, name, description, color, kind, start_date, details, cover, cover_mime, invite_code, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      id,
      f.name || 'Nuestro álbum',
      f.description ?? '',
      f.color ?? 'rose',
      f.kind ?? 'other',
      f.startDate || null,
      JSON.stringify(f.details ?? {}),
      cover?.buffer ?? null,
      cover?.mimetype ?? null,
      newInviteCode(),
      req.userId,
    ],
  )
  await pool.query(`INSERT INTO album_members (album_id, user_id, role) VALUES ($1, $2, 'owner')`, [
    id,
    req.userId,
  ])
  // quienes tienen acceso a todo mi contenido ven también este álbum nuevo
  await pool.query(
    `INSERT INTO album_members (album_id, user_id, role, perms)
     SELECT $1, member_id, role, perms FROM account_shares WHERE owner_id = $2
     ON CONFLICT (album_id, user_id) DO NOTHING`,
    [id, req.userId],
  )
  forgetRoles()
  res.status(201).json({ id })
})

app.get('/api/albums/:id/cover', auth, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  await requireMember(req.userId!, albumId)
  const key = `cover:${albumId}`
  let file = mediaGet(key)
  if (!file) {
    const { rows } = await pool.query(`SELECT cover, cover_mime FROM albums WHERE id = $1`, [albumId])
    if (!rows[0]?.cover) throw new HttpError(404, 'Sin portada')
    file = { data: rows[0].cover, mime: rows[0].cover_mime || 'image/jpeg', etag: `"cover-${albumId}-${rows[0].cover.length}"` }
    mediaPut(key, file)
  }
  sendFile(req, res, file)
})

app.get('/api/albums/:id', auth, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  if (!isUuid(albumId)) throw new HttpError(404, 'Álbum no encontrado')
  // Álbum y miembros a la vez (un solo viaje); el JOIN ya comprueba que seas miembro
  const albumQ = pool.query(
    `SELECT ${ALBUM_SUMMARY}, a.invite_code, a.invite_perms, a.cover_memory_id, m.perms AS my_perms
     FROM albums a
     JOIN album_members m ON m.album_id = a.id AND m.user_id = $2
     JOIN users u ON u.id = a.created_by
     WHERE a.id = $1`,
    [albumId, req.userId],
  )
  const membersQ = pool.query(
    `SELECT u.id, u.name, m.role, m.perms, m.joined_at, (u.avatar IS NOT NULL) AS has_avatar,
            COALESCE(octet_length(u.avatar), 0) AS avatar_v,
            (SELECT COUNT(*)::int FROM memories x WHERE x.album_id = m.album_id AND x.created_by = u.id) AS memory_count
     FROM album_members m JOIN users u ON u.id = m.user_id
     WHERE m.album_id = $1
     ORDER BY (m.role = 'owner') DESC, m.joined_at ASC`,
    [albumId],
  )
  const [{ rows }, members] = await Promise.all([albumQ, membersQ])
  const album = rows[0]
  if (!album) throw new HttpError(404, 'Álbum no encontrado')
  const isOwner = album.role === 'owner'
  album.my_perms = isOwner ? OWNER_PERMS : readPerms(album.my_perms)
  if (isOwner) album.invite_perms = readPerms(album.invite_perms)
  else {
    delete album.invite_code
    delete album.invite_perms
  }
  for (const m of members.rows) m.perms = m.role === 'owner' ? OWNER_PERMS : readPerms(m.perms)
  void logActivity(req.userId!, 'open_album', albumId)
  res.json({ ...album, members: members.rows })
})

app.patch('/api/albums/:id', auth, albumUpload, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  await requireOwner(req.userId!, albumId)
  const f = readAlbumFields(req.body)
  const cover = fileFrom(req, 'cover')
  const coverMemory = req.body.coverMemoryId === undefined ? undefined : str(req.body.coverMemoryId, 40)
  if (coverMemory && !isUuid(coverMemory)) throw new HttpError(400, 'Portada inválida')
  const clearUpload = req.body.remove_cover === '1' || Boolean(coverMemory)
  await pool.query(
    `UPDATE albums SET
       name = COALESCE(NULLIF($2, ''), name),
       description = COALESCE($3, description),
       color = COALESCE($4, color),
       kind = COALESCE($5, kind),
       start_date = CASE WHEN $6::boolean THEN $7::date ELSE start_date END,
       details = COALESCE($8::jsonb, details),
       cover_memory_id = CASE WHEN $9::boolean THEN NULLIF($10, '')::uuid ELSE cover_memory_id END,
       cover = CASE WHEN $11::bytea IS NOT NULL THEN $11 WHEN $12::boolean THEN NULL ELSE cover END,
       cover_mime = CASE WHEN $11::bytea IS NOT NULL THEN $13 WHEN $12::boolean THEN NULL ELSE cover_mime END
     WHERE id = $1`,
    [
      albumId,
      f.name,
      f.description,
      f.color,
      f.kind,
      f.startDate !== undefined,
      f.startDate || null,
      f.details ? JSON.stringify(f.details) : null,
      coverMemory !== undefined,
      coverMemory ?? '',
      cover?.buffer ?? null,
      clearUpload,
      cover?.mimetype ?? null,
    ],
  )
  if (cover || clearUpload) mediaDrop(`cover:${albumId}`)
  res.json({ ok: true })
})

/* Árbol genealógico */

const FAMILY_COLUMNS = `id, parent_id, name, relation, partner_name, birth_date::text AS birth_date,
  death_date::text AS death_date, note, (photo IS NOT NULL) AS has_photo,
  COALESCE(octet_length(photo), 0) AS photo_v, created_by`

const familyUpload = upload.fields([{ name: 'photo', maxCount: 1 }])

function readFamilyFields(body: Record<string, unknown>) {
  const name = str(body.name, 80)
  if (!name) throw new HttpError(400, 'Escribe el nombre')
  const birth = str(body.birth_date, 10)
  const death = str(body.death_date, 10)
  if ((birth && !isDate(birth)) || (death && !isDate(death))) throw new HttpError(400, 'Fecha inválida')
  const parent = str(body.parent_id, 40)
  if (parent && !isUuid(parent)) throw new HttpError(400, 'Familiar inválido')
  return {
    name,
    relation: str(body.relation, 60),
    partner: str(body.partner_name, 80),
    birth: birth || null,
    death: death || null,
    note: str(body.note, 600),
    parent: parent || null,
  }
}

async function familyAccess(userId: string, memberId: string) {
  if (!isUuid(memberId)) throw new HttpError(404, 'No encontrado')
  const { rows } = await pool.query(
    `SELECT f.album_id, f.created_by, am.role FROM family_members f
     JOIN album_members am ON am.album_id = f.album_id AND am.user_id = $2
     WHERE f.id = $1`,
    [memberId, userId],
  )
  if (!rows[0]) throw new HttpError(404, 'No encontrado')
  return rows[0] as { album_id: string; created_by: string | null; role: Role }
}

async function checkParent(albumId: string, parentId: string | null, selfId?: string) {
  if (!parentId) return
  if (parentId === selfId) throw new HttpError(400, 'Una persona no puede ser su propio padre o madre')
  const { rowCount } = await pool.query(`SELECT 1 FROM family_members WHERE id = $1 AND album_id = $2`, [
    parentId,
    albumId,
  ])
  if (!rowCount) throw new HttpError(400, 'Ese familiar no está en este árbol')
  if (selfId) {
    // evitar ciclos: el nuevo padre no puede ser descendiente de esta persona
    const { rows } = await pool.query(
      `WITH RECURSIVE d AS (
         SELECT id FROM family_members WHERE parent_id = $1
         UNION SELECT f.id FROM family_members f JOIN d ON f.parent_id = d.id)
       SELECT 1 FROM d WHERE id = $2`,
      [selfId, parentId],
    )
    if (rows.length) throw new HttpError(400, 'Eso crearía un ciclo en el árbol')
  }
}

app.get('/api/albums/:id/family', auth, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  await requireMember(req.userId!, albumId)
  const { rows } = await pool.query(
    `SELECT ${FAMILY_COLUMNS} FROM family_members WHERE album_id = $1 ORDER BY birth_date NULLS LAST, created_at`,
    [albumId],
  )
  res.json(rows)
})

app.post('/api/albums/:id/family', auth, familyUpload, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  await requireMember(req.userId!, albumId)
  const f = readFamilyFields(req.body)
  await checkParent(albumId, f.parent)
  const photo = fileFrom(req, 'photo')
  const id = crypto.randomUUID()
  await pool.query(
    `INSERT INTO family_members
       (id, album_id, parent_id, name, relation, partner_name, birth_date, death_date, note, photo, photo_mime, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [id, albumId, f.parent, f.name, f.relation, f.partner, f.birth, f.death, f.note,
     photo?.buffer ?? null, photo?.mimetype ?? null, req.userId],
  )
  const { rows } = await pool.query(`SELECT ${FAMILY_COLUMNS} FROM family_members WHERE id = $1`, [id])
  res.status(201).json(rows[0])
})

app.put('/api/family/:id', auth, familyUpload, async (req: AuthedRequest, res) => {
  const id = str(req.params.id, 40)
  const access = await familyAccess(req.userId!, id)
  const f = readFamilyFields(req.body)
  await checkParent(access.album_id, f.parent, id)
  const photo = fileFrom(req, 'photo')
  await pool.query(
    `UPDATE family_members SET parent_id=$2, name=$3, relation=$4, partner_name=$5, birth_date=$6,
       death_date=$7, note=$8,
       photo = CASE WHEN $9::bytea IS NOT NULL THEN $9 ELSE photo END,
       photo_mime = CASE WHEN $9::bytea IS NOT NULL THEN $10 ELSE photo_mime END
     WHERE id = $1`,
    [id, f.parent, f.name, f.relation, f.partner, f.birth, f.death, f.note, photo?.buffer ?? null, photo?.mimetype ?? null],
  )
  const { rows } = await pool.query(`SELECT ${FAMILY_COLUMNS} FROM family_members WHERE id = $1`, [id])
  res.json(rows[0])
})

app.delete('/api/family/:id', auth, async (req: AuthedRequest, res) => {
  const id = str(req.params.id, 40)
  const access = await familyAccess(req.userId!, id)
  if (access.role !== 'owner' && access.created_by !== req.userId) {
    throw new HttpError(403, 'Solo quien lo agregó (o el dueño del álbum) puede quitarlo')
  }
  // Los hijos suben un nivel para no perder ramas
  const { rows } = await pool.query(`SELECT parent_id FROM family_members WHERE id = $1`, [id])
  await pool.query(`UPDATE family_members SET parent_id = $2 WHERE parent_id = $1`, [id, rows[0]?.parent_id ?? null])
  await pool.query(`DELETE FROM family_members WHERE id = $1`, [id])
  res.status(204).end()
})

app.get('/api/family/:id/photo', auth, async (req: AuthedRequest, res) => {
  const id = str(req.params.id, 40)
  await familyAccess(req.userId!, id)
  const { rows } = await pool.query(`SELECT photo, photo_mime FROM family_members WHERE id = $1`, [id])
  if (!rows[0]?.photo) throw new HttpError(404, 'Sin foto')
  res.setHeader('Content-Type', rows[0].photo_mime || 'image/jpeg')
  res.setHeader('Cache-Control', 'private, max-age=86400')
  res.send(rows[0].photo)
})

app.delete('/api/albums/:id', auth, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  await requireOwner(req.userId!, albumId)
  // el álbum solo lo puede borrar quien lo creó (ningún permiso de invitado lo permite)
  const { rowCount } = await pool.query(`DELETE FROM albums WHERE id = $1 AND created_by = $2`, [albumId, req.userId])
  if (!rowCount) throw new HttpError(403, 'Solo quien creó el álbum puede borrarlo')
  forgetRoles()
  mediaDrop(`cover:${albumId}`)
  res.status(204).end()
})

// Permisos que recibirá quien entre con el enlace de invitación
app.put('/api/albums/:id/invite/perms', auth, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  await requireOwner(req.userId!, albumId)
  const perms = readPerms(req.body)
  await pool.query(`UPDATE albums SET invite_perms = $2 WHERE id = $1`, [albumId, JSON.stringify(perms)])
  res.json(perms)
})

app.post('/api/albums/:id/invite/regenerate', auth, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  await requireOwner(req.userId!, albumId)
  const code = newInviteCode()
  await pool.query(`UPDATE albums SET invite_code = $2 WHERE id = $1`, [albumId, code])
  res.json({ inviteCode: code })
})

app.delete('/api/albums/:id/members/:userId', auth, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  const target = req.params.userId === 'me' ? req.userId! : str(req.params.userId, 40)
  const role = await requireMember(req.userId!, albumId)
  if (target === req.userId) {
    if (role === 'owner') throw new HttpError(400, 'Eres dueño del álbum: puedes borrarlo, no salirte')
  } else if (role !== 'owner') {
    throw new HttpError(403, 'Solo quien creó el álbum puede quitar personas')
  }
  await pool.query(`DELETE FROM album_members WHERE album_id = $1 AND user_id = $2 AND role <> 'owner'`, [
    albumId,
    target,
  ])
  forgetRoles()
  res.status(204).end()
})

app.patch('/api/albums/:id/members/:userId', auth, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  const target = str(req.params.userId, 40)
  const role = req.body.role === undefined ? null : str(req.body.role, 20)
  if (role !== null && !['partner', 'family', 'friend'].includes(role)) throw new HttpError(400, 'Rol no válido')
  const perms = req.body.perms === undefined ? null : JSON.stringify(readPerms(req.body.perms))
  if ((await requireMember(req.userId!, albumId)) !== 'owner')
    throw new HttpError(403, 'Solo quien creó el álbum puede cambiar permisos')
  const { rowCount } = await pool.query(
    `UPDATE album_members SET role = COALESCE($3, role), perms = COALESCE($4::jsonb, perms)
     WHERE album_id = $1 AND user_id = $2 AND role <> 'owner'`,
    [albumId, target, role, perms],
  )
  if (!rowCount) throw new HttpError(404, 'Esa persona no está en el álbum')
  forgetRoles()
  res.status(204).end()
})

/* Recuerdos */

app.get('/api/albums/:id/memories', auth, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  const [, { rows }] = await Promise.all([
    requireMember(req.userId!, albumId),
    pool.query(
      `SELECT ${MEMORY_COLUMNS}
       FROM memories m JOIN users u ON u.id = m.created_by
       WHERE m.album_id = $1
       ORDER BY m.memory_date DESC, m.created_at DESC`,
      [albumId],
    ),
  ])
  for (const r of rows) memoryOwner.set(r.id, { album_id: r.album_id, created_by: r.created_by })
  res.json(rows)
})

function readMemoryFields(req: Request) {
  const title = str(req.body.title, 120)
  const note = str(req.body.note, 4000)
  const location = str(req.body.location, 200)
  const musicTitle = str(req.body.music_title, 160)
  const date = str(req.body.date, 10)
  if (!isDate(date)) throw new HttpError(400, 'Elige una fecha para el recuerdo')
  // Coordenadas reales (opcionales): ambas o ninguna, dentro de rango
  const lat = Number(req.body.lat)
  const lng = Number(req.body.lng)
  const hasCoords =
    req.body.lat !== undefined && req.body.lat !== '' && req.body.lng !== undefined && req.body.lng !== '' &&
    Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
  // Desde qué segundo suena la canción (fragmento de 15 s)
  const ms = Number(req.body.music_start)
  const musicStart = Number.isFinite(ms) && ms > 0 ? Math.min(ms, 36000) : 0
  return { title, note, location, musicTitle, musicStart, date, lat: hasCoords ? lat : null, lng: hasCoords ? lng : null }
}

/** Lo que se acaba de subir queda en memoria: se sirve sin volver a la base. */
function cacheUploads(id: string, files: { photo?: Express.Multer.File; video?: Express.Multer.File; music?: Express.Multer.File; thumb?: Express.Multer.File }) {
  for (const kind of ['photo', 'video', 'music', 'thumb'] as const) {
    const f = files[kind]
    if (f) mediaPut(`m:${id}:${kind}`, { data: f.buffer, mime: f.mimetype, etag: `"${id}-${kind}-${f.buffer.length}"` })
  }
  // Sin miniatura propia, la miniatura es la foto
  if (!files.thumb && files.photo)
    mediaPut(`m:${id}:thumb`, { data: files.photo.buffer, mime: files.photo.mimetype, etag: `"${id}-thumb-${files.photo.buffer.length}"` })
}

app.post('/api/albums/:id/memories', auth, mediaUpload, async (req: AuthedRequest, res) => {
  const albumId = str(req.params.id, 40)
  const me = await memberAccess(req.userId!, albumId)
  if (!me.role) throw new HttpError(404, 'Álbum no encontrado')
  if (!me.perms.upload) throw new HttpError(403, 'El dueño del álbum no te dio permiso para subir recuerdos')
  const f = readMemoryFields(req)
  const photo = fileFrom(req, 'photo')
  const video = fileFrom(req, 'video')
  const music = fileFrom(req, 'music')
  const thumb = fileFrom(req, 'thumb')
  if (!photo && !video) throw new HttpError(400, 'Agrega una foto o un video')
  if (video && video.size > 60 * MB) throw new HttpError(400, 'El video es muy pesado (máx. 60 MB)')

  const id = crypto.randomUUID()
  await pool.query(
    `INSERT INTO memories
      (id, album_id, created_by, title, note, location, music_title, memory_date,
       photo, photo_mime, video, video_mime, music, music_mime, thumb, thumb_mime, lat, lng, music_start)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
    [
      id,
      albumId,
      req.userId,
      f.title,
      f.note,
      f.location,
      f.musicTitle,
      f.date,
      photo?.buffer ?? null,
      photo?.mimetype ?? null,
      video?.buffer ?? null,
      video?.mimetype ?? null,
      music?.buffer ?? null,
      music?.mimetype ?? null,
      thumb?.buffer ?? null,
      thumb?.mimetype ?? null,
      f.lat,
      f.lng,
      f.musicStart,
    ],
  )
  memoryOwner.set(id, { album_id: albumId, created_by: req.userId! })
  cacheUploads(id, { photo, video, music, thumb })
  await logActivity(req.userId!, 'upload', albumId, id, { title: f.title, video: Boolean(video) })
  const [who, albumName] = await Promise.all([nameOf(req.userId!), albumNameOf(albumId)])
  await notifySoon(
    albumId,
    req.userId!,
    `${who} subió ${video ? 'un video' : 'una foto'} a ${albumName}`,
    f.title ? `“${f.title}” ✨` : 'Entra a verlo 💌',
    { albumId, memoryId: id, kind: 'upload' },
  )
  res.status(201).json(await memoryById(id))
})

async function memoryAccess(userId: string, memoryId: string) {
  if (!isUuid(memoryId)) throw new HttpError(404, 'Recuerdo no encontrado')
  const known = memoryOwner.get(memoryId)
  if (known) {
    const { role, perms } = await memberAccess(userId, known.album_id)
    if (!role) throw new HttpError(404, 'Recuerdo no encontrado')
    const mine = known.created_by === userId
    return { ...known, role, canEdit: allows(perms.edit, mine), canDelete: allows(perms.delete, mine) }
  }
  const { rows } = await pool.query(
    `SELECT m.album_id, m.created_by, am.role
     FROM memories m
     JOIN album_members am ON am.album_id = m.album_id AND am.user_id = $2
     WHERE m.id = $1`,
    [memoryId, userId],
  )
  const row = rows[0] as { album_id: string; created_by: string; role: Role } | undefined
  if (!row) throw new HttpError(404, 'Recuerdo no encontrado')
  memoryOwner.set(memoryId, { album_id: row.album_id, created_by: row.created_by })
  const { perms } = await memberAccess(userId, row.album_id)
  const mine = row.created_by === userId
  return { ...row, canEdit: allows(perms.edit, mine), canDelete: allows(perms.delete, mine) }
}

app.put('/api/memories/:id', auth, mediaUpload, async (req: AuthedRequest, res) => {
  const id = str(req.params.id, 40)
  const access = await memoryAccess(req.userId!, id)
  if (!access.canEdit) throw new HttpError(403, 'No tienes permiso para editar este recuerdo')
  const f = readMemoryFields(req)
  const photo = fileFrom(req, 'photo')
  const video = fileFrom(req, 'video')
  const music = fileFrom(req, 'music')
  const thumb = fileFrom(req, 'thumb')
  const removeMusic = req.body.remove_music === '1'

  // Si llega una foto nueva sin video, el recuerdo pasa a ser foto (y viceversa)
  const replaceVisual = Boolean(photo || video)

  await pool.query(
    `UPDATE memories SET
      title=$2, note=$3, location=$4, music_title=$5, memory_date=$6, lat=$18, lng=$19, music_start=$20,
      photo      = CASE WHEN $7::boolean THEN $8  ELSE photo END,
      photo_mime = CASE WHEN $7::boolean THEN $9  ELSE photo_mime END,
      video      = CASE WHEN $7::boolean THEN $10 ELSE video END,
      video_mime = CASE WHEN $7::boolean THEN $11 ELSE video_mime END,
      thumb      = CASE WHEN $7::boolean OR $16::bytea IS NOT NULL THEN $16 ELSE thumb END,
      thumb_mime = CASE WHEN $7::boolean OR $16::bytea IS NOT NULL THEN $17 ELSE thumb_mime END,
      music      = CASE WHEN $12::boolean THEN NULL WHEN $13::bytea IS NOT NULL THEN $13 ELSE music END,
      music_mime = CASE WHEN $12::boolean THEN NULL WHEN $13::bytea IS NOT NULL THEN $14 ELSE music_mime END
     WHERE id=$1 AND album_id=$15`,
    [
      id,
      f.title,
      f.note,
      f.location,
      removeMusic ? '' : f.musicTitle,
      f.date,
      replaceVisual,
      photo?.buffer ?? null,
      photo?.mimetype ?? null,
      video?.buffer ?? null,
      video?.mimetype ?? null,
      removeMusic,
      music?.buffer ?? null,
      music?.mimetype ?? null,
      access.album_id,
      thumb?.buffer ?? null,
      thumb?.mimetype ?? null,
      f.lat,
      f.lng,
      removeMusic ? 0 : f.musicStart,
    ],
  )
  if (replaceVisual) for (const k of ['photo', 'video', 'thumb']) mediaDrop(`m:${id}:${k}`)
  else if (thumb) mediaDrop(`m:${id}:thumb`)
  if (removeMusic || music) mediaDrop(`m:${id}:music`)
  cacheUploads(id, { photo, video, music, thumb })
  void logActivity(req.userId!, 'edit', access.album_id, id, { title: f.title })
  res.json(await memoryById(id))
})

app.delete('/api/memories/:id', auth, async (req: AuthedRequest, res) => {
  const id = str(req.params.id, 40)
  const access = await memoryAccess(req.userId!, id)
  if (!access.canDelete) throw new HttpError(403, 'No tienes permiso para borrar este recuerdo')
  const gone = await pool.query(`SELECT title FROM memories WHERE id = $1`, [id])
  void logActivity(req.userId!, 'delete', access.album_id, null, { title: gone.rows[0]?.title ?? '' })
  await Promise.all([
    pool.query(`DELETE FROM memories WHERE id = $1`, [id]),
    pool.query(`UPDATE albums SET cover_memory_id = NULL WHERE cover_memory_id = $1`, [id]),
  ])
  forgetMemoryFiles(id)
  memoryOwner.delete(id)
  res.status(204).end()
})

/* Historial */

app.post('/api/memories/:id/seen', auth, async (req: AuthedRequest, res) => {
  const id = str(req.params.id, 40)
  const access = await memoryAccess(req.userId!, id)
  const { rows } = await pool.query(`SELECT title FROM memories WHERE id = $1`, [id])
  void logActivity(req.userId!, 'view_memory', access.album_id, id, { title: rows[0]?.title ?? '' })
  res.status(204).end()
})

/** "Un día como hoy": recuerdos de años anteriores en la misma fecha (hoy y los próximos días) */
app.get('/api/memories/on-this-day', auth, async (req: AuthedRequest, res) => {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from ?? '')) ? String(req.query.from) : null
  const days = Math.min(14, Math.max(1, Number(req.query.days) || 1))
  const { rows } = await pool.query(
    `WITH d AS (
       SELECT g::int AS offset_days, (COALESCE($2::date, CURRENT_DATE) + g) AS day
       FROM generate_series(0, $3::int - 1) g
     )
     SELECT m.id, m.title, m.memory_date::text AS date, m.album_id, (m.video IS NOT NULL) AS has_video,
            a.name AS album_name, a.color AS album_color,
            d.offset_days, (EXTRACT(YEAR FROM d.day) - EXTRACT(YEAR FROM m.memory_date))::int AS years_ago
     FROM d
     JOIN memories m ON to_char(m.memory_date, 'MM-DD') = to_char(d.day, 'MM-DD')
                    AND m.memory_date < date_trunc('year', d.day)::date
     JOIN albums a ON a.id = m.album_id
     JOIN album_members am ON am.album_id = m.album_id AND am.user_id = $1
     ORDER BY d.offset_days, m.memory_date DESC, m.created_at DESC
     LIMIT 120`,
    [req.userId, from, days],
  )
  res.json(rows)
})

/** Lo que hicieron las demás personas en los álbumes que compartes con ellas */
app.get('/api/activity', auth, async (req: AuthedRequest, res) => {
  const since = typeof req.query.since === 'string' && !Number.isNaN(Date.parse(req.query.since)) ? req.query.since : null
  const before = /^\d+$/.test(String(req.query.before ?? '')) ? String(req.query.before) : null
  const limit = Math.min(60, Math.max(1, Number(req.query.limit) || 30))
  const { rows } = await pool.query(
    `SELECT ac.id::text AS id, ac.kind, ac.created_at, ac.meta, ac.album_id, ac.memory_id, ac.user_id,
            u.name AS user_name, (u.avatar IS NOT NULL) AS has_avatar, COALESCE(octet_length(u.avatar), 0) AS avatar_v,
            a.name AS album_name, a.color AS album_color,
            (mm.id IS NOT NULL) AS memory_exists
     FROM activity ac
     JOIN users u ON u.id = ac.user_id
     LEFT JOIN albums a ON a.id = ac.album_id
     LEFT JOIN memories mm ON mm.id = ac.memory_id
     WHERE ac.user_id <> $1
       AND (
         ac.album_id IN (SELECT album_id FROM album_members WHERE user_id = $1)
         OR (ac.album_id IS NULL AND ac.user_id IN (
           SELECT m2.user_id FROM album_members m1
           JOIN album_members m2 ON m2.album_id = m1.album_id
           WHERE m1.user_id = $1))
       )
       AND ($2::timestamptz IS NULL OR ac.created_at > $2::timestamptz)
       AND ($3::bigint IS NULL OR ac.id < $3::bigint)
     ORDER BY ac.id DESC
     LIMIT $4`,
    [req.userId, since, before, limit],
  )
  res.json(rows)
})

/* Notificaciones: el teléfono registra su token de Firebase */
app.post('/api/push/token', auth, async (req: AuthedRequest, res) => {
  const token = str(req.body.token, 4096)
  if (!token) throw new HttpError(400, 'Falta el token')
  await pool.query(
    `INSERT INTO push_tokens (token, user_id, platform) VALUES ($1, $2, $3)
     ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, updated_at = NOW()`,
    [token, req.userId, str(req.body.platform, 20) || 'android'],
  )
  res.status(204).end()
})

app.delete('/api/push/token', auth, async (req: AuthedRequest, res) => {
  await pool.query(`DELETE FROM push_tokens WHERE token = $1 AND user_id = $2`, [str(req.body?.token, 4096), req.userId])
  res.status(204).end()
})

const MEDIA = {
  photo: ['photo', 'photo_mime', 'image/jpeg'],
  video: ['video', 'video_mime', 'video/mp4'],
  music: ['music', 'music_mime', 'audio/mpeg'],
  thumb: ['COALESCE(thumb, photo)', 'COALESCE(thumb_mime, photo_mime)', 'image/jpeg'],
} as const

app.get('/api/memories/:id/:kind', auth, async (req: AuthedRequest, res) => {
  const kind = req.params.kind as keyof typeof MEDIA
  if (!(kind in MEDIA)) throw new HttpError(404, 'No encontrado')
  const id = str(req.params.id, 40)
  const key = `m:${id}:${kind}`
  let file = mediaGet(key)
  if (!file) file = await loadMemoryFile(id, kind, req.userId!)
  if (!file) throw new HttpError(404, 'Sin archivo')
  sendFile(req, res, file, kind)
})

const inflight = new Map<string, Promise<CachedFile | undefined>>()

/** Trae un archivo de la base una sola vez aunque lo pidan varios a la vez. */
function loadMemoryFile(id: string, kind: keyof typeof MEDIA, userId?: string) {
  const key = `m:${id}:${kind}`
  const running = inflight.get(key)
  if (running) return running
  const [col, mimeCol, fallback] = MEDIA[kind]
  const p = pool
    .query(
      userId
        ? `SELECT ${col} AS data, ${mimeCol} AS mime
           FROM memories m
           JOIN album_members am ON am.album_id = m.album_id
           WHERE m.id = $1 AND am.user_id = $2`
        : `SELECT ${col} AS data, ${mimeCol} AS mime FROM memories WHERE id = $1`,
      userId ? [id, userId] : [id],
    )
    .then(({ rows }) => {
      const row = rows[0] as { data: Buffer | null; mime: string | null } | undefined
      if (!row?.data) return undefined
      const file = { data: row.data, mime: row.mime || fallback, etag: `"${id}-${kind}-${row.data.length}"` }
      mediaPut(key, file)
      return file
    })
    .finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}

function sendFile(req: Request, res: Response, file: CachedFile, kind?: keyof typeof MEDIA) {
  res.setHeader('ETag', file.etag)
  // thumbs cambian poco y son lo más pedido: los dejamos cacheables en navegador
  if (kind === 'thumb') res.setHeader('Cache-Control', 'private, max-age=86400, stale-while-revalidate=604800')
  else res.setHeader('Cache-Control', 'private, no-cache')
  if (req.headers['if-none-match'] === file.etag) {
    res.status(304).end()
    return
  }
  res.setHeader('Content-Type', file.mime)
  res.setHeader('Content-Length', String(file.data.length))
  res.send(file.data)
}

/**
 * Al arrancar: abre conexiones y carga en memoria quién es dueño de cada recuerdo,
 * todas las miniaturas y después las fotos, para que todo abra al instante.
 */
async function warmUp() {
  const t0 = Date.now()
  await warmPool()
  const { rows } = await pool.query(
    `SELECT id, album_id, created_by, (thumb IS NOT NULL) AS has_thumb, (photo IS NOT NULL) AS has_photo
     FROM memories ORDER BY memory_date DESC`,
  )
  for (const r of rows) memoryOwner.set(r.id, { album_id: r.album_id, created_by: r.created_by })
  const withThumb = rows.filter((r) => r.has_thumb || r.has_photo).map((r) => r.id as string)
  for (let i = 0; i < withThumb.length; i += 25) {
    const ids = withThumb.slice(i, i + 25)
    const t = await pool.query(
      `SELECT id, COALESCE(thumb, photo) AS data, COALESCE(thumb_mime, photo_mime) AS mime
       FROM memories WHERE id = ANY($1::uuid[])`,
      [ids],
    )
    for (const r of t.rows)
      if (r.data) mediaPut(`m:${r.id}:thumb`, { data: r.data, mime: r.mime || 'image/jpeg', etag: `"${r.id}-thumb-${r.data.length}"` })
  }
  const photos = rows.filter((r) => r.has_photo).map((r) => r.id as string)
  for (let i = 0; i < photos.length && mediaBytes < MEDIA_BUDGET * 0.8; i += 4) {
    await Promise.all(photos.slice(i, i + 4).map((id) => loadMemoryFile(id, 'photo').catch(() => null)))
  }
  console.log(
    `Caché lista en ${((Date.now() - t0) / 1000).toFixed(1)} s: ${mediaCache.size} archivos, ${(mediaBytes / 1048576).toFixed(1)} MB`,
  )
}

/* Frontend compilado (producción) */

const dist = path.resolve(process.cwd(), 'dist')
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist))
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next()
    res.sendFile(path.join(dist, 'index.html'))
  })
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message })
    return
  }
  if (err instanceof multer.MulterError) {
    res
      .status(400)
      .json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Archivo demasiado pesado (máx. 60 MB)' : err.message })
    return
  }
  console.error(err)
  res.status(500).json({ error: 'Algo salió mal en el servidor' })
})

await migrate()

export default app

if (!onVercel) {
  app.listen(PORT, () => {
    console.log(`Florisa API on http://localhost:${PORT}`)
    void warmUp().catch((err) => console.warn('No se pudo precargar la caché:', err))
  })
}
