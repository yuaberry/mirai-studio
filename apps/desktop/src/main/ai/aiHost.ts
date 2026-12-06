/**
 * AiHost — orchestrates the AI Core in the main process (Phase 2):
 * status, model discovery, streaming chats with abort + cost tracking.
 *
 * Security/consent: only the explicitly requested AiContextScope is read
 * from the project and sent to the provider (spec §15). Errors surface as
 * typed 'ai:error' events with useful messages, never as generic failures.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  MiraiError,
  toErrorPayload,
  ScreenplayAnalysis,
  DirectorNotes,
  ContinuityFinding,
  BibleDraftPlan,
  CharacterPlanList,
  ScenePlanList,
  ShotPlanList,
  SeasonPlanList,
  StoryNotesAnalysis,
  StoredBrief,
  type AiContextScope,
  type AutoproduceSummary,
  type ChatMessage,
  type EntityId,

  PanelLetteringDraft,
  TaglineDraft,
  SceneTranslationDraft,
} from '@mirai/shared'
import { assertExplicitCastAllowed, maturePipelineActive, VoicePolish } from '@mirai/core'
import { planEpisodeFromRuntime } from '@mirai/shared'
import { ANIME_STUDIOS, inspirationDirections, animeBaseDirection, studioById } from '@mirai/shared'
import type { DossierAiSections, DossierData } from '@mirai/core'
import {
  ModelRegistry,
  OpenRouterProvider,
  OpenAIImagesProvider,
  OpenAIVideoProvider,
  PollinationsImagesProvider,
  PollinationsVideoProvider,
  GoogleTranslateTtsProvider,
  parseGoogleVoice,
  LocalImageProvider,
  parseLocalBaseUrl,
  ANIME_NEGATIVE_PROMPT,
  type LocalPreflight,
  buildSystemPrompt,
  buildImagePrompt,
  draftScreenplayInstruction,
  draftPanelLetteringInstruction,
  draftTaglinesInstruction,
  translateSceneInstruction,
  OpenAITtsProvider,
  estimateCostUsd,
  type ContextCharacter,
  type ContextScene,
} from '@mirai/ai'

/**
 * The Edge voice for a UI locale — a sensible DISTINCT voice per language so
 * the studio speaks the language the user reads. The full catalog (300+
 * voices) is offered in Settings; this is the no-configuration default.
 */
function defaultEdgeVoice(locale: string | undefined): string {
  switch ((locale ?? 'pt-BR').split('-')[0]) {
    case 'pt':
      return 'pt-BR-AntonioNeural'
    case 'en':
      return 'en-US-EmmaMultilingualNeural'
    case 'ja':
      return 'ja-JP-NanamiNeural'
    case 'es':
      return 'es-ES-ElviraNeural'
    case 'fr':
      return 'fr-FR-DeniseNeural'
    case 'de':
      return 'de-DE-KatjaNeural'
    default:
      return 'pt-BR-AntonioNeural'
  }
}

import {
  // type ConsistencyLock,
} from '@mirai/shared'
import type { CredentialStore, LoggerService, ProjectService, SettingsService } from '@mirai/core'
import type { MainEmitter } from '../bootstrap'

const CHUNK_FLUSH_MS = 40

/**
 * Backoff between retries of a transient provider failure (429 / 5xx).
 *
 * Measured against the free developer endpoints (NVIDIA NIM): a heavy
 * generation (~1.5k output tokens, ~45s) empties the token bucket and the
 * next call is refused with 429 for ~10s. The first wait is therefore long
 * enough to actually clear the limit.
 */
const PROVIDER_RETRY_DELAYS_MS = [10_000, 30_000, 60_000] as const

/** Ceiling for the automatic token budget growth (structured calls). */
const MAX_STRUCTURED_TOKEN_FLOOR = 32_768

/** Minimum timeout of a structured generation (script, cast, storyboard). */
const STRUCTURED_CALL_TIMEOUT_MS = 300_000

interface ChatProviderConfig {
  id: 'openrouter' | 'nvidia'
  apiKey: string
  baseUrl: string
  model: string
}

/** Clean one dialogue segment for speech (names/quotes/parentheticals out). */
function cleanForSpeech(text: string): string {
  return text
    .replace(/^[A-Z][A-Z -]*$/gm, '')
    .replace(/[\u201c\u201d"]/g, '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

interface SpeakerSegment {
  key: string
  character?: { name: string; ttsVoice?: string }
  text: string
}

/**
 * Parse a screenplay-style dialogue into speaker segments:
 *   AYAKA
 *   "Você viu?"
 *   RIN
 *   "Também." — or "AYAKA: line" inline style. Unlabeled prose becomes
 * the NARRATOR segment (default voice).
 */
function parseSpeakerSegments(text: string, cast: Array<{ name: string; ttsVoice?: string }>): SpeakerSegment[] {
  const lines = text.split('\n')
  const segments: SpeakerSegment[] = []
  let current: SpeakerSegment | null = null
  for (const raw of lines) {
    const line = raw.trim()
    if (line.length === 0) continue
    // speaker line: ALL CAPS alone, or "NAME:" prefix
    const inline = /^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]{0,40}):\s*(.+)$/.exec(line)
    const caps = /^[A-Z][A-Z\s-]{1,40}$/.test(line)
    let speakerName: string | null = null
    let rest = line
    if (inline) {
      speakerName = inline[1]!
      rest = inline[2]!
    } else if (caps) {
      speakerName = line
      rest = ''
    }
    if (speakerName) {
      const character = matchCast(speakerName, cast)
      if (character || rest.length > 0) {
        current = { key: character ? character.name.toLowerCase() : `narrator:${speakerName.toLowerCase()}`, character: character ?? undefined, text: rest }
        segments.push(current)
      }
      continue
    }
    if (!current) {
      current = { key: 'narrator', text: line }
      segments.push(current)
    } else {
      current.text += ` ${line}`
    }
  }
  return segments
}

/** Match a speaker label to a cast member: exact, or any word-token
 * overlap ("AYAKA" → "Qual Ayaka"); null when nobody matches. */
function matchCast(speaker: string, cast: Array<{ name: string; ttsVoice?: string }>): { name: string; ttsVoice?: string } | null {
  const target = speaker.toLowerCase().trim()
  const exact = cast.find((c) => c.name.toLowerCase() === target)
  if (exact) return exact
  const words = target.split(/[\s-]+/).filter((w) => w.length >= 3)
  for (const word of words) {
    const hit = cast.find((c) => c.name.toLowerCase().split(/[\s-]+/).includes(word))
    if (hit) return hit
  }
  return null
}

export class AiHost {
  /**
   * Preflight for the LOCAL backend: can this machine actually do the job?
   *
   * Exposed so the Settings UI can show the truth BEFORE the user clicks
   * "generate" — an unusable GPU is diagnosed now, not after an hour of a
   * frozen laptop.
   */
  async preflightLocal(capability: 'image' | 'video'): Promise<LocalPreflight> {
    const settings = this.deps.settings.get()
    const localUrl =
      capability === 'video'
        ? settings.ai.video.local?.baseUrl?.trim()
        : settings.ai.image.local?.baseUrl?.trim()
    if (!localUrl) {
      return {
        ok: false,
        capability,
        vramTotalBytes: null,
        vramFreeBytes: null,
        requiredBytes:
          capability === 'video' ? 12 * 1024 ** 3 : 6 * 1024 ** 3,
        gpuName: null,
        reachable: false,
        reason: 'No local generator address configured — set it in Settings → Providers.',
      }
    }
    const { baseUrl, flavor } = parseLocalBaseUrl(localUrl)
    // The opt-in must reach the preflight too, or a Colab/ZeroGPU address would
    // be refused BEFORE the user ever gets the VRAM answer they need.
    const allowRemote =
      capability === 'video'
        ? this.deps.settings.get().ai.video.local?.allowRemote === true
        : this.deps.settings.get().ai.image.local?.allowRemote === true
    const provider = new LocalImageProvider({
      baseUrl,
      flavor,
      fetchFn: globalFetch(),
      timeoutMs: 600_000,
      allowRemote,
    })
    return provider.preflight(capability)
  }
  private readonly registry: ModelRegistry
  private readonly active = new Map<string, AbortController>()

  constructor(
    private readonly deps: {
      credentials: CredentialStore
      settings: SettingsService
      projects: ProjectService
      logger: LoggerService
      emitter: MainEmitter
      /** v0.21: real usage persistence (cost dashboard). Optional so
       * tests/smoke can construct without it. */
      aiUsage?: { record(e: import('@mirai/core').AiUsageEntry): void }
    },
  ) {
    this.registry = new ModelRegistry({
      clock: { now: () => Date.now() },
      ttlMs: 10 * 60 * 1000,
      // OpenRouter's catalog endpoint is public — discovery works pre-key.
      provider: () => new OpenRouterProvider({ apiKey: '', fetchFn: globalFetch() }),
    })
  }

  // -------------------------------------------------------------- providers

  /**
   * Resolves the ACTIVE chat provider (user choice in Settings):
   * OpenRouter or NVIDIA NIM (GLM) — both OpenAI-compatible chat endpoints.
   * Throws CREDENTIALS_UNAVAILABLE with the exact next step when not set up.
   */
  resolveChatProvider(): ChatProviderConfig {
    const settings = this.deps.settings.get()
    const credKey = settings.ai.chatProvider
    const apiKey = this.deps.credentials.get(credKey)
    if (!apiKey) {
      throw new MiraiError(
        'CREDENTIALS_UNAVAILABLE',
        credKey === 'nvidia'
          ? 'No NVIDIA key configured — add it in Settings → Providers.'
          : 'No OpenRouter key configured — add it in Settings → Providers.',
      )
    }
    if (credKey === 'nvidia') {
      const model = settings.ai.nvidia.model || 'z-ai/glm-5.3-flash'
      return { id: 'nvidia', apiKey, baseUrl: settings.ai.nvidia.baseUrl, model }
    }
    const model = settings.ai.defaultModel
    if (!model) {
      throw new MiraiError(
        'VALIDATION_ERROR',
        'No model selected — pick a default model in Settings → Providers.',
      )
    }
    return { id: 'openrouter', apiKey, baseUrl: 'https://openrouter.ai/api/v1', model }
  }

  /**
   * The chat provider bound to the ACTIVE vendor.
   *
   * `include_usage` is an OpenRouter extension: other OpenAI-compatible
   * endpoints (NVIDIA NIM, self-hosted servers) reject unknown fields with
   * HTTP 400 "Unsupported parameter(s): include_usage" — so it is sent to
   * OpenRouter only.
   */
  private chatProvider(
    providerConfig: ChatProviderConfig,
    timeoutMs?: number,
  ): OpenRouterProvider {
    const settings = this.deps.settings.get()
    return new OpenRouterProvider({
      apiKey: providerConfig.apiKey,
      baseUrl: providerConfig.baseUrl,
      fetchFn: globalFetch(),
      appName: 'Mirai Studio',
      appUrl: 'https://mirai-studio.app',
      timeoutMs: timeoutMs ?? settings.ai.requestTimeoutMs,
      includeUsage: providerConfig.id === 'openrouter',
    })
  }

  /**
   * Image provider — protocol aware.
   *
   * `openai`      → POST {baseUrl}/images/generations (needs a key).
   * `pollinations`→ GET {baseUrl}/prompt/{prompt} (the classic endpoint works
   *                 with NO key at all — that is the free tier).
   *
   * Returns null when the provider is not configured yet.
   */
  resolveImageProvider(): {
    protocol: 'openai' | 'pollinations' | 'local'
    apiKey: string | null
    baseUrl: string
    model: string
    size: string
    noWatermark: boolean
  } | null {
    const settings = this.deps.settings.get()
    const image = settings.ai.image
    const protocol = image.protocol ?? 'openai'
    const size = image.size || '1344x768'
    const noWatermark = image.noWatermark ?? true

    // LOCAL: the user's own GPU. No key, no cloud, no vendor logo — and the
    // only free route to a real anime model.
    if (protocol === 'local') {
      const localBase = image.local?.baseUrl?.trim()
      if (!localBase) return null
      return { protocol: 'local', apiKey: null, baseUrl: localBase, model: image.model ?? 'local', size, noWatermark }
    }

    const baseUrl = image.baseUrl
    const model = image.model
    if (!baseUrl || !model) return null
    if (protocol === 'pollinations') {
      // The classic image endpoint is keyless — a key is optional here.
      return { protocol, apiKey: this.deps.credentials.get('image'), baseUrl, model, size, noWatermark }
    }
    const apiKey = this.deps.credentials.get('image')
    if (!apiKey) return null
    return { protocol, apiKey, baseUrl, model, size, noWatermark }
  }

  // ------------------------------------------------------------------- status

  status(): {
    configured: boolean
    secure: boolean
    defaultModel: string | null
    provider: 'openrouter' | 'nvidia'
    imageConfigured: boolean
  } {
    const settings = this.deps.settings.get()
    const credKey = settings.ai.chatProvider
    const status = this.deps.credentials.status().find((c) => c.key === credKey)
    return {
      configured: status?.configured ?? false,
      secure: status?.secure ?? false,
      defaultModel:
        credKey === 'nvidia'
          ? settings.ai.nvidia.model
          : (settings.ai.defaultModel ?? null),
      provider: credKey,
      imageConfigured: this.resolveImageProvider() !== null,
    }
  }

  /**
   * Video provider — protocol aware.
   *
   * `openai`      → POST {baseUrl}/videos/generations + job polling.
   * `pollinations`→ GET {baseUrl}/video/{prompt} (Wan 2.2, Seedance, Veo…).
   *
   * The key requirement differs per protocol; the provider itself reports a
   * precise error when the vendor asks for credentials.
   */
  resolveVideoProvider(): {
    protocol: 'openai' | 'pollinations' | 'local'
    apiKey: string | null
    baseUrl: string
    model: string
    size: string
    fps: number
    quality: 'standard' | 'hd' | 'ultra'
    useReferenceFrame: boolean
    noWatermark: boolean
  } | null {
    const settings = this.deps.settings.get()
    const video = settings.ai.video
    const protocol = video.protocol ?? 'openai'

    // LOCAL: ComfyUI on the user's own GPU. No key, no invoice — the only
    // free 2D-anime video path.
    if (protocol === 'local') {
      const localBase = video.local?.baseUrl?.trim()
      if (!localBase) return null
      return {
        protocol: 'local',
        apiKey: null,
        baseUrl: localBase,
        model: 'local-comfyui',
        size: video.size || '1920x1080',
        fps: video.fps ?? 24,
        quality: video.quality ?? 'hd',
        useReferenceFrame: video.useReferenceFrame ?? true,
        noWatermark: video.noWatermark ?? true,
      }
    }

    if (!video?.baseUrl || !video.model) return null
    const apiKey = this.deps.credentials.get('videogen')
    if (protocol === 'openai' && !apiKey) return null
    return {
      protocol,
      apiKey,
      baseUrl: video.baseUrl,
      model: video.model,
      size: video.size || '1920x1080',
      fps: video.fps ?? 24,
      quality: video.quality ?? 'hd',
      useReferenceFrame: video.useReferenceFrame ?? true,
      noWatermark: video.noWatermark ?? true,
    }
  }

  /**
   * Generates a REAL video for a shot via the configured video provider,
   * with the same studio-consistency prompt discipline as image generation
   * (Style Bible + camera metadata + scene/cast baked in) plus motion
   * direction. The bytes are stored in the project and attached to the shot.
   */
  async generateVideo(
    shotId: string,
    extraPrompt: string | undefined,
    seconds: number,
    signal: AbortSignal,
    progress: (pct: number) => void,
  ): Promise<{ assetId: string; prompt: string }> {
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')
    const videoProvider = this.resolveVideoProvider()
    if (!videoProvider) {
      throw new MiraiError(
        'CREDENTIALS_UNAVAILABLE',
        'No video provider configured — set baseUrl, model and key in Settings → Providers.',
      )
    }
    const shot = ctx.storyboard.getShotById(shotId)
    const scene = ctx.creative.getSceneById(shot.sceneId)
    const sceneCharacters = ctx.creative
      .listCharacters()
      .filter((c) => scene.characterIds.includes(c.id))
    const characters: ContextCharacter[] = sceneCharacters.map((c) => ({
      name: c.name,
      role: c.role,
      personality: c.personality,
      goals: c.goals,
      fears: c.fears,
    }))
    if (this.matureActive(ctx)) {
      assertExplicitCastAllowed(
        ctx.creative.listCharacters().filter((c) => scene.characterIds.includes(c.id)),
      )
    }
    // IMAGE-TO-VIDEO: the shot's storyboard keyframe becomes the reference —
    // the provider animates YOUR art (character design + composition stay
    // consistent from board to clip). Falls back to text-only when absent.
    let imageB64: string | undefined
    let imageMimeType: string | undefined
    if (videoProvider.useReferenceFrame && shot.frameAssetId) {
      try {
        const framePath = ctx.storyboard.assetAbsolutePath(shot.frameAssetId)
        const frameBytes = await import('node:fs').then((fs) => fs.readFileSync(framePath))
        imageB64 = frameBytes.toString('base64')
        imageMimeType = framePath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'
      } catch (err) {
        this.deps.logger.warn('AI', `Reference frame unavailable: ${(err as Error).message}`)
      }
    }

    // Build the Visual Consistency Lock for video generation too.
    // Build the Visual Consistency Lock for video generation too.
    // Build the Visual Consistency Lock for video generation too.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const consistencyLock: any = ctx.visualConsistency
      ? ctx.visualConsistency.buildLock(
          ctx.summary.id,
          ctx.storyboard.getStyleBible(),
          sceneCharacters,
          ctx.moodboard?.palette?.() ?? [],
        )
      : null

    const prompt = [
      buildImagePrompt({
        styleBible: ctx.storyboard.getStyleBible(),
        scene: {
          title: scene.title,
          timeOfDay: scene.timeOfDay,
          synopsis: scene.synopsis,
          locationName: ctx.creative.locationName(scene.locationId),
          castNames: characters.map((c) => c.name),
        },
        shot: {
          title: shot.title,
          shotType: shot.shotType,
          lens: shot.lens,
          cameraMovement: shot.cameraMovement,
          durationSeconds: shot.durationSeconds,
          notes: shot.notes,
        },
        characters,
        extraPrompt,
        mature: this.matureActive(ctx),
        consistencyLock,
        imageB64,
        inspirationDirections: inspirationDirections(ctx.manifest.config.inspirationRefs ?? []),
        baseDirection: animeBaseDirection(ctx.manifest.config.animeBase) ?? undefined,
        // O ESTÚDIO/ANIME de referência do catálogo: a referência mais forte
        // que o autor pode dar, e ela tem de mudar o quadro (não ficar só no
        // manifesto — foi exatamente a lacuna que existia antes).
        referenceStudio: ctx.manifest.config.referenceStudioId
          ? studioById(ANIME_STUDIOS, ctx.manifest.config.referenceStudioId)?.name
          : undefined,
        referenceAnime: ctx.manifest.config.referenceAnimeTitle ?? undefined,
        referenceAnimeYear: ctx.manifest.config.referenceAnimeYear ?? undefined,
        genres: ctx.manifest.config.genres ?? [],
      }),
      'MOTION: animate with the camera movement above, subtle natural motion, stable character design across all frames, 24fps, no text overlays, no scene cuts, no watermark, no logo.',
    ].join('\n\n')
    progress(10)
    let result: { bytes: Buffer; mimeType: string; seconds: number; referenceUsed?: boolean }
    if (videoProvider.protocol === 'local') {
      // REFUSE BEFORE THE HOUR: an unusable GPU is diagnosed now, not after
      // the user watches a frozen laptop.
      const gate = await this.preflightLocal('video')
      if (!gate.ok) throw new MiraiError('PROVIDER_UNSUITABLE', gate.reason ?? 'This machine cannot run local video generation.')
      // The user's OWN GPU via ComfyUI — the only free 2D-anime video path.
      // The workflow is the user's, so the app never guesses node layouts.
      const localVideo = this.deps.settings.get().ai.video.local
      if (!localVideo?.workflowJson || localVideo.workflowJson.trim().length === 0) {
        throw new MiraiError(
          'CREDENTIALS_UNAVAILABLE',
          'The local video backend needs a workflow — paste the ComfyUI ' +
            '"Save (API Format)" JSON into Settings → Providers → Video (local).',
        )
      }
      const { baseUrl } = parseLocalBaseUrl(videoProvider.baseUrl)
      const provider = new LocalImageProvider({
        baseUrl,
        flavor: 'comfyui',
        fetchFn: globalFetch(),
        timeoutMs: 600_000,
        allowRemote: localVideo?.allowRemote === true,
      })
      // IMAGE-TO-VIDEO: the storyboard frame is the animation reference, so it
      // must live inside ComfyUI's input dir before the workflow runs.
      let workflow = localVideo.workflowJson
      let referenceUsed = false
      if (imageB64 !== undefined) {
        const uploadedName = await provider.uploadImage(imageB64, signal)
        workflow = workflow.replaceAll('{{image}}', uploadedName)
        referenceUsed = true
      }
      const generated = await provider.runComfyWorkflow({
        workflowJson: workflow,
        prompt,
        negativePrompt: ANIME_NEGATIVE_PROMPT,
        signal,
      })
      result = { ...generated, seconds, referenceUsed }
    } else if (videoProvider.protocol === 'pollinations') {
      const provider = new PollinationsVideoProvider({
        baseUrl: videoProvider.baseUrl,
        apiKey: videoProvider.apiKey ?? undefined,
        fetchFn: globalFetch(),
        timeoutMs: 900_000,
      })
      const generated = await provider.generate({
        model: videoProvider.model,
        prompt,
        seconds,
        resolution: sizeToResolution(videoProvider.size),
        ...(imageB64 !== undefined
          ? { imageB64, imageMimeType: imageMimeType ?? 'image/jpeg', imageName: 'frame.jpg' }
          : {}),
        noWatermark: videoProvider.noWatermark,
        signal,
      })
      result = { ...generated, seconds }
    } else {
      const provider = new OpenAIVideoProvider({
        apiKey: videoProvider.apiKey!,
        baseUrl: videoProvider.baseUrl,
        fetchFn: globalFetch(),
        timeoutMs: 300_000,
      })
      result = await provider.generate({
        model: videoProvider.model,
        prompt,
        seconds,
        size: videoProvider.size,
        fps: videoProvider.fps,
        quality: videoProvider.quality,
        ...(imageB64 !== undefined ? { imageB64 } : {}),
        signal,
      })
    }
    progress(80)
    // The Pollinations video endpoint reads the start frame from a URL —
    // a local frame must be uploaded first (it needs a key). Without a
    // key the clip is text-to-video: the log must say it.
    if (videoProvider.protocol === 'pollinations' && imageB64 !== undefined && !result.referenceUsed) {
      this.deps.logger.warn(
        'AI',
        'Reference frame skipped: the Pollinations video endpoint needs the frame uploaded (a key is required) — the clip was generated from text only.',
        { shotId },
      )
    }
    const asset = ctx.storyboard.registerGeneratedVideo(shotId, result.bytes, result.mimeType)
    this.deps.logger.log('info', 'AI', 'Video generated and attached', {
      shotId,
      assetId: asset.id,
      bytes: result.bytes.length,
      referenceFrame: imageB64 !== undefined,
      referenceUsed: result.referenceUsed ?? false,
      fps: videoProvider.fps,
      quality: videoProvider.quality,
    })
    return { assetId: asset.id, prompt }
  }

  // ------------------------------------------------------------- mature mode (Pro)

  /** Mature pipeline = user-enabled mature mode AND the project rated 18+. */
  private matureActive(ctx: NonNullable<ReturnType<ProjectService['current']>>): boolean {
    const settings = this.deps.settings.get()
    return maturePipelineActive(ctx.manifest, settings.content?.matureEnabled ?? false)
  }

  // ------------------------------------------------------------- producer agent

  /**
   * THE PRODUCER AGENT — takes the user's anime idea and produces a full
   * episode: bible → characters → scenes → screenplays → shots → (frames)
   * → timelines. Every step is a real service call; the model only PLANS,
   * the studio EXECUTES.
   */
  async autoproduce(
    options: import('@mirai/shared').AutoproduceOptions,
    progress: (pct: number) => void,
    signal: { readonly aborted: boolean },
  ): Promise<AutoproduceSummary> {
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')
    const steps: AutoproduceSummary['steps'] = []
    const push = (step: string, detail: string, ok = true) => steps.push({ step, detail, ok })
    const guard = () => {
      if (signal.aborted) throw new MiraiError('CANCELLED', 'Production cancelled.')
    }

    // The IP form's promise: the user fills `episodeLengthMinutes` and the
    // studio produces something that fills it. The scene count is DERIVED, not
    // guessed — and the plan says out loud when the target had to be capped.
    const runtimePlan =
      options.targetMinutes !== undefined ? planEpisodeFromRuntime(options.targetMinutes) : null
    const scenesCount = Math.max(2, Math.min(12, options.scenesCount ?? runtimePlan?.scenesCount ?? 4))
    const shotsPerScene = Math.max(2, Math.min(8, options.shotsPerScene ?? 4))
    options = { ...options, scenesCount, shotsPerScene }
    if (runtimePlan) {
      // Report what THIS pass will actually build, not the ideal plan: the
      // schedule is capped at 12 scenes so one planning call still fits.
      const perShot =
        runtimePlan.shotsTotal > 0 ? runtimePlan.estimatedSeconds / runtimePlan.shotsTotal : 8
      const builtSeconds = scenesCount * shotsPerScene * perShot
      const builtMinutes = Math.floor(builtSeconds / 60)
      const clips = Math.ceil(builtSeconds / 15)
      push(
        'Episode plan',
        `${options.targetMinutes} min requested → ${scenesCount} scenes · ${scenesCount * shotsPerScene} shots ` +
          `· ~${builtMinutes}m of screen time · ${clips} video clips to animate` +
          (runtimePlan.clamped
            ? ` · CAPPED at ${scenesCount} scenes/pass — ${runtimePlan.clampReason}`
            : ''),
      )
    }

    const mature = this.matureActive(ctx)
    const matureLine = mature
      ? ' This production is rated 18+ and may include mature themes — all characters are adults, write them accordingly (state adult ages).'
      : ''
    const instruction = `PRODUCER BRIEF: ${options.idea}\n\nProject: "${ctx.summary.name}" (${ctx.summary.description ?? 'no description'}).${matureLine}`

    // ---- 1. bible draft (only when empty — never overwrite the author) ------
    let bibleDrafted = false
    const bible = ctx.creative.getBible()
    if (!bible.premise || bible.premise.trim().length === 0) {
      guard()
      const plan = await this.chatJson(
        `You are the story editor of an anime studio. From the brief below, draft the Story Bible.\n\n${instruction}\n\nReturn JSON: { premise: string (2-4 sentences), themes: string[] (3-6), tone: string, message: string (what the audience takes away), genreNotes: string }.`,
        BibleDraftPlan,
        0.7,
      )
      ctx.creative.updateBible({
        ...bible,
        premise: plan.premise,
        themes: plan.themes.join(', '),
        tone: plan.tone,
        message: plan.message,
        genreNotes: plan.genreNotes,
      })
      bibleDrafted = true
      push('Story Bible', 'Premise, themes, tone and message drafted.')
    } else {
      push('Story Bible', "Already written — kept the author's version.")
    }
    progress(5)

    // ---- 2. characters -----------------------------------------------------
    guard()
    const characterPlans = await this.chatJson(
      `You are the character designer of an anime studio. From the brief below, design the main cast (${options.scenesCount > 4 ? '3-4' : '2-3'} characters).\n\n${instruction}\n\nReturn JSON: { characters: [{ name, role (one of PROTAGONIST/DEUTERAGONIST/SUPPORTING/ANTAGONIST/CAMEO/OTHER), age (stated explicitly — e.g. "21"; ${mature ? 'ALL characters must be clearly adults (18+)' : 'age-appropriate to the story'}), appearance (visual, concrete — hair, eyes, build, signature outfit), personality, goals, voice (how they speak) }] }.`,
      CharacterPlanList,
      0.7,
      6_144,
    )
    const existingNames = new Set(ctx.creative.listCharacters().map((c) => c.name.toLowerCase()))
    const createdCharacters: Array<{ id: string; name: string }> = []
    for (const plan of characterPlans) {
      if (existingNames.has(plan.name.toLowerCase())) continue
      const created = ctx.creative.createCharacter(plan)
      createdCharacters.push({ id: created.id, name: created.name })
    }
    push('Characters', `${createdCharacters.length} designed (${createdCharacters.map((c) => c.name).join(', ') || 'existing cast kept'}).`)
    progress(15)

    // ---- 3. episode + scene plan -------------------------------------------
    guard()
    const scenePlans = await this.chatJson(
      `You are the series director planning episode structure. From the brief below, plan the FIRST episode as ${options.scenesCount} scenes with a clear dramatic arc (setup → development → turn → climax landing).\n\n${instruction}\n\nReturn JSON: { scenes: [{ title, synopsis (2-4 sentences), timeOfDay (one of DAY/NIGHT/DAWN/DUSK/UNSPECIFIED), locationName, castNames (from the cast list above; max 4 per scene) }] }.`,
      ScenePlanList,
      0.6,
    )
    // Episode number: next free slot unless provided.
    const episodes = ctx.creative.listEpisodes()
    const season = episodes.length > 0 ? episodes[0]!.season : 1
    const number =
      options.episodeNumber ??
      (episodes.length > 0 ? Math.max(...episodes.map((e) => e.number)) + 1 : 1)
    const episode = ctx.creative.createEpisode({
      season,
      number,
      title: `${options.idea.split(/[.,;\n]/)[0]!.trim().slice(0, 60) || 'Episode'} — Part 1`,
      synopsis: `Autoproduced from the idea: ${options.idea.slice(0, 500)}`,
    })
    // Locations (unique by name).
    const locationIds = new Map<string, string>()
    const castByName = new Map(ctx.creative.listCharacters().map((c) => [c.name, c.id] as const))
    let scenesCreated = 0
    for (const plan of scenePlans) {
      let locationId: string | undefined
      if (plan.locationName && !locationIds.has(plan.locationName)) {
        const created = ctx.creative.createLocation({
          name: plan.locationName,
          description: `Setting for "${plan.title}" — ${plan.synopsis.slice(0, 200)}`,
        })
        locationIds.set(plan.locationName, created.id)
        locationId = created.id
      } else if (plan.locationName) {
        locationId = locationIds.get(plan.locationName)!
      }
      ctx.creative.createScene(episode.id, {
        title: plan.title,
        synopsis: plan.synopsis,
        timeOfDay: plan.timeOfDay,
        locationId,
        characterIds: plan.castNames.map((n) => castByName.get(n)).filter((id): id is string => id !== undefined),
      })
      scenesCreated++
    }
    push('Episode structure', `Episode S${season}E${number} with ${scenesCreated} scenes planned.`)
    progress(25)

    // ---- 4. screenplays ------------------------------------------------------
    guard()
    const scenes = ctx.creative.listScenes(episode.id)
    let screenplaysDrafted = 0
    for (const scene of scenes) {
      guard()
      try {
        const draft = await this.draftScreenplay(scene.id)
        ctx.creative.updateScene(scene.id, {
          title: scene.title,
          timeOfDay: scene.timeOfDay,
          characterIds: scene.characterIds,
          locationId: scene.locationId ?? undefined,
          synopsis: scene.synopsis ?? undefined,
          screenplay: draft.draft,
        })
        screenplaysDrafted++
      } catch (err) {
        push('Screenplay', `Scene "${scene.title}" draft failed: ${(err as Error).message}`, false)
      }
    }
    push('Screenplays', `${screenplaysDrafted}/${scenes.length} scenes written by the Scene Writer.`)
    progress(50)

    // ---- 5. storyboard shots --------------------------------------------------
    guard()
    let shotsCreated = 0
    for (const scene of scenes) {
      guard()
      const shotPlans = await this.chatJson(
        `You are the storyboard artist. Break the scene below into ${options.shotsPerScene} shots with a clear visual rhythm.\n\nSCENE: ${scene.title}\nSYNOPSIS: ${scene.synopsis ?? ''}\nSCREENPLAY:\n${(scene.screenplay ?? '').slice(0, 2_000)}\nCAST: ${scene.characterIds.length > 0 ? ctx.creative.listCharacters().filter((c) => scene.characterIds.includes(c.id)).map((c) => c.name).join(', ') : 'the protagonist'}\n\nReturn JSON: { shots: [{ title, shotType (one of EXTREME_CLOSE_UP/CLOSE_UP/MEDIUM/WIDE/EXTREME_WIDE/OVER_THE_SHOULDER/POV/TWO_SHOT/AERIAL/MACRO), lens (one of 14mm/24mm/35mm/50mm/85mm/135mm), cameraMovement (one of STATIC/PAN_LEFT/PAN_RIGHT/TILT_UP/TILT_DOWN/DOLLY_IN/DOLLY_OUT/TRACKING_LEFT/TRACKING_RIGHT/CRANE_UP/CRANE_DOWN/ZOOM_IN/ZOOM_OUT), durationSeconds (0.5-30), dialogue (optional, in "NAME\nline" screenplay format) }] }.`,
        ShotPlanList,
        0.6,
      )
      for (const plan of shotPlans) {
        ctx.storyboard.createShot(scene.id, plan)
        shotsCreated++
      }
    }
    push('Storyboard', `${shotsCreated} shots boarded across ${scenes.length} scenes.`)
    progress(65)

    // ---- 6. frames (optional — only when the user opted in) -------------------
    let framesGenerated = 0
    if (options.generateFrames) {
      if (this.resolveImageProvider() === null) {
        push('Keyframes', 'Skipped — no image provider configured (Settings → Providers).', false)
      } else {
        for (const scene of scenes) {
          for (const shot of ctx.storyboard.listShots(scene.id)) {
            guard()
            try {
              const frameSignal = new AbortController().signal
              await this.generateFrame(shot.id, undefined, frameSignal, () => undefined)
              framesGenerated++
            } catch (err) {
              // The provider's own diagnostics (status, vendor code, body)
              // must reach the log — a bare message hides the cause.
              this.deps.logger.warn('AI', `Frame generation failed: ${(err as Error).message}`, {
                shotId: shot.id,
                details: err instanceof MiraiError ? err.details : null,
              })
              push('Keyframes', `Shot "${shot.title}" frame failed: ${(err as Error).message}`, false)
              break // provider issue — stop hammering, the story is still complete
            }
          }
        }
        push('Keyframes', `${framesGenerated} frames generated with studio-consistency prompts.`)
      }
    } else {
      push('Keyframes', 'Skipped (disabled — generate per shot or via Batch later).')
    }
    progress(85)

    // ---- 7. timelines ----------------------------------------------------------
    guard()
    let timelinesBuilt = 0
    for (const scene of scenes) {
      try {
        ctx.timeline.buildFromScene(scene.id, true)
        timelinesBuilt++
      } catch {
        // scenes with zero shots build empty timelines — skip quietly
      }
    }
    push('Timelines', `${timelinesBuilt} scene timelines assembled (ready to edit & render).`)
    progress(95)

    ctx.storyboard.addDecision({
      kind: 'other',
      summary: `Producer Agent: autoproduced Episode S${season}E${number} from the idea "${options.idea.slice(0, 300)}" — ${createdCharacters.length}, ${scenesCreated} scenes, ${shotsCreated} shots.`,
      sceneId: scenes[0]?.id,
    })
    progress(100)

    return {
      bibleDrafted,
      charactersCreated: createdCharacters.length,
      scenesCreated,
      screenplaysDrafted,
      shotsCreated,
      framesGenerated,
      timelinesBuilt,
      episodeTitle: episode.title,
      steps,
    }
  }

  // ------------------------------------------------------------------- phase 8 analysis

  /** Shared JSON-mode chat call with zod validation of the provider output. */
  /** One structured call: transport + JSON extraction + schema validation. */
  private async chatJsonAttempt<T>(
    instruction: string,
    schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ message: string; path: (string | number)[] }> } } },
    temperature: number,
    maxTokensFloor: number,
    modelOverride?: string,
  ): Promise<T> {
    const providerConfig = this.resolveChatProvider()
    const settings = this.deps.settings.get()
    const model = modelOverride ?? providerConfig.model
    // A structured generation (bible, cast, scenes, shots) makes a reasoning
    // model think for minutes — it must not be cut by the chat timeout.
    const provider = this.chatProvider(
      providerConfig,
      Math.max(settings.ai.requestTimeoutMs, STRUCTURED_CALL_TIMEOUT_MS),
    )
    const startedAt = Date.now()
    const kind = 'chat'
    const usageDeps = this.deps.aiUsage
    let result: Awaited<ReturnType<typeof provider.chat>>
    try {
      result = await provider.chat({
        model,
        temperature,
        maxTokens: Math.max(settings.ai.maxTokens, maxTokensFloor),
        messages: [
          {
            role: 'system',
            content:
              'You are a professional anime production analysis engine. Respond ONLY with a single valid JSON object matching the requested shape — no markdown fences, no commentary. Keep the JSON COMPLETE: never sacrifice closing brackets to finish a thought.',
          },
          { role: 'user', content: instruction },
        ],
      })
      usageDeps?.record({
        kind,
        provider: providerConfig.id,
        model,
        promptTokens: result.usage?.promptTokens ?? 0,
        completionTokens: result.usage?.completionTokens ?? 0,
        durationMs: Date.now() - startedAt,
        status: 'OK',
      })
    } catch (err) {
      usageDeps?.record({
        kind,
        provider: providerConfig.id,
        model,
        durationMs: Date.now() - startedAt,
        status: 'ERROR',
        error: (err as Error).message,
      })
      throw err
    }
    const raw = result.content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      // A cut-off response is the classic maxTokens truncation: the JSON
      // never closes. Surface the ACTIONABLE cause and stay retryable.
      const truncated = raw.length > 0 && !/[}\\]$"']\s*$/.test(raw)
      throw new MiraiError(
        'AI_PROVIDER_ERROR',
        truncated
          ? 'A resposta do modelo veio cortada (provável limite de tokens) — aumentando o orçamento de tokens e tentando de novo.'
          : 'The model returned invalid JSON — try again.',
        {
          retryable: true,
          // `truncated` tells the retry loop to ask for a BIGGER budget:
          // reasoning models spend part of max_tokens on thinking and get
          // cut before the JSON closes.
          details: { truncated, excerpt: raw.slice(0, 160) },
        },
      )
    }
    const validated = schema.safeParse(parsed)
    if (!validated.success) {
      throw new MiraiError('AI_PROVIDER_ERROR', 'The model response did not match the expected shape.', {
        retryable: true,
        details: validated.error.issues.slice(0, 5).map((i) => ({ path: i.path.join('.'), message: i.message })),
      })
    }
    return validated.data
  }

  /**
   * Structured call with an EXPONENTIAL BACKOFF for transient provider
   * errors (rate limits, overloads, truncated responses).
   *
   * One retry after 1.5s was not enough: the free developer endpoints
   * (NVIDIA NIM) answer a burst with 429 and need a few seconds to refill.
   * The user should never have to click "analyze" twice because of a 429.
   */
  private async chatJsonCore<T>(
    instruction: string,
    schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ message: string; path: (string | number)[] }> } } },
    temperature: number,
    maxTokensFloor = 2_048,
  ): Promise<T> {
    let lastError: unknown
    // The budget grows when the answer was cut off: a reasoning model may
    // spend half of max_tokens thinking and never close the JSON.
    let tokenFloor = maxTokensFloor
    for (let attempt = 0; attempt <= PROVIDER_RETRY_DELAYS_MS.length; attempt++) {
      try {
        return await this.chatJsonAttempt(instruction, schema, temperature, tokenFloor)
      } catch (err) {
        lastError = err
        const retryable = err instanceof MiraiError && err.retryable
        if (!retryable || attempt === PROVIDER_RETRY_DELAYS_MS.length) break
        const delay = PROVIDER_RETRY_DELAYS_MS[attempt]!
        if (err instanceof MiraiError && errorFlag(err, 'truncated')) {
          const grown = Math.min(tokenFloor * 2, MAX_STRUCTURED_TOKEN_FLOOR)
          if (grown !== tokenFloor) {
            tokenFloor = grown
            this.deps.logger.warn(
              'AI',
              `The model ran out of room — retrying with a ${tokenFloor}-token budget.`,
            )
          }
        }
        this.deps.logger.warn(
          'AI',
          `Provider error (retry ${attempt + 1}/${PROVIDER_RETRY_DELAYS_MS.length} in ${delay}ms): ${err.message}`,
        )
        await new Promise((r) => setTimeout(r, delay))
      }
    }
    // FALLBACK CHAIN (v0.21, Phase 2): when a fallback model is configured,
    // one last attempt rides it before giving up.
    const fallback = this.deps.settings.get().ai.fallbackModel?.trim()
    if (fallback && fallback.length > 0) {
      this.deps.logger.warn('AI', `Primary model failed — falling back to ${fallback}`)
      return this.chatJsonAttempt(instruction, schema, temperature, maxTokensFloor, fallback)
    }
    throw lastError
  }

  private async chatJson<T>(
    instruction: string,
    schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ message: string; path: (string | number)[] }> } } },
    temperature: number,
    maxTokensFloor = 2_048,
  ): Promise<T> {
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')
    return this.chatJsonCore(instruction, schema, temperature, maxTokensFloor)
  }

  /** Provider round-trip WITHOUT a project — used by notes analysis (v0.15). */
  private sceneContext(sceneId: string) {
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')
    const scene = ctx.creative.getSceneById(sceneId)
    const characters = ctx.creative.listCharacters()
    const cast = characters.filter((c) => scene.characterIds.includes(c.id))
    const shots = ctx.storyboard.listShots(sceneId)
    return {
      ctx,
      scene,
      cast,
      shots,
      describe(): string {
        const lines = [
          `SCENE: ${scene.title}`,
          `TIME OF DAY: ${scene.timeOfDay}`,
          `LOCATION: ${ctx.creative.locationName(scene.locationId) ?? 'unspecified'}`,
          `SYNOPSIS: ${scene.synopsis ?? '—'}`,
          `CAST: ${cast.map((c) => c.name).join(', ') || '—'}`,
        ]
        if (scene.screenplay) lines.push(`SCREENPLAY:\n${scene.screenplay}`)
        if (shots.length > 0) {
          lines.push(
            `SHOTS:\n${shots
              .map(
                (s, i) =>
                  `${i + 1}. "${s.title}" — ${s.shotType}, ${s.lens}, ${s.cameraMovement}, ${s.durationSeconds}s${s.dialogue ? `, dialogue: ${s.dialogue.replace(/\n/g, ' ')}` : ''}`,
              )
              .join('\n')}`,
          )
        }
        if (cast.length > 0) {
          lines.push(
            `CHARACTER SHEETS:\n${cast
              .map((c) => `- ${c.name} (${c.role}): appearance ${c.appearance ?? '—'}`)
              .join('\n')}`,
          )
        }
        return lines.join('\n\n')
      },
    }
  }

  /** Phase 8 — structured screenplay analysis (pacing, dialogue, repetition). */
  async analyzeScreenplay(sceneId: string): Promise<import('@mirai/shared').ScreenplayAnalysis> {
    const { scene, describe } = this.sceneContext(sceneId)
    if (!scene.screenplay || scene.screenplay.trim().length === 0) {
      throw new MiraiError('VALIDATION_ERROR', 'This scene has no screenplay to analyze yet.')
    }
    return this.chatJson(
      `Analyze this anime scene's screenplay like a head writer.\n\n${describe()}\n\nReturn JSON: { pacingScore: 0-10, dialogueQuality: 0-10, strengths: string[], issues: string[], suggestions: string[], repetitionFlags: string[], voiceNotes: string[] } — max 4 items per array, each item one concrete sentence.`,
      ScreenplayAnalysis,
      0.3,
    )
  }

  /** Phase 8 — AI Director notes (narrative, composition, rhythm, emotion, camera). */
  async directorNotes(sceneId: string): Promise<import('@mirai/shared').DirectorNotes> {
    const { describe } = this.sceneContext(sceneId)
    return this.chatJson(
      `You are the series director of a professional anime studio. Give production notes for this scene.\n\n${describe()}\n\nReturn JSON: { narrative: string[], composition: string[], rhythm: string[], emotion: string[], camera: string[], perShot: [{ shotTitle: string, suggestion: string }] } — narrative/composition/rhythm/emotion/camera: max 3 concrete sentences each; perShot: one suggestion per listed shot (use its exact title).`,
      DirectorNotes,
      0.5,
    )
  }

  /** Phase 8 — Continuity Engine (AI-assisted, structured findings). */
  async continuityCheck(
    sceneId: string,
    progress?: (pct: number) => void,
  ): Promise<Array<import('@mirai/shared').ContinuityFinding>> {
    const { ctx, scene, cast, describe } = this.sceneContext(sceneId)
    // Rule-based pre-pass (fast, deterministic, real):
    const findings: Array<{ severity: 'ERROR' | 'WARNING' | 'INFO'; title: string; detail: string }> = []
    if (scene.screenplay) {
      const speakers = [
        ...new Set(
          scene.screenplay
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => /^[A-Z][A-Z0-9_ -]{1,40}$/.test(l))
            .map((l) => l.toUpperCase()),
        ),
      ]
      for (const speaker of speakers) {
        const match = cast.find((c) => c.name.toUpperCase().replace(/\s+/g, ' ') === speaker)
        if (!match) {
          findings.push({
            severity: 'WARNING',
            title: `Dialogue speaker "${speaker}" is not in the scene cast`,
            detail: 'Either add the character to the scene cast or fix the speaker tag — the AI context and voice pipeline use the cast.',
          })
        }
      }
    }
    progress?.(40)
    const aiFindings = await this.chatJson(
      `You are the continuity supervisor of an anime production. Check this scene for continuity issues: costume/appearance contradictions, impossible locations, temporal inconsistencies, character behavior conflicts.\n\n${describe()}\n\nReturn JSON: { findings: [{ severity: "ERROR"|"WARNING"|"INFO", title: string, detail: string }] } — only report REAL issues, max 8; if the scene is consistent return an empty list.`,
      { safeParse: (v: unknown) => ContinuityFinding.array().max(30).safeParse(v) },
      0.2,
    )
    void ctx
    // Merge, dedupe by title.
    const byTitle = new Map<string, { severity: 'ERROR' | 'WARNING' | 'INFO'; title: string; detail: string }>()
    for (const f of [...findings, ...aiFindings]) byTitle.set(f.title, f)
    return [...byTitle.values()]
  }

  /** Phase 8 — orchestrated production review of one scene (3 steps). */
  async productionReview(
    sceneId: string,
    progress: (pct: number) => void,
    signal: { readonly aborted: boolean },
  ): Promise<import('@mirai/shared').ProductionReview> {
    const { scene } = this.sceneContext(sceneId)
    progress(5)
    const analysis = await this.analyzeScreenplay(sceneId)
    if (signal.aborted) throw new MiraiError('CANCELLED', 'Review cancelled.')
    progress(40)
    const director = await this.directorNotes(sceneId)
    if (signal.aborted) throw new MiraiError('CANCELLED', 'Review cancelled.')
    progress(75)
    const continuity = await this.continuityCheck(sceneId, (p) => progress(60 + p * 0.15))
    progress(95)
    const review = { sceneTitle: scene.title, analysis, director, continuity }
    const ctx = this.deps.projects.current()
    ctx?.storyboard.addDecision({
      kind: 'production-review',
      summary: `Production review of "${scene.title}" — pacing ${analysis.pacingScore}/10, dialogue ${analysis.dialogueQuality}/10, ${continuity.length} continuity finding(s).`,
      sceneId,
    })
    progress(100)
    return review
  }

  // ------------------------------------------------------------------- models

  async listModels(force: boolean) {
    return this.registry.list(force)
  }

  // --------------------------------------------------------------------- chat

  /**
   * Runs a streaming chat in the background. Returns immediately —
   * the renderer follows 'ai:chunk' / 'ai:done' / 'ai:error' events.
   */
  startChat(
    requestId: string,
    request: { messages: ChatMessage[]; context: AiContextScope; model?: string },
  ): void {
    void this.runChat(requestId, request).catch(() => undefined)
  }

  abort(requestId: string): boolean {
    const controller = this.active.get(requestId)
    if (!controller) return false
    controller.abort()
    return true
  }

  private async runChat(
    requestId: string,
    request: { messages: ChatMessage[]; context: AiContextScope; model?: string },
  ): Promise<void> {
    const startedAt = Date.now()
    const fail = (err: unknown) => {
      this.active.delete(requestId)
      this.deps.emitter.send('ai:error', { requestId, error: toErrorPayload(err) })
    }

    try {
      const providerConfig = this.resolveChatProvider()
      const settings = this.deps.settings.get()
      const model = request.model ?? providerConfig.model

      // ---- build consented context (spec §15/§19) --------------------------
      const systemPrompt = buildSystemPrompt(this.collectContext(request.context))

      // ---- stream ------------------------------------------------------------
      const controller = new AbortController()
      this.active.set(requestId, controller)
      const provider = this.chatProvider(providerConfig)

      let content = ''
      let usage: { promptTokens: number; completionTokens: number } | null = null
      let pending = ''
      let flushTimer: ReturnType<typeof setInterval> | null = null

      const flush = () => {
        if (pending.length === 0) return
        const delta = pending
        pending = ''
        this.deps.emitter.send('ai:chunk', { requestId, delta })
      }

      const iterator = provider.stream({
        model,
        temperature: settings.ai.temperature,
        maxTokens: settings.ai.maxTokens,
        signal: controller.signal,
        messages: [
          { role: 'system', content: systemPrompt },
          ...request.messages.filter((m) => m.role !== 'system'),
        ],
      })

      flushTimer = setInterval(flush, CHUNK_FLUSH_MS)
      try {
        for await (const chunk of iterator) {
          content += chunk.delta
          pending += chunk.delta
          if (chunk.usage) usage = chunk.usage
        }
      } finally {
        if (flushTimer) clearInterval(flushTimer)
        flush()
      }

      // ---- cost from catalog pricing (best effort) ---------------------------
      let costUsd: number | null = null
      if (usage) {
        try {
          const { models } = await this.registry.list(false)
          const catalogEntry = models.find((m) => m.id === model)
          if (catalogEntry) {
            costUsd = estimateCostUsd(usage, catalogEntry)
          }
        } catch {
          // catalog unavailable → cost simply unknown
        }
      }

      this.active.delete(requestId)
      const durationMs = Date.now() - startedAt
      this.deps.logger.log('info', 'AI', 'Chat completed', {
        requestId,
        model,
        durationMs,
        costUsd,
        chars: content.length,
      })
      this.deps.emitter.send('ai:done', {
        requestId,
        content,
        model,
        durationMs,
        costUsd,
      })
    } catch (err) {
      fail(err)
    }
  }

  // -------------------------------------------------------- Scene Writer agent

  /**
   * Drafts a screenplay for a scene (Phase 2 completion). The returned text
   * is a PROPOSAL — applying it is an explicit user action in the UI.
   */
  async draftScreenplay(sceneId: string, guidance?: string): Promise<{
    draft: string
    model: string
    durationMs: number
  }> {
    const startedAt = Date.now()
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')

    const scene = ctx.creative.getSceneById(sceneId)
    const characters = ctx.creative.listCharacters()
    const castNames = characters
      .filter((c) => scene.characterIds.includes(c.id))
      .map((c) => c.name)
    const locationName = ctx.creative.locationName(scene.locationId)

    const systemPrompt = buildSystemPrompt({
      projectName: ctx.summary.name,
      bible: ctx.creative.getBible(),
      characters: castNames.length > 0
        ? castNames.map((name): ContextCharacter => ({ name }))
        : undefined,
    })
    const instruction = draftScreenplayInstruction({
      sceneTitle: scene.title,
      castNames,
      guidance,
    })
    if (locationName) {
      // slugline hint helps the model match the scene's real setting
    }

    const providerConfig = this.resolveChatProvider()
    const settings = this.deps.settings.get()
    const provider = this.chatProvider(providerConfig)
    const result = await provider.chat({
      model: providerConfig.model,
      temperature: 0.8,
      maxTokens: Math.max(settings.ai.maxTokens, 2_048),
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: instruction },
      ],
    })
    const durationMs = Date.now() - startedAt
    this.deps.logger.log('info', 'AI', 'Screenplay draft generated', {
      sceneId,
      model: providerConfig.model,
      durationMs,
      chars: result.content.length,
    })
    return { draft: result.content.trim(), model: providerConfig.model, durationMs }
  }

  // --------------------------------------- manga panel lettering draft (v0.25 §8)

  /**
   * AI letterer: propose lettering bubbles for a panel from its linked
   * shot's screenplay. Zod-validated at the boundary; character names are
   * mapped back to ids; applying stays a human decision in the UI.
   */
  async draftPanelLettering(panelId: string): Promise<{
    bubbles: Array<{ kind: import('@mirai/shared').BubbleKind; characterId?: string; text: string; tail: import('@mirai/shared').BubbleTail }>
    model: string
    durationMs: number
  }> {
    const startedAt = Date.now()
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')

    // resolve the panel across all pages of every episode
    let page: { id: string; episodeId: string } | null = null
    let panel: import('@mirai/shared').MangaPanelRecord | null = null
    for (const ep of ctx.creative.listEpisodes()) {
      for (const p of ctx.manga.listPages(ep.id)) {
        const found = ctx.manga.listPanels(p.id).find((x) => x.id === panelId)
        if (found) {
          panel = found
          page = p
          break
        }
      }
      if (panel) break
    }
    if (!panel || !page) throw new MiraiError('NOT_FOUND', `Panel ${panelId} not found.`)
    if (!panel.shotId) {
      throw new MiraiError(
        'VALIDATION_ERROR',
        'Link the panel to a storyboard shot first — the AI drafts lettering from that shot\'s screenplay.',
      )
    }

    const shot = ctx.storyboard.getShotById(panel.shotId)
    const scene = ctx.creative.getSceneById(shot.sceneId)
    const allCharacters = ctx.creative.listCharacters()
    const cast = allCharacters.filter((c) => scene.characterIds.includes(c.id))
    const castNames = cast.map((c) => c.name)

    const instruction = draftPanelLetteringInstruction({
      sceneTitle: scene.title,
      shotTitle: shot.title,
      screenplay: scene.screenplay ?? scene.synopsis ?? '',
      castNames,
    })

    const draft = await this.chatJsonCore(instruction, PanelLetteringDraft, 0.7, 1_500)

    // map names back to ids (case-insensitive; unknown names stay unattributed)
    const byLower = new Map(cast.map((c) => [c.name.toLowerCase(), c.id] as const))
    const bubbles = draft.bubbles.map((b) => ({
      kind: b.kind,
      characterId: b.characterName ? byLower.get(b.characterName.toLowerCase()) : undefined,
      text: b.text,
      tail: b.tail ?? 'BOTTOM_LEFT',
    }))

    const durationMs = Date.now() - startedAt
    this.deps.logger.log('info', 'AI', 'Panel lettering draft generated', {
      panelId,
      bubbles: bubbles.length,
      attributed: bubbles.filter((b) => b.characterId).length,
      durationMs,
    })
    return { bubbles, model: this.deps.settings.get().ai.defaultModel ?? 'unknown', durationMs }
  }

  // ------------------------------------- scene translation (v0.29 §18)

  /**
   * Localization specialist: one scene's screenplay into the target
   * language, honoring the project GLOSSARY. Zod-validated; saving the
   * translation (and its status) stays a human decision.
   */
  async translateScene(sceneId: string, targetLanguage: string): Promise<{
    screenplay: string
    model: string
    durationMs: number
  }> {
    const startedAt = Date.now()
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')

    const scene = ctx.creative.getSceneById(sceneId)
    if (!scene.screenplay || scene.screenplay.trim().length === 0) {
      throw new MiraiError(
        'VALIDATION_ERROR',
        'The scene has no screenplay to translate yet — write or draft it first.',
      )
    }
    const bible = ctx.creative.getBible()
    const glossary = ctx.localization.listGlossary(targetLanguage).map((t) => ({
      source: t.source,
      target: t.target,
    }))

    const instruction = translateSceneInstruction({
      sceneTitle: scene.title,
      targetLanguage,
      screenplay: scene.screenplay,
      premise: bible.premise,
      tone: bible.tone,
      glossary,
    })
    const draft = await this.chatJsonCore(instruction, SceneTranslationDraft, 0.3, 4_096)

    const durationMs = Date.now() - startedAt
    this.deps.logger.log('info', 'AI', 'Scene translation drafted', {
      sceneId,
      targetLanguage,
      glossaryTerms: glossary.length,
      chars: draft.screenplay.length,
      durationMs,
    })
    return { screenplay: draft.screenplay, model: this.deps.settings.get().ai.defaultModel ?? 'unknown', durationMs }
  }

  // ----------------------------------------------- poster taglines (v0.28 §7)

  /**
   * Key-art copywriter: EXACTLY 3 tagline candidates for the project
   * poster, from the living bible facts. Zod-enforced at the boundary;
   * picking one stays a human decision.
   */
  async draftTaglines(): Promise<{ taglines: string[]; model: string; durationMs: number }> {
    const startedAt = Date.now()
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')

    const bible = ctx.creative.getBible()
    const instruction = draftTaglinesInstruction({
      title: ctx.manifest.config.title,
      premise: bible.premise,
      themes: bible.themes,
      tone: bible.tone,
    })
    const draft = await this.chatJsonCore(instruction, TaglineDraft, 0.9, 800)

    const durationMs = Date.now() - startedAt
    this.deps.logger.log('info', 'AI', 'Poster taglines drafted', { durationMs })
    return { taglines: draft.taglines, model: this.deps.settings.get().ai.defaultModel ?? 'unknown', durationMs }
  }

  // --------------------------------------------- AI voice acting (v0.30 §40)

  /**
   * Voice provider — protocol aware.
   *
   * `openai`           → POST {baseUrl}/audio/speech (needs a key).
   * `google-translate` → the keyless speech endpoint (one voice per locale).
   */
  resolveTtsProvider(): {
    protocol: 'openai' | 'edge' | 'google-translate'
    apiKey: string | null
    baseUrl: string
    model: string
    defaultVoice?: string
  } {
    const settings = this.deps.settings.get()
    const tts = settings.ai.tts
    const protocol = tts.protocol ?? 'edge'
    // EDGE (v2.1): the keyless neural path — no credentials to configure, and
    // clock-authenticated so it cannot expire. It is ALSO the fallback for a
    // fresh install whose 'openai' protocol has no key yet: refusing to speak
    // before the user finishes configuration is how a studio loses its voice.
    if (protocol === 'edge') {
      return {
        protocol,
        apiKey: null,
        baseUrl: 'https://speech.platform.bing.com',
        model: 'edge-neural',
        defaultVoice: tts.voice && tts.voice.trim() ? tts.voice.trim() : defaultEdgeVoice(settings.general.locale),
      }
    }
    if (protocol === 'google-translate') {
      return {
        protocol,
        apiKey: null,
        baseUrl: tts.baseUrl || 'https://translate.google.com',
        model: tts.model || 'google-translate',
        defaultVoice: tts.voice || 'pt-BR',
      }
    }
    const apiKey = this.deps.credentials.get('tts')
    if (!apiKey || !tts?.baseUrl || !tts.model) {
      // No key yet → Edge, instead of a dead end.
      return {
        protocol: 'edge',
        apiKey: null,
        baseUrl: 'https://speech.platform.bing.com',
        model: 'edge-neural',
        defaultVoice: tts.voice?.trim() || defaultEdgeVoice(settings.general.locale),
      }
    }
    return {
      protocol,
      apiKey,
      baseUrl: tts.baseUrl,
      model: tts.model,
      defaultVoice: tts.voice,
    }
  }

  /**
   * AI VOICE ACTING: speak the shot's dialogue with the character's TTS
   * voice (falling back to the project default) and attach the REAL audio
   * to the shot — it flows into preview, mixer and render untouched.
   */
  async speakShot(shotId: string, signal?: AbortSignal): Promise<{ assetId: string; voice: string; model: string; text: string }> {
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')
    const provider = this.resolveTtsProvider()
    if (!provider) {
      throw new MiraiError(
        'CREDENTIALS_UNAVAILABLE',
        'No voice provider configured — set baseUrl, model, key and a default voice in Settings → Providers.',
      )
    }
    const shot = ctx.storyboard.getShotById(shotId)
    const scene = ctx.creative.getSceneById(shot.sceneId)

    // dialogue source: the shot's dialogue, else the scene's screenplay
    let text = (shot.dialogue ?? '').trim()
    if (text.length === 0) text = (scene.screenplay ?? '').trim()
    if (text.length === 0) {
      throw new MiraiError('VALIDATION_ERROR', 'Nothing to speak — write the shot dialogue (or the scene screenplay) first.')
    }
    // MULTI-SPEAKER (v0.31): parse the dialogue into speaker segments and
    // voice EACH with that character's TTS voice; clips are concatenated
    // with the bundled FFmpeg. Single-voice dialogues stay one call.
    const cast = ctx.creative.listCharacters().filter((c) => scene.characterIds.includes(c.id))
    const segments = parseSpeakerSegments(text, cast)
    if (segments.length === 0) {
      throw new MiraiError('VALIDATION_ERROR', 'The dialogue has no speakable text — only speaker names.')
    }

    // resolve a voice per segment: the character's voice; unlabeled
    // narrators fall back to the FIRST voiced cast member before the
    // project default (single-cast scenes keep their character's voice).
    const firstVoicedCast = cast.find((c) => c.ttsVoice && c.ttsVoice.trim().length > 0)
    const voices = new Map<string, string>()
    for (const segment of segments) {
      const voice =
        segment.character?.ttsVoice?.trim() || firstVoicedCast?.ttsVoice?.trim() || provider.defaultVoice?.trim() || ''
      if (!voice) {
        throw new MiraiError(
          'VALIDATION_ERROR',
          'No voice to speak with — set a TTS voice on a cast character (Characters → voice section) or a default voice in Settings.',
        )
      }
      voices.set(segment.key, voice)
    }

    const tts =
      provider.protocol === 'google-translate'
        ? null
        : new OpenAITtsProvider({
            apiKey: provider.apiKey!,
            baseUrl: provider.baseUrl,
            fetchFn: globalFetch(),
            timeoutMs: this.deps.settings.get().ai.requestTimeoutMs,
          })
    const googleTts =
      provider.protocol === 'google-translate'
        ? new GoogleTranslateTtsProvider({
            baseUrl: provider.baseUrl,
            fetchFn: globalFetch(),
            timeoutMs: this.deps.settings.get().ai.requestTimeoutMs,
          })
        : null

    // one call per DISTINCT voice (segments of the same voice merge)
    const mergedByVoice = new Map<string, string>()
    for (const segment of segments) {
      const voice = voices.get(segment.key)!
      const speakable = cleanForSpeech(segment.text)
      if (speakable.length === 0) continue
      const prev = mergedByVoice.get(voice)
      mergedByVoice.set(voice, prev ? `${prev} ${speakable}` : speakable)
    }
    if (mergedByVoice.size === 0) {
      throw new MiraiError('VALIDATION_ERROR', 'The dialogue has no speakable text — only speaker names.')
    }

    const results: Array<{ voice: string; bytes: Buffer; mime: string }> = []
    for (const [voice, input] of mergedByVoice) {
      if (provider.protocol === 'edge') {
        // v2.1: the keyless neural path (clock-authenticated — nothing to
        // expire). The voice id is the Edge voice name (e.g. pt-BR-AntonioNeural).
        const { edgeSpeak } = await import('@mirai/ai')
        const result = await edgeSpeak({ text: input, voice, signal })
        results.push({ voice: result.voice, bytes: result.bytes, mime: result.mimeType })
      } else if (googleTts) {
        // The keyless engine speaks one voice per locale; the voice id
        // carries the locale (and an optional speed marker).
        const { lang, speed } = parseGoogleVoice(voice)
        const result = await googleTts.speak({ lang, text: input, speed, signal })
        results.push({ voice, bytes: result.bytes, mime: result.mimeType })
      } else {
        const result = await tts!.speak({ model: provider.model, input, voice, responseFormat: 'wav', signal })
        results.push({ voice, bytes: result.bytes, mime: result.mimeType })
      }
    }

    let finalBytes = results[0]!.bytes
    let finalMime = results[0]!.mime
    let voiceLabel = results[0]!.voice
    if (results.length > 1) {
      // MULTIPLE VOICES: concatenate the clips with the bundled FFmpeg —
      // the same binary the renderer uses, no new dependency.
      //
      // The files keep their REAL container: a provider that returns MP3
      // (the keyless engine does) must not be written as ".wav", or the
      // concat demuxer would fail to detect the stream.
      const { ffmpegBin } = await import('@mirai/core')
      const { spawnSync } = await import('node:child_process')
      const os = await import('node:os')
      const fs = await import('node:fs')
      const path = await import('node:path')
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mirai-voice-'))
      try {
        const extension = audioExtension(results[0]!.mime)
        if (results.some((r) => audioExtension(r.mime) !== extension)) {
          throw new MiraiError(
            'AI_PROVIDER_ERROR',
            'The voice provider returned clips in different formats — they cannot be joined.',
            { retryable: false },
          )
        }
        const listPath = path.join(tmpDir, 'list.txt')
        fs.writeFileSync(
          listPath,
          results.map((_, i) => `file 'clip${i}.${extension}'`).join('\n'),
        )
        results.forEach((r, i) =>
          fs.writeFileSync(path.join(tmpDir, `clip${i}.${extension}`), r.bytes),
        )
        const outPath = path.join(tmpDir, `joined.${extension}`)
        const proc = spawnSync(
          ffmpegBin(),
          ['-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outPath],
          { encoding: 'utf8', timeout: 60_000 },
        )
        if (proc.status !== 0 || !fs.existsSync(outPath)) {
          throw new MiraiError('AI_PROVIDER_ERROR', 'Voice concatenation failed.', { retryable: true })
        }
        finalBytes = fs.readFileSync(outPath)
        voiceLabel = results.map((r) => r.voice).join('+')
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    }

    // VOICE POLISH (v2.1): the keyless endpoint is intelligible but FLAT — no
    // dynamics, a thin presence band, no room. The chain is local ADR
    // post-production (EQ → compressor → short room → broadcast loudness) with
    // the bundled FFmpeg, so the voice sounds ACTED instead of read by a
    // machine. On any failure the RAW voice is kept — a broken post-processor
    // must never silence the actor.
    const polish = new VoicePolish()
    const polished = polish.polish(finalBytes, finalMime, 'neutral')
    if (polished.appliedFilters.length > 0) {
      finalBytes = polished.bytes
      finalMime = polished.mimeType
      this.deps.logger.log('info', 'AI', 'Voice polished', {
        shotId,
        stages: polished.appliedFilters.length,
        bytes: polished.bytes.byteLength,
      })
    } else {
      this.deps.logger.warn('AI', 'Voice polish skipped — the raw voice is kept.', { shotId })
    }

    const asset = ctx.storyboard.registerGeneratedVoice(shotId, finalBytes, finalMime)
    this.deps.logger.log('info', 'AI', 'AI voice generated', {
      shotId,
      voice: voiceLabel,
      model: provider.model,
      bytes: finalBytes.length,
      speakers: mergedByVoice.size,
    })
    return { assetId: asset.id, voice: voiceLabel, model: provider.model, text: segments.map((sg) => sg.text).join(' ') }
  }

  // --------------------------------- character reference sheet (v0.31 §consistency)

  /**
   * THE AI-ANIME REFERENCE SHEET: generate the character's canonical
   * turnaround (front/side/back + expression insets) from their data +
   * the Style Bible — the 'sheet first' step that anchors every later
   * frame and clip. Bytes land as a REAL asset on the character.
   */
  async generateCharacterSheet(characterId: string): Promise<{ assetId: string; prompt: string }> {
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')
    const imageProvider = this.resolveImageProvider()
    if (!imageProvider) {
      throw new MiraiError(
        'CREDENTIALS_UNAVAILABLE',
        'No image provider configured — pick one in the AI Marketplace (or set baseUrl and model in Settings → Providers).',
      )
    }
    const character = ctx.creative.getCharacter(characterId)
    const style = ctx.storyboard.getStyleBible()

    const prompt = [
      `CHARACTER REFERENCE SHEET — the canonical design anchor for "${character.name}" (${character.role}).`,
      'A single image, clean layout: FULL-BODY TURNAROUND with FRONT, SIDE and BACK views side by side, plus 2 small expression insets (neutral + one emotional close-up) in the lower corner.',
      'Neutral studio background, consistent lighting, no shadows on the background, no text labels.',
      `CHARACTER: ${character.name}.`,
      character.age ? `Age: ${character.age}.` : null,
      character.appearance ? `APPEARANCE (canon — honor every detail): ${character.appearance}` : null,
      character.personality ? `PERSONALITY (pose/expression guidance): ${character.personality}` : null,
      character.voice ? `VOICE (carries into posture): ${character.voice}` : null,
      style.artDirection ? `ART DIRECTION: ${style.artDirection}` : null,
      style.lineart ? `LINEART: ${style.lineart}` : null,
      style.shading ? `SHADING: ${style.shading}` : null,
      style.palette ? `PALETTE: ${style.palette}` : null,
      style.eyesAndHair ? `EYES AND HAIR: ${style.eyesAndHair}` : null,
      style.proportions ? `PROPORTIONS: ${style.proportions}` : null,
      'All three turnaround views must be THE SAME person: same hair, same outfit, same height and proportions — a real production reference.',
    ]
      .filter(Boolean)
      .join('\n')

    let result: { bytes: Buffer; mimeType: string }
    if (imageProvider.protocol === 'local') {
      const gate = await this.preflightLocal('image')
      if (!gate.ok) throw new MiraiError('PROVIDER_UNSUITABLE', gate.reason ?? 'This machine cannot run local image generation.')
      // The model sheet is the SINGLE most consistency-critical image in the
      // whole production — it must come from a model that can actually draw
      // anime, which is exactly why the local route exists.
      const local = this.deps.settings.get().ai.image.local
      const { baseUrl, flavor } = parseLocalBaseUrl(imageProvider.baseUrl)
      const provider = new LocalImageProvider({
        baseUrl,
        flavor,
        fetchFn: globalFetch(),
        timeoutMs: 600_000,
        allowRemote: local?.allowRemote === true,
      })
      result = await provider.generate({
        prompt,
        negativePrompt: ANIME_NEGATIVE_PROMPT,
        width: 768,
        height: 1344,
        steps: local?.steps,
        checkpoint: local?.checkpoint || undefined,
        cfgScale: local?.cfgScale,
        samplerName: local?.samplerName,
      })
    } else if (imageProvider.protocol === 'pollinations') {
      const provider = new PollinationsImagesProvider({
        baseUrl: imageProvider.baseUrl,
        fetchFn: globalFetch(),
        timeoutMs: this.deps.settings.get().ai.requestTimeoutMs,
      })
      result = await provider.generate({
        model: imageProvider.model,
        prompt,
        width: 768,
        height: 1344,
        noWatermark: imageProvider.noWatermark,
      })
    } else {
      const { OpenAIImagesProvider } = await import('@mirai/ai')
      const provider = new OpenAIImagesProvider({
        apiKey: imageProvider.apiKey!,
        baseUrl: imageProvider.baseUrl,
        fetchFn: globalFetch(),
        timeoutMs: this.deps.settings.get().ai.requestTimeoutMs,
      })
      result = await provider.generate({
        model: imageProvider.model,
        prompt,
        size: '768x1344',
      })
    }
    const asset = ctx.sheets.registerSheet(characterId, result.bytes, result.mimeType, `sheet-${character.name.replace(/\s+/g, '-')}`)
    this.deps.logger.log('info', 'AI', 'Character reference sheet generated', {
      characterId,
      bytes: result.bytes.length,
    })
    return { assetId: asset.id, prompt }
  }

  // --------------------------------------------- AI anime episode assembly (v0.30)

  /**
   * THE AI-ANIME RECIPE, one click (the Malfoid pipeline, ours):
   * 1. voice acting — every dialogue shot with a voice gets AI audio
   * 2. image-to-video — every framed shot becomes a real clip (when a
   *    video provider is configured)
   * 3. timeline assembly per scene + episode render → a REAL MP4.
   * Honest skips are reported, never fabricated.
   */
  /**
   * THE ONE-CLICK EPISODE — the user fills the IP form once and presses ONE
   * button per episode.
   *
   * It does, in order, and reports progress as it goes:
   *   1. create the NEXT episode (number derived on the server — the renderer
   *      never guesses it),
   *   2. Producer Agent: the idea becomes bible → cast → scenes → screenplays →
   *      shots → keyframes → timelines,
   *   3. Assembly: voices → image-to-video clips → timeline + render to MP4.
   *
   * It is ONE job, so a mid-episode interruption parks it (the app's job queue
   * already does that at boot) and a resume only completes what is missing —
   * the assembly is idempotent per shot (see assembleEpisode). The user gets
   * one episode per press, honestly, instead of a fake "whole season" button.
   */
  async autoEpisode(
    options: {
      idea: string
      season?: number
      /** Target runtime in MINUTES, from the IP form. */
      targetMinutes?: number
      generateFrames?: boolean
      assemble?: boolean
    },
    progress: (pct: number, detail: string) => void,
    signal: { readonly aborted: boolean },
  ): Promise<{
    episodeId: string
    episodeNumber: number
    season: number
    production: AutoproduceSummary
    assembly: Awaited<ReturnType<AiHost['assembleEpisode']>> | null
  }> {
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')

    // ---- 1. WHICH slot the producer will fill ------------------------------
    // The producer ALREADY creates the episode (and computes the next free
    // number). Creating one here as well made it try the same (season, number)
    // twice and fail with ALREADY_EXISTS — MEASURED by the E2E. So we only
    // predict the slot, then look up what was actually created.
    const season = Math.max(1, options.season ?? 1)
    const existingNumbers = ctx.creative
      .listEpisodes()
      .filter((e) => e.season === season)
      .map((e) => e.number)
    const predictedNumber = existingNumbers.length > 0 ? Math.max(...existingNumbers) + 1 : 1
    if (signal.aborted) throw new MiraiError('CANCELLED', 'Episode production cancelled.')
    progress(4, `Episode S${season}E${predictedNumber} — planning`)

    // ---- 2. Producer Agent (it creates the episode slot itself) -----------
    const runtimePlan =
      options.targetMinutes !== undefined ? planEpisodeFromRuntime(options.targetMinutes) : null
    const production = await this.autoproduce(
      {
        idea: options.idea,
        scenesCount: runtimePlan ? Math.max(2, Math.min(12, runtimePlan.scenesCount)) : 4,
        shotsPerScene: 4,
        generateFrames: options.generateFrames ?? true,
        episodeNumber: predictedNumber,
        ...(options.targetMinutes !== undefined ? { targetMinutes: options.targetMinutes } : {}),
      },
      // The producer owns 4..55 % of the total bar.
      (pct) => progress(4 + Math.round((Math.max(4, Math.min(99, pct)) - 4) * 0.51), 'Producer Agent'),
      signal,
    )
    if (signal.aborted) throw new MiraiError('CANCELLED', 'Episode production cancelled.')

    // ---- 3. find the episode that was really created ----------------------
    const created = ctx.creative
      .listEpisodes()
      .filter((e) => e.season === season && e.number === predictedNumber)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0]
    if (!created) {
      throw new MiraiError(
        'NOT_FOUND',
        `The producer did not create S${season}E${predictedNumber} — nothing to assemble.`,
      )
    }
    this.deps.logger.info('AI', 'Auto episode: slot', {
      season,
      number: created.number,
      episodeId: created.id,
    })
    progress(58, `S${season}E${created.number} planned — assembling`)

    // ---- 3. Assembly (voices → clips → render) ---------------------------
    let assembly: Awaited<ReturnType<AiHost['assembleEpisode']>> | null = null
    if (options.assemble !== false) {
      assembly = await this.assembleEpisode(
        created.id,
        { frames: true, voices: true, videos: true, render: true },
        (pct, detail) => progress(58 + Math.round(Math.min(99, pct) * 0.4), detail || 'assembling'),
        signal,
      )
    }
    progress(100, `Episode S${season}E${created.number} complete`)

    return {
      episodeId: created.id,
      episodeNumber: created.number,
      season,
      production,
      assembly,
    }
  }

  async assembleEpisode(
    episodeId: string,
    opts: { frames: boolean; voices: boolean; videos: boolean; render: boolean },
    progress: (pct: number, detail: string) => void,
    signal: { aborted: boolean },
  ): Promise<{
    scenes: number
    shots: number
    framesGenerated: number
    voicesGenerated: number
    videosGenerated: number
    skippedNoDialogue: number
    skippedNoFrame: number
    rendered: string | null
  }> {
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')
    const scenes = ctx.creative.listScenes(episodeId)
    if (scenes.length === 0) {
      throw new MiraiError('VALIDATION_ERROR', 'The episode has no scenes to assemble.')
    }

    const ttsReady = this.resolveTtsProvider() !== null
    const videoReady = this.resolveVideoProvider() !== null
    const imageReady = this.resolveImageProvider() !== null
    let framesGenerated = 0
    let voicesGenerated = 0
    let videosGenerated = 0
    let skippedNoDialogue = 0
    let skippedNoFrame = 0
    let shotCount = 0

    let step = 0
    const steps = scenes.reduce((acc, sc) => acc + ctx.storyboard.listShots(sc.id).length, 0) + scenes.length + (opts.render ? 1 : 0)
    const tick = (detail: string) => {
      step += 1
      progress(Math.min(99, Math.round((step / Math.max(steps, 1)) * 100)), detail)
    }

    for (const scene of scenes) {
      if (signal.aborted) throw new MiraiError('CANCELLED', 'Assembly aborted.')
      const shots = ctx.storyboard.listShots(scene.id)
      for (const shot of shots) {
        shotCount += 1
        // RESUMABLE, NOT REPEATABLE: work already done by a previous
        // (interrupted) pass is SKIPPED, not redone. Free GPUs disconnect
        // after hours; without this every resume would re-render the whole
        // episode and pay for it again.
        let skipVideo = false
        // RESUMABLE, NOT REPEATABLE: a shot that already has its clip is
        // SKIPPED, not regenerated. Colab (or any free GPU) disconnects after
        // hours; without this, every resume would re-render the whole episode
        // and pay for it again. The per-shot work is idempotent by design.
        if (opts.videos && shot.videoAssetId) {
          // Already animated by a previous (interrupted) pass — keep it, and
          // only skip the VIDEO step for this shot. Voices still run.
          skipVideo = true
          tick(`"${shot.title}" already animated — kept`)
        }

        // FRAMES FIRST (v0.32): a frameless shot gets its keyframe drawn
        // from the scene + Style Bible (studio consistency baked in), so
        // the video phase has art to animate.
        if (opts.frames && !shot.frameAssetId && imageReady) {
          try {
            await this.generateFrame(shot.id, undefined, (signal.aborted ? new AbortController().signal : AbortSignal.timeout(600_000)), () => undefined)
            framesGenerated += 1
          } catch (err) {
            if (err instanceof MiraiError && err.code === 'CANCELLED') throw err
            this.deps.logger.warn('AI', `Assembly frame failed for shot ${shot.id}: ${(err as Error).message}`)
            skippedNoFrame += 1 // provider issue — the video phase reports the rest
          }
        }
        if (opts.voices) {
          const hasDialogue = ((shot.dialogue ?? '').trim().length > 0) || ((ctx.creative.getSceneById(shot.sceneId).screenplay ?? '').trim().length > 0)
          if (hasDialogue && ttsReady) {
            try {
              await this.speakShot(shot.id, signal.aborted ? new AbortController().signal : undefined)
              voicesGenerated += 1
            } catch (err) {
              if (err instanceof MiraiError && (err.code === 'VALIDATION_ERROR' || err.code === 'CANCELLED')) skippedNoDialogue += 1
              else throw err
            }
          } else {
            skippedNoDialogue += 1
          }
        }
        if (opts.videos && !skipVideo) {
          if (shot.frameAssetId && videoReady) {
            try {
              await this.generateVideo(shot.id, undefined, Math.max(2, Math.min(shot.durationSeconds, 10)), signal.aborted ? new AbortController().signal : { aborted: signal.aborted } as AbortSignal, () => undefined)
              videosGenerated += 1
            } catch (err) {
              if (err instanceof MiraiError && err.code === 'CANCELLED') throw err
              this.deps.logger.warn('AI', `Video generation skipped for shot ${shot.id}: ${(err as Error).message}`)
              skippedNoFrame += 1
            }
          } else {
            skippedNoFrame += 1
          }
        }
        tick(`scene "${scene.title}" — shot ${shot.title}`)
      }
      // timeline from the (now real) shots + media
      ctx.timeline.buildFromScene(scene.id)
      tick(`timeline built — scene "${scene.title}"`)
    }

    let rendered: string | null = null
    if (opts.render) {
      progress(99, 'rendering the episode…')
      const result = await ctx.render.renderEpisode({ episodeId, presetId: 'youtube-1080', reportProgress: () => undefined, signal: { aborted: signal.aborted } } as never)
      rendered = result.outputPath ?? null
      if (!rendered) {
        const listed = ctx.render.listOutputs()
        rendered = listed.length > 0 ? listed[listed.length - 1]!.path : null
      }
      tick('episode rendered')
    }
    progress(100, 'assembly complete')
    this.deps.logger.log('info', 'AI', 'AI anime episode assembled', {
      episodeId,
      scenes: scenes.length,
      shots: shotCount,
      framesGenerated,
      voicesGenerated,
      videosGenerated,
      skippedNoDialogue,
      skippedNoFrame,
      rendered: rendered ?? '(not rendered)',
    })
    return {
      scenes: scenes.length,
      shots: shotCount,
      framesGenerated,
      voicesGenerated,
      videosGenerated,
      skippedNoDialogue,
      skippedNoFrame,
      rendered,
    }
  }

  // --------------------------------------------------- Frame generation (Phase 4)

  /**
   * Generates a shot frame via the configured image provider with FULL
   * studio consistency: the master prompt bakes in the Style Bible, the
   * shot's camera metadata and the scene's cast/setting. Runs inside a
   * persistent job (progress + retry + cancel); on success the REAL image
   * bytes are stored in the project and attached to the shot.
   */
  async generateFrame(
    shotId: string,
    extraPrompt: string | undefined,
    signal: AbortSignal,
    progress: (pct: number) => void,
  ): Promise<{ assetId: string; prompt: string }> {
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')

    const imageProvider = this.resolveImageProvider()
    if (!imageProvider) {
      throw new MiraiError(
        'CREDENTIALS_UNAVAILABLE',
        'No image provider configured — pick one in the AI Marketplace (or set baseUrl and model in Settings → Providers).',
      )
    }

    // ---- consistency data (v0.33/0.35: Visual Consistency Engine) -----------
    const shot = ctx.storyboard.getShotById(shotId)
    const scene = ctx.creative.getSceneById(shot.sceneId)
    const sceneCharacters = ctx.creative
      .listCharacters()
      .filter((c) => scene.characterIds.includes(c.id))
    const characters: ContextCharacter[] = sceneCharacters.map((c) => ({
      name: c.name,
      role: c.role,
      personality: c.personality,
      goals: c.goals,
      fears: c.fears,
    }))

    const styleBible = ctx.storyboard.getStyleBible()
    const moodboardPalette = ctx.moodboard?.palette?.() ?? []

    // Build the Visual Consistency Lock from Style Bible + model sheets
    // + moodboard palette. Every generation must honor it.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const consistencyLock: any = ctx.visualConsistency
      ? ctx.visualConsistency.buildLock(
          ctx.summary.id,
          styleBible,
          sceneCharacters,
          moodboardPalette,
        )
      : null
    // Persist the lock so it survives across sessions.
    ctx.visualConsistency?.saveLock(consistencyLock)

    // IMAGE-TO-IMAGE: if the shot already has a frame, use it as the reference
    // so new generations keep the same character design locked from board to clip.
    let imageB64: string | undefined
    if (shot.frameAssetId) {
      try {
        const framePath = ctx.storyboard.assetAbsolutePath(shot.frameAssetId)
        const frameBytes = await import('node:fs').then((fs) => fs.readFileSync(framePath))
        imageB64 = frameBytes.toString('base64')
      } catch (err) {
        this.deps.logger.warn('AI', `Reference frame unavailable: ${(err as Error).message}`)
      }
    }

    const prompt = buildImagePrompt({
      styleBible: ctx.storyboard.getStyleBible(),
      scene: {
        title: scene.title,
        timeOfDay: scene.timeOfDay,
        synopsis: scene.synopsis,
        locationName: ctx.creative.locationName(scene.locationId),
        castNames: characters.map((c) => c.name),
      },
      shot: {
        title: shot.title,
        shotType: shot.shotType,
        lens: shot.lens,
        cameraMovement: shot.cameraMovement,
        durationSeconds: shot.durationSeconds,
        notes: shot.notes,
      },
      characters,
      extraPrompt,
      mature: this.matureActive(ctx),
      consistencyLock,
      imageB64,
      // As inspirações e os gêneros do autor chegam ao quadro (lacuna
      // fechada: antes só iam para o dossiê).
      inspirationDirections: inspirationDirections(ctx.manifest.config.inspirationRefs ?? []),
      baseDirection: animeBaseDirection(ctx.manifest.config.animeBase) ?? undefined,
      referenceStudio: ctx.manifest.config.referenceStudioId
        ? studioById(ANIME_STUDIOS, ctx.manifest.config.referenceStudioId)?.name
        : undefined,
      referenceAnime: ctx.manifest.config.referenceAnimeTitle ?? undefined,
      referenceAnimeYear: ctx.manifest.config.referenceAnimeYear ?? undefined,
      genres: ctx.manifest.config.genres ?? [],
    })
    // Pro: the adults-only policy is enforced in code before any mature prompt.
    if (this.matureActive(ctx)) {
      assertExplicitCastAllowed(sceneCharacters)
    }

    progress(20)
    let result: { bytes: Buffer; mimeType: string; watermarked?: boolean }
    if (imageProvider.protocol === 'local') {
      const gate = await this.preflightLocal('image')
      if (!gate.ok) throw new MiraiError('PROVIDER_UNSUITABLE', gate.reason ?? 'This machine cannot run local image generation.')
      // The user's OWN GPU (Automatic1111 / ComfyUI). No key, no cloud, no
      // vendor logo — and the only free route to a REAL anime model. A home
      // GPU needs minutes, not seconds, so the timeout is generous.
      const local = this.deps.settings.get().ai.image.local
      const { baseUrl, flavor } = parseLocalBaseUrl(imageProvider.baseUrl)
      const provider = new LocalImageProvider({
        baseUrl,
        flavor,
        fetchFn: globalFetch(),
        timeoutMs: 600_000,
        allowRemote: local?.allowRemote === true,
      })
      const { width, height } = parseSize(imageProvider.size)
      result = await provider.generate({
        prompt,
        negativePrompt: ANIME_NEGATIVE_PROMPT,
        width,
        height,
        steps: local?.steps,
        checkpoint: local?.checkpoint || undefined,
        cfgScale: local?.cfgScale,
        samplerName: local?.samplerName,
        imageB64,
        denoise: imageB64 ? 0.55 : undefined,
        signal,
      })
    } else if (imageProvider.protocol === 'pollinations') {
      const provider = new PollinationsImagesProvider({
        baseUrl: imageProvider.baseUrl,
        fetchFn: globalFetch(),
        timeoutMs: 240_000,
      })
      const { width, height } = parseSize(imageProvider.size)
      result = await provider.generate({
        model: imageProvider.model,
        prompt,
        width,
        height,
        noWatermark: imageProvider.noWatermark,
        signal,
      })
    } else {
      const provider = new OpenAIImagesProvider({
        apiKey: imageProvider.apiKey!,
        baseUrl: imageProvider.baseUrl,
        fetchFn: globalFetch(),
        timeoutMs: 240_000,
      })
      result = await provider.generate({
        model: imageProvider.model,
        prompt,
        size: imageProvider.size,
        signal,
        imageB64,
      })
    }
    progress(80)

    const asset = ctx.storyboard.registerGeneratedFrame(shotId, result.bytes, result.mimeType)
    progress(100)

    // Consistency check: does the generated prompt honor the lock?
    if (consistencyLock && ctx.visualConsistency) {
      const check = ctx.visualConsistency.checkConsistency(
        consistencyLock,
        asset.id,
        prompt,
      )
      if (!check.consistent) {
        this.deps.logger.warn('AI', `Frame consistency below threshold (${check.score}/100)`, {
          shotId,
          assetId: asset.id,
          score: check.score,
          issues: check.issues,
          suggestions: check.suggestions,
        })
      }
    }

    this.deps.logger.log('info', 'AI', 'Frame generated & attached', {
      shotId,
      assetId: asset.id,
      bytes: asset.bytes,
      model: imageProvider.model,
      // The vendor told us it stamped its logo — the log must say it too.
      watermarked: result.watermarked ?? false,
      consistencyScore: consistencyLock
        ? ctx.visualConsistency.checkConsistency(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            consistencyLock as any,
            asset.id,
            prompt,
          ).score
        : null,
      referenceFrame: imageB64 !== undefined,
    })
    return { assetId: asset.id, prompt }
  }

  /** Reads ONLY the consented scope from the open project. */
  private collectContext(scope: AiContextScope) {
    const ctx = this.deps.projects.current()
    if (!ctx) return {}
    const data: {
      projectName?: string
      characters?: ContextCharacter[]
      scene?: ContextScene
    } = { projectName: ctx.summary.name }

    if (scope.includeCharacters) {
      data.characters = ctx.creative.listCharacters().map((c) => ({
        name: c.name,
        role: c.role,
        personality: c.personality,
        goals: c.goals,
        fears: c.fears,
      }))
    }
    if (scope.sceneId) {
      try {
        const scene = ctx.creative.getSceneById(scope.sceneId as EntityId)
        const characters = ctx.creative.listCharacters()
        data.scene = {
          title: scene.title,
          timeOfDay: scene.timeOfDay,
          synopsis: scene.synopsis,
          screenplay: scene.screenplay,
          locationName: ctx.creative.locationName(scene.locationId),
          castNames: characters
            .filter((c) => scene.characterIds.includes(c.id))
            .map((c) => c.name),
        }
      } catch {
        // scene vanished — context simply omits it
      }
    }
    return {
      ...data,
      bible: scope.includeBible ? ctx.creative.getBible() : undefined,
    }
  }

  // ---------------------------------------------- v0.18: adapt the document

  /**
   * ADAPT FROM DOCUMENT — the user sent their story notes; this builds the
   * project AROUND THAT STORY (fidelity-first: the document is canon).
   * Pipeline: bible <- notes · cast <- notes · full season plan <- notes ·
   * scenes+screenplays for episode 1. Runs as a job (ai:adaptNotes).
   */
  async adaptFromDocument(
    progress: (pct: number) => void,
    signal: { readonly aborted: boolean },
  ): Promise<AutoproduceSummary> {
    const ctx = this.deps.projects.current()
    if (!ctx) throw new MiraiError('NOT_FOUND', 'Open a project first.')

    // Read the stored brief (written by projects:create when the user
    // imported a document in New Project).
    const briefPath = join(ctx.summary.path, 'brief', 'brief.json')
    if (!existsSync(briefPath)) {
      throw new MiraiError('VALIDATION_ERROR', 'This project has no imported document to adapt.')
    }
    const stored = StoredBrief.parse(JSON.parse(readFileSync(briefPath, 'utf8')))
    if (stored.notesText.trim().length < 40) {
      throw new MiraiError('VALIDATION_ERROR', 'The stored document is too short to adapt.')
    }

    const manifest = ctx.manifest
    const mature = this.matureActive(ctx)
    const guard = () => {
      if (signal.aborted) throw new MiraiError('CANCELLED', 'Adaptation cancelled.')
    }

    // The grounded instruction: the AUTHOR'S DOCUMENT IS THE CANON.
    const notesExcerpt = stored.notesText.slice(0, 60_000)
    const cfg = manifest.config
    const mediumLine: Record<string, string> = {
      ANIME: `MATÉRIA: anime — episodes of ${cfg.episodeLengthMinutes ?? 22} minutes; plan with TV beats (hook in the first minute, act breaks) and a season arc with a landing.`,
      MANGA: `MATÉRIA: mangá — chapters of ${cfg.pagesPerChapter ?? 40} pages; each episode = one chapter ending on a page-turner cliffhanger.`,
      WEBTOON: `MATÉRIA: webtoon — vertical-scroll episodes; plan with scroll beats and one strong cliffhanger per episode.`,
      LIGHT_NOVEL: 'MATÉRIA: light novel — chapters in prose; episodes = chapter structure with an intercalated POV rhythm.',
      NOVEL: 'MATÉRIA: romance — chapters in literary prose; episodes follow the novel\'s act structure.',
      OTHER: 'MATÉRIA: other — structure episodes in the format the document itself suggests.',
    }
    const briefLines = [
      `TÍTULO: ${cfg.title}`,
      mediumLine[cfg.medium ?? 'OTHER'] ?? mediumLine.OTHER,
      cfg.targetAudience ? `PÚBLICO-ALVO: ${cfg.targetAudience}` : '',
      cfg.inspirations ? `REFERÊNCIAS/INSPIRAÇÕES: ${cfg.inspirations}` : '',
      cfg.setting ? `MUNDO/ÉPOCA: ${cfg.setting}` : '',
      cfg.endingVision ? `DESEJO DE DESFECHO DO AUTOR: ${cfg.endingVision}` : '',
      cfg.episodeCount ? `EPISÓDIOS/CAPÍTULOS POR TEMPORADA: ${cfg.episodeCount}` : '',
      cfg.seasonCount && cfg.seasonCount > 1
        ? `VISÃO DA IP COMPLETA: ${cfg.seasonCount} temporadas/arcos — a temporada 1 precisa FECHAR seu próprio arco e ao mesmo tempo semear o arco maior da IP`
        : '',
      cfg.demographic ? `DEMOGRAFIA (eixo da indústria): ${cfg.demographic}` : '',
      stored.analysis ? `ANÁLISE PROFISSIONAL PRÉVIA DA IA: ${JSON.stringify({
        titleSuggestion: stored.analysis.titleSuggestion,
        premise: stored.analysis.premise,
        themes: stored.analysis.themes,
        suggestedAudience: stored.analysis.suggestedAudience,
      })}` : '',
    ].filter(Boolean)

    const instruction = [
      'ADAPTAÇÃO FIEL — O DOCUMENTO DO AUTOR É O CÂNON.',
      'Extract, structure and adapt ONLY what the document supports. Never invent plot that contradicts it; when structure needs a gap filled, keep it minimal and coherent, marked "[sugestão]".',
      ...briefLines,
      `DOCUMENTO DO AUTOR:\n${notesExcerpt}`,
    ].join('\n\n')

    const steps: AutoproduceSummary['steps'] = []
    const push = (step: string, detail: string, ok = true) => steps.push({ step, detail, ok })
    let bibleDrafted = false
    let scenesCreated = 0
    let screenplaysDrafted = 0

    // ---- 1. Story Bible from the document (never overwrite the author) ----
    const bible = ctx.creative.getBible()
    if (!bible.premise || bible.premise.trim().length === 0) {
      guard()
      const plan = await this.chatJson(
        `You are the story editor. From the author's document below, write the Story Bible — extracted from the story itself, not invented.\n\n${instruction}\n\nReturn JSON: { premise (2-4 sentences, the story's actual core conflict), themes (3-6), tone, message, genreNotes }.`,
        BibleDraftPlan,
        0.4,
        4_096,
      )
      ctx.creative.updateBible({
        ...bible,
        premise: plan.premise,
        themes: plan.themes.join(', '),
        tone: plan.tone,
        message: plan.message,
        genreNotes: plan.genreNotes,
      })
      push('Story Bible', 'Extraído fielmente do documento (premissa, temas, tom, mensagem).')
      bibleDrafted = true
    } else {
      push('Story Bible', "Já escrito — a versão do autor foi mantida.")
    }
    progress(10)

    // ---- 2. Cast from the document ---------------------------------------
    guard()
    const castPlan = await this.chatJson(
      `You are the character designer. From the author's document below, extract EVERY character the story supports (up to 8, prioritized by narrative weight). Use the document's own names, ages, traits and descriptions — never invent characters.\n\n${instruction}\n\nReturn JSON: { characters: [{ name, role (PROTAGONIST/DEUTERAGONIST/SUPPORTING/ANTAGONIST/CAMEO/OTHER), age (stated explicitly — e.g. "21"${mature ? '; ALL characters verifiably ADULTS (18+) — hard rule' : ''}), appearance (concrete visual: hair, eyes, build, signature outfit — grounded in the document), personality, goals, voice }] }.`,
      CharacterPlanList,
      0.4,
      4_096,
    )
    const existingNames = new Set(ctx.creative.listCharacters().map((c) => c.name.toLowerCase()))
    const createdCast: string[] = []
    for (const plan of castPlan) {
      if (existingNames.has(plan.name.toLowerCase())) continue
      ctx.creative.createCharacter(plan)
      createdCast.push(plan.name)
    }
    push('Elenco', `${createdCast.length} personagens extraídos do documento (${createdCast.join(', ') || 'elenco existente mantido'}).`)
    progress(30)

    // ---- 3. FULL season plan from the document ----------------------------
    guard()
    const planned = Math.min(Math.max(cfg.episodeCount ?? stored.analysis?.estimatedEpisodes ?? 12, 1), 24)
    const seasonVision =
      cfg.seasonCount && cfg.seasonCount > 1
        ? ` The full IP plans ${cfg.seasonCount} seasons — season 1 must LAND its own arc while seeding the larger one (plant, don't resolve, the long-range threads).`
        : ''
    const seasonPlan = await this.chatJson(
      `You are the series director. From the author's document below, plan the SEASON (${planned} episodes) following the story's ACTUAL arc: beginning, developments, turn, climax, landing the author wrote (or pointed toward).${seasonVision}\n\n${instruction}\n\nReturn JSON: { episodes: [{ number (1..${planned}), title, synopsis (2-4 sentences grounded in the document) }] } — exactly ${planned} episodes.`,
      SeasonPlanList,
      0.5,
    )
    const episodes = ctx.creative.listEpisodes()
    const season = episodes.length > 0 ? episodes[0]!.season : 1
    const startNumber = episodes.length > 0 ? Math.max(...episodes.map((e) => e.number)) + 1 : 1
    const createdEpisodes: Array<{ id: string; number: number; title: string }> = []
    for (const ep of seasonPlan) {
      const number = startNumber + ep.number - 1
      const created = ctx.creative.createEpisode({
        season,
        number,
        title: ep.title,
        synopsis: ep.synopsis,
      })
      createdEpisodes.push({ id: created.id, number, title: created.title })
    }
    push('Plano da temporada', `${createdEpisodes.length} episódios/capítulos estruturados do documento.`)
    progress(55)

    // ---- 4. Scenes for episode 1 -------------------------------------------
    guard()
    const firstEpisode = createdEpisodes.find((e) => e.number === startNumber)
    if (firstEpisode) {
      const scenePlans = await this.chatJson(
        `You are the series director. From the author's document below, break the FIRST episode into scenes with a clear dramatic arc (hook → development → turn → climax landing).\n\n${instruction}\n\nReturn JSON: { scenes: [{ title, synopsis (2-4 sentences), timeOfDay (DAY/NIGHT/DAWN/DUSK/UNSPECIFIED), locationName, castNames (names from the extracted cast; max 4 per scene) }] }.`,
        ScenePlanList,
        0.5,
        4_096,
      )
      const locationIds = new Map<string, string>()
      const castByName = new Map(ctx.creative.listCharacters().map((c) => [c.name, c.id] as const))
      for (const plan of scenePlans) {
        let locationId: string | undefined
        if (plan.locationName && !locationIds.has(plan.locationName)) {
          const loc = ctx.creative.createLocation({
            name: plan.locationName,
            description: `Cenário de "${plan.title}" — extraído do documento do autor.`,
          })
          locationIds.set(plan.locationName, loc.id)
          locationId = loc.id
        } else if (plan.locationName) {
          locationId = locationIds.get(plan.locationName)!
        }
        ctx.creative.createScene(firstEpisode.id, {
          title: plan.title,
          synopsis: plan.synopsis,
          timeOfDay: plan.timeOfDay,
          locationId,
          characterIds: plan.castNames
            .map((n) => castByName.get(n))
            .filter((id): id is string => id !== undefined),
        })
        scenesCreated++
      }
      push('Cenas do episódio 1', `${scenesCreated} cenas planejadas.`)
      progress(75)

      // ---- 5. Screenplays for episode 1's scenes ---------------------------
      const scenes = ctx.creative.listScenes(firstEpisode.id)
      for (const scene of scenes) {
        guard()
        try {
          const draft = await this.draftScreenplay(scene.id)
          ctx.creative.updateScene(scene.id, {
            title: scene.title,
            timeOfDay: scene.timeOfDay,
            characterIds: scene.characterIds,
            locationId: scene.locationId ?? undefined,
            synopsis: scene.synopsis ?? undefined,
            screenplay: draft.draft,
          })
          screenplaysDrafted++
        } catch (err) {
          push('Screenplay', `Cena "${scene.title}": ${(err as Error).message}`, false)
        }
      }
      push('Roteiros', `${screenplaysDrafted}/${scenes.length} cenas roteirizadas (os demais episódios seguem no Producer Agent).`)
    }
    progress(95)

    // ---- 6. Mark the brief adapted -----------------------------------------
    writeFileSync(briefPath, JSON.stringify({ ...stored, adapted: true }, null, 2), 'utf8')
    push('Documento', 'Marcado como adaptado — o dossiê refletirá o material desde a geração.')
    progress(100)

    this.deps.logger.info('AI', 'Document adapted into project', {
      project: ctx.summary.name,
      episodes: createdEpisodes.length,
    })
    return {
      bibleDrafted,
      charactersCreated: createdCast.length,
      scenesCreated,
      screenplaysDrafted,
      shotsCreated: 0,
      framesGenerated: 0,
      timelinesBuilt: 0,
      episodeTitle: firstEpisode?.title ?? '',
      steps,
    }
  }

  // -------------------------------------------------- v0.15: notes + dossier

  /**
   * Analyzes the user's imported story notes (BEFORE a project exists) and
   * returns a professional planning read: title, medium, premise, episode
   * estimates, cast seeds, improvements, risks and commercial notes.
   * Works without an open project — the New Project flow depends on it.
   */
  async analyzeStoryNotes(
    notesText: string,
    context?: {
      medium?: string
      demographic?: string
      seasonCount?: number
      targetAudience?: string
      inspirations?: string
      setting?: string
      endingVision?: string
    },
  ): Promise<import('@mirai/shared').StoryNotesAnalysis> {
    if (notesText.trim().length < 40) {
      throw new MiraiError('VALIDATION_ERROR', 'The imported notes are too short for a meaningful analysis.')
    }
    const excerpt = notesText.slice(0, 24_000)
    const authorLines = [
      context?.medium ? `MATÉRIA ESCOLHIDA PELO AUTOR: ${context.medium}` : '',
      context?.demographic ? `DEMOGRAFIA DECLARADA: ${context.demographic}` : '',
      context?.seasonCount ? `TEMPORADAS PLANEJADAS PARA A IP: ${context.seasonCount}` : '',
      context?.targetAudience ? `PÚBLICO-ALVO DECLARADO: ${context.targetAudience}` : '',
      context?.inspirations ? `INSPIRAÇÕES DECLARADAS: ${context.inspirations}` : '',
      context?.setting ? `MUNDO/ÉPOCA DECLARADO: ${context.setting}` : '',
      context?.endingVision ? `DESEJO DE DESFECHO DO AUTOR: ${context.endingVision}` : '',
    ].filter(Boolean)
    const authorBlock = authorLines.length > 0 ? `\n\nAUTHOR DECLARATIONS (honor these):\n${authorLines.join('\n')}\n` : ''
    return this.chatJsonCore(
      `You are the head of development of a professional anime/manga studio. The user sent REAL story notes (imported from their documents). Read them like a commercial publisher evaluating a submission, then return a professional planning analysis. Keep the JSON TIGHT — complete, concise sentences; never leave the JSON unclosed.${authorBlock}\n\nNOTES BEGIN\n${excerpt}\nNOTES END\n\nReturn JSON: { titleSuggestion (marketable title in the notes' language, max 120 chars), medium (ANIME, MANGA, LIGHT_NOVEL, NOVEL, WEBTOON or OTHER), premise (2-4 sentences, the core conflict), synopsis (1-2 paragraphs for a pitch document), tone, suggestedAudience, contentRating (ALL, 7+, 13+, 16+ or 18+ — infer conservatively; only 18+ if the notes are explicitly adult), genres (1-8 anime-taxonomy tags like Drama, Isekai, School, Romance), themes (1-8), estimatedEpisodes (professional planning estimate per season), estimatedSeasons (how many seasons/arcs the material supports as a full IP), estimatedPagesPerEpisode (manga/webtoon pages per chapter; 0 for anime), characterSeeds (up to 12: { name, role, brief } — only characters the notes support), locationSeeds (up to 10), improvements (2-10 concrete, professional sentences — structure, stakes, marketability), risks (0-8 commercial/structural risks), commercialNotes (positioning + monetization read, 1-2 paragraphs) }.\nGround EVERYTHING in the notes — never invent plot the notes don't support; suggest improvements, don't write the story.`,
      StoryNotesAnalysis,
      0.4,
    )
  }

  /**
   * Generates the AI-enriched strategic sections of the Project Dossier from
   * the REAL project data. Each section is multi-paragraph professional
   * prose — the dossier renders 30-45+ A4 pages with these.
   */
  async dossierAiSections(
    data: DossierData,
    reportProgress: (pct: number) => void = () => {},
    signal?: AbortSignal,
  ): Promise<DossierAiSections> {
    const about = [
      `TÍTULO: ${data.title}`,
      `MATÉRIA/FORMATO: ${data.medium}`,
      `CLASSIFICAÇÃO: ${data.contentRating}`,
      `GÊNEROS: ${data.genres.join(', ') || '—'}`,
      `EPISÓDIOS PLANEJADOS: ${data.plannedEpisodes ?? 'a definir'}`,
      `DESCRIÇÃO: ${data.description || '—'}`,
      `PREMISSA: ${data.storyBible.premise ?? '—'}`,
      `TEMAS: ${data.storyBible.themes ?? '—'}`,
      `TOM: ${data.storyBible.tone ?? '—'}`,
      `ELENCO (${data.characters.length}): ${data.characters.map((c) => `${c.name} (${c.role})`).join('; ') || '—'}`,
      `EPISÓDIOS CRIADOS: ${data.episodes.length}`,
      `ESTADO DE PRODUÇÃO: ${data.shotsCount} shots, ${data.mediaCount} ativos, QC ${data.qc.errors}e/${data.qc.warnings}a/${data.qc.infos}i`,
    ].join('\n')

    const section = async (schemaName: string, shape: string, temperature: number): Promise<string> => {
      if (signal?.aborted) throw new MiraiError('CANCELLED', 'Dossier aborted.')
      const raw = await this.chatJsonCore(
        `You are a senior commercial analyst of a professional studio, writing strategic sections of a PROJECT DOSSIER (a formal pitch/planning document for producers, distributors and funders). Project data:\n\n${about}\n\nWrite the "${schemaName}" section. Return JSON: { text: string } where text is 3-5 paragraphs of dense, professional, commercial-grade prose in Brazilian Portuguese (no bullet lists, no headers inside — flowing paragraphs only). ${shape}`,
        zSectionText,
        temperature,
      )
      return raw.text
    }

    reportProgress(5)
    const executiveSummary = await section('Sumário executivo', 'Cover: what the work is, its identity and the single strongest commercial argument; the state of production; what this dossier demonstrates. End with the immediate next step recommendation.', 0.4)
    reportProgress(25)
    const marketPositioning = await section('Posicionamento de mercado', 'Define the exact market segment, the competitive differentiation with 2-4 verifiable points grounded in the project data, and the primary/secondary audience.', 0.4)
    reportProgress(45)
    const monetization = await section('Modelo de monetização', 'Revenue streams ranked by realistic priority for this format (distribution, licensing, merchandise, derived works), each with a one-line justification.', 0.4)
    reportProgress(60)
    const commercialStrategy = await section('Plano comercial integral', 'Three horizons (immediate, 12-18 months, 24-36 months): festivals/pitch, distribution, franchise expansion. Concrete actions per horizon, referencing the project real state.', 0.4)
    reportProgress(75)
    const legalRaw = await this.chatJsonCore(
      `You are a legal-savvy production analyst writing the "Notas jurídicas específicas do projeto" section of a Brazilian project dossier. Project data:\n\n${about}\n\nReturn JSON: { text } — 2-4 paragraphs in pt-BR about: titularidade/cadeia de direitos da obra original, recomendações de registro (LDA 9.610/98), contratos (cessões por escrito LDA art. 33, imagem/voz), proteção de dados (LGPD) e verificação de marca do título. Grounded in the project's real data; include the disclaimer attitude that this is planning documentation, not formal legal advice.`,
      zSectionText,
      0.3,
    )
    reportProgress(85)
    const lists = await this.chatJsonCore(
      `You are the head of production of a professional studio writing planning lists for a project dossier. Project data:\n\n${about}\n\nReturn JSON: { riskRegister: string[] (3-8 concrete commercial/structural risks, each with its mitigation in the same sentence), roadmap: string[] (4-8 actionable steps in chronological tractions, each naming a concrete deliverable), improvements: string[] (3-8 concrete professional improvements to the project as it stands) }. Brazilian Portuguese, one sentence per item.`,
      zDossierLists,
      0.4,
    )
    reportProgress(95)
    return {
      executiveSummary,
      commercialStrategy,
      marketPositioning,
      monetization,
      legalNotes: legalRaw.text,
      riskRegister: lists.riskRegister,
      roadmap: lists.roadmap,
      improvements: lists.improvements,
    }
  }
}

/** Dossier AI section shapes (validated model outputs). */
const zSectionText = {
  safeParse: (v: unknown) => {
    const ok = typeof v === 'object' && v !== null && typeof (v as { text?: unknown }).text === 'string' && (v as { text: string }).text.length > 80
    return ok
      ? { success: true as const, data: v as { text: string } }
      : { success: false as const, error: { issues: [{ message: 'Expected { text } with substantial content.', path: [] }] } }
  },
} satisfies { safeParse: (v: unknown) => { success: true; data: { text: string } } | { success: false; error: { issues: Array<{ message: string; path: (string | number)[] }> } } }

const zDossierLists = {
  safeParse: (v: unknown) => {
    const o = v as { riskRegister?: unknown; roadmap?: unknown; improvements?: unknown }
    const arr = (x: unknown): x is string[] =>
      Array.isArray(x) && x.every((i) => typeof i === 'string' && i.length > 8) && x.length > 0
    const ok = arr(o.riskRegister) && arr(o.roadmap) && arr(o.improvements)
    return ok
      ? { success: true as const, data: { riskRegister: o.riskRegister as string[], roadmap: o.roadmap as string[], improvements: o.improvements as string[] } }
      : { success: false as const, error: { issues: [{ message: 'Expected riskRegister/roadmap/improvements string arrays.', path: [] }] } }
  },
} satisfies { safeParse: (v: unknown) => { success: true; data: { riskRegister: string[]; roadmap: string[]; improvements: string[] } } | { success: false; error: { issues: Array<{ message: string; path: (string | number)[] }> } } }

/** Reads a boolean flag from an error's free-form details. */
function errorFlag(err: MiraiError, key: string): boolean {
  const details = err.details
  if (!details || typeof details !== 'object') return false
  return (details as Record<string, unknown>)[key] === true
}

/** The file extension of an audio mime type (for the FFmpeg concat). */
function audioExtension(mime: string): string {
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3'
  if (mime.includes('wav') || mime.includes('x-wav')) return 'wav'
  if (mime.includes('ogg')) return 'ogg'
  if (mime.includes('mp4') || mime.includes('aac')) return 'm4a'
  if (mime.includes('flac')) return 'flac'
  return 'bin'
}

/** '1344x768' → { width: 1344, height: 768 } (fallback: 16:9). */
function parseSize(size: string): { width: number; height: number } {
  const match = /^(\d{2,5})x(\d{2,5})$/.exec(size.trim())
  if (!match) return { width: 1344, height: 768 }
  return { width: Number(match[1]), height: Number(match[2]) }
}

/** '1920x1080' → '1080p' (the resolution tier the media vendors publish). */
function sizeToResolution(size: string): string {
  const { height } = parseSize(size)
  if (height >= 2160) return '4k'
  if (height >= 1440) return '2k'
  if (height >= 1080) return '1080p'
  if (height >= 720) return '720p'
  return '480p'
}

/** The real network transport, bound once (Electron main has global fetch). */
function globalFetch() {
  return (url: string, init: Parameters<typeof fetch>[1] & { method: 'GET' | 'POST' }) =>
    fetch(url, init as never)
}
