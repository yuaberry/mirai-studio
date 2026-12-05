import { describe, expect, it } from 'vitest'
import {
  ANIME_BASE_PRESETS,
  ANIME_QUALITY_PRESETS,
  ProjectConfig,
  animeBaseById,
  animeBaseDirection,
  filterAnimeBases,
  qualityPresetById,
} from '../src'

describe('anime base', () => {
  it('ids únicos e toda base com direção de arte concreta', () => {
    const ids = ANIME_BASE_PRESETS.map((b) => b.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const base of ANIME_BASE_PRESETS) {
      expect(base.artDirection.length).toBeGreaterThan(40)
      expect(base.lineart.length).toBeGreaterThan(10)
      expect(base.palette.length).toBeGreaterThan(10)
      expect(base.lighting.length).toBeGreaterThan(10)
    }
  })

  it('oferece as referências pedidas pelo autor', () => {
    expect(animeBaseById('rezero')?.label).toBe('Re:Zero')
    expect(animeBaseById('nagatoro')?.label).toBe('Nagatoro-san')
  })

  it('o elenco da base vem com descritor em INGLÊS (é o que o gerador lê)', () => {
    const withCast = ANIME_BASE_PRESETS.filter((b) => b.cast.length > 0)
    expect(withCast.length).toBeGreaterThanOrEqual(4)
    for (const base of withCast) {
      for (const member of base.cast) {
        expect(member.appearanceEn).toMatch(/hair|eyes/)
        expect(member.appearanceEn).toMatch(/1girl|1boy/)
        expect(member.appearancePt.length).toBeGreaterThan(20)
      }
    }
  })

  it('a base madura só aparece com o Mature Mode', () => {
    expect(filterAnimeBases(false).some((b) => b.mature)).toBe(false)
    expect(filterAnimeBases(true).some((b) => b.mature)).toBe(true)
  })

  it('a direção do prompt não depende do TÍTULO da obra, e some sem base', () => {
    const direction = animeBaseDirection('nagatoro')
    expect(direction).toContain('blush')
    expect(direction).not.toContain('Nagatoro-san')
    expect(animeBaseDirection('nao-existe')).toBeNull()
    expect(animeBaseDirection(undefined)).toBeNull()
  })
})

describe('definição do anime', () => {
  it('presets válidos e ordenados por polimento', () => {
    for (const q of ANIME_QUALITY_PRESETS) {
      expect(q.width).toBeGreaterThanOrEqual(1280)
      expect(q.fps).toBe(24)
      expect(q.crf).toBeGreaterThan(0)
      expect(q.steps).toBeGreaterThanOrEqual(20)
    }
    expect(qualityPresetById('full-hd').width).toBe(1920)
    expect(qualityPresetById('desconhecido').id).toBe('tv-hd')
  })
})

describe('o manifesto guarda as escolhas', () => {
  it('aceita animeBase, elenco da base e definição', () => {
    const config = ProjectConfig.parse({
      title: 'Teste',
      animeBase: 'rezero',
      animeBaseCast: true,
      qualityPreset: 'full-hd',
    })
    expect(config.animeBase).toBe('rezero')
    expect(config.animeBaseCast).toBe(true)
    expect(config.qualityPreset).toBe('full-hd')
  })

  it('projetos antigos (sem os campos) continuam abrindo', () => {
    const config = ProjectConfig.parse({ title: 'Antigo' })
    expect(config.animeBase).toBeUndefined()
    expect(config.qualityPreset).toBeUndefined()
  })
})
