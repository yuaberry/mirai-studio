/**
 * HuggingFaceSpaceProvider / AnimeSpacePool — geração de imagem de ANIME em
 * espaços Gradio públicos (ZeroGPU), no caminho 100% gratuito.
 *
 * POR QUE ESTE PROVIDER EXISTE
 * ---------------------------
 * O endpoint anônimo de imagem que o app usava (Pollinations) entrega,
 * MEDIDO ao vivo em dez/2026:
 *   · SEMPRE o modelo `sana`, não importa o `model=` pedido;
 *   · uma marca d'água "pollinations.ai" em toda imagem (`nologo=true`
 *     chega ao servidor e a marca continua);
 *   · estilo semi-realista instável e zero consistência de personagem.
 *
 * O espaço `Asahina2K/animagine-xl-3.1` (Animagine XL 3.1, SDXL de anime)
 * responde pela API do Gradio — MEDIDO: PNG de anime cel-shaded real, SEM
 * marca d'água, com seed, negative prompt e quality tags; e o MESMO seed com
 * cenas diferentes devolveu o MESMO rosto (a consistência que o autor pede).
 *
 * POR QUE UM POOL
 * ---------------
 * O ZeroGPU dá ao chamador anônimo uma cota pequena de GPU por dia. MEDIDO:
 * depois de 3 imagens, o espaço passou a responder `event: error / data:
 * null` para TUDO — inclusive para um payload inválido, o que prova que a
 * recusa acontece ANTES da função rodar (é cota/alocação, não é o modelo).
 * Cada espaço tem cota e modelo próprios, então o pool:
 *   · alterna entre espaços até um entregar a imagem;
 *   · detecta o prefixo da API de cada um (`/call` vs `/gradio_api/call`),
 *     porque cada versão do Gradio publica um caminho diferente (medido:
 *     404 e 405 nos espaços errados);
 *   · aceita um token gratuito do HF, que aumenta a cota (Bearer);
 *   · para conteúdo adulto, só usa os espaços que permitem NSFW — nunca
 *     devolve uma imagem "segura" fingindo ser a cena pedida.
 *
 * O transporte é injetado: os testes exercitam o fluxo inteiro sem rede.
 */
import { MiraiError } from '@mirai/shared'
import type { FetchLike, FetchResponse } from './types'

/** O espaço de anime medido ao vivo (Animagine XL 3.1, ZeroGPU). */
export const ANIMAGINE_SPACE = {
  baseUrl: 'https://asahina2k-animagine-xl-3-1.hf.space',
  fnName: 'run',
  /** O espaço responde em /call (não em /gradio_api/call — esse dá 404). */
  apiPrefix: '/call',
} as const

/**
 * O negative prompt do espaço (o preset "Standard v3.1") + as travas de
 * estilo: nada de fotorrealismo, 3D, texto ou marca d'água.
 */
export const ANIME_NEGATIVE_PROMPT =
  'nsfw, lowres, (bad), text, error, fewer, extra, missing, worst quality, jpeg artifacts, ' +
  'low quality, watermark, unfinished, displeasing, oldest, early, chromatic aberration, ' +
  'signature, extra digits, artistic error, username, scan, [abstract], photorealistic, 3d, realistic'

/**
 * O negative prompt das produções ADULTAS: o "nsfw" sai (senão o modelo
 * censura a cena), mas as travas de estilo e a barreira contra menores
 * ficam — o elenco é adulto e a imagem continua sendo anime 2D.
 */
export const MATURE_NEGATIVE_PROMPT =
  'lowres, (bad), text, error, worst quality, jpeg artifacts, low quality, watermark, ' +
  'signature, extra digits, username, photorealistic, 3d, realistic, ' +
  'loli, child, underage, minor, schoolgirl, toddler, baby'

export interface AnimeImageOptions {
  prompt: string
  negativePrompt?: string
  /** A semente — fixa por personagem para a consistência do elenco. */
  seed?: number
  /** O rádio de aspecto que o espaço oferece (ex.: "896 x 1152"). */
  aspectRatio?: string
  width?: number
  height?: number
  guidance?: number
  steps?: number
  signal?: AbortSignal
  /** Chamado a cada mudança de etapa (fila, geração, download). */
  onStage?: (stage: 'queued' | 'generating' | 'downloading') => void
}

export interface AnimeImageResult {
  bytes: Buffer
  seed: number
  /** A URL pública do PNG — útil para referência e para o dossiê. */
  url: string
  /** O prompt efetivo (o espaço acrescenta as quality tags). */
  effectivePrompt: string
}

// ---------------------------------------------------------------------------
// A busca do caminho da imagem no payload — o formato varia por espaço:
//   gallery → [{ image: { path } }],   image → { path },   string → "/tmp/..."
// Uma busca recursiva serve os três e não quebra quando o espaço muda o
// formato da saída (acontece entre versões do Gradio).
// ---------------------------------------------------------------------------
export function findImagePath(payload: unknown, depth = 0): string | null {
  if (depth > 6 || payload === null || payload === undefined) return null
  if (typeof payload === 'string') {
    return /\.(png|jpe?g|webp)$/i.test(payload) && payload.includes('/') ? payload : null
  }
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const found = findImagePath(item, depth + 1)
      if (found) return found
    }
    return null
  }
  if (typeof payload === 'object') {
    const record = payload as Record<string, unknown>
    // prioridade ao campo `path` (é o que o Gradio usa para o arquivo)
    const direct = findImagePath(record.path, depth + 1)
    if (direct) return direct
    const image = findImagePath(record.image, depth + 1)
    if (image) return image
    for (const value of Object.values(record)) {
      const found = findImagePath(value, depth + 1)
      if (found) return found
    }
  }
  return null
}

export interface AnimeImageRequest extends AnimeImageOptions {
  /** A produção é +18: só espaços que permitem NSFW, com o negative próprio. */
  mature?: boolean
}

/** Um espaço do pool: o modelo, o dialeto e o que ele permite gerar. */
export interface SpaceAdapter {
  /** Identificador curto para o log e para o diagnóstico. */
  id: string
  baseUrl: string
  fnName: string
  /** Permite conteúdo adulto (o modelo não censura NSFW). */
  mature: boolean
  /** O array `data` na ordem EXATA que o espaço espera (medida no /config). */
  buildData(req: AnimeImageRequest): unknown[]
}

const ASPECTS = ['1024 x 1024', '1344 x 768', '768 x 1344', '896 x 1152', '1152 x 896', '1216 x 832', '832 x 1216'] as const

/** Os rádios de aspecto que o WAI-Illustrious oferece (medido no /config). */
const WAI_ASPECTS = [
  '2016 x 1152',
  '1152 x 2016',
  '1536 x 1536',
  '1824 x 1248',
  '1248 x 1824',
  '1728 x 1344',
  '1344 x 1728',
] as const

/**
 * O aspecto mais próximo DENTRO da lista do espaço.
 *
 * Cada espaço publica a sua própria lista de rádios — mandar "1344 x 768"
 * para o WAI (que só conhece "2016 x 1152") derruba a geração. O pool pede
 * a proporção desejada e cada adapter traduz para o que ele aceita.
 */
export function pickAspect(width: number, height: number, allowed: readonly string[]): string {
  const ratio = width / Math.max(1, height)
  let best = allowed[0] ?? '1024 x 1024'
  let bestDiff = Number.POSITIVE_INFINITY
  for (const candidate of allowed) {
    const parts = candidate.split(' x ').map((v) => Number(v.trim()))
    const w = parts[0] ?? 1
    const h = parts[1] ?? 1
    const diff = Math.abs(w / Math.max(1, h) - ratio)
    if (diff < bestDiff) {
      bestDiff = diff
      best = candidate
    }
  }
  return best
}

function sizeOf(req: AnimeImageOptions): { width: number; height: number; aspect: string } {
  // O padrão é o do espaço (retrato): as folhas de personagem são o uso
  // principal; os fundos 16:9 chegam com o aspectRatio explícito.
  const aspect = req.aspectRatio ?? '896 x 1152'
  const parts = aspect.split(' x ').map((v) => Number(v.trim()))
  const w = parts[0] ?? 0
  const h = parts[1] ?? 0
  return {
    width: req.width ?? (Number.isFinite(w) && w > 0 ? w : 1024),
    height: req.height ?? (Number.isFinite(h) && h > 0 ? h : 1024),
    aspect: (ASPECTS as readonly string[]).includes(aspect) ? aspect : '1024 x 1024',
  }
}

/**
 * O dialeto dos espaços Animagine XL (run): 15 campos, medido no /config.
 * O preset de quality tags muda de espaço para espaço ("Standard v3.1" no
 * Asahina2K, "Standard" no Linaqruf) — um valor inválido derruba a chamada.
 */
export function animagineRunAdapter(id: string, baseUrl: string, qualityTags = 'Standard v3.1'): SpaceAdapter {
  return {
    id,
    baseUrl,
    fnName: 'run',
    mature: false,
    buildData: (req) => {
      const { width, height } = sizeOf(req)
      const aspect = pickAspect(width, height, ASPECTS)
      return [
        req.prompt,
        req.negativePrompt ?? ANIME_NEGATIVE_PROMPT,
        req.seed ?? 0,
        width,
        height,
        req.guidance ?? 7.0,
        req.steps ?? 28,
        'Euler a',
        aspect,
        '(None)',
        qualityTags,
        false, // useUpscaler — a upscale fica por conta do compositor
        0.55,
        1.5,
        true, // addQualityTags — o preset de qualidade do espaço
      ]
    },
  }
}

/** O dialeto dos espaços WAI-Illustrious (generate): 14 campos. NSFW-capaz. */
export function waiGenerateAdapter(id: string, baseUrl: string): SpaceAdapter {
  return {
    id,
    baseUrl,
    fnName: 'generate',
    mature: true,
    buildData: (req) => {
      const { width, height } = sizeOf(req)
      const aspect = pickAspect(width, height, WAI_ASPECTS)
      return [
        req.prompt,
        req.negativePrompt ?? (req.mature ? MATURE_NEGATIVE_PROMPT : ANIME_NEGATIVE_PROMPT),
        req.seed ?? 0,
        width,
        height,
        req.guidance ?? 7.0,
        req.steps ?? 28,
        'Euler a',
        'v17',
        aspect,
        false,
        0.55,
        1.5,
        true,
      ]
    },
  }
}

/**
 * Traduz um tamanho pedido para o que o ESPAÇO aceita.
 *
 * MEDIDO no /config do `votepurchase/animagine-xl-3.1`: Width e Height são
 * sliders com min=256, max=1216, step=32. Mandar 1344 não dá erro — o
 * servidor CLAMPA para 1216 e devolve um quadro com outro aspecto do que o
 * pedido (e no bucket errado, que é justamente onde o VAE estourou).
 * Aqui o pedido é traduzido antes de sair, com o mesmo piso/teto do espaço.
 */
export function clampToSlider(value: number, min: number, max: number, step: number): number {
  const bounded = Math.min(max, Math.max(min, Math.round(value)))
  const steps = Math.round((bounded - min) / step)
  return min + steps * step
}

/**
 * O TETO DE PASSOS do espaço (medido no /config: slider "Number of inference
 * steps" com max=28). Pedir mais não dá erro de validação — a geração cai com
 * `event: error / data: null`, que é indistinguível de "cota esgotada".
 * Traduzir aqui evita essa confusão.
 */
export const ANIMAGINE_MAX_STEPS = 28

/**
 * O dialeto do `votepurchase/animagine-xl-3.1` (infer): 8 campos, saída = uma
 * imagem. Foi o espaço que ENTREGOU quando os demais negavam GPU (medido ao
 * vivo em dez/2026): anime 2D cel-shaded, fundo branco, sem marca d'água.
 *
 * `randomize seed` precisa ficar DESLIGADO — ligado (o padrão do espaço) o
 * seed pedido é ignorado e cada shot nasce com um rosto diferente.
 */
export function animagineInferAdapter(id: string, baseUrl: string): SpaceAdapter {
  return {
    id,
    baseUrl,
    fnName: 'infer',
    mature: false,
    buildData: (req) => {
      const { width, height } = sizeOf(req)
      return [
        req.prompt,
        req.negativePrompt ?? ANIME_NEGATIVE_PROMPT,
        req.seed ?? 0,
        false, // randomize seed = false: o seed fixo é o que segura o rosto
        clampToSlider(width, 256, 1216, 32),
        clampToSlider(height, 256, 1216, 32),
        Math.min(20, Math.max(0, req.guidance ?? 7.0)),
        Math.min(ANIMAGINE_MAX_STEPS, Math.max(1, req.steps ?? 28)),
      ]
    },
  }
}

/** O dialeto do Animagine XL 4.0 (genie): 5 campos, saída = uma imagem. */
export function animagineGenieAdapter(id: string, baseUrl: string): SpaceAdapter {
  return {
    id,
    baseUrl,
    fnName: 'genie',
    mature: true,
    buildData: (req) => [
      req.prompt,
      req.negativePrompt ?? (req.mature ? MATURE_NEGATIVE_PROMPT : ANIME_NEGATIVE_PROMPT),
      req.guidance ?? 7.0,
      req.steps ?? 25,
      req.seed ?? 0,
    ],
  }
}

/**
 * O pool medido ao vivo. A ordem é a preferência de qualidade: Animagine
 * 3.1 primeiro (foi o que entregou o melhor anime), depois os Illustrious.
 */
export const DEFAULT_ANIME_SPACES: readonly SpaceAdapter[] = [
  // Medido ao vivo: este entregou quando todos os outros negavam GPU.
  animagineInferAdapter('animagine-infer', 'https://votepurchase-votepurchase-animagine-xl-3-1.hf.space'),
  animagineRunAdapter('animagine-xl-3.1', 'https://asahina2k-animagine-xl-3-1.hf.space'),
  animagineRunAdapter('animagine-xl', 'https://linaqruf-animagine-xl.hf.space', 'Standard'),
  animagineGenieAdapter('animagine-xl-4.0', 'https://manjushri-animagine-xl-4-0.hf.space'),
  waiGenerateAdapter('wai-illustrious', 'https://ibarakidouji-wai-nsfw-illustrious-sdxl.hf.space'),
  waiGenerateAdapter('wai-illustrious-b', 'https://iccth-wai-nsfw-illustrious-sdxl.hf.space'),
]

interface AttemptFailure {
  space: string
  reason: string
}

export class AnimeSpacePool {
  private readonly adapters: readonly SpaceAdapter[]
  private readonly prefixCache = new Map<string, string>()
  private readonly cooldown = new Map<string, number>()
  private cursor = 0
  private lastGood: string | null = null

  constructor(
    private readonly opts: {
      fetchFn: FetchLike
      /** Token gratuito do HF: aumenta a cota do ZeroGPU (Bearer). */
      token?: string
      adapters?: readonly SpaceAdapter[]
      /** Prefixo de API já conhecido por espaço (baseUrl → "/call"). */
      prefixOverrides?: Record<string, string>
      /** Tempo máximo por tentativa (fila + geração + download). */
      timeoutMs?: number
      /** Intervalo entre as leituras da fila (o SSE fecha sozinho). */
      pollMs?: number
      /** Espera entre rodadas do pool (0 nos testes). */
      retryDelayMs?: number
      /** Log de diagnóstico — o gerador mostra qual espaço entregou. */
      onLog?: (line: string) => void
    },
  ) {
    this.adapters = opts.adapters ?? DEFAULT_ANIME_SPACES
    for (const [baseUrl, prefix] of Object.entries(opts.prefixOverrides ?? {})) {
      this.prefixCache.set(baseUrl, prefix)
    }
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      ...(this.opts.token?.trim() ? { Authorization: `Bearer ${this.opts.token}` } : {}),
    }
  }

  private log(line: string): void {
    this.opts.onLog?.(line)
  }

  private eligible(mature: boolean): SpaceAdapter[] {
    const list = this.adapters.filter((a) => !mature || a.mature)
    const now = Date.now()
    const ready = list.filter((a) => (this.cooldown.get(a.id) ?? 0) <= now)
    // Se todos estão em cooldown, vale tentar de novo em vez de desistir.
    return ready.length > 0 ? ready : list
  }

  /** Detecta o prefixo de API do espaço (a versão do Gradio muda o caminho). */
  private async resolvePrefix(adapter: SpaceAdapter, body: string, signal: AbortSignal): Promise<string | null> {
    const cached = this.prefixCache.get(adapter.baseUrl)
    if (cached) return cached
    for (const prefix of ['/call', '/gradio_api/call']) {
      try {
        const res = await this.opts.fetchFn(`${adapter.baseUrl}${prefix}/${encodeURIComponent(adapter.fnName)}`, {
          method: 'POST',
          headers: this.headers(),
          body,
          signal,
        })
        if (res.status === 404 || res.status === 405) continue
        // 200/4xx de validação: a rota existe — é esta a que devemos usar.
        this.prefixCache.set(adapter.baseUrl, prefix)
        return prefix
      } catch {
        continue
      }
    }
    return null
  }

  /** Uma tentativa num espaço específico. Lança MiraiError com o motivo. */
  private async attempt(
    adapter: SpaceAdapter,
    prefix: string,
    req: AnimeImageRequest,
    signal: AbortSignal,
    timeout: number,
  ): Promise<AnimeImageResult> {
    const url = (suffix: string) => `${adapter.baseUrl}${prefix}/${encodeURIComponent(adapter.fnName)}${suffix}`
    req.onStage?.('queued')
    const queued = await this.opts.fetchFn(url(''), {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ data: adapter.buildData(req) }),
      signal,
    })
    if (!queued.ok) {
      throw new MiraiError('AI_PROVIDER_ERROR', `${adapter.id}: HTTP ${queued.status} — ${await safeText(queued)}`, {
        retryable: queued.status >= 500 || queued.status === 429,
      })
    }
    const queuedBody = JSON.parse(await queued.text()) as { event_id?: string }
    const eventId = queuedBody.event_id
    if (!eventId) throw new MiraiError('AI_PROVIDER_ERROR', `${adapter.id}: a fila não devolveu event_id.`)

    req.onStage?.('generating')
    const deadline = Date.now() + timeout
    let imagePath: string | null = null
    let effectivePrompt = req.prompt
    while (Date.now() < deadline) {
      const poll = await this.opts.fetchFn(url(`/${eventId}`), {
        method: 'GET',
        headers: this.headers(),
        signal,
      })
      const text = await poll.text()
      if (/event:\s*error/.test(text)) {
        throw new MiraiError('AI_PROVIDER_ERROR', `${adapter.id}: event error (${text.slice(0, 120)})`, {
          retryable: true,
        })
      }
      const dataMatch = /^data:\s*(.*)$/ms.exec(text)
      if (/event:\s*complete/.test(text) && dataMatch) {
        const payload = JSON.parse(dataMatch[1] ?? '[]') as unknown[]
        imagePath = findImagePath(payload)
        const metadata = payload[1] as { prompt?: string } | undefined
        if (metadata?.prompt) effectivePrompt = metadata.prompt
        break
      }
      await sleep(this.opts.pollMs ?? 4_000)
    }
    if (!imagePath) {
      throw new MiraiError('AI_PROVIDER_ERROR', `${adapter.id}: a imagem não terminou no tempo.`, { retryable: true })
    }

    req.onStage?.('downloading')
    // A URL que o espaço devolve tem o host errado (".hf.spa") — o caminho
    // é montado aqui a partir do `path`, nunca confiado cegamente.
    const imageUrl = `${adapter.baseUrl}/file=${imagePath}`
    const file = await this.opts.fetchFn(imageUrl, { method: 'GET', headers: this.headers(), signal })
    if (!file.ok) throw new MiraiError('AI_PROVIDER_ERROR', `${adapter.id}: download HTTP ${file.status}.`)
    if (!file.arrayBuffer) throw new MiraiError('AI_PROVIDER_ERROR', 'O transporte não devolveu o corpo binário.')
    const bytes = Buffer.from(await file.arrayBuffer())
    if (bytes.length < 1000) {
      throw new MiraiError('AI_PROVIDER_ERROR', `${adapter.id}: o arquivo veio vazio.`, { retryable: true })
    }
    // Um espaço "bem-sucedido" devolveu a página HTML do Gradio no lugar do
    // PNG (medido). Sem esta checagem o HTML virava "quadro do anime".
    if (!isImageBytes(bytes)) {
      throw new MiraiError(
        'AI_PROVIDER_ERROR',
        `${adapter.id}: o download não é uma imagem (veio ${bytes.subarray(0, 12).toString('latin1')}).`,
        { retryable: true },
      )
    }
    return { bytes, seed: req.seed ?? 0, url: imageUrl, effectivePrompt }
  }

  /**
   * Gera a imagem tentando os espaços em rodízio. Só desiste depois de
   * esgotar as tentativas — e então devolve a lista de motivos, porque um
   * erro "sem detalhe" é o que deixava o diagnóstico impossível.
   */
  async generate(req: AnimeImageRequest): Promise<AnimeImageResult> {
    const failures: AttemptFailure[] = []
    const rounds = 2
    for (let round = 0; round < rounds; round++) {
      const eligible = this.eligible(Boolean(req.mature))
      if (eligible.length === 0) {
        throw new MiraiError(
          'POLICY_VIOLATION',
          'Nenhum espaço do pool permite conteúdo adulto — a cena +18 não pode ser gerada sem um espaço NSFW.',
        )
      }
      // O espaço que entregou por último vem primeiro (cota viva), e os
      // demais entram em rodízio a partir do cursor.
      const ordered = [...eligible].sort((a, b) => {
        if (a.id === this.lastGood) return -1
        if (b.id === this.lastGood) return 1
        return eligible.indexOf(a) - eligible.indexOf(b)
      })
      for (const adapter of ordered) {
        const signal = req.signal ?? AbortSignal.timeout(this.opts.timeoutMs ?? 300_000)
        const body = JSON.stringify({ data: adapter.buildData(req) })
        const prefix = await this.resolvePrefix(adapter, body, signal)
        if (!prefix) {
          failures.push({ space: adapter.id, reason: 'nenhuma rota de API respondeu' })
          continue
        }
        try {
          const result = await this.attempt(adapter, prefix, req, signal, this.opts.timeoutMs ?? 300_000)
          this.lastGood = adapter.id
          this.cooldown.delete(adapter.id)
          this.cursor = (this.cursor + 1) % Math.max(1, this.adapters.length)
          this.log(`${adapter.id}: imagem ok (${result.bytes.length} bytes)`)
          return result
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err)
          failures.push({ space: adapter.id, reason })
          this.log(`${adapter.id}: ${reason.slice(0, 160)}`)
          // Um espaço que recusa a geração (cota) fica em espera: insistir
          // nele a cada imagem só gasta a janela dos outros.
          this.cooldown.set(adapter.id, Date.now() + 90_000)
        }
      }
      if (round < rounds - 1) await sleep(this.opts.retryDelayMs ?? 15_000)
    }
    throw new MiraiError(
      'AI_OFFLINE',
      `Nenhum espaço de anime entregou a imagem. Tentativas: ${failures
        .map((f) => `${f.space} (${f.reason.slice(0, 90)})`)
        .join('; ')}`,
      { retryable: true },
    )
  }
}

/**
 * Compatibilidade: o provider de UM espaço continua existindo para quem
 * quiser fixar um modelo (e para os testes do dialeto).
 */
export class HuggingFaceSpaceProvider {
  readonly id = 'huggingface-space'

  constructor(
    private readonly opts: {
      baseUrl?: string
      fnName?: string
      apiPrefix?: string
      token?: string
      fetchFn: FetchLike
      timeoutMs?: number
      pollMs?: number
      retryDelayMs?: number
    },
  ) {}

  /** O array `data` na ordem EXATA que o espaço espera (medida no /config). */
  buildPayload(options: AnimeImageOptions): unknown[] {
    return animagineRunAdapter('single', this.opts.baseUrl ?? ANIMAGINE_SPACE.baseUrl).buildData(options)
  }

  async generate(options: AnimeImageOptions): Promise<AnimeImageResult> {
    const adapter: SpaceAdapter = {
      ...animagineRunAdapter('single', this.opts.baseUrl ?? ANIMAGINE_SPACE.baseUrl),
      fnName: this.opts.fnName ?? ANIMAGINE_SPACE.fnName,
    }
    // O prefixo explícito vale para o espaço fixo (o /gradio_api/call dá 404).
    const pool = new AnimeSpacePool({
      fetchFn: this.opts.fetchFn,
      token: this.opts.token,
      timeoutMs: this.opts.timeoutMs,
      adapters: [adapter],
      prefixOverrides: this.opts.apiPrefix ? { [adapter.baseUrl]: this.opts.apiPrefix } : undefined,
      pollMs: this.opts.pollMs,
      retryDelayMs: this.opts.retryDelayMs,
    })
    return pool.generate(options)
  }
}

/** Assinatura de arquivo de imagem: PNG, JPEG, WebP ou GIF. */
export function isImageBytes(bytes: Buffer): boolean {
  if (bytes.length < 12) return false
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8
  const webp = bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP'
  const gif = bytes.subarray(0, 3).toString('latin1') === 'GIF'
  return png || jpeg || webp || gif
}

async function safeText(res: FetchResponse): Promise<string> {
  try {
    return (await res.text()).slice(0, 200)
  } catch {
    return ''
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
