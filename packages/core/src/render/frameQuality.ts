/**
 * frameQuality — o PORTÃO DE QUALIDADE do quadro.
 *
 * POR QUE ISTO EXISTE
 * -------------------
 * O espaço público de anime (Gradio/HF) entrega às vezes um quadro CORROMPIDO
 * mesmo respondendo "complete". A corrupção tem uma assinatura medida
 * (dez/2026, espaço `votepurchase/animagine-xl-3.1`):
 *
 *   1. VAE ESTOURADO (listras brancas)
 *      O VAE do SDXL estoura em fp16 e devolve NaN/clamp: o pixel vira branco
 *      e o.decode fica com RUÍDO cromático (ex.: 237,252,247 em vez de
 *      255,255,255). O resultado são FAIXAS VERTICAIS brancas atravessando o
 *      personagem. Medido: `char-medium.png` saiu com o cabelo rasgado em
 *      lâminas brancas — e o recorte por inundação levou essas listras
 *      embora, shatterando o personagem no vídeo final.
 *
 *   2. SATURAÇÃO EM MASSA (neon)
 *      Regiões (olhos, cabelo) saturam e ficam fluorescentes. Medido:
 *      `char-close.png` ficou com olhos gigantes e desligados.
 *
 *   3. QUADRO VAZIO / TELA PRETA
 *      A quota pode responder com um quadro sem nada.
 *
 * A ASSINATURA DE 1 é a que interessa: num PNG saudável o fundo branco é
 * EXATO e forma uma REGIÃO grande e homogênea — poucos pixels brancos têm
 * vizinho saturado. Num quadro corrompido o branco é uma FAIXA fina entre
 * pixels coloridos, ou seja, a maioria dos pixels brancos tem vizinho
 * saturado a 2 px de distância. A MEDIÇÃO (fração de pixels brancos com
 * vizinho saturado) separa sem sobreposição:
 *
 *   saudável  →  0,1% … 2,5%
 *   corrompido →  3,8% … 17,8%
 *
 * Por isso o portão existe: um quadro que não passa NÃO vai para o vídeo.
 * Ele é regenerado com outro seed (a saída é determinística para um seed,
 * logo um seed diferente devolve outra composição — e outro rosto).
 */
import sharp from 'sharp'

export type FrameKind = 'character' | 'background'

export interface FrameQualityMetrics {
  width: number
  height: number
  /**
   * Fração de pixels claros que têm vizinho saturado a 2 px — a assinatura
   * das listras brancas do VAE.
   */
  interleaveRatio: number
  /** Fração de pixels com saturação altíssima (o "neon"). */
  neonRatio: number
  /** Desvio padrão da luminância (0 = quadro liso/vazio). */
  stdDev: number
  /** Fração de pixels praticamente brancos. */
  whiteRatio: number
}

export interface FrameQualityReport {
  ok: boolean
  /** Motivos da reprovação (vazio quando aprovado). */
  reasons: string[]
  metrics: FrameQualityMetrics
}

export interface FrameQualityOptions {
  kind?: FrameKind
  /** Acima disso o quadro é rejeitado (listras do VAE). */
  maxInterleaveRatio?: number
  /** Acima disso o quadro é rejeitado (neon). */
  maxNeonRatio?: number
  /** Abaixo disso o quadro é rejeitado (vazio). */
  minStdDev?: number
}

/**
 * Os limites por tipo de quadro. São DIFERENTES porque o interleave só é
 * sinal de corrupção num personagem sobre fundo chapado: num cenário de
 * cidade, o branco da janela ao lado do azul saturado é arte legítima.
 *
 * CALIBRADO NAS AMOSTRAS MEDIDAS (dez/2026): os cenários de anime reais que
 * o espaço devolveu ficaram entre 1,4% e 6,7% de neon (o de noite, todo
 * azul, foi o mais alto) — 12% dá folga sem abrir a porta para o quadro
 * estourado (que saiu acima de 4% no personagem).
 */
export const FRAME_LIMITS: Record<FrameKind, Required<Omit<FrameQualityOptions, 'kind'>>> = {
  character: { maxInterleaveRatio: 0.04, maxNeonRatio: 0.02, minStdDev: 8 },
  background: { maxInterleaveRatio: 0.95, maxNeonRatio: 0.25, minStdDev: 8 },
}

const SATURATION_THRESHOLD = 0.35
const NEON_SATURATION = 0.72
const NEON_VALUE = 0.85
const WHITE_MIN = 228
const WHITE_MAX = 238
const INTERLEAVE_RADIUS = 2
/** Fração saturada numa janela 5×5 que já conta como "vizinho saturado". */
const INTERLEAVE_DENSITY = 0.18

/**
 * Avalia um quadro a partir dos pixels crus. É a parte pura (testável sem
 * arquivo); `evaluateFrameFile` é o embrulho com sharp.
 */
export function evaluateFramePixels(
  pixels: Uint8Array,
  width: number,
  height: number,
  channels: number,
  options: FrameQualityOptions = {},
): FrameQualityReport {
  const kind = options.kind ?? 'character'
  const limits = FRAME_LIMITS[kind]
  const maxInterleave = options.maxInterleaveRatio ?? limits.maxInterleaveRatio
  const maxNeon = options.maxNeonRatio ?? limits.maxNeonRatio
  const minStdDev = options.minStdDev ?? limits.minStdDev

  const total = width * height
  const reasons: string[] = []
  if (total === 0 || channels < 3) {
    return {
      ok: false,
      reasons: ['quadro vazio'],
      metrics: { width, height, interleaveRatio: 1, neonRatio: 1, stdDev: 0, whiteRatio: 1 },
    }
  }

  const saturated = new Uint8Array(total)
  const isWhite = new Uint8Array(total)
  let neon = 0
  let white = 0
  let sum = 0
  let sumSq = 0

  for (let i = 0; i < total; i++) {
    const r = pixels[i * channels] ?? 0
    const g = pixels[i * channels + 1] ?? 0
    const b = pixels[i * channels + 2] ?? 0
    const min = Math.min(r, g, b)
    const max = Math.max(r, g, b)
    const sat = max === 0 ? 0 : (max - min) / max
    if (sat > SATURATION_THRESHOLD) saturated[i] = 1
    if (sat > NEON_SATURATION && max / 255 > NEON_VALUE) neon++
    if (min > WHITE_MIN && max > WHITE_MAX) {
      isWhite[i] = 1
      white++
    }
    const luminance = 0.299 * r + 0.587 * g + 0.114 * b
    sum += luminance
    sumSq += luminance * luminance
  }

  // Soma de área (integral image) da máscara saturada.
  const stride = width + 1
  const integral = new Float64Array((width + 1) * (height + 1))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      integral[(y + 1) * stride + (x + 1)] =
        (saturated[y * width + x] ?? 0) +
        (integral[y * stride + (x + 1)] ?? 0) +
        (integral[(y + 1) * stride + x] ?? 0) -
        (integral[y * stride + x] ?? 0)
    }
  }
  const windowSum = (x0: number, y0: number, x1: number, y1: number): number =>
    (integral[y1 * stride + x1] ?? 0) -
    (integral[y0 * stride + x1] ?? 0) -
    (integral[y1 * stride + x0] ?? 0) +
    (integral[y0 * stride + x0] ?? 0)

  let interleaved = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (isWhite[y * width + x] !== 1) continue
      const x0 = Math.max(0, x - INTERLEAVE_RADIUS)
      const y0 = Math.max(0, y - INTERLEAVE_RADIUS)
      const x1 = Math.min(width, x + INTERLEAVE_RADIUS + 1)
      const y1 = Math.min(height, y + INTERLEAVE_RADIUS + 1)
      const area = (x1 - x0) * (y1 - y0)
      if (windowSum(x0, y0, x1, y1) / area > INTERLEAVE_DENSITY) interleaved++
    }
  }

  const mean = sum / total
  const stdDev = Math.sqrt(Math.max(0, sumSq / total - mean * mean))
  const metrics: FrameQualityMetrics = {
    width,
    height,
    interleaveRatio: white > 0 ? interleaved / white : 0,
    neonRatio: neon / total,
    stdDev,
    whiteRatio: white / total,
  }

  if (metrics.interleaveRatio > maxInterleave) {
    reasons.push(
      `listras brancas do VAE (interleave ${(metrics.interleaveRatio * 100).toFixed(1)}% > ${(maxInterleave * 100).toFixed(0)}%)`,
    )
  }
  if (metrics.neonRatio > maxNeon) {
    reasons.push(`saturação neon (${(metrics.neonRatio * 100).toFixed(1)}% > ${(maxNeon * 100).toFixed(0)}%)`)
  }
  if (metrics.stdDev < minStdDev) {
    reasons.push(`quadro sem desenho (desvio ${metrics.stdDev.toFixed(1)} < ${minStdDev})`)
  }
  if (metrics.whiteRatio > 0.995) {
    reasons.push('quadro praticamente em branco')
  }

  return { ok: reasons.length === 0, reasons, metrics }
}

/** Avalia um quadro em arquivo (PNG/JPEG/WebP). */
export async function evaluateFrameFile(file: string, options: FrameQualityOptions = {}): Promise<FrameQualityReport> {
  try {
    const { data, info } = await sharp(file)
      .resize({ width: 384, fit: 'inside', withoutEnlargement: true })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    return evaluateFramePixels(data, info.width, info.height, info.channels, options)
  } catch {
    return {
      ok: false,
      reasons: ['não foi possível ler a imagem'],
      metrics: { width: 0, height: 0, interleaveRatio: 1, neonRatio: 1, stdDev: 0, whiteRatio: 1 },
    }
  }
}

/** Resumo curto para o log do gerador. */
export function describeQuality(report: FrameQualityReport): string {
  if (report.ok) return 'ok'
  return report.reasons.join('; ')
}
