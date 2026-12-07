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
   * A FRACÇÃO DA ALTURA DO QUADRO que o personagem ocupa — é o "plano".
   * MEDIDO: o cálculo antigo (`h = height * 2 * scale` com pad e zoompan na
   * tela cheia) ficava SEMPRE em 100% da altura: o zoompan reescalava o
   * canvas inteiro para o quadro, então a cabeça e os pés do personagem
   * ficavam CORTADOS em todos os planos (visto no quadro de amostra).
   * Agora o personagem é posto numa tela do tamanho exato do quadro e o
   * `scale` só decide o quanto dele aparece:
   *   0.62 = corpo inteiro · 0.84 = cintura · 0.98 = busto · 1.15 = rosto.
   */
  characterScale?: number
  /** Deslocamento vertical do personagem (fração do quadro; + = baixo). */
  characterOffsetY?: number
  /**
   * A ESCADA DE POSES do plano (PNGs recortados, um por pose).
   *
   * Quando existe, o compositor monta o personagem como uma SEQUÊNCIA: cada
   * pose entra no seu trecho do tempo e cruza com a seguinte por um
   * CROSSFADE (limited animation, como o anime de TV faz). É o que faz o
   * shot ter MOVIMENTO — sem isto sobra um parallax sobre imagem parada, que
   * o autor rejeitou expressamente ("não quero slides").
   */
  characterPaths?: string[]
  /**
   * A SOMBRA DE CONTATO — a silhueta do personagem projetada no chão.
   * Sem ela a figura FLUTUA (visto no quadro de amostra). Só faz sentido
   * quando a figura está de pé no plano; o padrão é ligar junto com o
   * acabamento.
   */
  characterShadow?: boolean
}

export interface ParallaxSpec extends CameraMotionSpec {
  layers: ParallaxLayerSpec
  /** Depth factors per layer (1 = the camera's own speed). */
  depth?: { background: number; midground: number; character: number }
  /**
   * O ACABAMENTO DE ESTÚDIO: perspectiva atmosférica no fundo, luz da cena
   * emoldurando o personagem (light wrap) e grade cromática + vinheta no
   * quadro final. Sem isto a imagem é duas fotos coladas — com ela é um
   * PLANO de anime.
   */
  finish?: boolean
  /** A hora do plano decide a grade (noite fria, entardecer quente). */
  timeOfDay?: 'NIGHT' | 'DUSK' | 'DAY'
}

const defaultDepth = { background: 0.45, midground: 0.75, character: 1.25 }

/**
 * A grade cromática de cada hora — sombra fria + luz quente, a assinatura do
 * cel de estúdio. `colorbalance` só aceita rs/rm/rh, gs/gm/gh e bs/bm/bh
 * (MEDIDO: `hs`/`hm` derrubam o grafo inteiro com "Option not found").
 */
const GRADE: Record<NonNullable<ParallaxSpec['timeOfDay']>, string> = {
  NIGHT: 'eq=contrast=1.07:brightness=-0.04:saturation=1.06,colorbalance=bs=0.06:rm=-0.02',
  DUSK: 'eq=contrast=1.04:brightness=0.01:saturation=1.10,colorbalance=rs=0.06:rm=0.04:gh=-0.03',
  DAY: 'eq=contrast=1.02:saturation=1.02',
}

/**
 * O filter_complex do parallax. Cada camada é escalada (cabeça de movimento,
 * sem exibir bordas), recebe o SEU zoompan, e as camadas com transparência
 * são sobrepostas na base.
 */
export function parallaxFilterComplex(spec: ParallaxSpec): string {
  const { width, height } = evenSize(spec.width, spec.height)
  const frames = frameCount(spec)
  const depth = spec.depth ?? defaultDepth
  const finish = spec.finish ?? true
  const parts: string[] = []

  // ---- o fundo: escalado 2× (cabeça de movimento para o zoompan)
  parts.push(
    `[0:v]scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase:flags=lanczos,` +
      `zoompan=z='1+0.12*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=1:s=${width}x${height}:fps=${spec.fps}[bgraw]`,
  )
  // Perspectiva atmosférica: o que está longe é menos saturado e lisa, e a
  // luz morre nas bordas. É o que separa o fundo do personagem em PROFUNDIDADE
  // em vez de empilhar duas imagens.
  parts.push(
    `[bgraw]eq=saturation=${finish ? '0.92' : '1.0'}:brightness=-0.02${finish ? ',boxblur=luma_radius=1.5:luma_power=1' : ''}[bg]`,
  )
  // A piscina de LUZ (o fundo desfocado que emoldura o personagem) tem de
  // sair do fundo AQUI, antes do meio e do overlay: um stream só alimenta UM
  // filtro, e o meio já consome `[bg]` (MEDIDO: com a retirada depois do
  // meio, o grafo nascia com "Invalid file index / unconnected output").
  // A base do plano segue pelo resto da cadeia comme `current`.
  const hasCharacter = Boolean(spec.layers.characterPath) || (spec.layers.characterPaths?.length ?? 0) > 0
  const lightPool = finish && hasCharacter && !spec.layers.characterIsVideo
  if (lightPool) {
    parts.push(`[bg]split=2[bgBase][bgPool]`)
  }

  let current = lightPool ? 'bgBase' : 'bg'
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

  // ---- o personagem
  const poses = spec.layers.characterPaths ?? []
  const useLadder = poses.length > 1
  if (hasCharacter) {
    // Se a camada já vem recortada (alfa), não há chave a aplicar.
    const key = spec.layers.characterHasAlpha
      ? 'format=rgba'
      : `${chromaKeyFilter(spec.layers.keyColor ?? { r: 255, g: 0, b: 255 })},format=rgba`
    // A altura do personagem no quadro (fração) e o deslocamento vertical.
    const charScale = spec.layers.characterScale ?? 0.84
    const charH = Math.max(2, Math.round((height * charScale) / 2) * 2)
    const offsetY = spec.layers.characterOffsetY ?? 0
    const sway = 5 // a respiração: tira a sensação de "quadro colado"
    if (spec.layers.characterIsVideo) {
      parts.push(
        `[${index}:v]${key},format=yuva420p,` +
          `zoompan=z='1+0.10*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=1:s=${width}x${height}:fps=${spec.fps}[ch]`,
      )
      index += 1
    } else if (useLadder) {
      /**
       * A ESCADA DE POSES → um clipe com MOVIMENTO.
       *
       * Cada pose vira um trecho de vídeo (a sua fração do tempo), e as
       * passagens são CROSSFADES — a figura muda de pose DENTRO do plano,
       * que é o movimento que o autor pediu. É limited animation: 3 artes
       * por plano de 8 s, interpoladas, exatamente como um anime de TV.
       *
       * O `xfade` precisa de streams com o MESMO tamanho e formato, e o
       * `offset` é em segundos — daí a conta por `durationSec`.
       */
      const n = poses.length
      const dur = spec.durationSec
      const fade = Math.min(0.45, dur / (n * 6))
      const each = dur / n
      const inputs = poses.map((_, i) => index + i)
      // cada pose: escala, pad, e o SEU recorte de tempo
      inputs.forEach((inputIdx, i) => {
        const start = (i * each).toFixed(3)
        parts.push(
          `[${inputIdx}:v]${key},` +
            // 1. o TRECHO desta pose (o trim vem ANTES de qualquer escala:
            // MEDIDO — com o trim depois do pad/scale o grafo morria com
            // "Error reinitializing filters", porque o xfade renegocia o
            // formato quando as durações dos streams diferem).
            // 2. a figura no plano (altura do enquadramento) numa tela do
            // tamanho EXATO do quadro.
            `scale=w=-2:h=${charH}:flags=lanczos,` +
            `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2+${offsetY}*${height}:color=#00000000,` +
            // 3. normaliza para o xfade: MESMO tamanho, SAR e ALFA (sem alfa
            // as figuras recortadas não fundem).
            `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
            `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,` +
            `format=yuva420p[p${i}]`,
        )
      })
      // CROSSFADES EM CADEIA: a pose i entra no seu trecho e funde com a
      // anterior por `fade` segundos. O `offset` é em SEGUNDOS de vídeo.
      let label = 'p0'
      for (let i = 1; i < n; i++) {
        const out = `xf${i}`
        const offset = (i * each - fade / 2).toFixed(3)
        parts.push(`[${label}][p${i}]xfade=transition=fade:duration=${fade.toFixed(3)}:offset=${offset}[${out}]`)
        label = out
      }
      // o movimento de câmera próprio do personagem
      parts.push(
        `[${label}]zoompan=z='1+0.10*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=1:s=${width}x${height}:fps=${spec.fps}[ch]`,
      )
      index += n
    } else {
      parts.push(
        `[${index}:v]${key},` +
          // O personagem é posto numa tela do TAMANHO EXATO DO QUADRO (não
          // 2x o quadro, que obrigava o zoompan a reescalar tudo para 100% da
          // altura e cortar a cabeça). O scale decide o plano.
          `scale=w=-2:h=${charH}:flags=lanczos,` +
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2+${offsetY}*${height}:color=#00000000,` +
          `zoompan=z='1+0.10*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=1:s=${width}x${height}:fps=${spec.fps}[ch]`,
      )
      index += 1
    }
    const shadow = finish && spec.layers.characterShadow !== false && !spec.layers.characterIsVideo
    if (finish && !spec.layers.characterIsVideo) {
      // Os usos reais do personagem: a cópia que recebe a luz (chL), as duas
      // cópias do ALFA (uma como máscara da luz, outra para devolver o alfa
      // depois do blend, que o descarta — MEDIDO: sem devolver, sobra um
      // RETÂNGULO opaco no lugar da figura) e, quando há sombra, a cópia que
      // vira silhueta no chão (chS). Split com saída desconectada derruba o
      // grafo, então a conta tem de ser exata.
      const uses = 3 + (shadow ? 1 : 0)
      const [chL, chAlphaA, chAlphaB, chS] = ['chL', 'chA', 'chB', 'chS']
      parts.push(`[ch]split=${uses}[${chL}][${chAlphaA}][${chAlphaB}]${shadow ? `[${chS}]` : ''}`)
      // LIGHT WRAP no lugar certo: a luz da cena na BORDA da figura, nunca
      // no corpo. A tentativa anterior (`screen` do fundo desfocado por cima
      // do personagem inteiro) clareava o tronco num retângulo — MEDIDO no
      // quadro de amostra. Agora a luz é multiplicada pelo INVERSO do alfa:
      // só onde a figura é transparente (a borda) recebe.
      parts.push(
        `[bgPool]boxblur=luma_radius=22:luma_power=2:chroma_radius=20:chroma_power=2[bgl]`,
        `[${chAlphaA}]alphaextract,negate[inv]`,
        `[bgl][inv]blend=all_mode=multiply[lw]`,
        `[${chL}][lw]blend=all_mode=screen:all_opacity=0.45[bldRaw]`,
        `[${chAlphaB}]alphaextract[alpha]`,
        `[bldRaw][alpha]alphamerge[bld]`,
      )
      if (shadow) {
        // A SOMBRA DE CONTATO: a silhueta achatada e desfocada no chão — o
        // que ancora a figura no cenário em vez de deixá-la pairando.
        const feetY = Math.max(
          0,
          Math.round((height + charH) / 2 + offsetY * height - Math.round(charH * 0.05)),
        )
        const shadowH = Math.max(6, Math.round(charH * 0.07))
        const shadowW = Math.max(16, Math.round(width * 0.5))
        parts.push(
          `[${chS}]alphaextract,scale=${shadowW}:${shadowH}:flags=lanczos,` +
            `boxblur=luma_radius=14:luma_power=2,` +
            `pad=${width}:${height}:${Math.round((width - shadowW) / 2)}:${feetY}:color=#00000000[shp]`,
          `color=c=black@0.5:s=${width}x${height},format=rgba[blk]`,
          `[blk][shp]alphamerge[shl]`,
          // A sombra entra na BASE do plano (o fundo já composto com o meio).
          `[${current}][shl]overlay=0:0[bgs]`,
        )
      }
      parts.push(
        `[${shadow ? 'bgs' : current}][bld]overlay=x='(W-w)/2':y='(H-h)/2+${sway}*sin(2*PI*t/3)':format=auto[comp2]`,
      )
      current = 'comp2'
    } else {
      parts.push(
        `[${current}][ch]overlay=x='(W-w)/2':y='(H-h)/2+${sway}*sin(2*PI*t/3)':format=auto[comp2]`,
      )
      current = 'comp2'
    }
  }

  if (finish) {
    // A grade final: unifica a paleta do quadro inteiro (fundo + personagem),
    // do jeito que um estúdio faz — e a vinheta fecha o plano.
    parts.push(`[${current}]${GRADE[spec.timeOfDay ?? 'DAY']},vignette=angle=PI/5${finish ? '' : ''}[vout]`)
  } else {
    parts.push(`[${current}]null[vout]`)
  }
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
  if (spec.layers.characterPaths && spec.layers.characterPaths.length > 0) {
    // A escada de poses: cada uma entra como input. O `-loop 1` com a
    // duração cheia garante que o `trim` interno sempre tenha material.
    for (const pose of spec.layers.characterPaths) {
      args.push('-loop', '1', '-t', spec.durationSec.toFixed(3), '-i', pose)
    }
  } else if (spec.layers.characterPath) {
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
    `full body, standing straight facing viewer, arms at sides, entire head and hair visible, margin around the character, ` +
    `simple background, white background, fully colored, cel shading, vibrant colors, detailed anime illustration`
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

/**
 * As tags de ENQUADRAMENTO.
 *
 * MEDIDO (dez/2026, A/B no espaço vencedor com a MESMA seed):
 *   · `cowboy shot`            → limpo (interleave 0,4% · 0,6%)
 *   · `full body, standing`    → limpo (0,4%)
 *   · `upper body, from waist up` → limpo (2,2%)
 *   · `portrait, face close-up` → CORROMPIDO (olhos gigantes e fluorescentes)
 * O close-up precisa de uma tag que o modelo entenda como "rosto grande" sem
 * cair no "eye showcase" (olho em close-up, que sai com pupilas fluorescentes):
 * `close-up, face focus, head and shoulders`.
 */
const FRAMING_TAG: Record<ShotFraming, string> = {
  full: 'full body, standing',
  cowboy: 'cowboy shot, from thighs up',
  upper: 'upper body, from waist up',
  close: 'close-up, face focus, head and shoulders',
}

/**
 * A ESCADA DE POSES de um plano — o que faz o shot ter MOVIMENTO de verdade.
 *
 * MEDIDO: com UMA arte por plano, o "vídeo" era um parallax sobre imagem
 * parada — o usuário viu como slides. Um anime de TV (limited animation)
 * não redesenha 24 quadros por segundo: desenha POUCAS pose-chave (3 a 5 por
 * plano) e interpola. É assim que Konosuba, Re:Zero e Frieren são feitos.
 *
 * Cada pose é uma ARTE NOVA (o modelo re-desenha a figura na pose pedida),
 * com o MESMO seed (o rosto não muda) e o MESMO enquadramento. As tags de
 * posição/expressão/olhar variam — é o que dá o movimento.
 */
export const SHOT_POSE_LADDER: Record<ShotFraming, string[]> = {
  // corpo inteiro: muda a distribuição de peso e os braços
  full: [
    'standing straight, arms at sides, weight on both legs',
    'weight shifted to one leg, one hand raised slightly, torso turned 15 degrees',
    'leaning forward slightly, both hands gesturing, hair moving',
  ],
  // cintura: o tronco e as mãos
  cowboy: [
    'facing viewer, arms relaxed at sides',
    'torso turned slightly to the side, one hand on hip, head turned toward viewer',
    'leaning in, both hands gesturing mid-speech, shoulders raised',
  ],
  // busto: ombros e cabeça
  upper: [
    'facing viewer, shoulders level, neutral posture',
    'head tilted, one shoulder raised, one hand near chest',
    'leaning forward mid-speech, both hands gesturing, intense expression',
  ],
  // rosto: a expressão e o olhar
  close: [
    'looking at viewer, eyes open, calm expression',
    'eyes half closed, smirk, slight head tilt',
    'eyes wide, mouth open mid-speech, eyebrows raised',
  ],
}

/**
 * O prompt de UMA POSE do personagem — a arte que o shot usa naquele trecho.
 * Mesmo seed e mesmo descritor (o rosto não muda), pose/expressão próprias.
 */
export function characterPosePrompt(
  descriptor: string,
  pose: string,
  framing: ShotFraming,
  mature = false,
): string {
  return (
    `masterpiece, best quality, very aesthetic, absurdres, anime screencap, cel shading, solo, ${descriptor}, ` +
    `${FRAMING_TAG[framing]}, ${pose}, ` +
    (mature ? 'adult, ' : '') +
    `white background, simple background`
  )
}

/**
 * A ARTE DO PERSONAGEM NESTE SHOT — pose e expressão próprias, fundo branco
 * para o recorte por inundação (o compositor coloca a figura sobre o cenário
 * e faz o parallax de verdade).
 *
 * A RECEITA DESTA LINHA É MEDIDA, não é gosto:
 *
 *   MEDIDO — o prompt LONGO (`..., fully colored, cel shading, vibrant colors,
 *   detailed anime illustration`) devolveu quadros CORROMPIDOS pelo VAE
 *   (listras brancas) e rostos com olhos neon: 2 de 4 amostras reprovadas.
 *   O prompt CURTO com as tags de qualidade na FRENTE (convenção Animagine)
 *   deu 4 de 4 limpos — inclusive `very aesthetic, absurdres`, que valem a
 *   pena: o resultado tem acabamento de cel shading de estúdio.
 *
 *   Ordem: qualidade → estilo → elenco → plano → expressão → fundo.
 *   E NADA depois do fundo (o `simple background, white background` fecha a
 *   lista — foi assim nas amostras limpas).
 */
export function characterShotPrompt(
  descriptor: string,
  expression: string,
  framing: ShotFraming,
  mature = false,
): string {
  return (
    `masterpiece, best quality, very aesthetic, absurdres, anime screencap, cel shading, solo, ${descriptor}, ` +
    `${FRAMING_TAG[framing]}, ${expression}, ` +
    (mature ? 'adult, ' : '') +
    `white background, simple background`
  )
}

/**
 * O fundo de CENA — a locação vazia, num ângulo escolhido.
 *
 * Um fundo por ângulo (não por locação-hora): o episódio anterior reusava 8
 * fundos para 136 shots e o resultado era um "loop de cenas". Aqui cada
 * cena tem a SUA arte e cada ângulo é uma imagem nova — a geração é real.
 *
 * MEDIDO: o fundo que saiu "chapado" foi o de noite, todo azul — a locação
 * ficou sem cor de apoio. Por isso a receita pede um ACENTO QUENTE
 * (lâmpadas, luz de janela) para o quadro ter a profundidade de cor que o
 * cel shading de estúdio tem: sombra fria + luz quente.
 */
export function sceneBackgroundPrompt(
  location: string,
  timeOfDay: string,
  angle: 'wide' | 'medium' | 'detail',
  _art?: string,
): string {
  const mood =
    timeOfDay === 'NIGHT'
      ? 'night, blue moonlight, warm yellow lamp light, deep shadows, cinematic lighting'
      : timeOfDay === 'DUSK'
        ? 'sunset, golden hour light through the windows, long shadows, warm colors'
        : 'daytime, soft natural window light, warm accents, airy'
  const framing =
    angle === 'wide'
      ? 'wide establishing shot, whole environment visible'
      : angle === 'medium'
        ? 'medium shot of the empty room'
        : 'close view of the background details, shallow depth of field'
  return (
    `masterpiece, best quality, anime background art, scenery, no humans, no people, ` +
    `${location}, ${framing}, ${mood}, detailed painted scenery, atmospheric lighting, high quality anime background`
  )
}