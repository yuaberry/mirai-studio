/**
 * framePrep — preparação dos quadros que o endpoint gratuito devolve.
 *
 * DOIS PROBLEMAS MEDIDOS (não são hipóteses — foram medidos ao vivo em
 * dezembro/2026 contra o endpoint anônimo do Pollinations):
 *
 * 1. A MARCA D'ÁGUA
 *    O tier anônimo estampa "pollinations.ai" no canto inferior-direito de
 *    TODA imagem — MESMO com `nologo=true` (medido: o parâmetro chega ao
 *    servidor nos metadados e a marca continua lá). A caixa medida:
 *      · 768×512  → x 630..757, y 486..501
 *      · 1024×576 → x 887..1013, y 550..565
 *    Ou seja: ~82–99% da largura, ~95–98% da altura. Este módulo dá a caixa
 *    genericamente e a remove.
 *
 * 2. O FUNDO QUE O MODELO NÃO OBEDECE
 *    O prompt pede "solid #FF00FF chroma key background" e o modelo devolve
 *    um fundo cinza-azulado (medido: RGB 115,126,130 — 0/12 amostras de
 *    borda magenta). Uma chave fixa em magenta NÃO remove nada: o
 *    personagem entra no quadro como um retângulo inteiro.
 *    A correção é ADAPTATIVA: medir a cor REAL do fundo da imagem e usá-la
 *    na chave (chromakey). É o que o compositor passa a fazer.
 *
 * O módulo é testável: as funções de medida works em memória (sharp) e as de
 * filtro são strings puras (como o resto do stack de render).
 */
import sharp from 'sharp'

export interface Rgb {
  r: number
  g: number
  b: number
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/**
 * A caixa da marca d'água, em coordenadas relativas (medidas acima).
 * Generosa de propósito: cobrir o logo inteiro custa um pedacinho de canto,
 * deixar resto de logo custa a confiança no resultado.
 */
export function logoBox(width: number, height: number): Box {
  const x = Math.max(0, Math.round(width * 0.8))
  const y = Math.max(0, Math.round(height * 0.94))
  return {
    x,
    y,
    w: Math.max(1, Math.min(width - x, Math.round(width * 0.2))),
    h: Math.max(1, Math.min(height - y, Math.round(height * 0.06))),
  }
}

/** O hex da cor, para o `chromakey` do FFmpeg. */
export function rgbToHex(color: Rgb): string {
  const part = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase()
  return `0x${part(color.r)}${part(color.g)}${part(color.b)}`
}

/**
 * A cor REAL do fundo: a mediana das pixels da BORDA (a moldura da imagem).
 * A região da marca d'água é excluída da amostragem — senão o branco do
 * logo contaminaria a medida.
 */
export async function detectBackdropColor(file: string): Promise<Rgb | null> {
  try {
    const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const { width, height, channels } = info
    const skip = logoBox(width, height)
    const samples: Rgb[] = []
    const push = (x: number, y: number) => {
      if (x >= skip.x && y >= skip.y) return
      const i = (y * width + x) * channels
      samples.push({ r: data[i] ?? 0, g: data[i + 1] ?? 0, b: data[i + 2] ?? 0 })
    }
    const edge = Math.max(2, Math.round(Math.min(width, height) * 0.02))
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < edge; x++) {
        push(x, y)
        push(width - 1 - x, y)
      }
    }
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < edge; y++) {
        push(x, y)
        push(x, height - 1 - y)
      }
    }
    if (samples.length === 0) return null
    const median = (pick: (c: Rgb) => number) => {
      const sorted = samples.map(pick).sort((a, b) => a - b)
      return sorted[Math.floor(sorted.length / 2)] ?? 0
    }
    return {
      r: median((c) => c.r),
      g: median((c) => c.g),
      b: median((c) => c.b),
    }
  } catch {
    return null
  }
}

/**
 * A fração de pixels "de logo" (quase brancos) dentro da caixa da marca.
 * Serve como PROVA: depois de remover, este número tem que cair.
 */
export async function logoPixelRatio(file: string): Promise<number> {
  try {
    const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const { width, height, channels } = info
    const box = logoBox(width, height)
    let bright = 0
    let total = 0
    for (let y = box.y; y < box.y + box.h; y++) {
      for (let x = box.x; x < box.x + box.w; x++) {
        const i = (y * width + x) * channels
        const r = data[i] ?? 0
        const g = data[i + 1] ?? 0
        const b = data[i + 2] ?? 0
        total++
        if (r > 185 && g > 185 && b > 185) bright++
      }
    }
    return total === 0 ? 0 : bright / total
  } catch {
    return 0
  }
}

/**
 * Preenche a caixa da marca d'água com uma cor sólida — o jeito EXATO de
 * apagar o logo numa camada de personagem (o fundo ali é chapado, então
 * preencher com a cor do fundo é invisível; e, como a chave usa essa mesma
 * cor, o preenchido some junto com o resto do fundo).
 */
export async function fillLogoWithColor(
  input: string,
  output: string,
  color: Rgb,
): Promise<boolean> {
  try {
    const meta = await sharp(input).metadata()
    const width = meta.width ?? 0
    const height = meta.height ?? 0
    if (!width || !height) return false
    const box = logoBox(width, height)
    const patch = await sharp({
      create: {
        width: box.w,
        height: box.h,
        channels: 3,
        background: { r: color.r, g: color.g, b: color.b },
      },
    })
      .jpeg({ quality: 92 })
      .toBuffer()
    await sharp(input)
      .composite([{ input: patch, left: box.x, top: box.y }])
      .jpeg({ quality: 92 })
      .toFile(output)
    return true
  } catch {
    return false
  }
}

/**
 * O filtro de chave do FFmpeg para a cor medida — a chave ADAPTATIVA.
 * `similarity` alto o bastante para a variação do fundo, `blend` curto para
 * não comer a linha do desenho.
 */
export function chromaKeyFilter(color: Rgb, similarity = 0.32, blend = 0.12): string {
  return `chromakey=${rgbToHex(color)}:${similarity}:${blend}`
}

/**
 * O desvio-padrão médio de cor da imagem — o PORTÃO contra "quadro vazio".
 *
 * MEDIDO: um dos personagens voltou do endpoint como uma PAREDE cinza (o
 * prompt longo fez o modelo ignorar o sujeito). Uma parede tem desvio
 * baixíssimo; uma ilustração de anime tem desvio alto. O gerador usa isto
 * para pedir outra semente em vez de levar a parede para o episódio.
 */
export async function imageStdDev(file: string): Promise<number> {
  try {
    const stats = await sharp(file).stats()
    const channels = stats.channels ?? []
    if (channels.length === 0) return 0
    return channels.reduce((sum, c) => sum + c.stdev, 0) / channels.length
  } catch {
    return 0
  }
}

/**
 * A fração de pixels da caixa da marca que MUDARAM entre duas imagens.
 *
 * A validação certa da remoção: não é "quantos pixels claros sobraram"
 * (o cenário pode ter uma luz clara no canto — o que fez a checagem
 * anterior reprovar uma remoção bem-sucedida), é "a região foi mexida".
 * Se o delogo/pfill rodou, os pixels da caixa são outros.
 */
export async function regionChangedRatio(before: string, after: string, box?: Box): Promise<number> {
  try {
    const a = await sharp(before).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const b = await sharp(after).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    if (a.info.width !== b.info.width || a.info.height !== b.info.height) return 0
    const region = box ?? logoBox(a.info.width, a.info.height)
    let changed = 0
    let total = 0
    for (let y = region.y; y < region.y + region.h; y++) {
      for (let x = region.x; x < region.x + region.w; x++) {
        const ia = (y * a.info.width + x) * a.info.channels
        const ib = (y * b.info.width + x) * b.info.channels
        const dr = Math.abs((a.data[ia] ?? 0) - (b.data[ib] ?? 0))
        const dg = Math.abs((a.data[ia + 1] ?? 0) - (b.data[ib + 1] ?? 0))
        const db = Math.abs((a.data[ia + 2] ?? 0) - (b.data[ib + 2] ?? 0))
        total++
        if (dr + dg + db > 30) changed++
      }
    }
    return total === 0 ? 0 : changed / total
  } catch {
    return 0
  }
}

/**
 * O filtro `delogo` para os FUNDOS: ali não há cor chapada para preencher,
 * então o FFmpeg interpola a região a partir das bordas (o resultado é uma
 * continuação plausível do cenário, em vez de um borrão).
 */
export function delogoFilter(width: number, height: number): string {
  const box = logoBox(width, height)
  // O `delogo` exige a caixa estritamente DENTRO do quadro.
  const x = Math.max(1, box.x)
  const y = Math.max(1, box.y)
  const w = Math.max(2, Math.min(width - x - 1, box.w))
  const h = Math.max(2, Math.min(height - y - 1, box.h))
  return `delogo=x=${x}:y=${y}:w=${w}:h=${h}`
}

/**
 * O RECORTE DO FUNDO POR INUNDÇÃO (flood fill a partir da borda).
 *
 * Por que não uma chave global de cor: o modelo devolve um fundo DEGRADÊ
 * (medido: cinza-azulado variando ao longo da moldura). Uma chave por cor
 * remove só o tom exato e deixa um halo. A inundação começa nas bordas (onde
 * o fundo É o fundo) e caminha para dentro enquanto a cor "combina" com a
 * cor de borda — o que remove o fundo INTEIRO, degradê incluso, e não toca
 * no personagem (que fica no meio, com cor própria).
 *
 * A saída é um PNG com ALFA real: o compositor passa a receber a camada já
 * recortada, sem depender de `chromakey`.
 */
export interface CutoutResult {
  ok: boolean
  /** A fração da imagem que era fundo (e ficou transparente). */
  removedRatio: number
  /** A fração que sobrou (o personagem). */
  foregroundRatio: number
  /** A caixa do personagem, normalizada (0–1) — a forma prova que é gente. */
  box: { x: number; y: number; w: number; h: number }
}

export const EMPTY_CUTOUT: CutoutResult = {
  ok: false,
  removedRatio: 0,
  foregroundRatio: 1,
  box: { x: 0, y: 0, w: 0, h: 0 },
}

export async function cutoutBackground(
  input: string,
  output: string,
  opts: { threshold?: number; cropMargin?: number } = {},
): Promise<CutoutResult> {
  const threshold = opts.threshold ?? 42
  try {
    // O corte da margem: o modelo às vezes desenha uma MOLDURA. MEDIDO numa
    // folha real: 31 px brancos à esquerda, 28 px no topo e 17 px embaixo.
    // Com 3%, restavam 12 colunas brancas inteiras que ligavam o "personagem"
    // à borda e faziam a caixa cobrir 100% do quadro. 6% remove a moldura
    // medida sem tocar no personagem centralizado.
    const meta = await sharp(input).metadata()
    const originalWidth = meta.width ?? 0
    const originalHeight = meta.height ?? 0
    if (!originalWidth || !originalHeight) return EMPTY_CUTOUT
    const margin = opts.cropMargin ?? 0.06
    const left = Math.round(originalWidth * margin)
    const top = Math.round(originalHeight * margin)
    const crop = {
      left,
      top,
      width: Math.max(2, originalWidth - 2 * left),
      height: Math.max(2, originalHeight - 2 * top),
    }
    const { data, info } = await sharp(input)
      .removeAlpha()
      .extract(crop)
      .raw()
      .toBuffer({ resolveWithObject: true })
    const { width, height, channels } = info
    const total = width * height
    // 1. a cor de referência: a mediana das bordas (a marca d'água é excluída)
    const skip = logoBox(width, height)
    const border: number[] = []
    const collect = (x: number, y: number) => {
      if (x >= skip.x && y >= skip.y) return
      const i = (y * width + x) * channels
      border.push(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0)
    }
    const edge = Math.max(2, Math.round(Math.min(width, height) * 0.02))
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < edge; x++) {
        collect(x, y)
        collect(width - 1 - x, y)
      }
    }
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < edge; y++) {
        collect(x, y)
        collect(x, height - 1 - y)
      }
    }
    if (border.length < 12) return EMPTY_CUTOUT
    const median = (offset: number) => {
      const values: number[] = []
      for (let i = offset; i < border.length; i += 3) values.push(border[i] ?? 0)
      values.sort((a, b) => a - b)
      return values[Math.floor(values.length / 2)] ?? 0
    }
    const ref = { r: median(0), g: median(1), b: median(2) }

    // 2. a inundação: começa na borda e caminha para dentro
    const visited = new Uint8Array(total)
    const queue = new Int32Array(total)
    let head = 0
    let tail = 0
    const enqueue = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return
      const p = y * width + x
      if (visited[p]) return
      const i = p * channels
      const dr = (data[i] ?? 0) - ref.r
      const dg = (data[i + 1] ?? 0) - ref.g
      const db = (data[i + 2] ?? 0) - ref.b
      const distance = Math.sqrt(dr * dr + dg * dg + db * db)
      if (distance > threshold) return
      visited[p] = 1
      queue[tail++] = p
    }
    for (let x = 0; x < width; x++) {
      enqueue(x, 0)
      enqueue(x, height - 1)
    }
    for (let y = 0; y < height; y++) {
      enqueue(0, y)
      enqueue(width - 1, y)
    }
    while (head < tail) {
      const p = queue[head++]!
      const x = p % width
      const y = (p - x) / width
      enqueue(x + 1, y)
      enqueue(x - 1, y)
      enqueue(x, y + 1)
      enqueue(x, y - 1)
    }

    // 3. LIMPEZA POR COMPONENTES: o JPEG deixa "ilhas" de pixels que não
    // combinam com o fundo (ruído, bordas do degradê) espalhadas pelo
    // quadro. Sem isto, a caixa do personagem cobre 100% da imagem e o
    // portão geométrico rejeita uma folha boa (MEDIDO: figura 23% com caixa
    // 100×100).
    //
    // A MEDIDA do problema (dez/2026): o limiar antigo (0,5% da imagem)
    // mantinha qualquer moça de ruído. O personagem ficou com a caixa em
    // 99,8%×100% — porque as LISTRAS BRANCAS do VAE (que cortam o
    // personagem em lâminas) formam componentes grandes e ficavam.
    // A regra nova: só o COMPONENTE PRINCIPAL (o maior) sobrevive, mais os
    // que forem pelo menos 25% dele (um cabelo solto, uma mecha atrás do
    // ombro — partes de verdade do desenho). O resto é ruído e vai embora.
    const label = new Int32Array(total).fill(-1)
    const sizes: number[] = []
    const stack = new Int32Array(total)
    for (let start = 0; start < total; start++) {
      if (visited[start] === 1 || (label[start] ?? -1) >= 0) continue
      const id = sizes.length
      let size = 0
      let sp = 0
      stack[sp++] = start
      label[start] = id
      while (sp > 0) {
        const p = stack[--sp]!
        size++
        const x = p % width
        const y = (p - x) / width
        const neighbors = [
          x + 1 < width ? p + 1 : -1,
          x > 0 ? p - 1 : -1,
          y + 1 < height ? p + width : -1,
          y > 0 ? p - width : -1,
        ]
        for (const n of neighbors) {
          if (n < 0 || visited[n] === 1 || (label[n] ?? -1) >= 0) continue
          label[n] = id
          stack[sp++] = n
        }
      }
      sizes.push(size)
    }
    const largest = sizes.reduce((max, size) => (size > max ? size : max), 0)
    // Sem componente dominante, não há personagem — o quadro é ruído.
    if (largest < total * 0.02) return EMPTY_CUTOUT
    const keep = sizes.map((size) => size >= largest * 0.25)
    let removedByCleanup = 0
    for (let p = 0; p < total; p++) {
      const id = label[p] ?? -1
      if (id >= 0 && keep[id] === false) {
        visited[p] = 1
        removedByCleanup++
      }
    }
    void removedByCleanup

    // 4. monta o RGBA: o que foi inundado fica transparente
    const rgba = Buffer.alloc(total * 4)
    let removed = 0
    for (let p = 0; p < total; p++) {
      const i = p * channels
      const o = p * 4
      rgba[o] = data[i] ?? 0
      rgba[o + 1] = data[i + 1] ?? 0
      rgba[o + 2] = data[i + 2] ?? 0
      if (visited[p]) {
        rgba[o + 3] = 0
        removed++
      } else {
        rgba[o + 3] = 255
      }
    }
    // A medida geométrica do que sobrou: é o que prova que a imagem TEM
    // personagem (e não uma parede). Não usamos o min/max de QUALQUER pixel:
    // um único ponto de ruído num canto esticaria a caixa para 100×100.
    // Uma linha/coluna só conta quando tem pelo menos 2% do eixo ocupado —
    // a figura tem corpo; o ruído isolado, não.
    const rowCounts = new Uint32Array(height)
    const colCounts = new Uint32Array(width)
    for (let p = 0; p < total; p++) {
      if (rgba[p * 4 + 3] === 0) continue
      const x = p % width
      const y = (p - x) / width
      rowCounts[y] = (rowCounts[y] ?? 0) + 1
      colCounts[x] = (colCounts[x] ?? 0) + 1
    }
    const rowFloor = Math.max(4, Math.round(width * 0.02))
    const colFloor = Math.max(4, Math.round(height * 0.02))
    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1
    for (let y = 0; y < height; y++) {
      if ((rowCounts[y] ?? 0) < rowFloor) continue
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    for (let x = 0; x < width; x++) {
      if ((colCounts[x] ?? 0) < colFloor) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
    }
    const removedRatio = removed / total
    // 4. suaviza a borda do recorte (1 px) para a linha do anime não serrar
    const alphaMask = Buffer.from(rgba)
    const softened = await sharp(alphaMask, { raw: { width, height, channels: 4 } })
      .blur(0.8)
      .raw()
      .toBuffer()
    for (let p = 0; p < total; p++) {
      rgba[p * 4 + 3] = softened[p * 4 + 3] ?? 255
    }
    await sharp(rgba, { raw: { width, height, channels: 4 } })
      .png({ compressionLevel: 9 })
      .toFile(output)
    const box =
      maxX < 0
        ? { x: 0, y: 0, w: 0, h: 0 }
        : {
            x: minX / width,
            y: minY / height,
            w: (maxX - minX + 1) / width,
            h: (maxY - minY + 1) / height,
          }
    return {
      ok: true,
      removedRatio,
      foregroundRatio: 1 - removedRatio,
      box,
    }
  } catch {
    return EMPTY_CUTOUT
  }
}
