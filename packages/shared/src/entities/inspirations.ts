/**
 * Inspirações — as referências que o autor ESCOLHE ao criar o anime, para a
 * IA se orientar.
 *
 * POR QUE UM CATÁLOGO (e não só um campo de texto)
 * ----------------------------------------------
 * O campo "Referências & inspirações" aceitava texto livre e era ignorado
 * pelo gerador de imagens: o usuário escrevia "Malfoid" e o quadro não
 * mudava em nada. Um catálogo resolve as duas pontas:
 *   · o autor escolhe por CHIPS (não precisa saber escrever prompt);
 *   · cada escolha carrega uma DIREÇÃO concreta que o gerador entende
 *     (composição, paleta, clima), então a escolha muda o resultado.
 *
 * As entradas maduras ficam atrás do Mature Content Mode, como o resto do
 * bloco adulto do app, e repetem a regra de elenco adulto.
 */
export interface InspirationPreset {
  id: string
  /** O nome que aparece no chip do seletor. */
  label: string
  /** A direção que entra no prompt de imagem/roteiro — concreta e curta. */
  direction: string
  category: 'VISUAL' | 'STORY' | 'ENERGY' | 'REFERENCE'
  /** Só oferecida com o Mature Content Mode ligado. */
  mature?: boolean
}

export const INSPIRATION_PRESETS: readonly InspirationPreset[] = [
  // ---------------------------------------------------------------- visual
  {
    id: 'cel-tv',
    label: 'Anime 2D de TV (cel shading)',
    category: 'VISUAL',
    direction:
      '2D Japanese TV anime keyframe, cel shading with two flat shadow tones, clean black lineart, ' +
      'flat colors, no photorealism, no 3D render, no live action texture',
  },
  {
    id: 'night-cinematic',
    label: 'Noite cinematográfica',
    category: 'VISUAL',
    direction:
      'Night-time cinematography, blue moonlight against warm interior lamps, deep shadows, ' +
      'rim light on the characters, cinematic contrast',
  },
  {
    id: 'soft-backgrounds',
    label: 'Fundos suaves pintados',
    category: 'VISUAL',
    direction:
      'Soft painted anime backgrounds, gentle brush texture on scenery, slightly desaturated palette, ' +
      'atmospheric depth with layered foreground and background',
  },
  {
    id: 'retro-90s',
    label: 'Anime anos 90',
    category: 'VISUAL',
    direction:
      'Retro 1990s anime aesthetic, hand-drawn cel look, strong ink outlines, limited palette, ' +
      'grain and slight color bleed, classic OVA framing',
  },
  {
    id: 'key-visual',
    label: 'Key visual detalhado',
    category: 'VISUAL',
    direction:
      'High-detail key visual illustration, sharp rendering on faces and hair, expressive eyes with ' +
      'multiple highlights, polished promotional-poster finish',
  },
  {
    id: 'shallow-focus',
    label: 'Lente rasa (bokeh)',
    category: 'VISUAL',
    direction:
      'Shallow depth of field, subject in sharp focus against a softly blurred background, ' +
      'bokeh lights, intimate framing',
  },

  // ---------------------------------------------------------------- roteiro
  {
    id: 'club-romcom',
    label: 'Rom-com de clube escolar',
    category: 'STORY',
    direction:
      'School club romantic comedy, playful teasing between the leads, witty dialogue, ' +
      'small everyday conflicts that reveal attraction',
  },
  {
    id: 'slow-burn',
    label: 'Romance lento',
    category: 'STORY',
    direction:
      'Slow-burn romance, long silences and glances, restrained body language, ' +
      'emotional tension built through small gestures rather than declarations',
  },
  {
    id: 'iyashikei',
    label: 'Iyashikei (contemplativo)',
    category: 'STORY',
    direction:
      'Iyashikei slice-of-life, calm contemplative pacing, focus on weather, light and quiet moments, ' +
      'low conflict, comforting atmosphere',
  },
  {
    id: 'psychological',
    label: 'Suspense psicológico',
    category: 'STORY',
    direction:
      'Psychological tension, ambiguous motives, uneasy framing with negative space, ' +
      'cold palette and slow deliberate camera',
  },
  {
    id: 'shounen-action',
    label: 'Ação shounen',
    category: 'STORY',
    direction:
      'Shounen action energy, dynamic angles, speed lines, impact frames, ' +
      'bold composition and clear silhouettes',
  },

  // ---------------------------------------------------------------- energia
  {
    id: 'teasing',
    label: 'Provocação brincalhona',
    category: 'ENERGY',
    direction:
      'Playful teasing energy, smug smiles and embarrassed reactions, warm comedic timing, ' +
      'close framing on expressions',
  },
  {
    id: 'romantic-tension',
    label: 'Tensão romântica',
    category: 'ENERGY',
    direction:
      'Romantic tension, flushed cheeks, averted eyes, close proximity between the characters, ' +
      'soft warm lighting on the faces',
  },
  {
    id: 'melancholy',
    label: 'Melancolia',
    category: 'ENERGY',
    direction:
      'Melancholic mood, rain and wet reflections, muted blue palette, quiet lonely framing',
  },
  {
    id: 'physical-comedy',
    label: 'Comédia física',
    category: 'ENERGY',
    direction:
      'Physical comedy, exaggerated expressions and reactions, chibi-style gags, fast comedic cuts',
  },

  // ---------------------------------------------------------------- +18
  {
    id: 'late-night-ecchi',
    label: 'Ecchi de fim de noite',
    category: 'REFERENCE',
    mature: true,
    direction:
      'Late-night ecchi anime: sensual and suggestive framing, warm intimate lighting, ' +
      'all characters clearly adults (18+), adult romance only, no minors',
  },
  {
    id: 'adult-intimacy',
    label: 'Intimidade adulta explícita',
    category: 'REFERENCE',
    mature: true,
    direction:
      'Adult intimacy scene between consenting adults (18+), tender and cinematic, ' +
      'warm low lighting, tasteful composition, adult characters only',
  },
  {
    id: 'adult-harem',
    label: 'Comédia adulta de harém',
    category: 'REFERENCE',
    mature: true,
    direction:
      'Adult harem comedy, flirtatious banter, all characters adults (18+), ' +
      'bright playful palette, comedic romantic misunderstandings',
  },
]

/** O filtro do Mature Content Mode, igual ao usado nos gêneros. */
export function filterInspirations(matureEnabled: boolean): readonly InspirationPreset[] {
  return INSPIRATION_PRESETS.filter((p) => matureEnabled || !p.mature)
}

/** Resolve os ids escolhidos nas direções que o gerador usa. */
export function inspirationDirections(ids: readonly string[]): string[] {
  return ids
    .map((id) => INSPIRATION_PRESETS.find((p) => p.id === id))
    .filter((p): p is InspirationPreset => Boolean(p))
    .map((p) => p.direction)
}
