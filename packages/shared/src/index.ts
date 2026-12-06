/**
 * @mirai/shared — single source of truth for types, schemas and IPC contracts.
 */

// --- ids
export { type EntityId, ID_PATTERN, isValidEntityId, zEntityId, zIsoDate } from './ids'

// --- errors
export {
  MIRAI_ERROR_CODES,
  type MiraiErrorCode,
  zMiraiErrorCode,
  type ErrorPayload,
  zErrorPayload,
  MiraiError,
  toErrorPayload,
  fromErrorPayload,
} from './errors'

// --- status enums
export {
  JOB_STATUSES,
  ACTIVE_JOB_STATUSES,
  PROJECT_STATUSES,
  ASSET_STATUSES,
  TASK_STATUSES,
  LOG_LEVELS,
  LOG_CATEGORIES,
  zJobStatus,
  zProjectStatus,
  zAssetStatus,
  zTaskStatus,
  zLogLevel,
  zLogCategory,
} from './status'
export type {
  JobStatus,
  ProjectStatus,
  AssetStatus,
  TaskStatus,
  LogLevel,
  LogCategory,
} from './status'

// --- entities
export {
  PROJECT_FOLDERS,
  type ProjectFolder,
  ASPECT_RATIOS,
  FPS_OPTIONS,
  CONTENT_RATINGS,
  zResolution,
  ProjectConfig,
  ProjectManifest,
  ProjectSummary,
  OpenedProject,
  PROJECT_PRESETS,
  presetById,
  PROJECT_MEDIUMS,
  MEDIUM_LABEL,
  zProjectMedium,
  DEMOGRAPHICS,
} from './entities/project'
export type { ProjectMedium, Demographic } from './entities/project'
export type { ProjectPreset } from './entities/project'
export {
  SUPPORTED_NOTE_FORMATS,
  ImportedNoteFile,
  NotesImportResult,
  StoryNotesAnalysis,
  DossierResult,
} from './entities/dossier'
export type { NoteFormat } from './entities/dossier'
export { BriefSourceFile, ProjectBriefInput, StoredBrief } from './entities/brief'

export {
  SHOT_TYPES,
  CAMERA_MOVEMENTS,
  LENS_PRESETS,
  SHOT_TYPE_LABEL,
  CAMERA_MOVEMENT_LABEL,
  ShotInput,
  ShotRecord,
  StyleBible,
  ASSET_KINDS,
  IMAGE_EXTENSIONS,
  AssetRecord,
} from './entities/storyboard'
export type { ShotType, CameraMovement, LensPreset, AssetKind } from './entities/storyboard'

export {
  StoryBible,
  CHARACTER_ROLES,
  zCharacterRole,
  CharacterInput,
  LocationInput,
  EpisodeInput,
  EpisodeRecord,
  EpisodeWithStats,
  TIMES_OF_DAY,
  zTimeOfDay,
  SceneInput,
  CharacterRecord,
  LocationRecord,
  SceneRecord,
  RELATIONSHIP_KINDS,
  zRelationshipKind,
  CharacterRelationship,
  RelationshipInput,
  CharacterCostume,
  CostumeInput,
} from './entities/creative'
export type { CharacterRole, TimeOfDay, RelationshipKind } from './entities/creative'

export {
  // Light Novel Pro (§9 slice 3): volumes + chapters + POV control
  POV_TYPES,
  zPovType,
  PovSettingInput,
  PovSetting,
  VolumeInput,
  Volume,
  VolumeRecord,
  ChapterInput,
  Chapter,
  ChapterRecord,
  ScenePovPatch,
} from './entities/lightNovel'
export type { PovType } from './entities/lightNovel'
export {
  READING_DIRECTIONS,
  BUBBLE_KINDS,
  BUBBLE_TAILS,
  BubbleInput,
  Bubble,
  MangaPageInput,
  MangaPageRecord,
  MangaPanelInput,
  MangaPanelRecord,
  PanelCoords,
  PanelLetteringDraft,
  PanelLetteringDraftBubble,
  mirrorX,
  mirrorTail,
  zReadingDirection,
} from './entities/manga'
export {
  DERIVED_WORK_KINDS,
  InheritFlags,
  CreateDerivedWorkInput,
  DerivedWorkRecord,
  DerivedWorkView,
  IMPACT_KINDS,
  ImpactEntry,
  ImpactResult,
} from './entities/ip'
export { MoodboardItemInput, MoodboardItem, MOODBOARD_COLOR_RE } from './entities/moodboard'
export { PosterState, TaglineDraft } from './entities/moodboard'
export {
  TRANSLATION_STATUSES,
  TRANSITION_MAP,
  TranslationUpsertInput,
  SceneTranslation,
  LanguageCoverage,
  GlossaryTermInput,
  GlossaryTerm,
  SceneTranslationDraft,
  validateTransition,
  zTranslationTransition,
  TranslationTransitionResult,
  TranslationAuditEntry,
  zTranslationAuditEntry,
  TranslationMatrixEntry,
  TranslationMatrix,
  zLanguageTag,
  zTranslationStatus,
} from './entities/localization'
export type {
  TranslationStatus,
  TranslationTransition,
  TranslationAuditEntry as TranslationAuditEntryType,
  TranslationMatrixEntry as TranslationMatrixEntryType,
  TranslationMatrix as TranslationMatrixType,
} from './entities/localization'
export type { DerivedWorkKind, ImpactKind, ImpactEntry as ImpactEntryType } from './entities/ip'
export type { ReadingDirection, BubbleKind, BubbleTail } from './entities/manga'

export {
  PROMPT_CATEGORIES,
  PROMPT_CATEGORY_LABEL,
  PromptInput,
  PromptRecord,
  promptTags,
} from './entities/prompt'
export type { PromptCategory } from './entities/prompt'

export { AppSettings, AppSettingsPatch, DEFAULT_APP_SETTINGS, CREDENTIAL_KEYS, zCredentialKey } from './entities/settings'
export {
  AiCapability,
  ProviderProtocol,
  MarketplaceProvider,
  MarketplaceModel,
  MarketplaceCatalog,
  MARKETPLACE_PROVIDERS,
} from './entities/marketplace'
export {
  VideoGenResult,
  ScreenplayAnalysis,
  DirectorNotes,
  ContinuityFinding,
  ProductionReview,
  MEDIA_KINDS,
  MEDIA_KIND_LABEL,
  MEDIA_ROLES,
  MEDIA_ROLE_LABEL,
  MediaTrack,
  SceneMedia,
  RenderResult,
  VIDEO_GEN_STYLES,
  zMediaKind,
  zMediaRole,
  zVideoGenStyle,
} from './entities/media'
export type { MediaKind, MediaRole, VideoGenStyle } from './entities/media'

export {
  zAudioMaster,
  zAudioMasterInput,
  zAudioMixTrack,
  zAudioMixTrackInput,
  zAudioMixResult,
} from './entities/audio'
export type {
  AudioMaster as AudioMasterType,
  AudioMixTrack as AudioMixTrackType,
  AudioMixResult as AudioMixResultType,
  AudioMaster,
  AudioMixTrack,
  AudioMixResult,
} from './entities/audio'
export {
  // Creative Experiments (§19)
  EXPERIMENT_STATUSES,
  SOURCE_ENTITY_TYPES,
  VARIATION_ASSET_KINDS,
  zExperimentStatus,
  zSourceEntityType,
  zVariationAssetKind,
  ExperimentRunInput,
  ExperimentRunRecord,
  ExperimentVariationInput,
  ExperimentVariationRecord,
  ExperimentPromotionInput,
  ExperimentPromotionRecord,
  ExperimentRunSummary,
} from './entities/experiments'
export type {
  ExperimentStatus,
  SourceEntityType,
  VariationAssetKind,
  ExperimentRunRecord as ExperimentRunRecordType,
  ExperimentVariationRecord as ExperimentVariationRecordType,
  ExperimentPromotionRecord as ExperimentPromotionRecordType,
  ExperimentRunSummary as ExperimentRunSummaryType,
} from './entities/experiments'
export {
  SubtitleRecord,
  SubtitleInput,
  SubtitlePatch,
  parseSrt,
  parseVtt,
  parseAss,
  writeSrt,
  writeVtt,
  writeAss,
  parseTimecode,
  formatSrtTime,
  formatVttTime,
  formatAssTime,
  parseAssTime,
  cueAt,
} from './entities/subtitle'
export type { SubtitleCue } from './entities/subtitle'
export {
  ANIME_BASE_PRESETS,
  ANIME_QUALITY_PRESETS,
  animeBaseById,
  animeBaseDirection,
  filterAnimeBases,
  qualityPresetById,
} from './entities/animeBase'
export type { AnimeBasePreset, AnimeBaseCastMember, AnimeQualityPreset } from './entities/animeBase'
export {
  STUDIO_TIERS,
  STUDIO_TIER_LABEL,
  studioById,
  studioTitleCount,
  studioTvTitles,
  referenceAnimes,
  referenceDirection,
  AnimeStudioSchema,
} from './entities/studios'
export type {
  AnimeStudio,
  StudioPost,
  StudioSection,
  StudioTitle,
  StudioTier,
  ReferenceAnime,
} from './entities/studios'
export { ANIME_STUDIOS } from './entities/studios.data'
export { ANIME_GENRES, HOT_GENRES } from './entities/genres'
export type { AnimeGenre } from './entities/genres'
export { INSPIRATION_PRESETS, filterInspirations, inspirationDirections } from './entities/inspirations'
export type { InspirationPreset } from './entities/inspirations'
export type { CredentialKey } from './entities/settings'

export {
  // kinds & enums
  TRACK_KINDS,
  TRACK_KIND_LABEL,
  AUDIO_TRACK_KINDS,
  CLIP_SOURCE_TYPES,
  BLEND_MODES,
  KEYFRAME_TARGETS,
  KEYFRAME_EASINGS,
  EASING_LABEL,
  DEFAULT_BEZIER,
  CAMERA_PARAMS,
  CAMERA_PARAM_RANGE,
  CAMERA_PARAM_LABEL,
  DEFAULT_CAMERA,
  zTrackKind,
  zClipSourceType,
  zBlendMode,
  zKeyframeTarget,
  zKeyframeEasing,
  zCameraParam,
  // entities
  TimelineTrack,
  TrackInput,
  TrackPatch,
  ClipEffects,
  DEFAULT_CLIP_EFFECTS,
  TimelineClip,
  ClipCreateInput,
  ClipPatch,
  ClipMoveInput,
  TimelineMarker,
  KeyframeRecord,
  KeyframeInput,
  ClipSource,
  TimelineBundle,
  // sampling helpers
  easeProgress,
  sampleCurve,
  sampleCamera,
  formatTimelineTime,
} from './entities/timeline'
export type {
  TrackKind,
  ClipSourceType,
  BlendMode,
  KeyframeTarget,
  KeyframeEasing,
  CameraParam,
  CameraState,
  TimelineTrack as TimelineTrackType,
  TimelineClip as TimelineClipType,
  TimelineMarker as TimelineMarkerType,
  KeyframeRecord as KeyframeRecordType,
  ClipEffects as ClipEffectsType,
  ClipSource as ClipSourceModel,
  TimelineBundle as TimelineBundleType,
} from './entities/timeline'

export {
  // plugins (Phase 9)
  PLUGIN_PERMISSIONS,
  PERMISSION_LABEL,
  PluginCommand,
  PluginPrompt,
  PluginExportPreset,
  PluginProvider,
  PluginManifest,
  PluginRecord,
  MarketplaceEntry,
  CURATED_MARKETPLACE,
  zPluginPermission,
} from './entities/plugins'
export type { PluginPermission } from './entities/plugins'

export {
  // tasks
  TASK_PRIORITIES,
  PRIORITY_LABEL,
  TASK_LINK_TYPES,
  TaskRecord,
  TaskCreateInput,
  TaskPatch,
  zTaskPriority,
  zTaskLinkType,
  // crew
  CREW_ROLES,
  CREW_ROLE_LABEL,
  CrewMember,
  CrewCreateInput,
  zCrewRole,
  // approvals
  APPROVAL_ENTITY_TYPES,
  APPROVAL_ENTITY_LABEL,
  APPROVAL_PIPELINES,
  APPROVAL_TRANSITIONS,
  isTransitionAllowed,
  ApprovalEvent,
  ApprovalTransitionInput,
  ApprovalPosition,
  zApprovalEntityType,
  // versioning
  VERSIONABLE_ENTITY_TYPES,
  EntityVersion,
  VersionDiffEntry,
  zVersionableEntityType,
  // qc + analytics
  QC_SEVERITIES,
  QcFinding,
  QcReport,
  ProductionAnalytics,
  zQcSeverity,
} from './entities/production'
export type {
  TaskPriority,
  TaskLinkType,
  CrewRole,
  ApprovalEntityType,
  VersionableEntityType,
  QcSeverity,
} from './entities/production'

export {
  LICENSE_FEATURES,
  LICENSE_TIERS,
  FEATURE_LABEL,
  LicensePayload,
  LicenseStatus,
  ContentSettings,
  MATURE_GENRES,
  MATURE_RATINGS,
  MATURE_PROMPT_PACK,
  filterGenres,
  isMatureGenre,
  isMatureRating,
} from './entities/license'
export type { LicenseFeature, LicenseTier } from './entities/license'

export {
  AutoproduceOptions,
  BibleDraftPlan,
  CharacterPlan,
  CharacterPlanList,
  ScenePlan,
  ScenePlanList,
  SeasonEpisodePlan,
  SeasonPlanList,
  ShotPlan,
  ShotPlanList,
  AutoproduceSummary,
} from './entities/producer'

export {
  RENDER_QUALITIES,
  QUALITY_LABEL,
  EXPORT_PRESETS,
  DEFAULT_PRESET_ID,
  exportPresetById,
  RenderOutput,
  SceneRenderResult,
  zRenderQuality,
} from './entities/export'
export type { ExportPreset, RenderQuality } from './entities/export'

export {
  SHORTCUT_ACTIONS,
  DEFAULT_SHORTCUTS,
  effectiveShortcuts,
  normalizeCombo,
  isValidCombo,
  prettyCombo,
  actionsBoundTo,
} from './entities/shortcuts'
export type { ShortcutAction } from './entities/shortcuts'

export {
  // Asset Intelligence (§14)
  zAssetUsageRecord,
  zAssetDependent,
  zAssetDependency,
  zAssetIntelligenceSummary,
  zAssetGraph,
  zAssetGraphNode,
  zAssetGraphEdge,
} from './entities/assetIntelligence'
export type {
  AssetUsageRecord,
  AssetDependent,
  AssetDependency,
  AssetIntelligenceSummary,
  AssetGraph,
  AssetGraphNode,
  AssetGraphEdge,
} from './entities/assetIntelligence'

export { BUILTIN_JOB_TYPES, JobRecord, jobIsActive } from './entities/job'
export type { BuiltinJobType } from './entities/job'

export {
  zPaletteLock,
  zCharacterModelSheet,
  zConsistencyLock,
  zConsistencyCheck,
  consistencyPromptFragment,
} from './entities/visualConsistency'
export type {
  PaletteLock as PaletteLockType,
  CharacterModelSheet as CharacterModelSheetType,
  ConsistencyLock as ConsistencyLockType,
  ConsistencyCheck as ConsistencyCheckType,
  PaletteLock,
  CharacterModelSheet,
  ConsistencyLock,
  ConsistencyCheck,
} from './entities/visualConsistency'
export { LogEntry } from './entities/log'
export type { LogQuery } from './entities/log'

export {
  ANIMATION_STAGES,
  ANIMATION_STAGE_LABEL,
  zAnimationStage,
  zInbetweenEasing,
  zAnimationPipeline,
  zInbetweenSpec,
  zCleanupPass,
  zColorPass,
  zCompositingPass,
  zAnimationFrame,
} from './entities/animation'
export type {
  AnimationStage as AnimationStageType,
  AnimationPipeline as AnimationPipelineType,
  InbetweenSpec as InbetweenSpecType,
  CleanupPass as CleanupPassType,
  ColorPass as ColorPassType,
  CompositingPass as CompositingPassType,
  AnimationFrame as AnimationFrameType,
  AnimationStage,
  AnimationPipeline,
  InbetweenSpec,
  CleanupPass,
  ColorPass,
  CompositingPass,
  AnimationFrame,
} from './entities/animation'
export {
  CHAT_ROLES,
  zChatRole,
  ChatMessage,
  AiModelInfo,
  AiContextScope,
  DEFAULT_AI_CONTEXT_SCOPE,
} from './entities/ai'
export type { ChatRole } from './entities/ai'

// --- ipc
export { BackupInfo, HealthReport, ipcContracts, IPC_CHANNELS } from './ipc/contracts'
export type {
  IpcChannel,
  IpcRequest,
  IpcRequestInput,
  IpcResponse,
  IpcResult,
} from './ipc/contracts'

export { ipcEventPayloads, IPC_EVENT_CHANNELS } from './ipc/events'
export { LocalPreflightResult, LOCAL_MIN_VRAM_IMAGE_GIB, LOCAL_MIN_VRAM_VIDEO_GIB } from './ipc/localPreflight'
export { REMOTE_LOCAL_WARNING } from './remoteLocal'
export { AutoEpisodeRequest, AutoEpisodeResult } from './ipc/autoEpisode'
// Exported as VALUES only: a zod schema IS both the runtime validator and the
// type, and exporting the same name twice (value + type) is TS2300.
export {
  UserProfile,
  UserProfilePatch,
  PublicProfileCard,
  GENDER_OPTIONS,
  preferredName,
} from './entities/profile'
export {
  PublishManifest,
  PublishFileEntry,
  PublishCatalog,
  PublishResult,
  ServerStatus,
  sanitizeRelativePath,
} from './entities/publish'
export {
  planEpisodeFromRuntime,
  describeEpisodePlan,
  SECONDS_PER_SHOT,
  SHOTS_PER_SCENE,
  MAX_CLIP_SECONDS,
  MAX_AUTOPRODUCE_SCENES,
  MAX_AUTOPRODUCE_SHOTS,
} from './episodeRuntime'
export type { EpisodePlan } from './episodeRuntime'
export {
  MOTION_MS,
  MOTION_EASE,
  MOTION_KEYFRAMES,
  MOTION_LABELS,
  DETAIL_LABELS,
  TRANSITION_LABELS,
  DEFAULT_MOTION,
  resolveMotion,
  motionStyleVars,
  describeMotion,
  systemPrefersReducedMotion,
} from './motion'
export type { MotionSpeed, DetailLevel, TransitionStyle, MotionSettings } from './motion'
export { describeRelease } from './release'
export {
  SYNC_OP_KINDS,
  SYNC_EVENT_TYPES,
} from './entities/sync'
export type {
  SyncEvent,
  SyncEventType,
  SyncOp,
  SyncOpKind,
  SyncOpStatus,
  SyncOpRequest,
} from './entities/sync'
export type { ReleaseInfo, ReleaseTone } from './release'
export type { IpcEventChannel, IpcEventPayload } from './ipc/events'
