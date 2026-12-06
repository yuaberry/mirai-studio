/**
 * O catálogo de estúdios: os dados têm de ser REAIS e consistentes — o autor
 * escolhe o estúdio/anime de referência na criação do projeto, então um
 * catálogo quebrado vira direção de arte errada.
 */
import { describe, expect, it } from 'vitest'
import {
  ANIME_STUDIOS,
  STUDIO_TIERS,
  studioById,
  studioTitleCount,
  studioTvTitles,
  referenceAnimes,
  referenceDirection,
} from '../src/index'

describe('catálogo de estúdios', () => {
  it('tem estúdios e filmografia importada', () => {
    expect(ANIME_STUDIOS.length).toBeGreaterThan(30)
    const total = ANIME_STUDIOS.reduce((n, s) => n + studioTitleCount(s), 0)
    expect(total).toBeGreaterThan(1500)
  })

  it('todo estúdio tem id estável, nome e link da Wikipédia', () => {
    for (const s of ANIME_STUDIOS) {
      expect(s.id).toMatch(/^[a-z0-9-]+$/)
      expect(s.name.length).toBeGreaterThan(1)
      expect(s.wikipedia).toMatch(/^https:\/\/en\.wikipedia\.org\/wiki\//)
      expect(STUDIO_TIERS).toContain(s.tier)
    }
  })

  it('os ids são únicos (o seletor do app usa o id)', () => {
    const ids = ANIME_STUDIOS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('os estúdios curados têm biografia, mercado e investimento', () => {
    const curated = ANIME_STUDIOS.filter((s) => s.biography.length > 0)
    expect(curated.length).toBeGreaterThan(25)
    for (const s of curated) {
      expect(s.market, `${s.name} sem mercado`).toBeTruthy()
      expect(s.operations, `${s.name} sem operação`).toBeTruthy()
      expect(s.investment, `${s.name} sem investimento`).toBeTruthy()
      expect(s.curatedAt, `${s.name} sem data de curadoria`).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })

  it('Diomedéa está no catálogo com o anime citado pelo autor', () => {
    const diomedea = ANIME_STUDIOS.find((s) => /Diomed/i.test(s.name))
    expect(diomedea).toBeDefined()
    const titles = diomedea!.sections.flatMap((sec) => sec.titles.map((t) => t.title))
    expect(titles.some((t) => /Magical Revolution/.test(t))).toBe(true)
    expect(studioTitleCount(diomedea!)).toBeGreaterThan(20)
  })

  it('a filmografia vem com ano e diretor (tabela da Wikipédia)', () => {
    const tv = studioTvTitles(ANIME_STUDIOS.find((s) => /Diomed/i.test(s.name))!)
    expect(tv.length).toBeGreaterThan(10)
    for (const t of tv.slice(0, 5)) {
      expect(t.year).toMatch(/^\d{4}/)
      expect(t.title.length).toBeGreaterThan(2)
    }
  })
})

describe('o anime de referência', () => {
  it('lista todos os títulos de TV do catálogo', () => {
    const refs = referenceAnimes(ANIME_STUDIOS)
    expect(refs.length).toBeGreaterThan(800)
    for (const r of refs.slice(0, 20)) {
      expect(r.studioId).toBeTruthy()
      expect(r.studioName).toBeTruthy()
      expect(r.title.length).toBeGreaterThan(2)
    }
  })

  it('a direção de referência carrega estúdio e ano', () => {
    const ref = referenceAnimes(ANIME_STUDIOS)[0]!
    const dir = referenceDirection(ref)
    expect(dir).toContain(ref.title)
    expect(dir).toContain(ref.studioName)
    expect(dir).toContain(String(ref.year))
  })

  it('um anime conhecido é encontrável pelo nome', () => {
    const refs = referenceAnimes(ANIME_STUDIOS)
    // Frieren (Madhouse, 2023) — o teste de fumaça do catálogo inteiro.
    expect(refs.filter((r) => /Frieren/i.test(r.title)).length).toBeGreaterThan(0)
    expect(refs.some((r) => /Magical Revolution/.test(r.title))).toBe(true)
    expect(refs.some((r) => /Violet Evergarden/i.test(r.title))).toBe(true)
    expect(refs.some((r) => /Nagatoro/i.test(r.title))).toBe(true)
  })
})

describe('consulta por id', () => {
  it('studioById acha o estúdio certo', () => {
    const first = ANIME_STUDIOS[0]!
    expect(studioById(ANIME_STUDIOS, first.id)?.name).toBe(first.name)
    expect(studioById(ANIME_STUDIOS, 'nao-existe')).toBeUndefined()
  })
})