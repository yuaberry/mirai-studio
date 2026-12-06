/**
 * studios — o CATÁLOGO DE ESTÚDIOS/EMPRESAS de anime e os seus CANAIS.
 *
 * POR QUE ISTO EXISTE
 * -------------------
 * O autor escolhe o estúdio e o anime de referência na criação do projeto, e
 * acompanha nesses estúdios como acompanha um canal de WhatsApp: novidades,
 * biografia, como operam, qual o principal mercado e o maior investimento
 * atual.
 *
 * DE ONDE VÊM OS DADOS (importante, é honestidade):
 * - A FILMOGRAFIA é extraída da Wikipédia em inglês (`scripts` de importação
 *   no repositório) — cada título tem ano, diretor, fonte e episódios, e vem
 *   da tabela "Productions"/"Works" do artigo do estúdio. Nada é inventado.
 * - A BIOGRAFIA, o MERCADO, a OPERAÇÃO e o INVESTIMENTO são curados por
 *   estúdio (redigidos, não gerados). Um estúdio sem curadoria aparece com o
 *   campo vazio e `curated: false` — o app MOSTRA isso em vez de fingir.
 *
 * O CATÁLOGO NÃO é completo por si: ele tem o que foi importado até a última
 * execução do script de atualização. O app exibe essa data.
 */
import { z } from 'zod'

/** A classificação que o mercado dá ao estúdio (a do pedido do autor). */
export const STUDIO_TIERS = ['S', 'A', 'B', 'C', 'OTHER'] as const
export type StudioTier = (typeof STUDIO_TIERS)[number]

export const STUDIO_TIER_LABEL: Record<StudioTier, string> = {
  S: 'Categoria S — gigantes da indústria',
  A: 'Categoria A — excelência técnica e artística',
  B: 'Categoria B — sucessos internacionais',
  C: 'Categoria C — especialistas por gênero',
  OTHER: 'Outros estúdios',
}

/** Um título da filmografia, como vem da tabela da Wikipédia. */
export interface StudioTitle {
  year: string
  title: string
  director: string
  /** O material de origem (manga, light novel, jogo…). */
  source: string
  episodes: string
}

/** Uma seção da filmografia (TV, OVA, filmes…). */
export interface StudioSection {
  name: string
  titles: StudioTitle[]
}

/** Um post do canal do estúdio. */
export interface StudioPost {
  id: string
  /** ISO date do post. */
  date: string
  title: string
  body: string
  /** A fonte, quando o post nasceu de algo público (link ou veículo). */
  source?: string
}

export interface AnimeStudio {
  /** O slug estável (vem do nome). */
  id: string
  name: string
  tier: StudioTier
  /** O artigo da Wikipédia de onde a filmografia saiu. */
  wikipedia: string
  founded?: string
  headquarters?: string
  employees?: string
  website?: string
  /** Como o estúdio opera (estrutura, produção, terceirização). */
  operations?: string
  /** Qual o principal mercado (TV, streaming, cinema, licenciamento). */
  market?: string
  /**
   * O MAIOR INVESTIMENTO na data informada — atualizado a cada mês pela
   * rotina de curadoria (`updatedAt` carrega a data da última revisão).
   */
  investment?: string
  /** Quando estes campos foram revisados pela última vez (ISO). */
  curatedAt?: string
  biography: string
  sections: StudioSection[]
  channel: StudioPost[]
}

export const AnimeStudioSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  tier: z.enum(STUDIO_TIERS),
  wikipedia: z.string().min(1),
  founded: z.string().optional(),
  headquarters: z.string().optional(),
  employees: z.string().optional(),
  website: z.string().optional(),
  operations: z.string().optional(),
  market: z.string().optional(),
  investment: z.string().optional(),
  curatedAt: z.string().optional(),
  biography: z.string().default(''),
  sections: z.array(
    z.object({
      name: z.string(),
      titles: z.array(
        z.object({ year: z.string(), title: z.string(), director: z.string(), source: z.string(), episodes: z.string() }),
      ),
    }),
  ).default([]),
  channel: z
    .array(z.object({ id: z.string(), date: z.string(), title: z.string(), body: z.string(), source: z.string().optional() }))
    .default([]),
})

/** Quantos títulos a filmografia do estúdio tem (para ordenar e informar). */
export function studioTitleCount(studio: AnimeStudio): number {
  return studio.sections.reduce((n, s) => n + s.titles.length, 0)
}

/** O estúdio por id. */
export function studioById(studios: readonly AnimeStudio[], id: string): AnimeStudio | undefined {
  return studios.find((s) => s.id === id)
}

/**
 * A seção de séries de TV (a que o app usa como referência principal).
 *
 * MEDIDO: o nome da seção varia muito — "Television series", "TV series",
 * "Anime television series", e a MADHOUSE organiza por DÉCADA
 * ("1979–2000", "2000s", "2010s", "2020s"). Quando nenhuma casa com o nome,
 * cai na MAIOR seção, que é a de TV em todo estúdio grande.
 */
export function studioTvTitles(studio: AnimeStudio): StudioTitle[] {
  const named = studio.sections.find((s) => /^(television|tv|anime television)/i.test(s.name))
  if (named) return named.titles
  const biggest = [...studio.sections].sort((a, b) => b.titles.length - a.titles.length)[0]
  return biggest?.titles ?? []
}

/**
 * Todos os animes do catálogo, para o SELETOR de referência: o autor escolhe
 * o estúdio e, dentro dele, o anime que vai guiar a arte do projeto.
 */
export interface ReferenceAnime {
  studioId: string
  studioName: string
  title: string
  year: string
  source: string
}

/**
 * Todos os animes do catálogo, para o SELETOR de referência.
 *
 * MEDIDO: usar só a seção de TV perdia títulos — a MADHOUSE organiza a
 * filmografia por década ("1979–2000", "2000s", "2010s", "2020s") e Frieren
 * (2023) ficava fora da "maior seção". Aqui entram TODAS as seções, e o
 * ordenamento é por ano decrescente (o que é mais recente primeiro).
 */
export function referenceAnimes(studios: readonly AnimeStudio[]): ReferenceAnime[] {
  const out: ReferenceAnime[] = []
  for (const s of studios) {
    for (const sec of s.sections) {
      for (const t of sec.titles) {
        if (t.title.length < 2) continue
        out.push({ studioId: s.id, studioName: s.name, title: t.title, year: t.year, source: t.source })
      }
    }
  }
  return out.sort((a, b) => Number(b.year.slice(0, 4)) - Number(a.year.slice(0, 4)) || a.title.localeCompare(b.title))
}

/** A direção de arte que o anime de referência sugere (tags do modelo de imagem). */
export function referenceDirection(anime: ReferenceAnime): string {
  const base = `reference anime: ${anime.title} (${anime.year}, ${anime.studioName})`
  return `${base} — keep the same visual language, palette and line quality`
}