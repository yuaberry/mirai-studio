/**
 * Anime base — a referência que o autor escolhe ao criar o projeto.
 *
 * O PEDIDO
 * --------
 * "quero que adicione para os usuários selecionarem um anime na aba de criar
 * projeto, exemplo: anime base (Re:Zero, nagatoro-san, e/ou até personagens
 * somente)". O autor aponta uma obra conhecida e a IA entende o PADRÃO que
 * ele quer — em vez de ele ter que descrever "cel shading, luz de lua,
 * olhos grandes" na mão.
 *
 * DOIS MODOS, porque são pedidos diferentes:
 *   · ESTILO  → só a linguagem visual (direção de arte, paleta, linha, luz).
 *   · ELENCO  → traz também os PERSONAGENS da base, já com o descritor
 *               visual pronto (o "personagens somente": a história é sua,
 *               o elenco é o da referência).
 *
 * Cada base carrega dados CONCRETOS que entram no prompt de imagem e na
 * criação do elenco — um preset que não muda o resultado seria um botão falso.
 * As descrições são escritas aqui, em palavras nossas, como direção de arte.
 */

export interface AnimeBaseCastMember {
  name: string
  role: 'PROTAGONIST' | 'DEUTERAGONIST' | 'SUPPORTING' | 'ANTAGONIST'
  /** Aparência em tags inglesas — é o que o gerador de imagem lê. */
  appearanceEn: string
  /** Aparência em português — é o que o autor lê e edita no app. */
  appearancePt: string
  personality: string
}

export interface AnimeBasePreset {
  id: string
  label: string
  /** Uma linha para o autor reconhecer o padrão ("comédia escolar, blush"). */
  summary: string
  /** Direção de arte que entra no prompt de imagem. */
  artDirection: string
  lineart: string
  palette: string
  lighting: string
  backgrounds: string
  /** Elenco da referência (modo "personagens somente"). */
  cast: readonly AnimeBaseCastMember[]
  /** Só oferecida com o Mature Content Mode ligado. */
  mature?: boolean
}

export const ANIME_BASE_PRESETS: readonly AnimeBasePreset[] = [
  {
    id: 'generic-tv',
    label: 'Anime de TV (padrão do estúdio)',
    summary: 'Cel shading limpo, sem amarrar a uma obra específica.',
    artDirection:
      '2D Japanese TV anime keyframe, cel shading with two flat shadow tones, clean silhouette-driven design, expressive faces',
    lineart: 'Clean dark lineart with consistent weight and tapered ends on hair strands.',
    palette: 'Natural TV-anime palette with saturated accents on hair and eyes.',
    lighting: 'Clear key light with soft fill, readable shadows, no photographic bloom.',
    backgrounds: 'Detailed anime background art with painted scenery and clear depth layers.',
    cast: [],
  },
  {
    id: 'nagatoro',
    label: 'Nagatoro-san',
    summary: 'Comédia escolar de provocação — blush, caretas e luz de fim de aula.',
    artDirection:
      'School romantic-comedy anime, playful teasing energy, big expressive eyes, frequent blush stickers and smug smirks, warm everyday palette',
    lineart: 'Loose expressive lineart with bouncy hair shapes and exaggerated chibi reaction faces.',
    palette: 'Warm school palette: cream uniforms, wood browns, soft skin blush pinks, sunset orange accents.',
    lighting: 'Late-afternoon classroom light through windows, warm rim light on hair and shoulders.',
    backgrounds: 'School art club room, hallways and courtyard with lived-in props and warm afternoon tones.',
    cast: [
      {
        name: 'Hayase Nagatoro',
        role: 'PROTAGONIST',
        appearanceEn:
          '1girl, long dark brown hair, blunt bangs, amber eyes, tanned skin, school uniform, pleated skirt, smug teasing smile',
        appearancePt:
          'Garota de cabelo castanho-escuro longo com franja reta, olhos âmbar, pele morena, uniforme escolar com saia plissada, sorriso provocante.',
        personality: 'Provocadora e brincalhona, esconde o carinho atrás das provocações.',
      },
      {
        name: 'Naoto Hachiouji (Senpai)',
        role: 'DEUTERAGONIST',
        appearanceEn:
          '1boy, short black hair, dark eyes, round glasses, school uniform, shy embarrassed expression, blushing',
        appearancePt:
          'Rapaz de cabelo preto curto, olhos escuros, óculos redondos, uniforme escolar, expressão tímida e sem graça.',
        personality: 'Tímido e inseguro, desenhista dedicado que aos poucos ganha confiança.',
      },
    ],
  },
  {
    id: 'rezero',
    label: 'Re:Zero',
    summary: 'Fantasia sombria com luz dramática e olhos muito detalhados.',
    artDirection:
      'Dark fantasy TV anime, dramatic chiaroscuro lighting, highly detailed irises with multiple highlights, ornate fantasy costumes, emotional intensity',
    lineart: 'Precise detailed lineart with intricate costume ornamentation and fine hair strands.',
    palette: 'Deep twilight blues and purples, silver-white hair, crimson accents, candlelight gold.',
    lighting: 'Strong directional key with deep shadows, magical rim light, candle and moonlight sources.',
    backgrounds: 'Fantasy mansions, forests and medieval streets with atmospheric haze and rich architectural detail.',
    cast: [
      {
        name: 'Emilia',
        role: 'PROTAGONIST',
        appearanceEn:
          '1girl, very long silver hair, braided crown, purple eyes, pointed elf ears, white and purple fantasy robe, gentle expression',
        appearancePt:
          'Mulher de cabelo prateado longuíssimo com trança em coroa, olhos roxos, orelhas élficas, manto branco e roxo, expressão gentil.',
        personality: 'Gentil e determinada, carrega o peso de ser julgada pela aparência.',
      },
      {
        name: 'Rem',
        role: 'DEUTERAGONIST',
        appearanceEn:
          '1girl, short light blue hair covering one eye, blue eyes, maid headdress, black and white maid uniform, devoted soft smile',
        appearancePt:
          'Garota de cabelo azul-claro curto cobrindo um olho, olhos azuis, touca de empregada, uniforme preto e branco, sorriso devotado.',
        personality: 'Devotada e protetora, esconde feridas antigas sob a doçura.',
      },
    ],
  },
  {
    id: 'konosuba',
    label: 'KONOSUBA',
    summary: 'Comédia de fantasia — expressões exageradas e cores vivas.',
    artDirection:
      'Fantasy comedy anime, exaggerated slapstick expressions, vibrant saturated colors, energetic poses, humorous reaction faces',
    lineart: 'Bold flexible lineart that stretches for comedic deformation and wild facial expressions.',
    palette: 'Bright fantasy palette: vivid blues, crimson reds, sunny yellows, lush greens.',
    lighting: 'Bright cheerful daylight with clear flat shadows, occasional dramatic comedy spotlight.',
    backgrounds: 'Colorful fantasy town, guild halls and meadows with playful detail and storybook charm.',
    cast: [
      {
        name: 'Aqua',
        role: 'PROTAGONIST',
        appearanceEn:
          '1girl, long light blue hair in a side ponytail, blue eyes, blue and white goddess outfit, thighhigh boots, cheerful ditzy expression',
        appearancePt:
          'Garota de cabelo azul-claro longo em rabo lateral, olhos azuis, traje azul e branco de deusa, botas altas, expressão alegre e atrapalhada.',
        personality: 'Vaidosa e atrapalhada, poderosa mas emocionalmente instável.',
      },
      {
        name: 'Megumin',
        role: 'DEUTERAGONIST',
        appearanceEn:
          '1girl, shoulder length dark brown hair, red eyes, crimson wizard hat, eyepatch, red and black mage robe, chuunibyou pose',
        appearancePt:
          'Garota de cabelo castanho-escuro na altura dos ombros, olhos vermelhos, chapéu de bruxa, tapa-olho, manto vermelho e preto, pose teatral.',
        personality: 'Dramática e obcecada por magia de explosão, orgulhosa do seu nome.',
      },
    ],
  },
  {
    id: 'frieren',
    label: 'Frieren',
    summary: 'Fantasia contemplativa — luz suave, silêncio e fundos pintados.',
    artDirection:
      'Contemplative fantasy anime, soft painterly rendering, quiet melancholic mood, delicate light gradients, gentle facial expressions',
    lineart: 'Fine delicate lineart with soft edges and restrained, elegant character design.',
    palette: 'Muted pastel fantasy palette: sage greens, ivory, soft gold, twilight lavender.',
    lighting: 'Soft diffused natural light, long golden-hour gradients, gentle atmospheric perspective.',
    backgrounds: 'Lush painted landscapes, quiet villages and ancient ruins with watercolor-like softness.',
    cast: [
      {
        name: 'Frieren',
        role: 'PROTAGONIST',
        appearanceEn:
          '1girl, very long white hair in twin tails, green eyes, pointed elf ears, white and gold mage robe, calm distant expression',
        appearancePt:
          'Elfa de cabelo branco longuíssimo em marias-chiquinhas, olhos verdes, orelhas pontudas, manto branco e dourado, expressão calma e distante.',
        personality: 'Milenar e serena, aprende a valorizar o tempo curto das pessoas.',
      },
      {
        name: 'Fern',
        role: 'DEUTERAGONIST',
        appearanceEn:
          '1girl, long purple hair, purple eyes, dark mage robe, staff, composed serious expression',
        appearancePt:
          'Garota de cabelo roxo longo, olhos roxos, manto escuro de maga, cajado, expressão séria e composta.',
        personality: 'Disciplinada e prática, cuida da mestre com paciência e afeto contido.',
      },
    ],
  },
  {
    id: 'violet-evergarden',
    label: 'Violet Evergarden',
    summary: 'Padrão filme — detalhe altíssimo, luz difusa e emoção contida.',
    artDirection:
      'Feature-film quality anime, extremely detailed rendering, soft luminous gradients, delicate fabric and hair detail, restrained emotional acting',
    lineart: 'Ultra-fine precise lineart with meticulous costume, lace and mechanical detail.',
    palette: 'Elegant period palette: ivory, navy, emerald green, warm brass and soft rose.',
    lighting: 'Soft cinematic diffusion with volumetric window light and gentle bloom on highlights.',
    backgrounds: 'European-inspired period streets, post offices and gardens with film-level background detail.',
    cast: [
      {
        name: 'Violet Evergarden',
        role: 'PROTAGONIST',
        appearanceEn:
          '1girl, blonde hair in braided bun, blue eyes, white blouse with ribbon, emerald brooch, long skirt, prosthetic hands, composed expression',
        appearancePt:
          'Mulher loira de coque trançado, olhos azuis, blusa branca com fita, broche esmeralda, saia longa, mãos mecânicas, expressão contida.',
        personality: 'Reservada e literal, aprende a traduzir sentimentos em palavras.',
      },
    ],
  },
  {
    id: 'dress-up-darling',
    label: 'My Dress-Up Darling',
    summary: 'Slice of life luminoso — pele brilhante, tecido e cosplay detalhados.',
    artDirection:
      'Modern slice-of-life romance anime, luminous skin rendering, detailed fabric and cosplay textures, sparkling eyes, warm cheerful mood',
    lineart: 'Clean modern lineart with careful costume folds, stitching and accessory detail.',
    palette: 'Fresh contemporary palette: sunny blondes, sea blues, crisp whites, pastel pinks.',
    lighting: 'Bright soft daylight with luminous skin highlights and gentle window bounce.',
    backgrounds: 'Cozy bedrooms, sewing workspaces and school rooms full of everyday props and warmth.',
    cast: [
      {
        name: 'Marin Kitagawa',
        role: 'PROTAGONIST',
        appearanceEn:
          '1girl, long blonde hair with pink tips, dark eyes, gyaru fashion, school uniform with loose cardigan, cheerful open smile',
        appearancePt:
          'Garota de cabelo loiro longo com pontas rosadas, olhos escuros, moda gyaru, uniforme com cardigã folgado, sorriso aberto e alegre.',
        personality: 'Extrovertida e apaixonada por cosplay, sem vergonha dos próprios gostos.',
      },
      {
        name: 'Wakana Gojo',
        role: 'DEUTERAGONIST',
        appearanceEn:
          '1boy, short black hair, dark eyes, plain school uniform, sewing tools, shy focused expression',
        appearancePt:
          'Rapaz de cabelo preto curto, olhos escuros, uniforme simples, ferramentas de costura, expressão tímida e concentrada.',
        personality: 'Artesão dedicado e inseguro, floresce ao costurar para os outros.',
      },
    ],
  },
  {
    id: 'seinen-noir',
    label: 'Seinen adulto (noir)',
    summary: 'Drama adulto contido — sombras duras, paleta sóbria. (18+)',
    artDirection:
      'Adult seinen drama anime, restrained realistic anatomy, hard noir shadows, muted sober palette, mature cinematic framing, all characters clearly adults',
    lineart: 'Controlled sober lineart with realistic proportions and minimal stylization.',
    palette: 'Muted noir palette: charcoal, tobacco brown, desaturated teal, sodium orange.',
    lighting: 'Hard practical light sources, deep noir shadows, cigarette-smoke atmosphere.',
    backgrounds: 'Night bars, rain-slick streets and cramped apartments with sober realistic detail.',
    mature: true,
    cast: [],
  },
]

export function animeBaseById(id: string | null | undefined): AnimeBasePreset | null {
  if (!id) return null
  return ANIME_BASE_PRESETS.find((b) => b.id === id) ?? null
}

/** As bases maduras só aparecem com o Mature Content Mode ligado. */
export function filterAnimeBases(matureEnabled: boolean): readonly AnimeBasePreset[] {
  return ANIME_BASE_PRESETS.filter((b) => matureEnabled || !b.mature)
}

/**
 * A direção que entra no PROMPT DE IMAGEM quando o autor escolheu uma base.
 * É uma frase curta e concreta — não o nome da obra (o modelo de imagem não
 * precisa do título, precisa da direção visual).
 */
export function animeBaseDirection(id: string | null | undefined): string | null {
  const base = animeBaseById(id)
  if (!base) return null
  return `${base.artDirection}. Lineart: ${base.lineart} Palette: ${base.palette} Lighting: ${base.lighting}`
}

// ---------------------------------------------------------------------------
// DEFINIÇÃO DO ANIME — o quanto o episódio final tem de resolução e polimento.
// ---------------------------------------------------------------------------

export interface AnimeQualityPreset {
  id: string
  label: string
  summary: string
  width: number
  height: number
  fps: number
  /** CRF do H.264 na montagem final (menor = mais qualidade/arquivo maior). */
  crf: number
  /** Passos de difusão por imagem (mais passos = mais detalhe e mais fila). */
  steps: number
  guidance: number
}

export const ANIME_QUALITY_PRESETS: readonly AnimeQualityPreset[] = [
  {
    id: 'draft',
    label: 'Rascunho (rápido)',
    summary: 'Para validar roteiro e enquadramento antes de gastar a cota de imagem.',
    width: 1280,
    height: 720,
    fps: 24,
    crf: 22,
    steps: 20,
    guidance: 6.5,
  },
  {
    id: 'tv-hd',
    label: 'Anime TV · HD 720p',
    summary: 'Equilíbrio entre definição e tempo de geração — o padrão recomendado.',
    width: 1280,
    height: 720,
    fps: 24,
    crf: 18,
    steps: 28,
    guidance: 7,
  },
  {
    id: 'full-hd',
    label: 'Full HD 1080p',
    summary: 'Definição de episódio para assistir na TV, com mais detalhe por quadro.',
    width: 1920,
    height: 1080,
    fps: 24,
    crf: 17,
    steps: 28,
    guidance: 7,
  },
  {
    id: 'cinema',
    label: 'Filme · 1080p alto detalhe',
    summary: 'Máximo polimento de imagem e encode — geração bem mais lenta.',
    width: 1920,
    height: 1080,
    fps: 24,
    crf: 15,
    steps: 28,
    guidance: 7.5,
  },
]

export function qualityPresetById(id: string | null | undefined): AnimeQualityPreset {
  return ANIME_QUALITY_PRESETS.find((q) => q.id === id) ?? ANIME_QUALITY_PRESETS[1]!
}
