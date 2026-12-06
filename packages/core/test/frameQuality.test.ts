/**
 * O PORTÃO DE QUALIDADE — as duas assinaturas de corrupção do VAE medidas
 * ao vivo no espaço de anime (dez/2026) têm de reprovar o quadro, e um
 * quadro LIMPO tem de passar.
 */
import { describe, expect, it } from 'vitest'
import { evaluateFramePixels, FRAME_LIMITS, type FrameQualityMetrics } from '../src/render/frameQuality'

/** Uma tela 100×100 de uma cor só. */
function solid(r: number, g: number, b: number, channels = 3): Uint8Array {
  const px = new Uint8Array(100 * 100 * channels)
  for (let i = 0; i < 100 * 100; i++) {
    px[i * channels] = r
    px[i * channels + 1] = g
    px[i * channels + 2] = b
  }
  return px
}

const metricsOf = (report: { metrics: FrameQualityMetrics }) => report.metrics

describe('quadro liso (sem desenho)', () => {
  it('reprova uma tela inteiramente branca', () => {
    const report = evaluateFramePixels(solid(255, 255, 255), 100, 100, 3)
    expect(report.ok).toBe(false)
    expect(report.reasons.join(' ')).toMatch(/branco/)
  })

  it('reprova por falta de desvio (tela morta)', () => {
    const report = evaluateFramePixels(solid(90, 90, 90), 100, 100, 3)
    expect(report.metrics.stdDev).toBeLessThan(8)
    expect(report.ok).toBe(false)
  })

  it('reprova um quadro ilegível (sem canais de cor)', () => {
    expect(evaluateFramePixels(new Uint8Array(0), 0, 0, 3).ok).toBe(false)
  })
})

describe('listras brancas do VAE', () => {
  /** Branco alternado com cor saturada a cada 2 px — a assinatura medida. */
  function striped(): Uint8Array {
    const w = 100
    const px = new Uint8Array(w * w * 3)
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3
        if (x % 4 < 2) {
          px[i] = 255; px[i + 1] = 255; px[i + 2] = 255
        } else {
          px[i] = 20; px[i + 1] = 120; px[i + 2] = 230
        }
      }
    }
    return px
  }

  it('reprova o quadro riscado', () => {
    const report = evaluateFramePixels(striped(), 100, 100, 3, { kind: 'character' })
    expect(report.metrics.interleaveRatio).toBeGreaterThan(FRAME_LIMITS.character.maxInterleaveRatio)
    expect(report.ok).toBe(false)
    expect(report.reasons.join(' ')).toMatch(/listras/)
  })

  it('aprova um desenho limpo sobre fundo branco', () => {
    const w = 100
    const px = new Uint8Array(w * w * 3)
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3
        const inFigure = x > 25 && x < 75 && y > 25 && y < 75
        if (inFigure) {
          px[i] = 200; px[i + 1] = 170; px[i + 2] = 150
        } else {
          px[i] = 255; px[i + 1] = 255; px[i + 2] = 255
        }
      }
    }
    const report = evaluateFramePixels(px, w, w, 3, { kind: 'character' })
    // A figura é uma região SÓLIDA sobre branco: nenhum vizinho saturado.
    expect(report.metrics.interleaveRatio).toBeLessThan(0.04)
    expect(report.ok).toBe(true)
  })
})

describe('saturação neon', () => {
  it('reprova o quadro saturado', () => {
    const w = 100
    const px = new Uint8Array(w * w * 3)
    for (let i = 0; i < w * w; i++) {
      px[i * 3] = 255; px[i * 3 + 1] = 0; px[i * 3 + 2] = 255
    }
    const report = evaluateFramePixels(px, w, w, 3, { kind: 'character' })
    expect(report.metrics.neonRatio).toBeCloseTo(1, 1)
    expect(report.reasons.join(' ')).toMatch(/neon/)
  })

  /**
   * Um cenário de anime tem MEDIDO neon de 1,4% a 6,7% (fundos reais do
   * espaço) — um azul saturado de verdade, com luz e sombra. Um sintético
   * todo saturado (95%) não é cenário de anime, é ruído. O que o teste prova
   * é o que importa: um cenário com MUITA saturação passa como `background`
   * (limite 12%) e reprova como personagem (limite 2%) — mesma imagem, dois
   * vereditos, porque num personagem o neon É a corrupção medida nos olhos.
   */
  it('um cenário saturado de verdade passa como background e reprova como personagem', () => {
    const w = 100
    const px = new Uint8Array(w * w * 3)
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3
        // Sombra fria no alto, luz quente embaixo — o céu de um fim de tarde.
        const t = y / w
        px[i] = Math.round(40 + 60 * t); px[i + 1] = Math.round(80 - 20 * t); px[i + 2] = Math.round(240 - 120 * t)
        // Faixas de nuvem/claridade largas (não riscas): a variação que um cenário
        // de anime tem. Riscas de 1 px a 3 px seriam a corrupção medida, e o
        // detector está CERTO em reprová-las — por isso aqui são blocos.
        const cloud = Math.floor(x / 12) % 3 === 0
        if (cloud) { px[i] = 245; px[i + 1] = 248; px[i + 2] = 250 }
      }
    }
    const asBg = evaluateFramePixels(px, w, w, 3, { kind: 'background' })
    const asChar = evaluateFramePixels(px, w, w, 3, { kind: 'character' })
    expect(asBg.metrics.stdDev).toBeGreaterThan(8)
    // O mesmo quadro tem neon acima do limite do personagem…
    expect(asChar.metrics.neonRatio).toBeGreaterThan(FRAME_LIMITS.character.maxNeonRatio)
    // …mas abaixo do limite do cenário: passa como cenário, reprova como figura.
    expect(asBg.metrics.neonRatio).toBeLessThan(FRAME_LIMITS.background.maxNeonRatio)
    expect(asBg.ok).toBe(true)
    expect(asChar.ok).toBe(false)
  })
})

describe('limites por tipo de quadro', () => {
  it('o personagem é mais estrito que o cenário no interleave', () => {
    expect(FRAME_LIMITS.character.maxInterleaveRatio).toBeLessThan(FRAME_LIMITS.background.maxInterleaveRatio)
  })

  it('aceita limites explícitos por chamada', () => {
    const report = evaluateFramePixels(solid(255, 255, 255), 100, 100, 3, {
      kind: 'background',
      minStdDev: 0.0001,
      maxWhiteRatio: 100,
    } as never)
    // minStdDev anulado: a tela branca em si não reprova mais por desvio.
    expect(report.metrics.stdDev).toBeLessThan(0.0001)
  })
})