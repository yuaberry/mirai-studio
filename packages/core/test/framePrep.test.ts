/**
 * framePrep + compositor adaptativo — os dois problemas medidos contra o
 * endpoint gratuito: a marca d'água do canto e a chave de cor que o modelo
 * não obedece.
 */
import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import {
  chromaKeyFilter,
  cutoutBackground,
  delogoFilter,
  detectBackdropColor,
  fillLogoWithColor,
  imageStdDev,
  logoBox,
  logoPixelRatio,
  regionChangedRatio,
  rgbToHex,
} from '../src/render/framePrep'
import { parallaxFilterComplex, SHOT_POSE_LADDER, characterPosePrompt } from '../src/render/parallaxCompositor'

const dir = mkdtempSync(join(tmpdir(), 'mirai-frameprep-'))

/** Uma imagem de teste: fundo chapado + um "logo" branco no canto. */
async function makeFrame(
  file: string,
  opts: {
    width?: number
    height?: number
    backdrop: { r: number; g: number; b: number }
    logo?: boolean
    /** Uma figura vertical no centro — o que o recorte precisa achar. */
    figure?: boolean
  } = {
    backdrop: { r: 115, g: 126, b: 130 },
  },
): Promise<string> {
  const width = opts.width ?? 768
  const height = opts.height ?? 512
  const box = logoBox(width, height)
  const layers: sharp.OverlayOptions[] = []
  if (opts.logo !== false) {
    layers.push({
      input: {
        create: {
          width: Math.round(box.w * 0.7),
          height: Math.round(box.h * 0.4),
          channels: 3,
          background: { r: 255, g: 255, b: 255 },
        },
      },
      left: box.x + 10,
      top: box.y + 5,
    })
  }
  if (opts.figure) {
    // Uma "pessoa": cabeça redonda + tronco, ocupando ~28% do quadro e
    // mais alta que larga — a silhueta que o recorte devolve como caixa.
    const figureW = Math.round(width * 0.22)
    const figureH = Math.round(height * 0.55)
    layers.push({
      input: {
        create: {
          width: figureW,
          height: figureH,
          channels: 4,
          background: { r: 205, g: 165, b: 145, alpha: 1 },
        },
      },
      left: Math.round((width - figureW) / 2),
      top: Math.round(height * 0.2),
    })
  }
  await sharp({
    create: { width, height, channels: 3, background: opts.backdrop },
  })
    .composite(layers)
    .jpeg({ quality: 92 })
    .toFile(file)
  return file
}

describe('framePrep — a marca d’água do canto inferior direito', () => {
  it('a caixa cobre o logo medido (82–99% da largura, 95–98% da altura)', () => {
    const box = logoBox(768, 512)
    expect(box.x / 768).toBeLessThanOrEqual(0.82)
    expect((box.x + box.w) / 768).toBeGreaterThanOrEqual(0.98)
    expect(box.y / 512).toBeLessThanOrEqual(0.95)
    expect((box.y + box.h) / 512).toBeGreaterThanOrEqual(0.97)
  })

  it('a caixa nunca estoura o quadro', () => {
    for (const [w, h] of [[100, 100], [1344, 768], [1920, 1080], [64, 32]] as const) {
      const box = logoBox(w, h)
      expect(box.x + box.w).toBeLessThanOrEqual(w)
      expect(box.y + box.h).toBeLessThanOrEqual(h)
      expect(box.w).toBeGreaterThan(0)
      expect(box.h).toBeGreaterThan(0)
    }
  })

  it('detecta o logo e some depois de preenchido com a cor do fundo', async () => {
    const file = join(dir, 'logo.jpg')
    await makeFrame(file, { backdrop: { r: 115, g: 126, b: 130 } })
    const before = await logoPixelRatio(file)
    expect(before).toBeGreaterThan(0.01)

    const color = (await detectBackdropColor(file))!
    expect(color.r).toBeGreaterThan(100)
    expect(color.g).toBeGreaterThan(110)
    expect(color.b).toBeGreaterThan(115)

    const out = join(dir, 'logo-filled.jpg')
    expect(await fillLogoWithColor(file, out, color)).toBe(true)
    const after = await logoPixelRatio(out)
    expect(after).toBeLessThan(before / 4)
  })

  it('a cor do fundo ignora a marca (amostra só a borda útil)', async () => {
    const gray = join(dir, 'gray.jpg')
    await makeFrame(gray, { backdrop: { r: 115, g: 126, b: 130 } })
    const magenta = join(dir, 'magenta.jpg')
    await makeFrame(magenta, { backdrop: { r: 255, g: 0, b: 255 } })
    const a = await detectBackdropColor(gray)
    const b = await detectBackdropColor(magenta)
    expect(a!.r).toBeLessThan(180)
    expect(b!.r).toBeGreaterThan(220)
    expect(b!.g).toBeLessThan(60)
  })
})

describe('framePrep — filtros', () => {
  it('a chave usa a cor medida (não magenta fixa)', () => {
    const filter = chromaKeyFilter({ r: 115, g: 126, b: 130 })
    expect(filter).toContain('chromakey=0x737E82')
    expect(filter).not.toContain('FF00FF')
  })

  it('rgbToHex formata em 0xRRGGBB', () => {
    expect(rgbToHex({ r: 255, g: 0, b: 255 })).toBe('0xFF00FF')
    expect(rgbToHex({ r: 0, g: 0, b: 0 })).toBe('0x000000')
  })

  it('o delogo fica estritamente dentro do quadro', () => {
    const filter = delogoFilter(768, 512)
    const m = /delogo=x=(\d+):y=(\d+):w=(\d+):h=(\d+)/.exec(filter)!
    const x = Number(m[1])
    const y = Number(m[2])
    const w = Number(m[3])
    const h = Number(m[4])
    expect(x).toBeGreaterThan(0)
    expect(y).toBeGreaterThan(0)
    expect(x + w).toBeLessThan(768)
    expect(y + h).toBeLessThan(512)
  })
})

describe('framePrep — o recorte por inundação', () => {
  it('remove o fundo degradê e preserva o personagem', async () => {
    const file = join(dir, 'cut.jpg')
    const width = 200
    const height = 260
    // fundo em degradê (como o modelo devolve) + um "personagem" no centro
    const raw = Buffer.alloc(width * height * 3)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 3
        const inside = x > 70 && x < 130 && y > 30 && y < 230
        raw[i] = inside ? 220 : 100 + Math.round((y / height) * 30)
        raw[i + 1] = inside ? 40 : 115 + Math.round((y / height) * 25)
        raw[i + 2] = inside ? 60 : 130 + Math.round((y / height) * 20)
      }
    }
    await sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).toFile(file)

    const out = join(dir, 'cut.png')
    const result = await cutoutBackground(file, out)
    expect(result.ok).toBe(true)
    expect(result.removedRatio).toBeGreaterThan(0.4)

    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true })
    const alphaAt = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3] ?? 255
    expect(alphaAt(5, 5)).toBeLessThan(40) // fundo = transparente
    expect(alphaAt(100, 120)).toBeGreaterThan(200) // personagem = opaco
    // a forma do recorte prova que é uma figura vertical (e não uma parede)
    expect(result.foregroundRatio).toBeGreaterThan(0.05)
    expect(result.foregroundRatio).toBeLessThan(0.5)
    expect(result.box.h).toBeGreaterThan(result.box.w)
  })

  /**
   * A proporção removida e a CAIXA provam que o recorte achou a figura e
   * não uma parede inteira. MEDIDO neste fixture (figura de 0.22×0.55):
   * foreground 15,7% (a figura é 12,1% do quadro — a diferença é o halo de
   * 1 px que o JPEG deixa na borda, e que a suavização do alfa consome) e
   * caixa 0,25×0,63 — a silhueta real, mais alta que larga.
   */
  it('a recorte devolve a proporção removida e a caixa da figura (o pipeline valida)', async () => {
    const file = join(dir, 'cut2.jpg')
    await makeFrame(file, { backdrop: { r: 115, g: 126, b: 130 }, logo: false, figure: true })
    const result = await cutoutBackground(file, join(dir, 'cut2.png'))
    expect(result.ok).toBe(true)
    expect(result.removedRatio).toBeGreaterThan(0.8)
    expect(result.foregroundRatio).toBeLessThan(0.3)
    // A caixa é a figura: estreita e alta, e não o quadro inteiro.
    expect(result.box.w).toBeGreaterThan(0.1)
    expect(result.box.w).toBeLessThan(0.45)
    expect(result.box.h).toBeGreaterThan(result.box.w)
  })

  it('o portão de quadro vazio: parede tem desvio baixo, ilustração tem alto', async () => {
    const wall = join(dir, 'wall.jpg')
    await makeFrame(wall, { backdrop: { r: 120, g: 122, b: 124 }, logo: false })
    expect(await imageStdDev(wall)).toBeLessThan(6)

    const varied = join(dir, 'varied.jpg')
    await makeFrame(varied, { backdrop: { r: 115, g: 126, b: 130 } })
    const { data, info } = await sharp(varied).raw().toBuffer({ resolveWithObject: true })
    for (let i = 0; i < data.length; i += 3) {
      if (i % 9 === 0) data[i] = (i * 37) % 255
    }
    const noisy = join(dir, 'noisy.jpg')
    await sharp(data, { raw: info }).jpeg({ quality: 92 }).toFile(noisy)
    expect(await imageStdDev(noisy)).toBeGreaterThan(12)
  })

  it('a prova da remoção: a região da marca mudou de verdade', async () => {
    const file = join(dir, 'changed.jpg')
    await makeFrame(file, { backdrop: { r: 115, g: 126, b: 130 } })
    const same = await regionChangedRatio(file, file)
    expect(same).toBe(0)

    const color = (await detectBackdropColor(file))!
    const out = join(dir, 'changed-out.jpg')
    await fillLogoWithColor(file, out, color)
    const changed = await regionChangedRatio(file, out)
    expect(changed).toBeGreaterThan(0.05)
  })
})

describe('compositor — chave adaptativa e enquadramento', () => {
  const spec = {
    preset: 'pushIn',
    durationSec: 4,
    fps: 24,
    width: 1014,
    height: 580,
    layers: {
      backgroundPath: 'bg.jpg',
      characterPath: 'ch.jpg',
      keyColor: { r: 115, g: 126, b: 130 },
      characterScale: 1.5,
    },
  } as const

  it('usa a cor medida na chave', () => {
    const filter = parallaxFilterComplex(spec)
    expect(filter).toContain('chromakey=0x737E82')
    expect(filter).not.toContain('chromakey=0xFF00FF')
  })

  it('não aplica chave quando a camada já tem alfa', () => {
    const filter = parallaxFilterComplex({
      ...spec,
      layers: { ...spec.layers, characterHasAlpha: true },
    })
    expect(filter).not.toContain('chromakey')
  })

  it('o plano do personagem define a altura da tela', () => {
    const wide = parallaxFilterComplex({ ...spec, layers: { ...spec.layers, characterScale: 0.6 } })
    const close = parallaxFilterComplex({ ...spec, layers: { ...spec.layers, characterScale: 2 } })
    const heightOf = (f: string) => Number(/scale=w=-2:h=(\d+)/.exec(f)![1])
    expect(heightOf(close)).toBeGreaterThan(heightOf(wide))
  })

  it('a respiração move o personagem no tempo', () => {
    expect(parallaxFilterComplex(spec)).toContain('sin(2*PI*t/3)')
  })
})

describe('o compositor em Full HD', () => {
  it('nenhuma dimensão ímpar entra no grafo (o x264 aborta com ímpar)', async () => {
    const { parallaxClipArgs } = await import('../src/render/parallaxCompositor')
    for (const scale of [0.58, 0.78, 0.92, 1.05, 0.95, 1.3, 1.95]) {
      const args = parallaxClipArgs('/tmp/x.mp4', {
        preset: 'pushIn',
        durationSec: 4,
        fps: 24,
        width: 1920,
        height: 1080,
        layers: {
          backgroundPath: 'bg.png',
          characterPath: 'ch.png',
          characterHasAlpha: true,
          characterScale: scale,
        },
      })
      const graph = args.join(' ')
      const pad = /pad=(\d+):(\d+)/.exec(graph)
      expect(pad, `escala ${scale}`).not.toBeNull()
      expect(Number(pad![1]) % 2, `largura do pad na escala ${scale}`).toBe(0)
      expect(Number(pad![2]) % 2, `altura do pad na escala ${scale}`).toBe(0)
      // o scale do personagem arredonda para par (w=-2), nunca w=-1
      expect(graph).toContain('scale=w=-2:')
      expect(graph).not.toContain('scale=w=-1:')
    }
  })
})

describe('a escada de poses — o que faz o shot ter MOVIMENTO', () => {
  const base = {
    preset: 'pushIn' as const,
    durationSec: 6,
    fps: 24,
    width: 1920,
    height: 1080,
    finish: false,
    layers: {
      backgroundPath: '/tmp/bg.png',
      characterPaths: ['/tmp/p0.png', '/tmp/p1.png', '/tmp/p2.png'],
      characterHasAlpha: true,
      characterScale: 0.84,
    },
  }

  it('monta os crossfades entre as poses (limited animation)', () => {
    const filter = parallaxFilterComplex(base)
    expect(filter).toContain('xfade=transition=fade')
    // 3 poses = 2 crossfades em cadeia
    expect(filter.match(/xfade/g)?.length).toBe(2)
    // cada pose vira um input normalizado para o MESMO formato
    expect(filter).toContain('format=yuva420p[p0]')
    expect(filter).toContain('format=yuva420p[p1]')
    expect(filter).toContain('format=yuva420p[p2]')
  })

  it('os offsets dos crossfades caem dentro da duração do plano', () => {
    const filter = parallaxFilterComplex(base)
    const offsets = [...filter.matchAll(/offset=([\d.]+)/g)].map((m) => Number(m[1]))
    expect(offsets.length).toBe(2)
    for (const o of offsets) {
      expect(o).toBeGreaterThan(0)
      expect(o).toBeLessThan(base.durationSec)
    }
    // a segunda pose entra DEPOIS da primeira
    expect(offsets[1]).toBeGreaterThan(offsets[0])
  })

  it('com UMA pose só, não há crossfade (o comportamento antigo)', () => {
    const filter = parallaxFilterComplex({ ...base, layers: { ...base.layers, characterPaths: ['/tmp/p0.png'] } })
    expect(filter).not.toContain('xfade')
  })

  it('a escada de prompts dá 3 poses por enquadramento', () => {
    expect(SHOT_POSE_LADDER.cowboy.length).toBeGreaterThanOrEqual(3)
    expect(SHOT_POSE_LADDER.close.length).toBeGreaterThanOrEqual(3)
    for (const pose of SHOT_POSE_LADDER.cowboy) expect(pose.length).toBeGreaterThan(10)
  })

  it('o prompt de pose mantém a assinatura e o fundo branco', () => {
    const p = characterPosePrompt('1girl, long light brown hair, amber eyes, school uniform', 'head tilted, one hand on hip', 'cowboy')
    expect(p).toContain('masterpiece, best quality')
    expect(p).toContain('cowboy shot')
    expect(p).toContain('head tilted, one hand on hip')
    expect(p).toContain('white background, simple background')
  })
})
