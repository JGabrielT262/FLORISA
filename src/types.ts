export type Role = 'owner' | 'partner' | 'family' | 'friend'

export type AlbumColor = 'rose' | 'lavender' | 'ocean' | 'gold' | 'mint' | 'sunset'

export type AlbumKind = 'couple' | 'family' | 'friends' | 'other'

export type AlbumDetails = Partial<
  Record<
    | 'partner_a'
    | 'partner_b'
    | 'how_met'
    | 'our_song'
    | 'first_place'
    | 'group_name'
    | 'motto'
    | 'surname'
    | 'origin'
    | 'nickname',
    string
  >
>

export type SessionUser = {
  id: string
  email: string
  name: string
  bio?: string
  birthday?: string | null
  created_at?: string
  has_avatar?: boolean
  avatar_v?: number
}

export type UserStats = {
  albums: number
  own_albums: number
  memories: number
  videos: number
  people: number
  places: number
}

export type FamilyMember = {
  id: string
  parent_id: string | null
  name: string
  relation: string
  partner_name: string
  birth_date: string | null
  death_date: string | null
  note: string
  has_photo: boolean
  photo_v: number
  created_by: string | null
}

/** Qué puede hacer alguien en un álbum: editar/borrar nada, solo lo suyo o todo. */
export type Scope = 'none' | 'own' | 'all'
export type Perms = { upload: boolean; edit: Scope; delete: Scope }

export type AlbumMember = {
  id: string
  name: string
  role: Role
  perms?: Perms
  joined_at: string
  has_avatar: boolean
  avatar_v: number
  memory_count?: number
}

export type AlbumSummary = {
  id: string
  name: string
  description: string
  color: AlbumColor
  kind: AlbumKind
  start_date: string | null
  details: AlbumDetails
  has_cover: boolean
  cover_v: number
  created_at: string
  role: Role
  owner_name: string
  member_count: number
  memory_count: number
  video_count: number
  first_date: string | null
  last_date: string | null
  cover_id: string | null
  preview_ids: string[]
}

export type AlbumDetail = AlbumSummary & {
  invite_code?: string
  invite_perms?: Perms
  my_perms?: Perms
  cover_memory_id: string | null
  members: AlbumMember[]
}

export type Memory = {
  id: string
  album_id: string
  title: string
  note: string
  location: string
  lat: number | null
  lng: number | null
  music_title: string
  music_start?: number
  date: string
  has_photo: boolean
  has_video: boolean
  has_music: boolean
  has_thumb: boolean
  created_by: string
  created_at: string
  author_name: string
  author_has_avatar: boolean
  author_avatar_v: number
}

export type InviteInfo = {
  /** 'all' = enlace para ver todo el contenido de quien invita */
  scope?: 'all'
  album_count?: number
  name: string
  color: AlbumColor
  kind: AlbumKind
  owner_name: string
  member_count: number
  memory_count: number
}

/** Alguien que ve mis álbumes: si tiene acceso a todo y en qué álbumes está, con sus permisos */
export type Person = {
  id: string
  name: string
  has_avatar: boolean
  avatar_v: number
  has_all: boolean
  all_perms: Perms | null
  albums: { album_id: string; name: string; color: AlbumColor; kind: AlbumKind; role: Role; perms: Perms; joined_at: string }[]
}

export type MediaKind = 'photo' | 'video' | 'music' | 'thumb'

export type ActivityKind = 'login' | 'open_app' | 'open_album' | 'view_memory' | 'upload' | 'edit' | 'delete' | 'join'

/** Recuerdo de años anteriores en la misma fecha ("Un día como hoy") */
export type OnThisDayItem = {
  id: string
  title: string
  date: string
  album_id: string
  album_name: string
  album_color: AlbumColor
  has_video: boolean
  offset_days: number
  years_ago: number
}

export type ActivityItem = {
  id: string
  kind: ActivityKind
  created_at: string
  meta: { title?: string; video?: boolean }
  album_id: string | null
  memory_id: string | null
  user_id: string
  user_name: string
  has_avatar: boolean
  avatar_v: number
  album_name: string | null
  album_color: AlbumColor | null
  memory_exists: boolean
}
