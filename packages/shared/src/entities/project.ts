/**
 * Project entity model: configuration, manifest (project.mirai), registry summary.
 * Paths are NEVER used as identity — a project is identified by its ULID.
 */
import { z } from 'zod'
import { zEntityId, zIsoDate } from '../ids'
import { zProjectStatus } from '../status'

/** The industry demographic axis — how the market shelves the work. */
export const DEMOGRAPHICS = ['SHOUNEN', 'SHOUJO', 'SEINEN', 'JOSEI', 'KODOMO', 'GENERAL'] as const
export type Demographic = (typeof DEMOGRAPHICS)[number]

/** What the work IS (v0.15) — lives here to keep the import graph acyclic. */
/**
 * O meio da obra. `WEB_NOVEL` é a novela serializada (capítulos curtos,
 * publicados por episódio, o formato que o litor de web lê no celular) —
 * MEDIDO: sem ela no enum, o manifesto da web novel nascia inválido e o app
 * recusava abrir o projeto ("project.mirai has invalid content").
 */
export const PROJECT_MEDIUMS = [
  'ANIME',
  'MANGA',
  'LIGHT_NOVEL',
  'WEB_NOVEL',
  'NOVEL',
  'WEBTOON',
  'OTHER',
] as const
export type ProjectMedium = (typeof PROJECT_MEDIUMS)[number]
export const zProjectMedium = z.enum(PROJECT_MEDIUMS)

export const MEDIUM_LABEL: Record<ProjectMedium, string> = {
  ANIME: 'Anime (animated series/film)',
  MANGA: 'Mangá (printed/digital comic)',
  LIGHT_NOVEL: 'Light Novel',
  WEB_NOVEL: 'Web Novel (serialized novel)',
  NOVEL: 'Novel (prose fiction)',
  WEBTOON: 'Webtoon (vertical scroll comic)',
  OTHER: 'Other audiovisual/literary work',
}

/** Canonical folder layout inside every Mirai project (spec §5). */
export const PROJECT_FOLDERS = [
  'database',
  'characters',
  'locations',
  'props',
  'episodes',
  'scenes',
  'storyboard',
  'images',
  'videos',
  'audio',
  'music',
  'subtitles',
  'exports',
  'cache',
  'metadata',
] as const
export type ProjectFolder = (typeof PROJECT_FOLDERS)[number]

export const ASPECT_RATIOS = ['16:9', '4:3', '2.39:1', '1:1', '9:16'] as const
export const FPS_OPTIONS = [23.976, 24, 25, 29.97, 30, 60] as const
export const CONTENT_RATINGS = ['ALL', '7+', '13+', '16+', '18+'] as const

export const zResolution = z.object({
  width: z.number().int().min(16).max(7680),
  height: z.number().int().min(16).max(4320),
})

export const ProjectConfig = z.object({
  title: z.string().min(1).max(120),
  genre: z.string().max(80).optional(),
  /** Full anime taxonomy tags (spec §genres — Ecchi, Isekai, …). */
  genres: z.array(z.string().max(40)).max(12).default([]),
  /** What the work IS (anime/mangá/novel/…) — dossier + planning. */
  medium: z.enum(PROJECT_MEDIUMS).optional(),
  language: z.string().min(2).max(16).default('ja'),
  aspectRatio: z.enum(ASPECT_RATIOS).default('16:9'),
  resolution: zResolution.default({ width: 1920, height: 1080 }),
  fps: z
    .number()
    .refine((v) => (FPS_OPTIONS as readonly number[]).includes(v), {
      message: 'Unsupported FPS value',
    })
    .default(24),
  visualStyle: z.string().max(120).optional(),
  episodeCount: z.number().int().min(0).max(10_000).optional(),
  contentRating: z.enum(CONTENT_RATINGS).optional(),
  /* ---- v0.18: the complete author brief — feeds the AI, the dossier and
     every generation prompt, tuned per medium. All optional. ---- */
  /** Target audience ("shounen 14-19", "seinen adults", "josei 25+"…). */
  targetAudience: z.string().max(600).optional(),
  /** Reference works / aesthetic inspirations ("Mushishi x Violet Evergarden"). */
  inspirations: z.string().max(600).optional(),
  /** Anime base escolhido na criação (Re:Zero, Nagatoro-san…) — guia a arte. */
  animeBase: z.string().max(60).optional(),
  /** Traz o ELENCO da base (o "personagens somente": história sua, elenco deles). */
  animeBaseCast: z.boolean().optional(),
  /** Definição do episódio (rascunho, TV 720p, Full HD, filme). */
  qualityPreset: z.string().max(40).optional(),
  /**
   * As inspirações ESCOLHIDAS por chip (ids de INSPIRATION_PRESETS).
   * Campo separado do texto livre: projetos antigos continuam válidos, e
   * as escolhas chegam ao prompt de imagem pelo `buildImagePrompt`.
   */
  inspirationRefs: z.array(z.string().max(60)).max(20).optional(),
  /**
   * O ESTÚDIO de referência escolhido na criação (id do catálogo de estúdios)
   * e o ANIME dele que guia a arte do projeto. Campos novos e opcionais:
   * projetos antigos abrem sem eles, e a escolha chega ao prompt de imagem
   * pelo `buildImagePrompt` (a direção de referência).
   */
  referenceStudioId: z.string().max(80).optional(),
  referenceAnimeTitle: z.string().max(160).optional(),
  /** Ano do anime de referência (ajuda o modelo a acertar a era visual). */
  referenceAnimeYear: z.string().max(8).optional(),
  /** World & era ("Taishō-era Kyoto with spirit telegraphy"). */
  setting: z.string().max(600).optional(),
  /** Where the story LANDS — the ending the author is building toward. */
  endingVision: z.string().max(600).optional(),
  /** Minutes per episode (anime) — beats and pacing derive from this. */
  episodeLengthMinutes: z.number().int().min(1).max(240).optional(),
  /** Pages per chapter/volume (manga/webtoon). */
  pagesPerChapter: z.number().int().min(1).max(200).optional(),
  /* ---- v0.19: the full-IP vision — optional. ---- */
  /** How many SEASONS/arcs the whole IP plans (the long arc the author is
   *  building toward — season 1 lands while seeding this). */
  seasonCount: z.number().int().min(1).max(50).optional(),
  /** Industry demographic (shounen/shoujo/seinen/josei/kodomo/general). */
  demographic: z.enum(DEMOGRAPHICS).optional(),
})
export type ProjectConfig = z.infer<typeof ProjectConfig>

/**
 * project.mirai — the portable manifest at the root of a project folder.
 * schemaVersion gates migrations when opening older projects.
 */
export const ProjectManifest = z.object({
  schemaVersion: z.literal(1),
  id: zEntityId,
  name: z.string().min(1).max(80),
  description: z.string().max(2_000).optional(),
  status: zProjectStatus.default('ACTIVE'),
  createdAt: zIsoDate,
  updatedAt: zIsoDate,
  appVersion: z.string().min(1),
  config: ProjectConfig,
})
export type ProjectManifest = z.infer<typeof ProjectManifest>

/** Registry row: what the Project Hub displays. */
export const ProjectSummary = z.object({
  id: zEntityId,
  name: z.string(),
  description: z.string().optional(),
  path: z.string().min(1),
  status: zProjectStatus,
  createdAt: zIsoDate,
  updatedAt: zIsoDate,
  lastOpenedAt: zIsoDate.nullable(),
  appVersion: z.string(),
  /**
   * As tags do projeto (lidas do manifesto) — o Hub separa a seção adulta
   * por elas. O registro não guarda gênero; o manifesto guarda.
   */
  genres: z.array(z.string()).default([]),
  /** A classificação declarada: "18+" coloca a produção na seção adulta. */
  contentRating: z.enum(CONTENT_RATINGS).optional(),
})
export type ProjectSummary = z.infer<typeof ProjectSummary>

/** A project opened in the workspace (summary + manifest). */
export const OpenedProject = ProjectSummary.extend({
  manifest: ProjectManifest,
})
export type OpenedProject = z.infer<typeof OpenedProject>

/** Template presets offered at project creation (spec §32). */
export interface ProjectPreset {
  id: string
  label: string
  description: string
  config: Partial<ProjectConfig>
}

export const PROJECT_PRESETS: ProjectPreset[] = [
  {
    id: 'anime-12',
    label: 'Anime — 12 Episodes',
    description: 'One cour season. Standard broadcast format.',
    config: { episodeCount: 12, aspectRatio: '16:9', resolution: { width: 1920, height: 1080 }, fps: 24 },
  },
  {
    id: 'anime-24',
    label: 'Anime — 24 Episodes',
    description: 'Two cour season.',
    config: { episodeCount: 24, aspectRatio: '16:9', resolution: { width: 1920, height: 1080 }, fps: 24 },
  },
  {
    id: 'ova',
    label: 'OVA / Special',
    description: 'Single original video animation.',
    config: { episodeCount: 1, aspectRatio: '16:9', resolution: { width: 1920, height: 1080 }, fps: 24 },
  },
  {
    id: 'short-film',
    label: 'Short Film',
    description: 'Standalone short production.',
    config: { episodeCount: 1, aspectRatio: '2.39:1', fps: 24 },
  },
  {
    id: 'manga',
    label: 'Manga / Comic',
    description: 'Pages instead of episodes — prompt-heavy workflow.',
    config: { episodeCount: 0, aspectRatio: '4:3' },
  },
  {
    id: 'visual-novel',
    label: 'Visual Novel',
    description: 'VN with dialogue-heavy scenes.',
    config: { aspectRatio: '16:9', resolution: { width: 1600, height: 900 }, fps: 30 },
  },
  {
    id: 'music-video',
    label: 'Music Video',
    description: 'Single musical piece with video.',
    config: { episodeCount: 1, aspectRatio: '16:9', fps: 30 },
  },
  {
    id: 'web-series',
    label: 'Web Series',
    description: 'Vertical or horizontal episodic content.',
    config: { episodeCount: 8, aspectRatio: '9:16', resolution: { width: 1080, height: 1920 }, fps: 30 },
  },
]

export function presetById(id: string): ProjectPreset | undefined {
  return PROJECT_PRESETS.find((preset) => preset.id === id)
}
