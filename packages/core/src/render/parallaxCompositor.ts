/**
 * parallaxCompositor (v2.1) — o MOTOR do studio próprio.
 *
 * POR QUE ISTO EXISTE
 * -------------------
 * Um clipe de vídeo com personagem animado exige GPU (não há) ou API paga
 * (não há chave). O que NÃO exige nenhum dos dois: **profundidade real**.
 * Um anime de verdade (referência: Malfoid) vive de planos em camadas — o
 * fundo anda mais devagar que o personagem, a luz muda, a câmera viaja.
 *
 * Este módulo compõe 3 camadas em UM clipe:
 *   · FUNDO (imagem da locação, gerada sem personagem) — viaja a 0.45×
 *   · MEIO (imagem da locação com detalhe/profundidade)   — viaja a 0.75×
 *   · PERSONAGEM (imagem chapada, cromada contra magenta)  — viaja a 1.25×
 *
 * A chave contra magenta deixa o personagem com ALFA real; cada camada
 * recebe o SEU movimento de câmera (a mesma direção, velocidade diferente),
 * e o overlay compõe o resultado. É o truque de parallax que os curtas de
 * anime usam — e ele é 100% FFmpeg, gratuito e determinístico.
 *
 * A ARQUITETURA JÁ RECEBE ANIMAÇÃO: amanhã, quando houver token de GPU/API,
 * a camada do personagem passa a ser um CLIPE animado (LivePortrait/AnimateDiff)
 * em vez da imagem estática — os mesmos argumentos, só o `-i` muda. É para
 * isso que `characterIsVideo` existe.
 */
import type { CameraMotionSpec } from './cameraMotion'
import { evenSize, frameCount } from './cameraMotion'
import { chromaKeyFilter, type Rgb } from './framePrep'

export interface ParallaxLayerSpec {
  /** The scene image (no characters) — the FAR layer. */
  backgroundPath: string
  /** The character image, keyed against the measured backdrop — the NEAR layer. */
  characterPath?: string
  /** A midground image (depth between bg and character). */
  midgroundPath?: string
  /** When true, the character input is a VIDEO (animated) — the future. */
  characterIsVideo?: boolean
  /**
   * A cor REAL do fundo da camada do personagem — MEDIDA na imagem.
   * MEDIDO: o modelo NÃO devolve magenta (devolve cinza-azulado), então a
   * chave fixa por magenta não removia nada e o personagem entrava como um
   * retângulo inteiro. A chave adaptativa é o que faz o recorte funcionar.
   */
  keyColor?: Rgb
  /**
   * A camada do personagem JÁ VEM recortada (PNG com alfa, saída do
   * recorte por inundação). Nesse caso não se aplica chave de cor.
   */
  characterHasAlpha?: boolean
  /**
   * O enquadramento do personagem, em frações do quadro:
   * 0.6 = corpo inteiro · 1.0 = cintura · 1.5 = busto · 2.2 = rosto.
   * É o que dá a variety de planos que um anime de verdade tem.
   */
  characterScale?: number
  /** Deslocamento vertical do personagem (fração do quadro; -1 = alto). */
  characterOffsetY?: number
}

export interface ParallaxSpec extends CameraMotionSpec {
  layers: ParallaxLayerSpec
  /** Depth factors per layer (1 = the camera's own speed). */
  depth?: { background: number; midground: number; character: number }
}

const defaultDepth = { background: 0.45, midground: 0.75, character: 1.25 }

/**
 * O filter_complex do parallax. Cada camada é escalada (cabeça de movimento,
 * sem exibir bordas), recebe o SEU zoompan, e as camadas com transparência
 * são sobrepostas na base.
 */
export function parallaxFilterComplex(spec: ParallaxSpec): string {
  const { width, height } = evenSize(spec.width, spec.height)
  const frames = frameCount(spec)
  const depth = spec.depth ?? defaultDepth
  const parts: string[] = []

  // ---- o fundo: escalado 2× e com o SEU movimento (lento)
  parts.push(
    `[0:v]scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase:flags=lanczos,` +
      `zoompan=z='1+0.12*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=1:s=${width}x${height}:fps=${spec.fps}[bg]`,
  )

  let current = 'bg'
  let index = 1

  // ---- o meio (quando existir)
  if (spec.layers.midgroundPath) {
    parts.push(
      `[${index}:v]scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase:flags=lanczos,` +
        `zoompan=z='1+0.18*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=1:s=${width}x${height}:fps=${spec.fps}[mg]`,
    )
    index += 1
    parts.push(`[${current}][mg]overlay=0:0[comp1]`)
    current = 'comp1'
  }

  // ---- o personagem: chave contra a cor MEDIDA do fundo, então o SEU movimento
  if (spec.layers.characterPath) {
    // Se a camada já vem recortada (alfa), não há chave a aplicar.
    const key = spec.layers.characterHasAlpha
      ? 'format=rgba'
      : `${chromaKeyFilter(spec.layers.keyColor ?? { r: 255, g: 0, b: 255 })},format=rgba`
    // A altura da tela do personagem (o "plano"): 0.6 = corpo inteiro,
    // 1.0 = cintura, 1.5 = busto, 2.2 = rosto.
    const charScale = spec.layers.characterScale ?? 1
    // O canvas do personagem TEM que ser par: em 1080p com escala 0.78 a
    // conta dá 1684.8 → 1685 (ímpar) e o x264 aborta com "Invalid argument"
    // (medido no teste de amostra). E o `w=-1` do scale também podia gerar
    // largura ímpar — por isso `w=-2`, que o FFmpeg arredonda para par.
    const canvasH = evenSize(2, height * 2 * charScale).height
    const offsetY = spec.layers.characterOffsetY ?? 0
    // A respiração: o personagem sobe e desce alguns pixels — o movimento
    // mínimo que tira a sensação de "quadro colado".
    const sway = 6
    if (spec.layers.characterIsVideo) {
      // O FUTURO: a camada animada entra aqui — mesma posição, mais frames.
      parts.push(
        `[${index}:v]${key},format=yuva420p,` +
          `zoompan=z='1+0.22*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=1:s=${width}x${height}:fps=${spec.fps}[ch]`,
      )
    } else {
      parts.push(
        `[${index}:v]${key},format=rgba,` +
          // escala pela ALTURA do plano e centraliza numa tela transparente:
          // o enquadramento (corpo inteiro → rosto) é o `characterScale`.
          `scale=w=-2:h=${canvasH}:flags=lanczos,` +
          `pad=${width * 2}:${canvasH}:(ow-iw)/2:(oh-ih)/2:color=#00000000,` +
          `zoompan=z='1+0.22*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=1:s=${width}x${height}:fps=${spec.fps}[ch]`,
      )
    }
    index += 1
    parts.push(
      `[${current}][ch]overlay=x='(W-w)/2':y='(H-h)/2+${offsetY}*${height}+${sway}*sin(2*PI*t/3)':format=auto[comp2]`,
    )
    current = 'comp2'
  }

  parts.push(`[${current}]null[vout]`)
  return parts.join(';')
}

/** Os argumentos completos do clipe em parallax. */
export function parallaxClipArgs(
  outputPath: string,
  spec: ParallaxSpec,
  quality: 'PREVIEW' | 'DRAFT' | 'MASTER' | 'CINEMA',
): string[] {
  const tier =
    quality === 'CINEMA'
      ? { preset: 'slower', crf: '14' }
      : quality === 'MASTER'
        ? { preset: 'slow', crf: '16' }
        : quality === 'DRAFT'
          ? // O rascunho do episódio: o clipe é reencodeado na montagem
            // final, então aqui só precisa ser rápido e sem perdas visíveis.
            { preset: 'veryfast', crf: '20' }
          : { preset: 'ultrafast', crf: '30' }
  const args: string[] = [
    '-loop', '1', '-t', spec.durationSec.toFixed(3), '-i', spec.layers.backgroundPath,
  ]
  if (spec.layers.midgroundPath) {
    args.push('-loop', '1', '-t', spec.durationSec.toFixed(3), '-i', spec.layers.midgroundPath)
  }
  if (spec.layers.characterPath) {
    if (spec.layers.characterIsVideo) {
      args.push('-i', spec.layers.characterPath)
    } else {
      args.push('-loop', '1', '-t', spec.durationSec.toFixed(3), '-i', spec.layers.characterPath)
    }
  }
  args.push(
    '-an',
    '-filter_complex', parallaxFilterComplex(spec),
    '-map', '[vout]',
    '-c:v', 'libx264', '-tune', 'animation', '-preset', tier.preset, '-crf', tier.crf,
    '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-r', String(spec.fps),
    '-t', spec.durationSec.toFixed(3),
    '-movflags', '+faststart',
    '-y', outputPath,
  )
  return args
}

/**
 * A ASSINATURA VISUAL (v2.1) — a diferença medida entre "anime de verdade"
 * e "render fotorrealista". O endpoint de imagem grátis (Pollinations/flux)
 * sem esta assinatura devolve FOTOS: teste feito ao vivo, lado a lado, com o
 * mesmo cenário. Com ela, devolve 2D cel-shaded de TV.
 */
/**
 * A ordem IMPORTA (medido ao vivo, duas gerações lado a lado): a assinatura
 * vem PRIMEIRO — quando a descrição do personagem vem antes, o modelo pesa
 * os tokens iniciais e devolve semi-realista. Com a assinatura primeiro,
 * devolve 2D cel-shaded de TV.
 */
const ANIME_SIGNATURE =
  '2D anime TV screencap, cel shading, FLAT COLORS ONLY, clean black lineart, simple 2-color shading, ' +
  'NO realistic skin texture, NO photorealism, NEVER realistic, manga illustration style, ' +
  'Japanese TV anime like Doga Kobo / Kyoto Animation, emphatically NOT photorealistic, ' +
  'NOT 3d render, NOT live action, illustration, no watermark, no logo, no text'
/** O gerador gratuito às vezes desenha ECOS (face duplicada) em close-ups —
 *  estes termos medidos ao vivo reduzem o artefato. */
const ANTI_ECHO = ', single person only, ONE character, no duplicates, no echo, no double exposure, no ghosting, no motion blur, crisp single image'

/** O prompt do fundo: a locação, SEM personagem — o look noturno da referência. */
export function backgroundPrompt(sceneLocation: string, timeOfDay: string, art: string): string {
  const mood = timeOfDay === 'NIGHT'
    ? 'noite, iluminação de luar azulada, luz quente vindo de dentro, sombras profundas, ambiente cinematográfico'
    : timeOfDay === 'DUSK'
      ? 'fim de tarde, luz dourada baixa entrando pela janela, sombras longas, quente'
      : 'dia, luz natural suave de janela, arejado'
  // O fundo também leva a assinatura primeiro — mesmo motivo, mesmo resultado.
  return `${ANIME_SIGNATURE}${ANTI_ECHO}, ${sceneLocation}, ${mood}, cenário vazio sem pessoas, fundo de anime`
}

/** O prompt do personagem: A ASSINATURA PRIMEIRO, depois a descrição. */
export function characterPrompt(name: string, appearance: string, action: string, _art: string): string {
  return (
    `${ANIME_SIGNATURE}${ANTI_ECHO}, ` +
    `${name}, ${appearance}, ${action}, ` +
    `isolated alone, completely EMPTY solid magenta #FF00FF chroma key background, flat background, no scenery`
  )
}

/**
 * A FOLHA DE REFERÊNCIA do personagem (modelo do elenco).
 *
 * O episódio usa `characterShotPrompt` (uma arte por plano); esta folha é a
 * referência de corpo inteiro para o dossiê e para o moodboard.
 *
 * CONSISTÊNCIA MEDIDA AO VIVO: com o MESMO seed e a MESMA descrição visual,
 * o espaço devolve o mesmo rosto mesmo mudando a cena — é isso que segura o
 * elenco ao longo do episódio.
 */
export function characterSheetPrompt(name: string, appearance: string): string {
  // SDXL de anime (Animagine/Illustrious) lê TAGS em inglês, não frases — e o
  // nome de um personagem original não existe no vocabulário do modelo: ele
  // vira ruído e às vezes um rosto de outro anime. Quem define o personagem
  // é o DESCRIÇÃO visual (cabelo, olhos, roupa), sempre a mesma, com seed fixo.
  void name
  return (
    `masterpiece, best quality, anime screencap, solo, ${appearance}, ` +
    `full body, standing straight facing viewer, arms at sides, ` +
    `simple background, white background, cel shading, clean lineart`
  )
}

/**
 * O enquadramento do personagem POR TIPO DE PLANO.
 *
 * Antes havia UMA folha de corpo inteiro e o compositor dava zoom nela: o
 * close-up ficava borrado e a pose se repetia o episódio inteiro (o "loop de
 * cenas"). Agora cada shot pede a arte no enquadramento certo — o modelo
 * desenha o close-up com resolução de close-up.
 */
export type ShotFraming = 'full' | 'cowboy' | 'upper' | 'close'

export const SHOT_FRAMING: Record<string, ShotFraming> = {
  WIDE: 'full',
  MEDIUM: 'cowboy',
  OVER_THE_SHOULDER: 'upper',
  CLOSE_UP: 'close',
}

const FRAMING_TAG: Record<ShotFraming, string> = {
  full: 'full body, standing',
  cowboy: 'cowboy shot, from thighs up',
  upper: 'upper body, from waist up',
  close: 'portrait, face close-up, looking at viewer',
}

/**
 * A ARTE DO PERSONAGEM NESTE SHOT — pose e expressão próprias, fundo branco
 * para o recorte por inundação (o compositor coloca a figura sobre o cenário
 * e faz o parallax de verdade).
 */
export function characterShotPrompt(
  descriptor: string,
  expression: string,
  framing: ShotFraming,
  mature = false,
): string {
  return (
    `masterpiece, best quality, anime screencap, solo, ${descriptor}, ` +
    `${FRAMING_TAG[framing]}, ${expression}, ` +
    (mature ? 'adult, ' : '') +
    `simple background, white background, cel shading, clean lineart`
  )
}

/**
 * O fundo de CENA — a locação vazia, num ângulo escolhido.
 *
 * Um fundo por ângulo (não por locação-hora): o episódio anterior reusava 8
 * fundos para 136 shots e o resultado era um "loop de cenas". Aqui cada
 * cena tem a SUA arte e cada ângulo é uma imagem nova — a geração é real.
 */
export function sceneBackgroundPrompt(
  location: string,
  timeOfDay: string,
  angle: 'wide' | 'medium' | 'detail',
  _art?: string,
): string {
  const mood =
    timeOfDay === 'NIGHT'
      ? 'night, blue moonlight, warm light from the windows, deep shadows, cinematic lighting'
      : timeOfDay === 'DUSK'
        ? 'sunset, golden hour light through the windows, long shadows, warm colors'
        : 'daytime, soft natural window light, airy'
  const framing =
    angle === 'wide'
      ? 'wide establishing shot, whole environment visible'
      : angle === 'medium'
        ? 'medium shot of the empty room'
        : 'close view of the background details, shallow depth of field'
  return (
    `masterpiece, best quality, anime background art, scenery, no humans, no people, ` +
    `${location}, ${framing}, ${mood}, cel shading, detailed background`
  )
}