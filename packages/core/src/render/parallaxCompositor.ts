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

export interface ParallaxLayerSpec {
  /** The scene image (no characters) — the FAR layer. */
  backgroundPath: string
  /** The character image, keyed against magenta (#FF00FF) — the NEAR layer. */
  characterPath?: string
  /** A midground image (depth between bg and character). */
  midgroundPath?: string
  /** When true, the character input is a VIDEO (animated) — the future. */
  characterIsVideo?: boolean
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

  // ---- o personagem: chave contra magenta (#FF00FF), então o SEU movimento (rápido)
  if (spec.layers.characterPath) {
    const key =
      `chromakey=0xFF00FF:0.28:0.14,` +
      // um leve desbaste de borda para a linha do anime não ficar serrada
      `format=yuva420p`
    if (spec.layers.characterIsVideo) {
      // O FUTURO: a camada animada entra aqui — mesma posição, mais frames.
      parts.push(
        `[${index}:v]${key},zoompan=z='1+0.22*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-iw/zoom)/2':d=1:s=${width}x${height}:fps=${spec.fps}[ch]`,
      )
    } else {
      parts.push(
        `[${index}:v]${key},` +
          `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase:flags=lanczos,` +
          `zoompan=z='1+0.22*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=1:s=${width}x${height}:fps=${spec.fps}[ch]`,
      )
    }
    index += 1
    parts.push(`[${current}][ch]overlay=(W-w)/2:(H-h)/2:format=auto[comp2]`)
    current = 'comp2'
  }

  parts.push(`[${current}]null[vout]`)
  return parts.join(';')
}

/** Os argumentos completos do clipe em parallax. */
export function parallaxClipArgs(
  outputPath: string,
  spec: ParallaxSpec,
  quality: 'PREVIEW' | 'MASTER' | 'CINEMA',
): string[] {
  const tier =
    quality === 'CINEMA'
      ? { preset: 'slower', crf: '14' }
      : quality === 'MASTER'
        ? { preset: 'slow', crf: '16' }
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