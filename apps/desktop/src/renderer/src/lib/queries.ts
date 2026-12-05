/**
 * TanStack Query hooks over the typed IPC client. Loading / error / empty
 * states come for free — every module uses these instead of manual state.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ProjectBriefInput } from '@mirai/shared'
import {
  type AppSettingsPatch,
  type AssetRecord,
  type MediaTrack,
  type BackupInfo,
  type CharacterInput,
  type CharacterRecord,
  type EpisodeInput,
  type EpisodeRecord,
  type EpisodeWithStats,
  type HealthReport,
  type JobRecord,
  type LocationInput,
  type LocationRecord,
  type LogEntry,
  type OpenedProject,
  type ProjectConfig,
  type ProjectSummary,
  type PromptInput,
  type PromptRecord,
  type SceneInput,
  type SceneRecord,
  type ShotInput,
  type ShotRecord,
  type StoryBible as StoryBibleType,
  type StyleBible as StyleBibleType,
} from '@mirai/shared'
import { invoke } from './ipc'

export const queryKeys = {
  projects: (includeArchived: boolean) => ['projects', includeArchived] as const,
  currentProject: ['project', 'current'] as const,
  settings: ['settings'] as const,
  health: ['health'] as const,
  jobs: ['jobs'] as const,
  logs: (q: { level?: string; category?: string; search?: string }) => ['logs', q] as const,
  credentials: ['credentials', 'status'] as const,
  backups: (projectId: string) => ['backups', projectId] as const,
  marketplace: ['marketplace', 'catalog'] as const,
  edgeVoices: (locale?: string) => ['edge', 'voices', locale ?? 'all'] as const,
}

export const creativeKeys = {
  bible: ['story-bible'] as const,
  characters: ['characters'] as const,
  locations: ['locations'] as const,
  episodes: ['episodes'] as const,
  scenes: (episodeId: string) => ['scenes', episodeId] as const,
  prompts: ['prompts'] as const,
  shots: (sceneId: string) => ['shots', sceneId] as const,
  styleBible: ['style-bible'] as const,
  aiModels: (force: boolean) => ['ai', 'models', force] as const,
}

// ---------------------------------------------------------------- projects

export function useProjects(includeArchived: boolean) {
  return useQuery({
    queryKey: queryKeys.projects(includeArchived),
    queryFn: () => invoke('projects:list', { includeArchived }).then((r) => r.projects),
  })
}

/**
 * O catálogo do "site" (o servidor de publicação configurado).
 *
 * A seção Hentai lista TUDO o que está no site — não só os projetos locais.
 * Quando não há servidor configurado/alcançável, a query falha de propósito
 * e a UI mostra apenas as produções locais (sem fingir catálogo vazio).
 */
export function useServerCatalog(enabled: boolean) {
  return useQuery({
    queryKey: ['server-catalog'],
    queryFn: () => invoke('server:browse'),
    enabled,
    retry: 1,
    staleTime: 60_000,
  })
}

export function useCurrentProject() {
  return useQuery({
    queryKey: queryKeys.currentProject,
    queryFn: () => invoke('projects:current').then((r) => r.project),
  })
}

export function useOpenProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (path: string) => invoke('projects:open', { path }).then((r) => r.project),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.currentProject })
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs })
    },
  })
}

export function useCreateProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      name: string
      description?: string
      dir: string
      config: ProjectConfig
      brief?: ProjectBriefInput
    }) => invoke('projects:create', input).then((r) => r.project),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['projects'] }),
  })
}

export function useCloseProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => invoke('projects:close'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.currentProject })
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs })
    },
  })
}

export function useProjectAction() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (action: {
      kind:
        | 'duplicate'
        | 'archive'
        | 'restore'
        | 'removeFromList'
        | 'revealInFolder'
        | 'backup'
      id: string
    }) => {
      const channel = `projects:${action.kind}` as const
      return invoke(channel, { id: action.id })
    },
    onSuccess: (_data, action) => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
      if (action.kind === 'backup') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.backups(action.id) })
      }
    },
  })
}

/**
 * DELETES THE PROJECT FOREVER — folder, database, assets, exports (the
 * dossier included) and backups. The answer carries the erase report
 * (files + bytes), which the UI shows right after.
 */
export function useDeleteProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => invoke('projects:delete', { id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.currentProject })
      void queryClient.invalidateQueries({ queryKey: queryKeys.backups('none') })
    },
  })
}

export function useUpdateProjectConfig() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (config: ProjectConfig) =>
      invoke('projects:updateConfig', { config }).then((r) => r.manifest),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.currentProject })
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
  })
}

export function useValidateProject() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => invoke('projects:validate').then((r) => r.jobId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.jobs }),
  })
}

// ---------------------------------------------------------------- backups

export function useBackups(projectId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.backups(projectId ?? 'none'),
    queryFn: () => invoke('projects:listBackups', { id: projectId! }).then((r) => r.backups),
    enabled: projectId !== undefined,
  })
}

export function useBackupActions(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (action: { kind: 'restoreBackup' | 'deleteBackup'; backupId: string }) =>
      invoke(`projects:${action.kind}` as 'projects:restoreBackup', {
        id: projectId,
        backupId: action.backupId,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.backups(projectId) }),
  })
}

// ---------------------------------------------------------------- settings

export function useProfile() {
  return useQuery({
    queryKey: ['profile'] as const,
    queryFn: () => invoke('profile:get', {}),
    staleTime: 60_000,
  })
}

/** The public card — safe to render anywhere (no internal ids). */
export function useProfileCard() {
  return useQuery({
    queryKey: ['profile', 'card'] as const,
    queryFn: () => invoke('profile:card', {}),
    staleTime: 60_000,
  })
}

export function useSettings() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: () => invoke('settings:get').then((r) => r.settings),
  })
}

export function useUpdateSettings() {
  const queryClient = useQueryClient()
  return useMutation({
    // SECTION PATCH: send ONLY the sections being changed — never a full
    // stale object (it would clobber license/mature/session state).
    mutationFn: (patch: AppSettingsPatch) =>
      invoke('settings:update', { settings: patch }).then((r) => r.settings),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.settings }),
  })
}

// ------------------------------------------------------------------- Edge TTS

/**
 * The keyless neural voice catalog (v2.1). `ok: false` is a REAL answer —
 * the UI shows the reason instead of an empty picker that looks like a bug.
 */
export function useEdgeVoices(locale?: string) {
  return useQuery({
    queryKey: queryKeys.edgeVoices(locale),
    queryFn: () => invoke('ai:edgeVoices', { locale }),
    staleTime: 10 * 60_000, // the catalog changes on Microsoft's schedule, not the user's
    retry: false,
  })
}

// ---------------------------------------------------------------- credentials

export function useCredentialsStatus() {
  return useQuery({
    queryKey: queryKeys.credentials,
    queryFn: () => invoke('credentials:status').then((r) => r.credentials),
  })
}

export function useSetCredential() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { key: import('@mirai/shared').CredentialKey; value: string }) =>
      invoke('credentials:set', input).then((r) => r.secure),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.credentials })
      // A new key can turn a provider from "needs a key" into "ready".
      void queryClient.invalidateQueries({ queryKey: queryKeys.marketplace })
    },
  })
}

// ---------------------------------------------------------------- marketplace

/** The AI Marketplace catalog: curated provider cards + live model lists. */
export function useMarketplaceCatalog() {
  return useQuery({
    queryKey: queryKeys.marketplace,
    queryFn: () => invoke('marketplace:catalog'),
    // The vendors' catalogs change slowly — no need to hammer them.
    staleTime: 5 * 60_000,
  })
}

/**
 * Preflight for the LOCAL backend — the answer to "will my machine die trying
 * this?". Asked BEFORE the user clicks generate, so an unusable GPU is
 * diagnosed now and not after an hour of a frozen laptop.
 *
 * Only polled when the local protocol is actually selected, so the hook is
 * inert for cloud users.
 */
export function useLocalPreflight(capability: 'image' | 'video', enabled: boolean) {
  return useQuery({
    queryKey: ['local', 'preflight', capability] as const,
    queryFn: () => invoke('local:preflight', { capability }),
    enabled,
    // VRAM does not change while the app runs; re-check only on refetch.
    staleTime: 60_000,
    retry: false,
  })
}

/**
 * THE ONE-CLICK EPISODE: fills the IP form, presses one button, gets one real
 * episode (create slot → Producer Agent → assembly). One job, so an
 * interruption parks it and the resume only finishes what is missing.
 */
export function useAutoEpisode() {
  return useMutation({
    mutationFn: (input: {
      idea: string
      season?: number
      targetMinutes?: number
      generateFrames: boolean
      assemble: boolean
    }) => invoke('ai:autoEpisode', input).then((r) => r.jobId),
  })
}

/** Applies a provider card (or a live model) to the real settings. */
export function useApplyMarketplaceProvider() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { providerId: string; model?: string }) =>
      invoke('marketplace:apply', input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      void queryClient.invalidateQueries({ queryKey: queryKeys.credentials })
      void queryClient.invalidateQueries({ queryKey: queryKeys.marketplace })
    },
  })
}

export function useClearCredential() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (key: 'openrouter' | 'nvidia' | 'image') => invoke('credentials:clear', { key }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.credentials }),
  })
}

// ---------------------------------------------------------------- jobs

export function useJobs() {
  return useQuery({
    queryKey: queryKeys.jobs,
    queryFn: () => invoke('jobs:list').then((r) => r.jobs as JobRecord[]),
  })
}

export function useJobActions() {
  const queryClient = useQueryClient()
  return useMutation<
    number | { ok: boolean },
    Error,
    { kind: 'retry' | 'cancel' | 'resumeInterrupted' | 'discardInterrupted'; id?: string }
  >({
    mutationFn: async (action) => {
      if (action.kind === 'resumeInterrupted') {
        return invoke('jobs:resumeInterrupted').then((r) => r.resumed)
      }
      if (action.kind === 'discardInterrupted') {
        return invoke('jobs:discardInterrupted').then((r) => r.discarded)
      }
      return invoke(`jobs:${action.kind}` as 'jobs:retry', { id: action.id! })
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.jobs }),
  })
}

// ---------------------------------------------------------------- logs

export function useLogs(query: { level?: string; category?: string; search?: string }) {
  return useQuery({
    queryKey: queryKeys.logs(query),
    queryFn: () =>
      invoke('logs:recent', { limit: 300, ...query }).then((r) => r.entries as LogEntry[]),
  })
}

// ---------------------------------------------------------------- system

export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: () => invoke('system:health').then((r) => r.health as HealthReport),
  })
}

// ---------------------------------------------------------------- Story Bible

export function useStoryBible() {
  return useQuery({
    queryKey: creativeKeys.bible,
    queryFn: () => invoke('story-bible:get').then((r) => r.bible),
  })
}

export function useUpdateStoryBible() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (bible: StoryBibleType) =>
      invoke('story-bible:update', { bible }).then((r) => r.bible),
    onSuccess: (bible) => queryClient.setQueryData(creativeKeys.bible, bible),
  })
}

// ---------------------------------------------------------------- Characters

export function useCharacters() {
  return useQuery({
    queryKey: creativeKeys.characters,
    queryFn: () => invoke('characters:list').then((r) => r.characters as CharacterRecord[]),
  })
}

export function useCharacterMutations() {
  const queryClient = useQueryClient()
  const invalidateCreative = () => {
    void queryClient.invalidateQueries({ queryKey: creativeKeys.characters })
    void queryClient.invalidateQueries({ queryKey: ['scenes'] })
  }
  return {
    create: useMutation({
      mutationFn: (input: CharacterInput) =>
        invoke('characters:create', { input }).then((r) => r.character),
      onSuccess: invalidateCreative,
    }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: CharacterInput }) =>
        invoke('characters:update', { id, input }).then((r) => r.character),
      onSuccess: invalidateCreative,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('characters:delete', { id }).then(() => undefined),
      onSuccess: invalidateCreative,
    }),
  }
}

// ---------------------------------------------------------------- Locations

export function useLocations() {
  return useQuery({
    queryKey: creativeKeys.locations,
    queryFn: () => invoke('locations:list').then((r) => r.locations as LocationRecord[]),
  })
}

export function useLocationMutations() {
  const queryClient = useQueryClient()
  const invalidateCreative = () => {
    void queryClient.invalidateQueries({ queryKey: creativeKeys.locations })
    void queryClient.invalidateQueries({ queryKey: ['scenes'] })
  }
  return {
    create: useMutation({
      mutationFn: (input: LocationInput) =>
        invoke('locations:create', { input }).then((r) => r.location),
      onSuccess: invalidateCreative,
    }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: LocationInput }) =>
        invoke('locations:update', { id, input }).then((r) => r.location),
      onSuccess: invalidateCreative,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('locations:delete', { id }).then(() => undefined),
      onSuccess: invalidateCreative,
    }),
  }
}

// ---------------------------------------------------------------- Episodes

export function useEpisodes() {
  return useQuery({
    queryKey: creativeKeys.episodes,
    queryFn: () => invoke('episodes:list').then((r) => r.episodes as EpisodeWithStats[]),
  })
}

export function useEpisodeMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: creativeKeys.episodes })
    void queryClient.invalidateQueries({ queryKey: ['scenes'] })
  }
  return {
    create: useMutation({
      mutationFn: (input: EpisodeInput) =>
        invoke('episodes:create', { input }).then((r) => r.episode as EpisodeRecord),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: EpisodeInput }) =>
        invoke('episodes:update', { id, input }).then((r) => r.episode),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('episodes:delete', { id }).then(() => undefined),
      onSuccess: invalidate,
    }),
  }
}

// ---------------------------------------------------------------- Scenes

export function useScenes(episodeId: string | undefined) {
  return useQuery({
    queryKey: creativeKeys.scenes(episodeId ?? 'none'),
    queryFn: () =>
      invoke('scenes:list', { episodeId: episodeId! }).then((r) => r.scenes as SceneRecord[]),
    enabled: episodeId !== undefined,
  })
}

export function useSceneMutations() {
  const queryClient = useQueryClient()
  const invalidate = (episodeId?: string) => {
    if (episodeId) {
      void queryClient.invalidateQueries({ queryKey: creativeKeys.scenes(episodeId) })
    } else {
      void queryClient.invalidateQueries({ queryKey: ['scenes'] })
    }
    void queryClient.invalidateQueries({ queryKey: creativeKeys.episodes })
  }
  return {
    create: useMutation({
      mutationFn: ({ episodeId, input }: { episodeId: string; input: SceneInput }) =>
        invoke('scenes:create', { episodeId, input }).then((r) => r.scene),
      onSuccess: (_s, vars) => invalidate(vars.episodeId),
    }),
    update: useMutation({
      mutationFn: (vars: { id: string; input: SceneInput; episodeId: string }) =>
        invoke('scenes:update', { id: vars.id, input: vars.input }).then((r) => r.scene),
      onSuccess: (_s, vars) => invalidate(vars.episodeId),
    }),
    remove: useMutation({
      mutationFn: (scene: { id: string; episodeId: string }) =>
        invoke('scenes:delete', { id: scene.id }).then(() => undefined),
      onSuccess: (_s, vars) => invalidate(vars.episodeId),
    }),
    move: useMutation({
      mutationFn: (scene: { id: string; episodeId: string; direction: 'up' | 'down' }) =>
        invoke('scenes:move', { id: scene.id, direction: scene.direction }).then(() => undefined),
      onSuccess: (_s, vars) => invalidate(vars.episodeId),
    }),
  }
}

// ---------------------------------------------------------------- Prompts

export function usePrompts() {
  return useQuery({
    queryKey: creativeKeys.prompts,
    queryFn: () => invoke('prompts:list').then((r) => r.prompts as PromptRecord[]),
  })
}

export function usePromptMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => queryClient.invalidateQueries({ queryKey: creativeKeys.prompts })
  return {
    create: useMutation({
      mutationFn: (input: PromptInput) =>
        invoke('prompts:create', { input }).then((r) => r.prompt),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: PromptInput }) =>
        invoke('prompts:update', { id, input }).then((r) => r.prompt),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('prompts:delete', { id }).then(() => undefined),
      onSuccess: invalidate,
    }),
  }
}

// ---------------------------------------------------------------- AI

export function useAiStatus() {
  return useQuery({
    queryKey: ['ai', 'status'],
    queryFn: () => invoke('ai:status'),
  })
}

export function useDecisions(limit = 50) {
  return useQuery({
    queryKey: ['ai', 'decisions', limit],
    queryFn: () => invoke('ai:decisions:list', { limit }).then((r) => r.decisions),
  })
}

export function useRecordDecision() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: import('@mirai/shared').IpcRequestInput<'ai:recordDecision'>) =>
      invoke('ai:recordDecision', input).then(() => undefined),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ai', 'decisions'] }),
  })
}

export function useDraftScreenplay() {
  return useMutation({
    mutationFn: (input: { sceneId: string; guidance?: string }) =>
      invoke('ai:draftScreenplay', input),
  })
}

export function useGenerateFrame() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { shotId: string; extraPrompt?: string }) =>
      invoke('ai:generateFrame', input).then((r) => r.jobId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shots'] }),
  })
}

export function useVoiceActions() {
  const queryClient = useQueryClient()
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['shots'] })
  return {
    importVoice: useMutation({
      mutationFn: (shotId: string) =>
        invoke('media:importVoice', { shotId }).then((r) => r.asset as AssetRecord),
      onSuccess: invalidate,
    }),
    clearVoice: useMutation({
      mutationFn: (vars: { shotId: string }) =>
        invoke('shots:clearVoice', { shotId: vars.shotId }).then(() => undefined),
      onSuccess: invalidate,
    }),
  }
}

export function useAiModels(force = false) {
  return useQuery({
    queryKey: creativeKeys.aiModels(force),
    queryFn: () => invoke('ai:models', { force }),
    staleTime: force ? 0 : 5 * 60 * 1000,
    retry: 0,
  })
}

export function copyText(text: string): Promise<void> {
  return invoke('system:copyText', { text }).then(() => undefined)
}

export type { OpenedProject, ProjectSummary, BackupInfo }

// ---------------------------------------------------------------- Storyboard

export function useShots(sceneId: string | undefined) {
  return useQuery({
    queryKey: creativeKeys.shots(sceneId ?? 'none'),
    queryFn: () => invoke('shots:list', { sceneId: sceneId! }).then((r) => r.shots as ShotRecord[]),
    enabled: sceneId !== undefined,
  })
}

export function useShotMutations() {
  const queryClient = useQueryClient()
  const invalidate = (sceneId?: string) => {
    if (sceneId) {
      void queryClient.invalidateQueries({ queryKey: creativeKeys.shots(sceneId) })
    } else {
      void queryClient.invalidateQueries({ queryKey: ['shots'] })
    }
  }
  return {
    create: useMutation({
      mutationFn: ({ sceneId, input }: { sceneId: string; input: ShotInput }) =>
        invoke('shots:create', { sceneId, input }).then((r) => r.shot),
      onSuccess: (_s, vars) => invalidate(vars.sceneId),
    }),
    update: useMutation({
      mutationFn: (vars: { id: string; input: ShotInput; sceneId: string }) =>
        invoke('shots:update', { id: vars.id, input: vars.input }).then((r) => r.shot),
      onSuccess: (_s, vars) => invalidate(vars.sceneId),
    }),
    remove: useMutation({
      mutationFn: (shot: { id: string; sceneId: string }) =>
        invoke('shots:delete', { id: shot.id }).then(() => undefined),
      onSuccess: (_s, vars) => invalidate(vars.sceneId),
    }),
    move: useMutation({
      mutationFn: (shot: { id: string; sceneId: string; direction: 'up' | 'down' }) =>
        invoke('shots:move', { id: shot.id, direction: shot.direction }).then(() => undefined),
      onSuccess: (_s, vars) => invalidate(vars.sceneId),
    }),
    importFrame: useMutation({
      mutationFn: (shotId: string) =>
        invoke('shots:importFrame', { shotId }).then((r) => r.asset as AssetRecord),
      onSuccess: () => invalidate(),
    }),
    clearFrame: useMutation({
      mutationFn: (vars: { shotId: string; sceneId: string }) =>
        invoke('shots:clearFrame', { shotId: vars.shotId }).then(() => undefined),
      onSuccess: (_s, vars) => invalidate(vars.sceneId),
    }),
  }
}

/** Frame URL served by the main process's restricted mirai-asset:// protocol. */
export function assetUrl(assetId: string): string {
  return `mirai-asset://${assetId}/`
}

// ---------------------------------------------------------------- Style Bible

export function useStyleBible() {
  return useQuery({
    queryKey: creativeKeys.styleBible,
    queryFn: () => invoke('style-bible:get').then((r) => r.style),
  })
}

export function useUpdateStyleBible() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (style: StyleBibleType) =>
      invoke('style-bible:update', { style }).then((r) => r.style),
    onSuccess: (style) => queryClient.setQueryData(creativeKeys.styleBible, style),
  })
}

// ---------------------------------------------------------------- Media Library

export const mediaKeys = {
  all: (kind: string) => ['media', kind] as const,
  renderStatus: ['render', 'status'] as const,
}

export function useMediaLibrary(kind: string = 'all') {
  return useQuery({
    queryKey: mediaKeys.all(kind),
    queryFn: () => invoke('media:list', { kind }).then((r) => r.tracks as MediaTrack[]),
  })
}

export function useMediaMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['media'] })
  return {
    import: useMutation({
      mutationFn: (kind: 'MUSIC' | 'SFX' | 'AMBIENCE') =>
        invoke('media:import', { kind }).then((r) => r.track),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: (input: { id: string; title: string; tags?: string }) =>
        invoke('media:update', input).then((r) => r.track),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('media:delete', { id }).then(() => undefined),
      onSuccess: invalidate,
    }),
    assignToScene: useMutation({
      mutationFn: (input: { sceneId: string; mediaId: string; role: import('@mirai/shared').MediaRole; volume: number }) =>
        invoke('media:assignToScene', input).then(() => undefined),
      onSuccess: invalidate,
    }),
    removeFromScene: useMutation({
      mutationFn: (input: { sceneId: string; mediaId: string }) =>
        invoke('media:removeFromScene', input).then(() => undefined),
      onSuccess: invalidate,
    }),
    reveal: useMutation({
      mutationFn: (id: string) => invoke('media:reveal', { id }).then(() => undefined),
    }),
  }
}

export function useRenderOutputs() {
  return useQuery({
    queryKey: ['render', 'outputs'],
    queryFn: () =>
      invoke('render:outputs').then((r) => r.outputs as import('@mirai/shared').RenderOutput[]),
  })
}

export function useRenderMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['render', 'outputs'] })
    void queryClient.invalidateQueries({ queryKey: queryKeys.jobs })
  }
  return {
    renderScene: useMutation({
      mutationFn: (
      input: { sceneId: string; presetId?: string; quality?: 'PREVIEW' | 'MASTER' | 'CINEMA' },
    ) =>
        invoke('render:scene', input).then((r) => r.jobId),
      onSuccess: invalidate,
    }),
    renderEpisode: useMutation({
      mutationFn: (
      input: { episodeId: string; presetId?: string; quality?: 'PREVIEW' | 'MASTER' | 'CINEMA' },
    ) =>
        invoke('render:episode', input).then((r) => r.jobId),
      onSuccess: invalidate,
    }),
    revealOutput: useMutation({
      mutationFn: (path: string) => invoke('render:revealOutput', { path }).then(() => undefined),
    }),
    deleteOutput: useMutation({
      mutationFn: (path: string) => invoke('render:deleteOutput', { path }).then(() => undefined),
      onSuccess: invalidate,
    }),
  }
}

export function useRenderStatus() {
  return useQuery({
    queryKey: mediaKeys.renderStatus,
    queryFn: () => invoke('render:status'),
    staleTime: 60_000,
  })
}

/**
 * CAMERA-MOTION CLIP (v2.1) — the free motion path: the shot's storyboard
 * frame + the shot's own camera movement → a real MP4 through FFmpeg, no
 * provider/key/GPU. Reads the shot's camera movement on the main side, so
 * the button executes exactly what the user set on the shot.
 */
export function useRenderCameraClip() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      shotId: string
      amount?: number
      presetId?: string
      quality?: 'PREVIEW' | 'MASTER' | 'CINEMA'
    }) => invoke('render:cameraClip', input).then((r) => r.jobId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.jobs }),
  })
}

export function useRenderShot() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (shotId: string) => invoke('render:shot', { shotId }).then((r) => r.jobId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.jobs }),
  })
}

// ---------------------------------------------------------------- timeline (Phase 5)

export const timelineKeys = {
  timeline: (sceneId: string) => ['timeline', sceneId] as const,
  keyframes: (targetType: string, targetId: string, param?: string) =>
    ['keyframes', targetType, targetId, param ?? 'all'] as const,
}

export function useTimeline(sceneId: string | undefined) {
  return useQuery({
    queryKey: timelineKeys.timeline(sceneId ?? 'none'),
    queryFn: () =>
      invoke('timeline:get', { sceneId: sceneId! }).then(
        (r) => r.timeline as import('@mirai/shared').TimelineBundle,
      ),
    enabled: sceneId !== undefined,
  })
}

export function useTimelineMutations(sceneId: string | undefined) {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['timeline'] })
    void queryClient.invalidateQueries({ queryKey: ['keyframes'] })
  }
  return {
    build: useMutation({
      mutationFn: (reset: boolean) =>
        invoke('timeline:build', { sceneId: sceneId!, reset }).then((r) => r.timeline),
      onSuccess: invalidate,
    }),
    reset: useMutation({
      mutationFn: () => invoke('timeline:reset', { sceneId: sceneId! }).then(() => undefined),
      onSuccess: invalidate,
    }),
    trackCreate: useMutation({
      mutationFn: (input: { kind: import('@mirai/shared').TrackKind; name?: string }) =>
        invoke('timeline:trackCreate', { sceneId: sceneId!, ...input }).then((r) => r.track),
      onSuccess: invalidate,
    }),
    trackUpdate: useMutation({
      mutationFn: (input: { id: string; patch: import('@mirai/shared').TrackPatch }) =>
        invoke('timeline:trackUpdate', input).then((r) => r.track),
      onSuccess: invalidate,
    }),
    trackDelete: useMutation({
      mutationFn: (id: string) => invoke('timeline:trackDelete', { id }).then(() => undefined),
      onSuccess: invalidate,
    }),
    trackMove: useMutation({
      mutationFn: (input: { id: string; toIndex: number }) =>
        invoke('timeline:trackMove', input).then(() => undefined),
      onSuccess: invalidate,
    }),
    clipCreate: useMutation({
      mutationFn: (input: import('@mirai/shared').ClipCreateInput) =>
        invoke('timeline:clipCreate', input).then((r) => r.clip),
      onSuccess: invalidate,
    }),
    clipUpdate: useMutation({
      mutationFn: (input: { id: string; patch: import('@mirai/shared').ClipPatch }) =>
        invoke('timeline:clipUpdate', input).then((r) => r.clip),
      onSuccess: invalidate,
    }),
    clipMove: useMutation({
      mutationFn: (input: { id: string; toTrackId?: string; startSec: number }) =>
        invoke('timeline:clipMove', input).then((r) => r.clip),
      onSuccess: invalidate,
    }),
    clipSplit: useMutation({
      mutationFn: (input: { id: string; atSec: number }) =>
        invoke('timeline:clipSplit', input).then((r) => ({ left: r.left, right: r.right })),
      onSuccess: invalidate,
    }),
    clipDelete: useMutation({
      mutationFn: (input: { id: string; ripple: boolean }) =>
        invoke('timeline:clipDelete', input).then(() => undefined),
      onSuccess: invalidate,
    }),
    markerCreate: useMutation({
      mutationFn: (input: { atSec: number; label: string }) =>
        invoke('timeline:markerCreate', { sceneId: sceneId!, ...input }).then((r) => r.marker),
      onSuccess: invalidate,
    }),
    markerDelete: useMutation({
      mutationFn: (id: string) => invoke('timeline:markerDelete', { id }).then(() => undefined),
      onSuccess: invalidate,
    }),
  }
}

export function useKeyframes(
  targetType: import('@mirai/shared').KeyframeTarget,
  targetId: string | undefined,
  param?: string,
) {
  return useQuery({
    queryKey: timelineKeys.keyframes(targetType, targetId ?? 'none', param),
    queryFn: () =>
      invoke('timeline:keyframeList', {
        targetType,
        targetId: targetId!,
        param,
      }).then((r) => r.keyframes as import('@mirai/shared').KeyframeRecord[]),
    enabled: targetId !== undefined,
  })
}

export function useSceneKeyframes(sceneId: string | undefined) {
  return useQuery({
    queryKey: ['keyframes', 'scene', sceneId ?? 'none'],
    queryFn: () =>
      invoke('timeline:keyframesForScene', { sceneId: sceneId! }).then(
        (r) => r.keyframes as import('@mirai/shared').KeyframeRecord[],
      ),
    enabled: sceneId !== undefined,
  })
}

export function useKeyframeMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['keyframes'] })
    void queryClient.invalidateQueries({ queryKey: ['timeline'] })
  }
  return {
    upsert: useMutation({
      mutationFn: (keyframe: import('@mirai/shared').KeyframeInput) =>
        invoke('timeline:keyframeUpsert', { keyframe }).then((r) => r.keyframe),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('timeline:keyframeDelete', { id }).then(() => undefined),
      onSuccess: invalidate,
    }),
  }
}

// ---------------------------------------------------------------- production (Phase 7)

export const productionKeys = {
  tasks: (status?: string) => ['tasks', status ?? 'all'] as const,
  crew: ['crew'] as const,
  approvals: (entityType?: string, entityId?: string) =>
    ['approvals', entityType ?? 'all', entityId ?? 'all'] as const,
  versions: (entityType: string, entityId: string) => ['versions', entityType, entityId] as const,
  qc: ['qc'] as const,
  analytics: ['analytics'] as const,
}

export function useTasks(status?: import('@mirai/shared').TaskStatus) {
  return useQuery({
    queryKey: productionKeys.tasks(status),
    queryFn: () =>
      invoke('tasks:list', status ? { status } : {}).then(
        (r) => r.tasks as import('@mirai/shared').TaskRecord[],
      ),
  })
}

export function useTaskMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['tasks'] })
    void queryClient.invalidateQueries({ queryKey: productionKeys.analytics })
  }
  return {
    create: useMutation({
      mutationFn: (input: import('@mirai/shared').TaskCreateInput) =>
        invoke('tasks:create', input).then((r) => r.task),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: (input: { id: string; patch: import('@mirai/shared').TaskPatch }) =>
        invoke('tasks:update', input).then((r) => r.task),
      onSuccess: invalidate,
    }),
    setStatus: useMutation({
      mutationFn: (input: { id: string; status: import('@mirai/shared').TaskStatus }) =>
        invoke('tasks:setStatus', input).then((r) => r.task),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('tasks:delete', { id }).then(() => undefined),
      onSuccess: invalidate,
    }),
  }
}

export function useCrew() {
  return useQuery({
    queryKey: productionKeys.crew,
    queryFn: () =>
      invoke('crew:list').then((r) => r.members as import('@mirai/shared').CrewMember[]),
  })
}

export function useCrewMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: productionKeys.crew })
    void queryClient.invalidateQueries({ queryKey: ['tasks'] })
  }
  return {
    create: useMutation({
      mutationFn: (input: { name: string; role: import('@mirai/shared').CrewRole }) =>
        invoke('crew:create', input).then((r) => r.member),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('crew:delete', { id }).then(() => undefined),
      onSuccess: invalidate,
    }),
  }
}

export function useApprovals(entityType?: import('@mirai/shared').ApprovalEntityType, entityId?: string) {
  return useQuery({
    queryKey: productionKeys.approvals(entityType, entityId),
    queryFn: () =>
      invoke('approvals:log', entityType ? { entityType, entityId } : {}).then(
        (r) => r.events as import('@mirai/shared').ApprovalEvent[],
      ),
  })
}

export function useApprovalTransition() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      entityType: import('@mirai/shared').ApprovalEntityType
      entityId: string
      toStatus: string
      note?: string
      actorName?: string
    }) => invoke('approvals:transition', input).then((r) => r.event),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['approvals'] })
      void queryClient.invalidateQueries({ queryKey: ['characters'] })
      void queryClient.invalidateQueries({ queryKey: ['locations'] })
      void queryClient.invalidateQueries({ queryKey: ['scenes'] })
      void queryClient.invalidateQueries({ queryKey: ['shots'] })
      void queryClient.invalidateQueries({ queryKey: ['episodes'] })
      void queryClient.invalidateQueries({ queryKey: ['timeline'] })
      void queryClient.invalidateQueries({ queryKey: productionKeys.analytics })
    },
  })
}

export function useVersions(entityType: import('@mirai/shared').VersionableEntityType, entityId: string | undefined) {
  return useQuery({
    queryKey: productionKeys.versions(entityType, entityId ?? 'none'),
    queryFn: () =>
      invoke('versions:list', { entityType, entityId: entityId! }).then(
        (r) => r.versions as import('@mirai/shared').EntityVersion[],
      ),
    enabled: entityId !== undefined,
  })
}

export function useVersionMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['versions'] })
    void queryClient.invalidateQueries({ queryKey: ['characters'] })
    void queryClient.invalidateQueries({ queryKey: ['locations'] })
    void queryClient.invalidateQueries({ queryKey: ['scenes'] })
    void queryClient.invalidateQueries({ queryKey: ['shots'] })
    void queryClient.invalidateQueries({ queryKey: ['style-bible'] })
    void queryClient.invalidateQueries({ queryKey: productionKeys.analytics })
  }
  return {
    snapshot: useMutation({
      mutationFn: (input: {
        entityType: import('@mirai/shared').VersionableEntityType
        entityId: string
        label?: string
      }) => invoke('versions:snapshot', input).then((r) => r.version),
      onSuccess: invalidate,
    }),
    restore: useMutation({
      mutationFn: (versionId: string) => invoke('versions:restore', { versionId }).then((r) => r.version),
      onSuccess: invalidate,
    }),
    diff: useMutation({
      mutationFn: (input: { fromVersionId: string; toVersionId: string }) =>
        invoke('versions:diff', input).then(
          (r) => r.entries as import('@mirai/shared').VersionDiffEntry[],
        ),
    }),
  }
}

export function useQc() {
  return useQuery({
    queryKey: productionKeys.qc,
    queryFn: () => invoke('qc:run').then((r) => r.report as import('@mirai/shared').QcReport),
    staleTime: 0,
  })
}

export function useAnalytics() {
  return useQuery({
    queryKey: productionKeys.analytics,
    queryFn: () =>
      invoke('analytics:overview').then((r) => r.analytics as import('@mirai/shared').ProductionAnalytics),
  })
}

// ---------------------------------------------------------------- subtitles & Phase 8 AI (v0.8)

export const subtitleKeys = {
  list: (sceneId: string) => ['subtitles', sceneId] as const,
}

export function useSubtitles(sceneId: string | undefined) {
  return useQuery({
    queryKey: subtitleKeys.list(sceneId ?? 'none'),
    queryFn: () =>
      invoke('subtitles:list', { sceneId: sceneId! }).then(
        (r) => r.subtitles as import('@mirai/shared').SubtitleRecord[],
      ),
    enabled: sceneId !== undefined,
  })
}

export function useSubtitleMutations(sceneId: string | undefined) {
  const queryClient = useQueryClient()
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['subtitles'] })
  return {
    create: useMutation({
      mutationFn: (input: { startSec: number; endSec: number; text: string }) =>
        invoke('subtitles:create', { sceneId: sceneId!, ...input }).then((r) => r.subtitle),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: (input: {
        id: string
        patch: { startSec?: number; endSec?: number; text?: string }
      }) => invoke('subtitles:update', input).then((r) => r.subtitle),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('subtitles:delete', { id }).then(() => undefined),
      onSuccess: invalidate,
    }),
    importFile: useMutation({
      mutationFn: () =>
        invoke('subtitles:importFile', { sceneId: sceneId! }).then((r) => r.imported),
      onSuccess: invalidate,
    }),
    exportFile: useMutation({
      mutationFn: (format: 'srt' | 'vtt' | 'ass') =>
        invoke('subtitles:exportFile', { sceneId: sceneId!, format }).then((r) => r.path),
      onSuccess: invalidate,
    }),
  }
}

export function useAnalyzeScreenplay() {
  return useMutation({
    mutationFn: (sceneId: string) =>
      invoke('ai:analyzeScreenplay', { sceneId }).then((r) => r.analysis),
  })
}

export function useDirectorNotes() {
  return useMutation({
    mutationFn: (sceneId: string) => invoke('ai:directorNotes', { sceneId }).then((r) => r.notes),
  })
}

export function useContinuityCheck() {
  return useMutation({
    mutationFn: (sceneId: string) =>
      invoke('ai:continuityCheck', { sceneId }).then((r) => r.findings),
  })
}

export function useProductionReview() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (sceneId: string) =>
      invoke('ai:productionReview', { sceneId }).then((r) => r.jobId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs })
      void queryClient.invalidateQueries({ queryKey: ['ai', 'decisions'] })
    },
  })
}

export function useGenerateAllFrames() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (sceneId: string) =>
      invoke('ai:generateAllFrames', { sceneId }).then((r) => r.jobId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs })
      void queryClient.invalidateQueries({ queryKey: ['shots'] })
    },
  })
}

export function useGenerateVideo() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { shotId: string; extraPrompt?: string; seconds?: number }) =>
      invoke('ai:generateVideo', input).then((r) => r.jobId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs })
      void queryClient.invalidateQueries({ queryKey: ['shots'] })
      void queryClient.invalidateQueries({ queryKey: ['timeline'] })
    },
  })
}

// ---------------------------------------------------------------- plugins (Phase 9)

export const pluginKeys = {
  all: ['plugins'] as const,
}

export function usePlugins() {
  return useQuery({
    queryKey: pluginKeys.all,
    queryFn: () =>
      invoke('plugins:list').then((r) => r.plugins as import('@mirai/shared').PluginRecord[]),
  })
}

export function usePluginMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['plugins'] })
  }
  return {
    setEnabled: useMutation({
      mutationFn: (input: { id: string; enabled: boolean }) =>
        invoke('plugins:setEnabled', input).then((r) => r.plugin),
      onSuccess: invalidate,
    }),
    installFromFolder: useMutation({
      mutationFn: () => invoke('plugins:installFromFolder').then((r) => r.plugin),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('plugins:delete', { id }).then(() => undefined),
      onSuccess: invalidate,
    }),
    runCommand: useMutation({
      mutationFn: (input: { pluginId: string; commandId: string }) =>
        invoke('plugins:runCommand', input).then((r) => r.result),
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: ['jobs'] })
      },
    }),
  }
}

/** Applies a plugin-declared provider config into the matching Settings slot. */
export function useApplyPluginProvider() {
  const { data: settings } = useSettings()
  const updateSettings = useUpdateSettings()
  return useMutation({
    mutationFn: (input: {
      provider: import('@mirai/shared').PluginProvider
    }): Promise<'chat' | 'image' | 'video'> => {
      if (!settings) throw new Error('Settings not loaded.')
      const s = settings
      const kind = input.provider.kind
      if (kind === 'image') {
        return updateSettings
          .mutateAsync({
            ...s,
            ai: { ...s.ai, image: { ...s.ai.image, baseUrl: input.provider.baseUrl, model: input.provider.model } },
          })
          .then(() => 'image' as const)
      }
      if (kind === 'video') {
        return updateSettings
          .mutateAsync({
            ...s,
            ai: { ...s.ai, video: { ...s.ai.video, baseUrl: input.provider.baseUrl, model: input.provider.model } },
          })
          .then(() => 'video' as const)
      }
      // Chat: the nvidia slot is the generic OpenAI-compatible chat config.
      return updateSettings
        .mutateAsync({
          ...s,
          ai: {
            ...s.ai,
            chatProvider: 'nvidia',
            nvidia: { ...s.ai.nvidia, baseUrl: input.provider.baseUrl, model: input.provider.model },
          },
        })
        .then(() => 'chat' as const)
    },
  })
}

// ---------------------------------------------------------------- license, mature, blender, producer (v0.10)

export function useLicenseStatus() {
  return useQuery({
    queryKey: ['license', 'status'],
    queryFn: () => invoke('license:status').then((r) => r.status as import('@mirai/shared').LicenseStatus),
    staleTime: 30_000,
  })
}

export function useLicenseMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['license'] })
    void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
  }
  return {
    activate: useMutation({
      mutationFn: (key: string) => invoke('license:activate', { key }).then((r) => r.status),
      onSuccess: invalidate,
    }),
  }
}

export function useSetMature() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { enabled: boolean; ageConfirmed: boolean }) =>
      invoke('content:setMature', input).then((r) => r.enabled),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
  })
}

// ------------------------------------------------- notes + dossier (v0.15)

export function useImportNotes() {
  return useMutation({
    mutationFn: () => invoke('notes:importFiles').then((r) => r.import),
  })
}

export function useAnalyzeNotes() {
  return useMutation({
    mutationFn: (input: {
      notesText: string
      context?: {
        medium?: string
        demographic?: string
        seasonCount?: number
        targetAudience?: string
        inspirations?: string
        setting?: string
        endingVision?: string
      }
    }) => invoke('ai:analyzeNotes', input).then((r) => r.analysis),
  })
}

export function useGenerateDossier() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => invoke('dossier:generate').then((r) => r.jobId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs })
      void queryClient.invalidateQueries({ queryKey: ['dossier'] })
    },
  })
}

export function useAdaptNotes() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => invoke('ai:adaptNotes').then((r) => r.jobId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs })
      void queryClient.invalidateQueries({ queryKey: ['brief'] })
    },
  })
}

export function useExportEpub() {
  return useMutation({
    mutationFn: () => invoke('epub:export'),
  })
}

export function useExportDocx() {
  return useMutation({
    mutationFn: () => invoke('ln:exportDocx'),
  })
}

export function useRevealDocx() {
  return useMutation({
    mutationFn: (path: string) => invoke('ln:revealDocx', { path }),
  })
}

export function useBriefStatus() {
  return useQuery({
    queryKey: ['brief', 'status'],
    queryFn: () => invoke('brief:status'),
  })
}

export function useLastDossier() {
  return useQuery({
    queryKey: ['dossier', 'last'],
    queryFn: () => invoke('dossier:last').then((r) => r.result),
  })
}

export function useBlenderStatus() {
  return useQuery({
    queryKey: ['blender', 'status'],
    queryFn: () => invoke('blender:status'),
    staleTime: 60_000,
  })
}

export function useBlenderActions() {
  const queryClient = useQueryClient()
  return {
    attachBlend: useMutation({
      mutationFn: (shotId: string) => invoke('blender:attachBlend', { shotId }).then((r) => r.asset),
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: ['shots'] })
        void queryClient.invalidateQueries({ queryKey: ['timeline'] })
      },
    }),
    renderShot: useMutation({
      mutationFn: (shotId: string) => invoke('blender:renderShot', { shotId }).then((r) => r.jobId),
      onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.jobs }),
    }),
  }
}

export function useAutoproduce() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (options: import('@mirai/shared').AutoproduceOptions) =>
      invoke('ai:autoproduce', options).then((r) => r.jobId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.jobs }),
  })
}

// ------------------------------------- relationships + costumes + memory + usage (v0.21)

export function useRelationships() {
  return useQuery({
    queryKey: ['relationships'],
    queryFn: () => invoke('relationships:list').then((r) => r.relationships),
  })
}

export function useRelationshipMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['relationships'] })
  return {
    create: useMutation({ mutationFn: (input: import('@mirai/shared').RelationshipInput) => invoke('relationships:create', input as never).then((r) => r.relationship), onSuccess: invalidate }),
    remove: useMutation({ mutationFn: (id: string) => invoke('relationships:delete', { id }).then(() => true), onSuccess: invalidate }),
  }
}

export function useCostumes(characterId: string | undefined) {
  return useQuery({
    queryKey: ['costumes', characterId],
    queryFn: () => invoke('costumes:list', { characterId: characterId! }).then((r) => r.costumes),
    enabled: characterId !== undefined,
  })
}

export function useCostumeMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['costumes'] })
  }
  return {
    create: useMutation({
      mutationFn: (input: { characterId: string; name: string; description?: string; occasion?: string }) => invoke('costumes:create', input).then((r) => r.costume),
      onSuccess: () => invalidate(),
    }),
    remove: useMutation({
      mutationFn: (input: { id: string; characterId: string }) => invoke('costumes:delete', { id: input.id }).then(() => true),
      onSuccess: () => invalidate(),
    }),
  }
}

export function useMangaPages(episodeId: string | null | undefined) {
  return useQuery({
    queryKey: ['manga', 'pages', episodeId],
    queryFn: () => invoke('manga:pages:list', { episodeId: episodeId! }).then((r) => r.pages),
    enabled: episodeId !== undefined,
  })
}

export function useMangaPageMutations() {
  const queryClient = useQueryClient()
  const invalidate = (episodeId: string) => {
    void queryClient.invalidateQueries({ queryKey: ['manga', 'pages', episodeId] })
  }
  return {
    create: useMutation({
      mutationFn: ({ episodeId, input }: { episodeId: string; input: import('@mirai/shared').MangaPageInput }) =>
        invoke('manga:pages:create', { episodeId, input }).then((r) => r.page),
      onSuccess: (page: import('@mirai/shared').MangaPageRecord) => invalidate(page.episodeId),
    }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: import('@mirai/shared').MangaPageInput }) =>
        invoke('manga:pages:update', { id, input }).then((r) => r.page),
      onSuccess: (page: import('@mirai/shared').MangaPageRecord) => invalidate(page.episodeId),
    }),
    remove: useMutation<boolean, Error, { id: string; episodeId: string }>({
      mutationFn: (vars) => invoke('manga:pages:delete', { id: vars.id }).then(() => true),
      onSuccess: (_r, vars) => invalidate(vars.episodeId),
    }),
    move: useMutation<boolean, Error, { id: string; direction: 'up' | 'down'; episodeId: string }>({
      mutationFn: (vars) => invoke('manga:pages:move', { id: vars.id, direction: vars.direction }).then(() => true),
      onSuccess: (_r, vars) => invalidate(vars.episodeId),
    }),
  }
}

export function useMangaPanels(pageId: string | null | undefined) {
  return useQuery({
    queryKey: ['manga', 'panels', pageId],
    queryFn: () => invoke('manga:panels:list', { pageId: pageId! }).then((r) => r.panels),
    enabled: pageId !== undefined,
  })
}

export function useMangaPanelMutations() {
  const queryClient = useQueryClient()
  const invalidatePage = (pageId: string) => {
    void queryClient.invalidateQueries({ queryKey: ['manga', 'panels', pageId] })
    void queryClient.invalidateQueries({ queryKey: ['manga', 'pages'] })
  }
  return {
    create: useMutation({
      mutationFn: ({ pageId, input }: { pageId: string; input: import('@mirai/shared').MangaPanelInput }) =>
        invoke('manga:panels:create', { pageId, input }).then((r) => r.panel),
      onSuccess: (panel: import('@mirai/shared').MangaPanelRecord) => invalidatePage(panel.pageId),
    }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: import('@mirai/shared').MangaPanelInput }) =>
        invoke('manga:panels:update', { id, input }).then((r) => r.panel),
      onSuccess: (panel: import('@mirai/shared').MangaPanelRecord) => invalidatePage(panel.pageId),
    }),
    remove: useMutation<boolean, Error, { id: string; pageId: string }>({
      mutationFn: (vars) => invoke('manga:panels:delete', { id: vars.id }).then(() => true),
      onSuccess: (_r, vars) => invalidatePage(vars.pageId),
    }),
    move: useMutation<boolean, Error, { id: string; direction: 'up' | 'down'; pageId: string }>({
      mutationFn: (vars) => invoke('manga:panels:move', { id: vars.id, direction: vars.direction }).then(() => true),
      onSuccess: (_r, vars) => invalidatePage(vars.pageId),
    }),
    attachImage: useMutation({
      mutationFn: ({ id }: { id: string; pageId: string }) => invoke('manga:panels:attachImage', { id }).then((r) => r.panel),
      onSuccess: (panel: import('@mirai/shared').MangaPanelRecord) => invalidatePage(panel.pageId),
    }),
  }
}

export function useMangaScriptExport() {
  return useMutation({
    mutationFn: (episodeId: string) => invoke('manga:exportScript', { episodeId }),
  })
}

export function useMangaPackageExport() {
  return useMutation({
    mutationFn: (episodeId: string) => invoke('manga:exportPackage', { episodeId }),
  })
}

export function useMangaRevealPackage() {
  return useMutation({
    mutationFn: (episodeId: string) => invoke('manga:revealPackage', { episodeId }),
  })
}

export function useMangaProofsExport() {
  return useMutation({
    mutationFn: ({ episodeId, format }: { episodeId: string; format: 'png' | 'pdf' | 'both' }) =>
      invoke('manga:exportProofs', { episodeId, format }),
  })
}

export function useMangaAutoBoard() {
  return useMutation({
    mutationFn: ({ episodeId, panelsPerPage }: { episodeId: string; panelsPerPage?: number }) =>
      invoke('manga:autoBoard', { episodeId, panelsPerPage }),
  })
}

export function usePanelLetteringDraft() {
  return useMutation({
    mutationFn: (panelId: string) => invoke('ai:draftPanelLettering', { panelId }),
  })
}

export function useMangaRevealScript() {
  return useMutation({
    mutationFn: (episodeId: string) => invoke('manga:revealScript', { episodeId }),
  })
}

// ------------------------------------------------------------ Asset Intelligence (§14)

export function useAssetUsageHistory(assetId: string | null | undefined) {
  return useQuery({
    queryKey: ['assets', 'usage', assetId],
    queryFn: () => invoke('assets:usageHistory', { assetId: assetId! }).then((r) => r.history),
    enabled: assetId !== undefined,
  })
}

export function useAssetDependents(assetId: string | null | undefined) {
  return useQuery({
    queryKey: ['assets', 'dependents', assetId],
    queryFn: () => invoke('assets:dependents', { assetId: assetId! }).then((r) => r.dependents),
    enabled: assetId !== undefined,
  })
}

export function useAssetDependencies(assetId: string | null | undefined) {
  return useQuery({
    queryKey: ['assets', 'dependencies', assetId],
    queryFn: () => invoke('assets:dependencies', { assetId: assetId! }).then((r) => r.dependencies),
    enabled: assetId !== undefined,
  })
}

export function useAssetGraph() {
  return useQuery({
    queryKey: ['assets', 'graph'],
    queryFn: () => invoke('assets:graph', {}).then((r) => r.graph),
  })
}

export function useAssetIntelligence(assetId: string | null | undefined) {
  return useQuery({
    queryKey: ['assets', 'intelligence', assetId],
    queryFn: () => invoke('assets:intelligence', { assetId: assetId! }).then((r) => r.summary),
    enabled: assetId !== undefined,
  })
}

// ------------------------------------------------------------- Creative Experiments (§19)

export function useExperiments() {
  return useQuery({
    queryKey: ['experiments'],
    queryFn: () => invoke('experiments:list', {}).then((r) => r.experiments),
  })
}

export function useExperiment(id: string | null | undefined) {
  return useQuery({
    queryKey: ['experiments', id],
    queryFn: () => invoke('experiments:get', { id: id! }).then((r) => r.experiment),
    enabled: id !== undefined,
  })
}

export function useExperimentMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['experiments'] })
    void queryClient.invalidateQueries({ queryKey: ['shots'] })
    void queryClient.invalidateQueries({ queryKey: ['manga'] })
  }
  return {
    create: useMutation({
      mutationFn: (input: {
        name: string
        description?: string
        sourceEntityType: import('@mirai/shared').SourceEntityType
        sourceEntityId: string
      }) => invoke('experiments:create', input).then((r) => r.experiment),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('experiments:delete', { id }).then(() => true),
      onSuccess: invalidate,
    }),
  }
}

export function useExperimentVariations(experimentId: string | null | undefined) {
  return useQuery({
    queryKey: ['experiments', 'variations', experimentId],
    queryFn: () =>
      invoke('experiments:variations:list', { experimentId: experimentId! }).then(
        (r) => r.variations,
      ),
    enabled: experimentId !== undefined,
  })
}

export function useExperimentVariationMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['experiments'] })
    void queryClient.invalidateQueries({ queryKey: ['shots'] })
  }
  return {
    create: useMutation({
      mutationFn: (input: {
        experimentId: string
        variationIndex: number
        name: string
        prompt?: string
        model?: string
        assetKind: import('@mirai/shared').VariationAssetKind
        assetId?: string
        generatedBytes?: number
        score?: number
        notes?: string
      }) =>
        invoke('experiments:variations:create', input).then((r) => r.variation),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: (input: {
        id: string
        score?: number
        notes?: string
      }) => invoke('experiments:variations:update', input).then((r) => r.variation),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('experiments:variations:delete', { id }).then(() => true),
      onSuccess: invalidate,
    }),
  }
}

export function useExperimentPromote() {
  return useMutation({
    mutationFn: (input: {
      experimentId: string
      variationId: string
      targetEntityType: import('@mirai/shared').SourceEntityType
      targetEntityId: string
      targetColumn: 'frame_asset_id' | 'audio_asset_id' | 'video_asset_id' | 'blend_asset_id' | 'image_asset_id' | 'cover_asset_id'
    }) => invoke('experiments:promote', input).then((r) => r.promotion),
  })
}

export function useExperimentPromotions(experimentId: string | null | undefined) {
  return useQuery({
    queryKey: ['experiments', 'promotions', experimentId],
    queryFn: () =>
      invoke('experiments:promotions:list', { experimentId: experimentId! }).then(
        (r) => r.promotions,
      ),
    enabled: experimentId !== undefined,
  })
}

// --------------------------------------------------- Light Novel Pro (§9 slice 3)

export function useVolumes() {
  return useQuery({
    queryKey: ['lightNovel', 'volumes'],
    queryFn: () => invoke('ln:volumes:list', {}).then((r) => r.volumes),
  })
}

export function useVolumeMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['lightNovel', 'volumes'] })
    void queryClient.invalidateQueries({ queryKey: ['lightNovel', 'chapters'] })
  }
  return {
    create: useMutation({
      mutationFn: (input: {
        number: number
        title: string
        status?: 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'APPROVED' | 'FINAL'
      }) => invoke('ln:volumes:create', { input }).then((r) => r.volume),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: (input: {
        id: string
        number?: number
        title?: string
        status?: 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'APPROVED' | 'FINAL'
      }) => invoke('ln:volumes:update', { id: input.id, input: input }).then((r) => r.volume),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('ln:volumes:delete', { id }).then(() => true),
      onSuccess: invalidate,
    }),
  }
}

export function useChapters(volumeId: string | null | undefined) {
  return useQuery({
    queryKey: ['lightNovel', 'chapters', volumeId],
    queryFn: () =>
      invoke('ln:chapters:list', { volumeId: volumeId! }).then((r) => r.chapters),
    enabled: volumeId !== undefined,
  })
}

export function useChapterMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['lightNovel', 'volumes'] })
    void queryClient.invalidateQueries({ queryKey: ['lightNovel', 'chapters'] })
  }
  return {
    create: useMutation({
      mutationFn: (input: {
        volumeId: string
        number: number
        title: string
        synopsis?: string
        status?: 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'APPROVED' | 'FINAL'
        pov?: import('@mirai/shared').PovSettingInput
      }) => invoke('ln:chapters:create', { input }).then((r) => r.chapter),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: (input: {
        id: string
        volumeId?: string
        number?: number
        title?: string
        synopsis?: string
        status?: 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'APPROVED' | 'FINAL'
        pov?: import('@mirai/shared').PovSettingInput
      }) =>
        invoke('ln:chapters:update', {
          id: input.id,
          input: {
            volumeId: input.volumeId,
            number: input.number,
            title: input.title,
            synopsis: input.synopsis,
            status: input.status,
            pov: input.pov,
          },
        }).then((r) => r.chapter),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('ln:chapters:delete', { id }).then(() => true),
      onSuccess: invalidate,
    }),
  }
}

export function useScenePov(id: string | null | undefined) {
  return useQuery({
    queryKey: ['lightNovel', 'scenes', id, 'pov'],
    queryFn: () => invoke('ln:scenes:getPov', { id: id! }).then((r) => r.pov),
    enabled: id !== undefined,
  })
}

export function useScenePovMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      id: string
      povType?: import('@mirai/shared').PovType
      povCharacterId?: string
    }) =>
      invoke('ln:scenes:setPov', {
        id: input.id,
        input: {
          povType: input.povType,
          povCharacterId: input.povCharacterId,
        },
      }).then((r) => r.pov),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['lightNovel', 'scenes', variables.id, 'pov'] })
    },
  })
}

export function useMoodboard() {
  return useQuery({
    queryKey: ['moodboard'],
    queryFn: () => invoke('moodboard:list').then((r) => r.items),
  })
}

export function useMoodboardMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['moodboard'] })
  }
  return {
    attach: useMutation({
      mutationFn: () => invoke('moodboard:attach').then((r) => r.item),
      onSuccess: () => invalidate(),
    }),
    update: useMutation({
      mutationFn: (vars: { id: string; input: import('@mirai/shared').MoodboardItemInput }) =>
        invoke('moodboard:update', { id: vars.id, input: vars.input }).then((r) => r.item),
      onSuccess: () => invalidate(),
    }),
    remove: useMutation({
      mutationFn: (vars: { id: string }) => invoke('moodboard:remove', { id: vars.id }).then(() => true),
      onSuccess: () => invalidate(),
    }),
    move: useMutation({
      mutationFn: (vars: { id: string; direction: 'up' | 'down' }) =>
        invoke('moodboard:move', { id: vars.id, direction: vars.direction }).then(() => true),
      onSuccess: () => invalidate(),
    }),
  }
}

export function usePoster() {
  return useQuery({
    queryKey: ['poster'],
    queryFn: () => invoke('poster:build'),
    staleTime: 5_000,
  })
}

export function usePosterSave() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (state: import('@mirai/shared').PosterState) => invoke('poster:save', { state }).then((r) => r.state),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['poster'] })
    },
  })
}

export function usePosterExport() {
  return useMutation({
    mutationFn: () => invoke('poster:export'),
  })
}

export function usePosterReveal() {
  return useMutation({
    mutationFn: () => invoke('poster:reveal'),
  })
}

export function useTaglinesDraft() {
  return useMutation({
    mutationFn: () => invoke('ai:draftTaglines'),
  })
}

export function useTranslationList(sceneId: string | undefined) {
  return useQuery({
    queryKey: ['loc', 'translations', sceneId],
    queryFn: () => invoke('loc:translations:list', { sceneId: sceneId! }).then((r) => r.translations),
    enabled: sceneId !== undefined,
  })
}

export function useTranslationMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['loc'] })
  }
  return {
    upsert: useMutation({
      mutationFn: (vars: { sceneId: string; input: import('@mirai/shared').TranslationUpsertInput }) =>
        invoke('loc:translations:upsert', { sceneId: vars.sceneId, input: vars.input }).then((r) => r.translation),
      onSuccess: () => invalidate(),
    }),
    remove: useMutation({
      mutationFn: (vars: { sceneId: string; language: string }) =>
        invoke('loc:translations:delete', { sceneId: vars.sceneId, language: vars.language }).then(() => true),
      onSuccess: () => invalidate(),
    }),
  }
}

export function useCoverage() {
  return useQuery({
    queryKey: ['loc', 'coverage'],
    queryFn: () => invoke('loc:coverage').then((r) => r.coverage),
  })
}

export function useGlossary(language: string | undefined) {
  return useQuery({
    queryKey: ['loc', 'glossary', language ?? 'all'],
    queryFn: () =>
      invoke('loc:glossary:list', language ? { language } : {}).then((r) => r.terms),
  })
}

export function useGlossaryMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['loc', 'glossary'] })
  }
  return {
    upsert: useMutation({
      mutationFn: (input: import('@mirai/shared').GlossaryTermInput) =>
        invoke('loc:glossary:upsert', { input }).then((r) => r.term),
      onSuccess: () => invalidate(),
    }),
    remove: useMutation({
      mutationFn: (id: string) => invoke('loc:glossary:delete', { id }).then(() => true),
      onSuccess: () => invalidate(),
    }),
  }
}

export function useSceneTranslate() {
  return useMutation({
    mutationFn: (vars: { sceneId: string; language: string }) =>
      invoke('ai:translateScene', { sceneId: vars.sceneId, language: vars.language }),
  })
}

export function useTranslatedEpubExport() {
  return useMutation({
    mutationFn: (language: string) => invoke('loc:exportEpub', { language }),
  })
}

export function useTranslatedEpubReveal() {
  return useMutation({
    mutationFn: (language: string) => invoke('loc:revealEpub', { language }),
  })
}

// --------------------------------------------------- Localization workflow (§18 v5)

export function useTranslationTransition() {
  return useMutation({
    mutationFn: (vars: {
      sceneId: string
      language: string
      fromStatus: import('@mirai/shared').TranslationStatus
      toStatus: import('@mirai/shared').TranslationStatus
      changedBy?: string
      comment?: string
    }) =>
      invoke('loc:transitions:run', vars).then((r) => r as import('@mirai/shared').TranslationTransitionResult),
  })
}

export function useTranslationAudit(sceneId: string | null | undefined, language: string | null | undefined) {
  return useQuery({
    queryKey: ['loc', 'audit', sceneId, language],
    queryFn: () =>
      invoke('loc:translations:audit', { sceneId: sceneId!, language: language! }).then(
        (r) => r.audit as import('@mirai/shared').TranslationAuditEntry[],
      ),
    enabled: sceneId !== undefined && language !== undefined,
  })
}

export function useTranslationMatrix(episodeId: string | null | undefined) {
  return useQuery({
    queryKey: ['loc', 'matrix', episodeId],
    queryFn: () =>
      invoke('loc:coverage:matrix', { episodeId: episodeId! }).then(
        (r) => r.matrix as import('@mirai/shared').TranslationMatrix,
      ),
    enabled: episodeId !== undefined,
  })
}

export function useEpubValidation(language: string | null | undefined) {
  return useQuery({
    queryKey: ['loc', 'epub', 'validate', language],
    queryFn: () =>
      invoke('loc:epub:validate', { language: language! }).then(
        (r) => r as { ok: boolean; warnings: string[]; draftCount: number; staleCount: number },
      ),
    enabled: language !== undefined,
  })
}

export function useAttachReference() {
  return useMutation({
    mutationFn: (characterId: string) => invoke('character:attachReference', { characterId }).then((r) => r.asset),
  })
}

export function useClearReference() {
  return useMutation({
    mutationFn: (characterId: string) => invoke('character:clearReference', { characterId }).then(() => true),
  })
}

export function useGenerateCharacterSheet() {
  return useMutation({
    mutationFn: (characterId: string) => invoke('ai:generateCharacterSheet', { characterId }),
  })
}

export function useAssembleEpisode() {
  return useMutation({
    mutationFn: (input: { episodeId: string; voices: boolean; videos: boolean; render: boolean }) =>
      invoke('ai:assembleEpisode', input),
  })
}

export function useSpeakShot() {
  return useMutation({
    mutationFn: (shotId: string) => invoke('ai:speakShot', { shotId }),
  })
}

export function useEntityImpact(kind: import('@mirai/shared').ImpactKind, id: string | undefined) {
  return useQuery({
    queryKey: ['ip', 'impact', kind, id],
    queryFn: () => invoke('ip:impact', { kind, id: id! }).then((r) => r.impact),
    enabled: id !== undefined,
  })
}

export function useDerivedWorks(projectId: string | undefined) {
  return useQuery({
    queryKey: ['ip', 'derived', projectId],
    queryFn: () => invoke('ip:derived:list', { projectId: projectId! }).then((r) => r.works),
    enabled: projectId !== undefined,
  })
}

export function useDerivedWorkMutations() {
  const queryClient = useQueryClient()
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['ip', 'derived'] })
    void queryClient.invalidateQueries({ queryKey: ['projects'] })
  }
  return {
    create: useMutation({
      mutationFn: (input: import('@mirai/shared').CreateDerivedWorkInput) =>
        invoke('ip:derived:create', { input }).then((r) => r.summary),
      onSuccess: () => invalidate(),
    }),
    remove: useMutation({
      mutationFn: (vars: { id: string; projectId: string }) =>
        invoke('ip:derived:remove', { id: vars.id }).then(() => true),
      onSuccess: () => invalidate(),
    }),
  }
}

export function useMemorySearch(query: string) {
  return useQuery({
    queryKey: ['memory', 'search', query],
    queryFn: () => invoke('memory:search', { query }).then((r) => r.results),
    enabled: query.trim().length >= 2,
  })
}

export function useAiUsage() {
  return useQuery({
    queryKey: ['ai', 'usage'],
    queryFn: () => invoke('ai:usage').then((r) => r.summary),
  })
}

/** Visual Consistency Engine (v0.35) — fetch the project's consistency lock. */
export function useConsistencyLock() {
  return useQuery({
    queryKey: ['visual', 'consistencyLock'],
    queryFn: () =>
      invoke('visual:consistencyLock', {}).then((r) => r.lock as import('@mirai/shared').ConsistencyLock),
  })
}

/** Visual Consistency Engine (v0.35) — check a generated frame against the lock. */
export function useCheckConsistency() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      frameAssetId: string
      generationPrompt: string
    }) =>
      invoke('visual:checkConsistency', input).then((r) => r as {
        consistent: boolean
        score: number
        issues?: string[]
        suggestions?: string[]
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['shots'] }),
  })
}

/**
 * The FREE animatic pass for a whole episode (v2.1): enqueues a camera-move
 * clip for every shot that has a storyboard frame. One clip per SHOT — the
 * zero-cost motion path for long episodes.
 */
export function useRenderCameraEpisode() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { episodeId: string; quality?: 'PREVIEW' | 'MASTER' | 'CINEMA' }) =>
      invoke('render:cameraEpisode', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.jobs }),
  })
}
