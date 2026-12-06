/**
 * @mirai/core — Mirai Studio domain core. Electron-free by design: OS-facing
 * ports (paths, clock, secure codec) are injected by the main process.
 */

// ports & utils
export { systemClock, plaintextCodec, newEntityId, parseJson } from './types'
export type { Clock, AppDirs, SecureCodec } from './types'

// db
export { openDatabase, checkpointWal } from './db/connection'
export type { Database } from './db/connection'
export { runMigrations } from './db/migrator'
export type { Migration, MigrationResult } from './db/migrator'
export { APP_DB_MIGRATIONS, PROJECT_DB_MIGRATIONS } from './db/migrations'

// logger
export { LoggerService } from './logger/logger'
export type { LoggerOptions, Logger } from './logger/logger'

// jobs
export { JobQueue } from './jobs/jobQueue'
export type { JobContext, JobHandler, JobQueueOptions } from './jobs/jobQueue'

// projects
export { MANIFEST_FILENAME, readManifest, writeManifest } from './projects/manifest'
export { ProjectService } from './projects/projectService'
export type { ProjectServiceOptions, OpenProjectContext } from './projects/projectService'

// creative
export { CreativeService } from './creative/creativeService'
export { MangaService } from './creative/mangaService'
export { MoodboardService } from './visual/moodboardService'
export { PosterService } from './visual/posterService'
export { LocalizationService } from './localization/localizationService'
export { CharacterSheetService } from './visual/characterSheetService'
export { VisualConsistencyService } from './visual/visualConsistencyService'
export { AnimationPipelineService } from './animation/animationPipelineService'
export type { ConsistencyLock, CharacterModelSheet, PaletteLock, ConsistencyCheck } from '@mirai/shared'
export type { AnimationPipeline, AnimationFrame, AnimationStage } from '@mirai/shared'

// prompts
export { PromptService } from './prompts/promptService'

// storyboard (Phase 3)
export { StoryboardService } from './storyboard/storyboardService'

// media (Phase 4)
export { MediaService } from './media/mediaService'

// render (Phase 4)
export { RenderService } from './render/renderService'
export { suggestMotion, cameraMoveArgs, CAMERA_MOTION_PRESETS, CAMERA_MOTION_LABELS } from './render/cameraMotion'
export { SyncAgent } from './collaboration/syncAgent'
export {
  parallaxClipArgs,
  parallaxFilterComplex,
  backgroundPrompt,
  characterPrompt,
  characterSheetPrompt,
  characterShotPrompt,
  SHOT_FRAMING,
  sceneBackgroundPrompt,
} from './render/parallaxCompositor'
export type { ShotFraming } from './render/parallaxCompositor'
export type { ParallaxSpec, ParallaxLayerSpec } from './render/parallaxCompositor'
export {
  chromaKeyFilter,
  cutoutBackground,
  delogoFilter,
  detectBackdropColor,
  fillLogoWithColor,
  logoBox,
  imageStdDev,
  logoPixelRatio,
  regionChangedRatio,
  rgbToHex,
} from './render/framePrep'
export type { Rgb, Box } from './render/framePrep'
export {
  evaluateFrameFile,
  evaluateFramePixels,
  describeQuality,
  FRAME_LIMITS,
} from './render/frameQuality'
export type { FrameKind, FrameQualityMetrics, FrameQualityOptions, FrameQualityReport } from './render/frameQuality'
export type { SyncAgentOptions } from './collaboration/syncAgent'
export type { CameraMotionPreset, CameraMotionSpec } from './render/cameraMotion'
export { ffmpegBin, ffprobeBin, ffmpegSource } from './render/ffmpegBin'
export { NotesImportService } from './import/notesImport'
export { AiUsageService } from './ai/aiUsage'
export type { AiUsageEntry, AiUsageSummary } from './ai/aiUsage'
export { DossierService } from './production/dossierService'
export { EpubService } from './production/epubService'
export { readZipEntries, writeZipEntries, zipCrc32 } from './import/zip'
export { DocxService } from './production/docxService'
export type { EpubChapter, EpubResult, EpubExportOptions } from './production/epubService'
export type { DossierAiSections, DossierData } from './production/dossierService'
export { PdfWriter } from './production/pdfWriter'
export { buildSceneRenderSpec } from './render/sceneRenderBuilder'

// timeline (Phase 5)
export { TimelineService } from './timeline/timelineService'
export { KeyframeService } from './timeline/keyframeService'

// production (Phase 7)
export { ProductionService } from './production/productionService'

// subtitles (Phase 4 wrap-up)
export { SubtitleService } from './subtitles/subtitleService'
// audio mix & master (v0.36 Sound & Voice Studio)
export { AudioMixService } from './audio/audioMixService'
export type { AudioMaster, AudioMixTrack, AudioMixResult } from '@mirai/shared'

// IP graph (§4) — real entity impact + derived works
export { ImpactService } from './production/impactService'
export type { ImpactResult, ImpactEntry } from '@mirai/shared'

// asset intelligence (§14)
export { AssetIntelligenceService } from './asset/assetIntelligenceService'
export type {
  AssetUsageRecord,
  AssetDependent,
  AssetDependency,
  AssetIntelligenceSummary,
  AssetGraph,
  AssetGraphNode,
  AssetGraphEdge,
} from '@mirai/shared'

// creative experiments (§19)
export { ExperimentService } from './experiments/experimentService'
export type {
  ExperimentRunRecord as ExperimentRunRecordType,
  ExperimentVariationRecord as ExperimentVariationRecordType,
  ExperimentPromotionRecord as ExperimentPromotionRecordType,
  ExperimentRunSummary as ExperimentRunSummaryType,
} from '@mirai/shared'

// light novel pro (§9 slice 3)
export { LightNovelService } from './lightNovel/lightNovelService'
export type {
  VolumeRecord as VolumeRecordType,
  ChapterRecord as ChapterRecordType,
  PovSetting as PovSettingType,
} from '@mirai/shared'

// plugins (Phase 9)
export { PluginRegistry, EXAMPLE_MANIFESTS } from './plugins/pluginRegistry'

// AI marketplace (provider cards + live model catalogs)
export { MarketplaceService } from './marketplace/marketplaceService'
export { ProfileService, MAX_AVATAR_BYTES } from './profile/profileService'
export { CollaborationService } from './collaboration/collaborationService'
export { VoicePolish, describePolishChain, voicePolishAvailable } from './audio/voicePolish'
export type { VoiceStyle, VoicePolishResult } from './audio/voicePolish'
export type { CollaborationOptions } from './collaboration/collaborationService'
export type { ProfileServiceOptions } from './profile/profileService'
export type { MarketplaceServiceOptions, MarketplaceFetch } from './marketplace/marketplaceService'

// licensing + mature policy + blender (v0.10)
export { LicenseService, MIRAI_LICENSE_PUBLIC_KEY_B64 } from './license/licenseService'
export { assertExplicitCastAllowed, assessAge, maturePipelineActive } from './license/maturePolicy'
export { BlenderBridge } from './blender/blenderBridge'

// settings
export { SettingsService, CredentialStore } from './settings/settingsService'
export type { CredentialStatus } from './settings/settingsService'
