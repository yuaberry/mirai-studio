# MIRAI STUDIO — MASTER PLAN & PERSISTENT MEMORY

> **THIS FILE IS THE SINGLE SOURCE OF TRUTH FOR THE ENTIRE PROJECT.**
> When the conversation context is compacted, this file carries ALL state forward.
> Read it fully before doing ANYTHING.

---

## 1. PRODUCT VISION

**Mirai Studio** is an AI-Native, local-first, professional anime/animation production studio — a desktop app (Electron) that takes a creator from initial idea ("I want to create a yuri romance anime in a magic school") all the way to final exported MP4.

**Target quality**: comparable to KONOSUBA, RE:ZERO, My Dress-Up Darling, and other works by studios like Kodansha, Toei Animation, Wit Studio, Kyoto Animation, Aniplex (Sony Group), A-1 Pictures, CloverWorks, White Fox, Diomédea, Studio DEEN, Seven Arcs, ROLL2, Silver Link.

**Core flow** (the "master flow" — every step must eventually work end-to-end):
```
CREATE PROJECT → CHARACTER → LOCATION → EPISODE → SCENE → WRITE DIALOGUE
→ STORYBOARD → GENERATE IMAGE → ADD IMAGE TO SHOT → ADD VOICE → ADD MUSIC
→ TIMELINE → RENDER → EXPORT MP4
```

**Identity**: "From imagination to animation." Dark-first UI, sakura-pink → violet → cyan gradient brand.

**POSITIONING (v0.10)**: The app is a STORYTELLING STUDIO, not an adult-content generator. Mature Content Mode (Pro) is a toolset for adult-rated narratives with the adults-only policy enforced in code. SFW is the default. This position is stated in the activation conscientization, on the website Pro section, and in this file — keep it consistent in all future work.

---

## 2. USER REQUIREMENTS (verbatim from conversation)

- **"eu utilizo a NVIDIA com o GLM 5.3"** → Chat provider: NVIDIA NIM, endpoint `https://integrate.api.nvidia.com/v1`. Implemented and selectable in Settings → Providers. **CORRECTION (V14)**: the model id `nvidia/z-ai/glm-5.3` NEVER EXISTED in NIM's catalog — the real one is `z-ai/glm-5.3-flash` (default now). The E2E's fast path is `nvidia/nemotron-3-ultra-550b-a55b` (9,3s; the reasoning models take 65–163s).
- **"quero que use o melhor modelo de geração de video e imagem que tiver disponivel grátis"** → Image generation works with ANY OpenAI Images-compatible endpoint (user configures in Settings → Providers). Video generation contract exists but needs a real provider wired (Phase 4 continuation or Phase 5).
- **"Marketplace com providers reais"** (V14) → a Marketplace page listing ONLY providers the app can really drive, with the LIVE catalog from the vendors and an HONEST watermark badge. No mock entries, no "coming soon" — an entry the app cannot use is a fake button.
- **"geração de vídeo preferencialmente SEM marca d'água"** (V14) → `watermarkFree` is a MEASURED per-provider fact. Pollinations classic stamps a logo (`nologo=true` does NOT remove it) → its card says `false`; the app logs `watermarked: true` at generation time. A watermark-free tier is a cloud/provider decision — see §7.1.
- **"apague e não deixe nada desse anime experimental para trás, nem o dossiê"** (V14) → `deleteProject()` em cascata (arquivos + DB + dossiê + frames + áudio + vídeo + renders), verificado pelo E2E: 13 arquivos / 1,3 MB apagados, ZERO RESÍDUO. O projeto do usuário (`~/Documents/MiraiProjects/Sakura-Chronicles`) ficou intacto.
- **"sempre se lembre que eu quero a geração de video do anime com consistencia de Estúdio Profissional"** → `buildImagePrompt()` bakes Style Bible + shot camera metadata + scene context + cast into EVERY image request. Same logic must extend to video generation.
- **"adicionar todos os gêneros dos animes, TODOS"** → ~55 genre tags implemented (Isekai, Ecchi, Harem, Shounen, Shoujo, Seinen, Josei, Kodomo, Psychological, Dark Fantasy, Yuri, Vampire, Zombie, Time Travel, etc.) at project creation + config editor.
- **"quero ótimas qualidades, para competir com estúdios profissionais"** → Every module must be real and functional. No fake buttons, no "Coming Soon", no mock data.
- **GitHub repo for info & download** → https://github.com/yuaberry/mirai-studio (public)
- **Animated download website** → https://yuaberry.github.io/mirai-studio (GitHub Pages, sakura particles, genre marquee, download buttons)
- **Always create Plan.md on request** → this file. When user says "crie o arquivo Plan.md", regenerate this file with current state and commit to GitHub.

---

## 3. TECHNICAL STACK (locked in)

| Layer | Technology | Reason |
|---|---|---|
| Desktop shell | **Electron 33.x** (node 20.18) | TS backend, safeStorage, worker_threads, native modules |
| Frontend | **React 18 + Vite** (electron-vite) | HMR, ecosystem |
| State | **Zustand** (UI) + **TanStack Query v5** (server data) | Clean separation |
| Database | **SQLite (better-sqlite3)** + versioned SQL migrations | Sync, fast, local-first, portable per project |
| AI (chat) | **OpenRouterProvider** (OpenAI-compatible, injected `FetchLike` port) | Works with OpenRouter AND NVIDIA NIM (GLM) via baseUrl switch |
| AI (images) | **OpenAIImagesProvider** (`POST /images/generations`, b64 response) | Works with any compatible endpoint |
| Build | **Bun ≥ 1.1** (workspaces) | Fast installs, TS execution |
| Packaging | **electron-builder 24.x** | .deb (primary) + AppImage |
| Icons | **sharp** (librsvg) | Full SVG gradient support |
| UI | **Tailwind CSS 3** + custom tokens | Dark-first design system |
| Fonts | **Inter Variable + Space Grotesk Variable** (@fontsource) | Professional typography |
| Command palette | **cmdk** | Ctrl+K |
| Icons (UI) | **lucide-react** | Professional icon set |
| Native module | **better-sqlite3** compiled via `@electron/rebuild` for Electron ABI | |

### Monorepo structure
```
mirai-studio/
├── apps/desktop/
│   ├── src/main/           # Electron main process (backend)
│   │   ├── adapters/       # electronDirs, safeStorage codec
│   │   ├── ai/aiHost.ts    # Multi-provider chat orchestration
│   │   ├── assets/assetProtocol.ts  # mirai-asset:// custom protocol
│   │   ├── bootstrap.ts    # DI container
│   │   ├── ipc/router.ts   # Typed IPC (zod both ways)
│   │   ├── ipc/register.ts # ALL IPC handlers (91 handlers, 90 contracts)
│   │   └── system/health.ts
│   ├── src/preload/        # contextBridge (sandbox: true)
│   ├── src/renderer/       # React UI
│   │   └── src/
│   │       ├── shell/       # AppShell, Sidebar, StatusBar, CommandPalette, ProjectHeader
│   │       ├── modules/     # hub, bible, style, characters, locations, episodes,
│   │       │                # storyboard, prompts, media, assist, settings,
│   │       │                # workspace (Overview/Jobs/Backups), diagnostics
│   │       ├── system/     # Design system: ui.tsx, Modal, Toast, EmptyState, Logo
│   │       ├── lib/         # ipc.ts (typed client), queries.ts (TanStack hooks), utils.ts
│   │       └── store/       # appStore.ts (Zustand)
│   ├── build/icon.svg      # Brand mark source
│   ├── electron.vite.config.ts
│   ├── electron-builder.yml
│   └── scripts/smoke-backend.ts  # 25-step E2E smoke test
├── packages/shared/        # Types, zod schemas, IPC contracts — single source of truth
│   └── src/
│       ├── entities/       # project, creative, storyboard, media, ai, prompt, genres
│       ├── ipc/            # contracts.ts (90 channels), events.ts (push events)
│       ├── errors.ts       # MiraiError with codes (AI_PROVIDER_ERROR, AI_OFFLINE, etc.)
│       ├── status.ts       # Enums: JobStatus, AssetStatus, TaskStatus, LogLevel
│       └── ids.ts          # ULID validation
├── packages/core/          # Electron-free domain core
│   └── src/
│       ├── db/             # connection.ts, migrator.ts, migrations.ts (0001-0006)
│       ├── creative/       # CreativeService (Bible, Characters, Locations, Episodes, Scenes)
│       ├── storyboard/    # StoryboardService (Shots, Frames, Style, Voice, Decisions)
│       ├── media/          # MediaService (Music/SFX/Ambience library)
│       ├── render/         # RenderService (FFmpeg: shot → MP4)
│       ├── prompts/        # PromptService (12 built-in manga prompts)
│       ├── projects/       # ProjectService (lifecycle, backup, recovery)
│       ├── jobs/           # JobQueue (persistent, retry, cancel, recovery)
│       ├── logger/         # LoggerService (ring buffer + rotating files)
│       └── settings/       # SettingsService + CredentialStore
├── packages/ai/            # AI core (transport-free)
│   └── src/
│       ├── openrouter.ts   # OpenAI-compatible chat (streaming, listModels)
│       ├── images.ts       # OpenAI Images-compatible (b64)
│       ├── consistency.ts  # buildImagePrompt() + draftScreenplayInstruction()
│       ├── contextBuilder.ts  # buildSystemPrompt() (consent-scoped)
│       ├── registry.ts     # ModelRegistry (TTL cache)
│       └── sse.ts          # SSE parser
├── website/                # GitHub Pages site (index.html, style.css, app.js)
├── docs/                   # architecture, decisions, setup, packaging, roadmap
└── Plan.md                 # THIS FILE — persistent memory
```

---

## 4. DATABASE SCHEMA (per-project SQLite migrations 0001-0014 + App DB 0001-0003 — full inventory in section 12)

**App DB** (`appData/app.sqlite`): `project_registry`, `settings` (kv), `credentials` (encrypted blobs)

**Project DB** (`<project>/database/project.sqlite`):

| Migration | Tables |
|---|---|
| 0001_init | `job_records`, `kv_store`, `schema_migrations` |
| 0002_creative_core | `characters`, `locations`, `episodes`, `scenes`, `scene_characters` |
| 0003_prompt_library | `prompts` |
| 0004_storyboard | `assets`, `shots` |
| 0005_voice_tracks | `shots.audio_asset_id` (ALTER) |
| 0006_media_library | `media_tracks`, `scene_media` |
| 0007_timeline_editing | `timeline_tracks`, `timeline_clips`, `timeline_markers`, `keyframes` |
| 0008_production | `tasks`, `crew_members`, `approval_events`, `entity_versions` |
| 0009_subtitles_video | `subtitles`, `shots.video_asset_id` |
| App 0002_app_kv | `app_kv` (plugin enable state + future app-level kv) |
| 0010_blend_files | `shots.blend_asset_id` |

**Key design decisions**:
- IDs are ULIDs (26 chars Crockford base32) — never autoincrement
- Timestamps: ISO-8601 strings
- JSON payloads stored as TEXT
- Foreign keys: ON with CASCADE for children, SET NULL for optional refs
- WAL mode, busy_timeout 5000ms

---

## 5. IPC CONTRACTS (~180 channels — zod contracts in packages/shared/src/ipc/contracts.ts)

All in `packages/shared/src/ipc/contracts.ts` — zod schemas validate requests AND responses.

### By domain:
- **projects:** 17 channels (list, create, open, close, current, duplicate, archive, restore, removeFromList, revealInFolder, pickDirectory, updateConfig, validate, backup, listBackups, restoreBackup, deleteBackup)
- **creative:** 20 channels (story-bible get/update, characters CRUD×4, locations CRUD×4, episodes CRUD×4, scenes CRUD×4 + move)
- **storyboard:** 9 channels (shots CRUD×5 + move, importFrame, clearFrame, assets:reveal)
- **style-bible:** 2 channels (get, update)
- **prompts:** 4 channels (list, create, update, delete)
- **media:** 12 channels (list, import, update, delete, assignToScene, removeFromScene, listSceneMedia, reveal, importVoice, clearVoice)
- **ai:** 9 channels (status, models, chat, abort, draftScreenplay, recordDecision, decisions:list, generateFrame)
- **render:** 2 channels (shot, status)
- **timeline (Phase 5):** 18 channels — get, build, reset, trackCreate/Update/Delete/Move, clipCreate/Update/Move/Split/Delete(+ripple), markerCreate/Delete, keyframesForScene, keyframeList/Upsert/Delete
- **render/export (Phase 6):** 5 channels — render:scene, render:episode, render:outputs, render:revealOutput, render:deleteOutput
- **production (Phase 7):** 17 channels — tasks:list/create/update/setStatus/delete, crew:list/create/delete, approvals:transition/log, versions:list/snapshot/restore/diff, qc:run, analytics:overview
- **subtitles (v0.8):** 6 channels — list/create/update/delete/importFile/exportFile
- **phase 8 AI (v0.8):** 5 channels — ai:analyzeScreenplay/directorNotes/continuityCheck/productionReview/generateVideo
- **plugins (Phase 9):** 5 channels — plugins:list/setEnabled/installFromFolder/delete/runCommand
- **v0.10:** 7 channels — license:activate/status, content:setMature, blender:status/attachBlend/renderShot, ai:autoproduce
- **v0.12:** +1 — ai:generateAllFrames (batch keyframes per scene)
- **jobs:** 5 channels (list, retry, cancel, resumeInterrupted, discardInterrupted)
- **settings/credentials:** 5 channels
- **logs:** 3 channels
- **system:** 2 channels (health, copyText) + window controls

### Push events (main → renderer):
`jobs:updated`, `logs:appended`, `notify`, `project:changed`, `ai:chunk`, `ai:done`, `ai:error`

---

## 6. COMPLETE STATUS — ALL PHASES

### ✅ Phase 0 — Foundation (COMPLETE, v0.1.0 → v0.4.0)
- Electron + React + TypeScript monorepo (bun workspaces)
- Typed IPC contract table (zod both ways)
- SQLite with versioned migrations (App DB + per-Project DB)
- Project lifecycle: create/open/duplicate/archive/restore/removeFromList
- Backups: create, restore (with automatic pre-restore snapshot), delete (last one guarded)
- Portable projects: ULID identity, atomic manifests, move-safe
- Persistent JobQueue with crash recovery (PAUSED → Resume/Discard)
- Settings service (default-merging, corruption-safe)
- Credential store (encrypted via safeStorage, never exposed to renderer)
- Logger: categories, levels, ring buffer (2000), rotating files (5MB × 5)
- Command palette (Ctrl+K)
- Diagnostics: health report + live filterable log tail

### ✅ Phase 1 — Creative Core (COMPLETE, v0.2.0)
- Story Bible: premise, themes, tone, message, rules, concepts, genre notes — autosave
- Character Studio: name, role (6 types), age, personality, appearance, voice, bio, goals, fears, notes, status — master-detail with search
- Location Studio: name, description, climate, architecture, notes
- Episode Manager: seasons/episodes with unique (season, number), synopsis, status, scene count
- Scene Manager: title, cast (N:N via scene_characters), location, time of day, synopsis, screenplay text (the "write dialogue" step), status, reorder ↑↓
- Creative data survives close/reopen and travels with duplicates/backups
- Anime genres: ~55 tags (Isekai, Ecchi, Harem, Psychological, etc.) at creation + editor

### ✅ Phase 2 — AI Core (COMPLETE, v0.3.0)
- **Provider layer**: `OpenRouterProvider` (chat, SSE streaming, model discovery) + `OpenAIImagesProvider` (b64 image generation) — both transport-free via injected `FetchLike`
- **Multi-provider**: user selects OpenRouter OR NVIDIA NIM (GLM 5.3) in Settings → Providers
- **Model Registry**: TTL cache, public discovery, FREE flags
- **AiHost**: streaming chat with abort, token batching (~40ms), cost estimation
- **AI Assist** (UI): streaming chat, Ctrl+Enter send, Stop button, context toggles (Bible/Cast/Scene) with explicit privacy notice, mini-markdown renderer
- **Scene Writer agent**: `ai:draftScreenplay` builds full screenplay from scene context → user reviews in modal → [Apply to Scene] / [Discard] / [Regenerate] (human-in-the-loop)
- **Decision Log**: accepted AI proposals become project memory (`ai:decisions:list`)
- **Studio Consistency Prompt Builder**: `buildImagePrompt()` bakes Style Bible + shot camera + scene/cast + extra direction into every image request
- **Error model**: AI_PROVIDER_ERROR with useful messages (401→re-enter key, 429→retry, offline→AI_OFFLINE)

### ✅ Phase 3 — Storyboard (COMPLETE, v0.2.1)
- **Storyboard Studio**: episodes ▸ scenes ▸ shot strip (grid cards with 16:9 frame preview) ▸ shot editor
- **Shot metadata**: 10 framing types (Close-Up, Wide, POV, Aerial, etc.), 6 lens presets (14mm-135mm), 10 camera movements (Dolly, Tracking, Crane, etc.), duration seconds + scene runtime total
- **Real frame import**: native dialog → validated (extension + 40MB limit) → copied to `images/assets/` → registered in `assets` table → served via restricted `mirai-asset://` protocol (path-escape protection tested)
- **Orphan pruning**: replacing/clearing a frame deletes the old file if unreferenced
- **Style Bible**: art direction, lineart, shading, palette, lighting, proportions, eyes & hair, backgrounds, camera language — autosave
- **Voice lines**: real audio import per shot (wav/mp3/ogg/m4a/flac/aac/opus), inline audio player

### ✅ v0.10.0 — Mature Mode (Pro), Blender bridge, Producer Agent (COMPLETE)
- **Licensing**: offline Ed25519-signed keys (LicenseService, production public key embedded; private key OFF-repo at `/home/llinux/mirai-studio-private`-style path — mint with `scripts/licensegen.mjs`); strict payload (v/holder/tier/features/iat/exp); tests use runtime keypairs through the SAME code path
- **Mature Content Mode**: gated by Pro license with the `mature` feature + 18+ conscientization modal (story-first positioning, legal + provider-ToS responsibility, hard rules displayed); server-side `content:setMature` enforces license + ageConfirmed; mature genres (Hentai/Erotica/Adult Drama) hidden until enabled (`filterGenres`)
- **Adults-only policy IN CODE** (MaturePolicy): explicit generation requires every cast character explicitly adult (`assessAge` parses numbers + keywords; minors and ambiguous ages throw POLICY_VIOLATION); enforced in generateFrame/generateVideo; `maturePipelineActive` = setting AND project rated 18+; mature contract line in prompts only then
- **Blender bridge**: attach .blend (validated ≤500MB, project-stored, orphan-pruned) → headless render job (`blender -b … -F FFMPEG`) → MP4 becomes the shot's real video (preview + render seamless); graceful detect; shot-editor UI buttons
- **Producer Agent** (`ai.autoproduce` job + Producer page): idea → bible draft (NEVER overwrites the author) → cast design (name-deduped) → episode/scene plan (locations + cast links) → screenplays (Scene Writer) → shots (enum-validated) → optional keyframes → timelines; live step progress + summary; smoke-verified END-TO-END with mocked transport against a real project
- New error codes: POLICY_VIOLATION, LICENSE_INVALID

### ✅ Phase 9 — Extensibility (COMPLETE, v0.9.0) — THE ORIGINAL ROADMAP IS DONE
- **Plugin system**: strict PluginManifest (zod: slug ids, semver, namespaced commands, permissions), folder install (idempotent reinstall), delete; invalid manifests listed but LOCKED; two REAL bundled examples (Starter Commands, Manga Prompt Pack)
- **Permission model** (READ/SUGGEST/EDIT/CREATE/DELETE/EXPORT): enforced at every `mirai.*` call in the PluginHost — smoke-verified against a real open project (SUGGEST-only plugin denied READ; granted variant returns real data)
- **PluginHost** (main): loads user-installed index.js (CommonJS) with a strictly scoped API (project summary via READ, scene render via EXPORT — never raw IPC, credentials, paths or DB handles)
- **Provider SDK**: plugins declare chat/image/video endpoints; the Plugins page APPLIES them into Settings (user owns the key) — real for all three provider kinds
- **Marketplace foundation**: CURATED_MARKETPLACE curated specs registry + docs/plugins (README + MANIFEST reference + publishing guide)
- **Deep integration**: plugin commands in the Command Palette; plugin prompts in the Prompt Library (badge); plugin presets in the Export Center (real render params)
- **Timeline undo/redo** (polish): inverse-op stacks for move/trim/split/delete/ripple (restores shifted clips)/markers; Ctrl+Z / Ctrl+Shift+Z in the shortcut catalog; invalid forward ops pop their entry

### ✅ v0.8.0 — Subtitles, Video Gen, Render Polish, Phase 8 AI (COMPLETE)
- **Subtitle Studio**: real SRT/VTT codecs in shared (tolerant parse + writers, unit-tested), SubtitleService (CRUD/import/export to exports/), Subtitles page, live cue overlay in the Timeline preview, **render burn-in** (subtitles filter, temp .srt, verified by integration test)
- **Video generation**: OpenAIVideoProvider (sync b64 + async job-polling + download URLs, abort, friendly errors; mocked-transport tests), settings.ai.video + 'videogen' credential, aiHost.generateVideo (consistency prompt + motion direction), job ai.generateVideo, registerGeneratedVideo (real bytes → video/generated/ + shot.videoAssetId + orphan pruning), preview plays the real video (engine-owned elements, drift-corrected, effects+camera), **render uses the real video file as clip source** (trim/scale/fps)
- **Render polish**: blend modes render for overlay tracks (CSS↔ffmpeg map + tpad + blend + exact trim), animated camera opacity bakes into per-frame alpha (geq lum+alpha), effects merge fix ({} payloads no longer NaN)
- **Phase 8 AI**: ai:analyzeScreenplay / directorNotes / continuityCheck (chatJson zod-validated; continuity merges rule-based cast cross-check), ai:productionReview orchestrated 3-step job + decision log, multi-agent personas in AI Assist, AI Workflows page (visual pipeline runner)
- **Scene editor**: music/SFX/ambience assignment UI (chips + role select) feeding Build Timeline

### ✅ Phase 7 — Production Suite (COMPLETE, v0.7.0)
- **Task Board** (kanban): 5 columns (TODO/IN_PROGRESS/REVIEW/APPROVED/FINAL), drag between columns, priorities (LOW/NORMAL/HIGH/CRITICAL), entity links (SCENE/SHOT/EPISODE/CHARACTER/LOCATION/MEDIA), crew assignment
- **Crew roster**: 10 studio roles (Director, Producer, Writer, Character Designer, Background Artist, Animator, Editor, Sound Designer, Voice Actor, Reviewer); deleting a member unassigns tasks, never deletes them
- **Governed approval pipeline**: APPROVAL_PIPELINES with forward maps — REVIEW approves OR sends back to REVISION (side state, not mandatory); backwards always free; characters/locations use ASSET statuses, episodes/scenes/shots use TASK statuses; `approvals:transition` validates + persists + logs (actor + note); Character editor status select goes through the pipeline live; LOCKED/FINAL edit-warning badges
- **Audit log**: every governed transition recorded (from/to/note/actor) — Production → Approvals tab
- **Entity versioning**: snapshot/restore/diff for CHARACTER, LOCATION, SCENE (screenplay), SHOT, STYLE_BIBLE; restore auto-snapshots current state first ('auto — before restore'); field-level diffs; History modal embedded in Character + Shot editors
- **Quality Control**: 10 automated checks (scene-no-shots, shot-no-frame, shot-dialogue-no-voice, scene-no-screenplay, scene-no-timeline, episode-no-scenes, shot-frame-missing-file, media-missing-file, character-no-appearance) with ERROR/WARNING/INFO severities + fix hints
- **Production analytics**: real aggregates (episodes/scenes/shots by status, frame/voice/timeline/screenplay coverage, assets, media, tasks, approval events, crew, versions) + Dashboard progress bars
- **Status persistence fix**: creative/storyboard update paths now persist `status` (preserving current status when the input omits it — no more silent resets)

### ✅ Phase 6 — Render & Export (COMPLETE, v0.6.0) — MASTER FLOW CLOSED END-TO-END
- **sceneRenderBuilder** (pure, fully unit-tested): timeline bundle + keyframes → FFmpeg `filter_complex`
  - VIDEO: per-clip effects chain (eq/hue/gblur/vignette — 1:1 with the preview), camera via `zoompan` with piecewise expressions sampled from keyframe curves (sub-sampled bézier/easeIn/easeOut/easeInOut), `rotate` for rotation, per-track `concat`, multi-track `overlay` compositing with `colorchannelmixer` opacity, frameless shots → `color=black` segments
  - AUDIO: per-clip `atrim` (in-point) → baked `volume='expr(t)':eval=frame` (clip × CLIP automation × track volume × MIXER automation) → `pan` matrix → `adelay` placement → `amix normalize=0` → exact duration; muted/solo-excluded tracks dropped; `anullsrc` silent bed fallback
- **RenderService**: renderScene (job: `render.scene`), renderEpisode (renders scenes in order + lossless `-c copy` concat stitch; unbuilt scenes → actionable VALIDATION_ERROR; temp parts always cleaned), listOutputs/deleteOutput (sandboxed to exports/), probeDuration/probeResolution via ffprobe, shared runner with `time=` progress parsing + cooperative abort
- **Export Center** (new "Render & Export" page): 7 professional presets (YouTube 1080p/4K, TV Broadcast, Web, Cinema Master 4K, Mobile 720p, Social 9:16), PREVIEW (ultrafast/CRF 30) vs MASTER (medium/CRF 18), outputs browser (size/duration/resolution/reveal/delete, live refresh), live render progress bar
- **Render Scene button on the Timeline page** with live job percentage
- **Real-FFmpeg tests**: in-test PNG encoder (deflate+CRC32) + WAV encoder; scene with camera zoompan + voice + music renders a REAL 1920×1080 MP4 verified by ffprobe; episode stitches losslessly; guards for missing timelines
- **THE GATE PASSED**: Project → Character → Scene → Screenplay → Storyboard → Image → Voice → Music → Timeline → **Render → REAL MP4 in exports/**

### ✅ Phase 5 — Editing Suite (COMPLETE, v0.5.0)
- **Master Timeline** (per-scene, canvas 2D): adaptive ruler, real frame thumbnails, REAL audio waveforms (Web Audio decodeAudioData peaks cached per asset)
- **Build Timeline**: one click assembles shots → VIDEO/VOICE clips (sequential, real durations), scene media → MUSIC/SFX/AMBIENCE tracks; `buildFromScene` + reset
- **Clip editing**: drag-move with magnetic snapping (clip edges, markers, playhead), cross-track moves with kind-compatibility rules, no-overlap enforcement (VALIDATION_ERROR), trim L/R with real in-point math, split at playhead preserving inOffset, plain delete + ripple delete (shifts clips at/after the deleted end across ALL tracks)
- **Markers**: ruler flags, add (M), select, delete, jump prev/next (,/.)
- **Zoom**: ctrl+wheel around cursor (4–480 px/s), Fit (0)
- **REAL playback engine** (PlaybackEngine, Web Audio): `<audio>` → MediaElementSource → clipGain → trackGain → StereoPanner → master → destination; start/stop at clip boundaries, drift resync >150ms, loop toggle
- **Audio Mixer**: channel strips per audio track + Master; custom pointer-driven faders, pan, mute, solo, dB display; volume automation (MIXER keyframes) + per-clip fades (CLIP keyframes) applied live
- **Camera System**: CAMERA keyframes per shot (x, y, scale, rotation, opacity — pro ranges), sampled live into the preview transform (Ken Burns)
- **Keyframe Editor**: SVG curve view with REAL sampled path, draggable keyframe dots, per-keyframe easing (linear/easeIn/easeOut/easeInOut/**cubic bezier** with Newton+bisection solver in shared), bezier control sliders, add/delete
- **Preview compositing**: multi-video-track layer stack (track order = z), per-clip opacity, 8 CSS blend modes, effects chain (brightness/contrast/saturate/hue/blur/grayscale/vignette) — all previewable now and mapping 1:1 to FFmpeg eq/hue/gblur for Phase 6 render
- **Configurable shortcuts (full system)**: SHORTCUT_ACTIONS catalog (16 actions), DEFAULT_SHORTCUTS ⊕ overrides in AppSettings.shortcuts, normalizeCombo/prettyCombo in shared, comboFromEvent + registry + global dispatcher in renderer, rebind UI in Settings (press-to-capture, conflict detection ⚠), palette Ctrl+K configurable
- **Custom dockable panels**: Preview/Inspector+Curves tabs/Mixer/Timeline with drag splitters + visibility toggles; sizes + hidden panels persisted in settings.editing.layout
- **Orchestration** (register.ts): shot delete → deletes CAMERA keyframes; media delete → removes its clips first; track delete → MIXER + CLIP keyframe cleanup; clip delete → CLIP keyframe cleanup
- **Renderer modules**: modules/timeline/ (TimelinePage, TimelineCanvas, PlaybackEngine, PreviewStage, MixerPanel, KeyframeEditor, InspectorPanel, waveform)

### ✅ Phase 4 — Media & Render (COMPLETE, v0.4.0)
- **Media Library**: Music / SFX / Ambience — import real audio files, categorize, assign to scenes with roles (Opening, Ending, Background, Insert, Battle, Romance, Tension), volume control, inline audio player, tags, search, reveal, delete
- **Render Engine (FFmpeg)**: renders a single shot to REAL MP4:
  - Frame image looped for shot's duration + voice audio
  - H.264 with `-tune animation` (same setting real anime studios use)
  - AAC 192kbps if voice exists, silent otherwise
  - 1920×1080, `yuv420p`, `+faststart`
  - Output in `exports/` folder
  - Job-based with real-time FFmpeg progress parsing from stderr
  - Render button on every shot (disabled if FFmpeg not found)
- **Migrations**: 0006_media_library (media_tracks + scene_media tables)

### ✅ Cross-cutting
- **Prompt Library**: 12 built-in professional manga/anime prompts (manga panels, character sheets, keyframes, style anchors, negatives, story tools), user CRUD, tags, copy, "Use in Assist"
- **Packaging**: .deb (Section: graphics) + AppImage, boot-tested before release
- **Website**: https://yuaberry.github.io/mirai-studio (sakura particles, animated gradient, genre marquee)
- **GitHub**: https://github.com/yuaberry/mirai-studio (public, releases v0.2.1/v0.3.0/v0.4.0)

### ✅ V1 Beta Experimental 14 — AI MARKETPLACE (real providers, no mocks)

**What it is**: a Marketplace page that lists the providers the app can ACTUALLY drive, with the LIVE model catalog fetched from the vendors' own endpoints, and a one-click "apply" that writes the provider into Settings.

- **Contracts** (`packages/shared/src/entities/marketplace.ts`): `MarketplaceProvider` (id, name, capability `chat|image|video|tts`, `protocol`, baseUrl, model, `requiresKey`, `freeTier`, **`watermarkFree`**, **`cloud`**, signup/docs URLs, honest summary + notes, credential slot) + `MarketplaceModel` (id, name, capability, providerId, `free`, price AS REPORTED by the vendor, resolutions, durations) + `MarketplaceCatalog` (providers + models + `configured` + `fetchedAt` + `degraded`).
- **9 curated cards, ALL implemented by the app** — no entry the app cannot drive (an unusable entry would be a fake button): `openrouter-chat`, `nvidia-chat`, `pollinations-image`, `pollinations-video`, `pollinations-speech`, `google-translate-speech`, `custom-image`, `custom-video`, `custom-tts`.
- **3 wire protocols → 3 adapters**: `openai` (OpenAI-compatible chat/images/video/TTS) · `pollinations` (images + video) · `google-translate` (keyless speech). The protocol is stored in Settings (`ai.chat.protocol`, `ai.image.protocol`, `ai.video.protocol`, `ai.tts.protocol`) and decides which adapter runs — a vendor change is a protocol switch, not a fork.
- **Live catalog** (`packages/core/src/marketplace/marketplaceService.ts`): the model list comes from the vendors' own `/v1/models` endpoints at call time (never hardcoded); a vendor that fails is reported in `degraded` and NEVER fatal. The E2E measured **9 providers / 579 models** live.
- **Live model counts measured in the E2E**: Pollinations video catalog exposes 24 models — **all `paid_only: true`** → 401/402 without a key. Pollinations image `flux` is the only keyless image model on the classic endpoint.
- **UI** (`apps/desktop/src/renderer/src/modules/marketplace/MarketplacePage.tsx`): provider cards grouped by capability, live model counts, key/no-key badge, free-tier badge, **watermark badge (honest)**, cloud badge, "Apply to Settings" (which writes the FULL `ai` section — lesson 95), and a deep link to Settings for the key.
- **IPC**: `marketplace:catalog` + `marketplace:apply` (`packages/shared/src/ipc/contracts.ts`, handlers in `apps/desktop/src/main/ipc/register.ts`).
- **Honesty rules encoded in the card itself** (not in a footnote): `watermarkFree: false` is printed on the card; `requiresKey: true` links to the signup page; `cloud: true` states that processing happens in the vendor's cloud.
- **Tests**: `packages/core/test/marketplace.test.ts` (7) + `packages/ai/test/pollinations.test.ts` (14) + `packages/ai/test/googleTts.test.ts` (13).

### ✅ V1 Beta Experimental 14 — REAL KEYLESS PROVIDERS (the free stack)

| Need | Provider | Protocol | Key | Measured behaviour |
|---|---|---|---|---|
| Chat / script | **NVIDIA NIM** (`integrate.api.nvidia.com/v1`) | openai | user key | 9,3s on `nvidia/nemotron-3-ultra-550b-a55b`; reasoning models 65–163s; burst → 429, cooldown ~10s |
| Chat (2nd) | **OpenRouter** | openai | user key | `include_usage` is an OpenRouter-only extension (lesson 88) |
| Images | **Pollinations classic** (`image.pollinations.ai`, `flux`) | pollinations | **none** | free tier = 1 img / 45s / IP → 402 = FREE_LIMIT (retryable); 404 = transient (retryable); output is **LOGO-STAMPED** (`watermarkFree: false`) |
| Video | **Pollinations media** (`gen.pollinations.ai/video/{prompt}`) | pollinations | key | `alibaba/wan-2.2-fast`; **every one of the 24 video models is `paid_only`** → 401 without a key; image-to-video needs the reference UPLOADED (414 otherwise, lesson 93) |
| Dubbing | **Google Translate speech** (`translate.google.com/translate_tts`) | google-translate | **none** | real MP3 @ 24kHz, 1 voice per locale |

**New adapters**: `packages/ai/src/pollinations.ts` (images + video + upload + `normalizePrompt` + retry/backoff + logo detection) and `packages/ai/src/googleTts.ts` (keyless speech, MP3 → WAV-safe bytes registered as real assets).

**Prompt hygiene**: `normalizePrompt()` collapses `\n` and control characters — the prompt-builder joins sections with `\n`, and the vendor endpoints reject/mangle raw newlines.

**Honest E2E result**: the VIDEO leg of the anime experiment ends with the vendor's real **401** ("video models are paid-only") recorded gracefully in the log — the app does NOT fake a video, and the card states the limitation.

---

## 7. WHAT REMAINS (true state as of V1 Beta Experimental 14)

Everything from the original roadmap phases is DONE. What remains is
cloud-only infrastructure — explicitly out of scope for local-first v1:

- [ ] Permission enforcement across MULTI-USER teams (needs cloud sync + auth)
- [ ] Remote marketplace install with hosted registry (needs hosting infra)
- [ ] Bundled FFmpeg for Windows/macOS builds (linux GPL static done; Win/mac
      equivalents: gyan.dev full builds / everbuild — pick at port time and keep
      shipping the license text + source pointer)

### 7.1 CLOUD PROCESSING ROADMAP (explicit: NEVER local)

**Decision (locked)**: every AI generation — image, video, speech, chat — runs in the **vendor's cloud**, never on the user's machine. The app is local-first for DATA (project DB, assets, timeline, renders) and cloud-first for GENERATION. There is no local GPU path, no local model server, and no "run it on my laptop" toggle.

Why it matters (measured in the E2E): a local-free stack CANNOT deliver studio-grade video — 24/24 Pollinations video models are `paid_only`, and the free tier's own limits (1 image / 45s / IP) make a 6-shot episode a 5-minute wait. Cloud is not a convenience here, it is the only path to the quality bar the user asked for.

| Stage | Today (local app) | Next (cloud) |
|---|---|---|
| Chat / script | NVIDIA NIM + OpenRouter, key in the vault | per-project usage metering + a server-side key relay (the user's key never leaves the app today) |
| Images | Pollinations classic (logo-stamped) | a keyless-to-paid tier with a **watermark-free** provider (the card states the truth per provider) |
| Video | Pollinations media, paid-only today | a cloud render queue with job polling, resumable uploads and a real reference-frame upload path |
| Speech | Google Translate speech (1 voice/locale) | a multi-voice TTS provider with per-character casting |
| Render | **local FFmpeg** (this one STAYS local — it is deterministic, licensed, and already ships) | keep local; the cloud lane is for GENERATION, not encoding |
| Storage | local project folders + tarball backups | optional cloud mirror of projects (opt-in, encrypted) |

**Rules for this roadmap**:
1. The cloud lane is a **provider adapter + job**, never a hidden upload of user data. Every byte that leaves the machine goes through an explicit user action.
2. The app must keep working **offline** for everything that does not need a vendor (editing, timeline, render, export) — a dead provider degrades ONE feature.
3. A provider that cannot be paid for is shown as **paid-only with the signup link**, never silently retried into a failure loop.
4. Credentials stay in the local vault (`safeStorage`); a future relay is opt-in per provider and must never be the DEFAULT.


### Completed in v0.13.1 (quality pass)
- [x] QC: task-overdue + scene-subtitle-overlap checks (with tests)
- [x] i18n: ALL page headers + Settings General wired (pt-BR surface complete)
- [x] Overdue badge on task cards
- [x] fetch-ffmpeg platform-aware (win/mac URLs config-ready, marked UNTESTED)

### Completed in v0.13.0 (the last roadmap gaps)
- [x] ASS (Advanced SubStation) subtitles — codec in shared, service + UI
- [x] Task due dates + calendar view — migration 0011 + TasksTab Calendar
- [x] Bundled FFmpeg (GPL static, libx264 — separate-process use, license ships in-archive) — no system FFmpeg needed anymore
- [x] Visual Workflow Builder node editing — drag-drop canvas in Workflows

### Historical note (was STALE before v0.13.0)
Phase 8 AI (Director notes, Continuity Engine, Screenplay Analyzer, personas,
production review orchestration, workflows runner) and render polish (animated
camera opacity curves, blend-mode compositing) shipped in v0.8.0 — but this
file's old WHAT-REMAINS checklist still listed them. Lesson: when finishing a
phase, update the checklist in the same session.


## 7b. EXPANSION ROADMAP (master prompt audit — v0.19.1)

Honest audit of the master prompt against the REAL codebase (17 releases deep):

| § | Master asks | State | Notes |
|---|---|---|---|
| 3 | Workspace/tabs/palette/session | DONE | command palette (Ctrl+K), session restore (last project+page), persisted picks, shortcuts |
| 4 | IP Management | PARTIAL | medium/seasons/demographic/dossier cover the IP vision; MISSING: IP graph, derived works inheritance, impact screen |
| 5 | Story Development Lab | PARTIAL | bible+adapt+analysis; MISSING: visual structure editor, foreshadowing/mystery planners |
| 6 | Character Performance Lab | PARTIAL | canonical sheets, QC appearance, dialogue analysis; MISSING: appearance lock, costume registry |
| 7 | Visual Dev Lab | PARTIAL | style bible+presets+image gen; MISSING: moodboards, color script, poster studio |
| 8 | Manga Pro | ABSENT | page/panel editor, lettering, RTL — the biggest missing module |
| 9 | Light Novel Pro | PARTIAL | screenplay editing + versions; MISSING: volume structure, EPUB/DOCX export, POV control |
| 10 | Storyboard Pro | MOSTLY | shots, durations, rearrange, approval states, AI frames; MISSING: shot list export, alt versions compare |
| 11 | Animatic & Timeline | DONE (scope) | timeline+keyframes+mixdown+FFmpeg render, scene/episode render, 14 export presets |
| 12 | Audio Workshop | PARTIAL | voice attach per shot, music library, audio mixdown; MISSING: voice casting/direction registry |
| 13 | AI Workflow Builder | PARTIAL | node builder (drag/reorder/run, localStorage); MISSING: typed node system, versioning, templates |
| 14 | Asset Intelligence | PARTIAL | asset library+hash dedupe(QC)+missing-file detection; MISSING: usage history, dependency graph |
| 15 | Continuity & Canon | PARTIAL | continuity engine + 12 QC checks + mature QC; MISSING: deterministic-vs-suspect separation UI |
| 16 | Review & Collaboration | PARTIAL | task board+approvals+versioning+crew; MISSING: roles enforcement (cloud), comments |
| 17 | Publishing Center | PARTIAL | dossier (.txt+.pdf) + 14 render presets; MISSING: channel checklists, EPUB/manga packages |
| 18 | Localization Lab | ABSENT | glossário i18n é de UI; translation workflow não existe |
| 19 | Creative Experiments | PARTIAL | generation has variations; MISSING: experiment lab with promote-to-project |
| 20 | Production Intelligence | DONE (scope) | production dashboard, QC, analytics, jobs, overdue |
| 21 | Providers/Fallback | DONE (v0.19.1) | retry+backoff, budgets, status surfacing, abort; fallback chain = future |
| 22 | Data Safety | DONE | WAL checkpoint backups, restore tested in smoke, migrations 0001-0011 |
| 23 | Plugin Architecture | DONE | manifest+permissions+registry+SDK; marketplace = cloud-only |
| 24 | UX | DONE | themes×5, loading/empty/error states, i18n pt-BR, density, auto-fit |

PRIORITY (dependency + user value — the next three deliverables):
1. **Manga Pro slice (§8)**: page/panel data model + editor + lettering (text as data, exportable) — unlocks the mangá medium end-to-end
2. **Light Novel Pro slice (§9)**: volume/chapter structure + EPUB export (dependency-free EPUB = zip+XHTML, mirrors the dossier pdfWriter pattern) — unlocks the LN medium end-to-end
3. **IP Graph (§4)**: derived works + impact screen on top of the existing versioning/QC


## 8. KEY ARCHITECTURAL DECISIONS (ADRs)

| # | Decision | Reason |
|---|---|---|
| D01 | Electron | TS backend, safeStorage, native modules, worker_threads |
| D02 | better-sqlite3 + versioned SQL migrations | Sync, fast, portable, one runner for App + Project DBs |
| D03 | Tests under Electron's Node (`ELECTRON_RUN_AS_NODE=1`) | Eliminates ABI drift between test and runtime |
| D04 | Own LoggerService (not pino) | Ring buffer for Diagnostics + sync file writes (async stream racing rename loses files) |
| D05 | Typed IPC contract table | zod validates both directions; renderer client fully typed |
| D06 | Credentials are write-only from UI | No `credentials:get` IPC channel exists |
| D07 | Jobs persist per-project DB | Portability + scoped recovery; open() auto-recovers PAUSED |
| D08 | Cancelled RUNNING jobs → CANCELLED, never FAILED/retried | Caught by tests, spec §8 |
| D09 | AI transport is injected FetchLike port | Fully testable offline; main wires `global fetch` |
| D10 | Built-in prompts use deterministic ULID-shaped ids (sha256→Crockford) | Idempotent seeding + schema-valid |
| D11 | npmRebuild: false in packaging | Native module compiled by rebuild:native; builder ships it (asarUnpack) |
| D12 | External backup after every milestone | A workspace loss incident (v0.1.0) taught us: code outside git needs a tarball |
| D13 | mirai-asset:// custom protocol | Restricted scheme (asset id → validated path inside project); no renderer path access |
| D14 | Frames are imported files, not generated placeholders | Real pipeline (validate → copy → registry → prune orphans); AI image gen separate |
| D15 | Prompt Library lives in the project DB (per-project) | Travels with backups/duplicates; global library = Phase 9 marketplace |

---

## 9. KNOWN ISSUES & LESSONS LEARNED

1. **bindings module**: `better-sqlite3` requires `bindings` and `file-uri-to-path` at runtime — bun hoists them to the root, but the packaged app only picks up app-level `node_modules`. **Always declare runtime deps explicitly in `apps/desktop/package.json` `dependencies`.** (This rule bit us AGAIN in v1.13 — for sharp's whole closure; see lesson 76.)
2. **Async stream racing rename**: `createWriteStream` + `renameSync` in the logger caused silent file loss (ENOENT swallowed by catch). Fix: use synchronous `appendFileSync`.
3. **Job cancellation**: RUNNING jobs that throw after being cancelled must become CANCELLED, not FAILED/retried.
4. **zod nested defaults**: `.default({})` needed on nested object schemas for `parse({})` to work.
5. **Working tree vs git**: `rm -rf` on the working tree to create a gh-pages branch destroyed `node_modules` (untracked). `git checkout` restored tracked files but not node_modules. **Always use orphan branches for gh-pages or be very careful with `rm -rf`.**
6. **gh-pages push**: The gh-pages branch accumulated 1.6GB of garbage. Fix: create a clean orphan branch with just the 4 website files and force-push.
7. **BuildImagePrompt**: The Style Bible step in the smoke test must run BEFORE the image pipeline step (dependency order matters in smoke tests).
8. **gh-pages from a monorepo**: NEVER `git checkout main -- .` on the gh-pages branch — it pulls the whole tree into the orphan branch and bloats pushes past GitHub limits (1.6 GB → HTTP 408 rejected). Always create a clean orphan branch containing ONLY the website files, then force-push to `gh-pages`.
9. **String replace pitfalls**: scripted bulk edits replacing `ctx.` with `tctx.` also match inside `tctx.` → `ttctx.`. Also zod `.default()` fields: service methods should accept `z.input<T>` (defaults optional), not `z.infer<T>`.
10. **better-sqlite3 ABI**: after ANY `bun install` (node_modules wipe), run `node apps/desktop/node_modules/electron/install.js` + `bunx @electron/rebuild -f -w better-sqlite3` (inside apps/desktop; the root script now does this). Symptom if skipped: `tsc: command not found` or native module ABI mismatch.
11. **Smoke context lifetime**: the ARCHIVE step closes the project — later steps must re-open (`projects.open(summary.path)`) before touching project services.
12. **TanStack + settings**: `useUpdateSettings` takes the AppSettings object directly (not `{settings}`); Modal requires `open` prop and `width` is a CSS class string (e.g. `max-w-lg`).
13. **Template-literal interpolation braces**: `${x ?? '...}'}` — a `}` inside a string inside an interpolation closes the interpolation early and corrupts the line. Extract such strings to constants (`zxCenter`).
14. **Appending code to a class file**: `cat >>` lands AFTER the class-closing `}` — methods end up outside the class. Always re-check the brace balance.
15. **Real-media smoke fixtures**: FFmpeg only decodes REAL files. The smoke now carries minimal in-script encoders (PNG via deflate+CRC32, WAV via RIFF headers) — reuse them for any future media step; never feed `Buffer.alloc` fakes into render tests.
16. **Rendered smoke state**: scene media assigned in earlier smoke steps persists in the timeline — before rendering in a test, swap fake-byte media assignments for real files (removeFromScene + assign real WAV).
17. **Never lint-fix imports blindly**: removing an "unused" import that a zod object references at module scope compiles away in the bundler as a runtime ReferenceError (`zTaskStatus is not defined`) before typecheck catches it in a stale run. Always re-run typecheck immediately after every lint change.
18. **Zod input defaults clobber**: `updateX(input)` with `.default()` fields OVERWRITES omitted fields (role → SUPPORTING). Updates must preserve current values (`parsed.status ?? existing.status`) — never blind-default on update paths.
19. **Linear pipelines are wrong for approvals**: REVISION is a side state (REVIEW approves forward or returns to REVISION), not a mandatory step. Model pipelines as forward-transition MAPS, not ordered arrays.
20. **FFmpeg filter facts (tested)**: tpad modes are `add|clone` (NOT `color` — the color is a separate option); `geq` REQUIRES a luma/rgb expression even for alpha-only edits (`lum='lum(X,Y)'` passthrough) and reads planes via `lum(X,Y)`/`alpha(X,Y)` functions, NOT bare `r`/`alpha` variables; subtitle paths need `\:` and `\'` escaping.
21. **`split(/\s+/)` on strings with leading spaces** yields an empty first element — `.trim()` before splitting (VTT to-timecode parse bug).
22. **DB rows with partial JSON** (`'{}'` literals) must be merged over defaults when parsed — naive field access produced `NaN` filter expressions that only surfaced at FFmpeg runtime. The FFmpeg integration tests are the gate that catches these.
23. **Workspace `exports` maps block subpaths**: `@mirai/core/src/...` imports silently vanish in bundling. Export new symbols from the package index instead.
24. **Enable/disable maps default to the SAFE value**: an "absent = enabled" map combined with `delete on enable` inverts the default and breaks round-trips (plugin state test caught it). Store the actual boolean; absence = disabled.
25. **Python-scripted edits miss as often as they hit**: three of this session's import patches didn't match the real file (different context lines) and silently no-op'd. ALWAYS grep the result immediately after every scripted edit.
26. **`import type` is erased, runtime `require()` of user code is fine in main**: the PluginHost loads user plugins via CommonJS require exactly like editor extensions do — the scoped API + permission gates are the security boundary, not module loading.
27. **Sync-throwing policy functions**: never wrap a synchronous-throwing validator in promise-style try/catch scaffolding in smoke tests — assertExplicitCastAllowed throws synchronously; use a plain try/catch.
28. **The Producer must respect the author**: autoproduce skips bible drafting when a premise exists and dedupes characters by name — tests must assert that BEHAVIOR (skip + dedupe), not blind counts.
29. **Never embed the license PRIVATE key anywhere in the repo** — tests generate runtime Ed25519 keypairs and inject the public key; the production pair lives only on the dev machine (private: `mirai-license-private.pem` next to the backups).
30. **spawnSync detect timeouts (5s) can be transient under load** — a "FFmpeg not installed" smoke skip that comes and comes is system load, not a bug; re-run before debugging code.
31. **Website link rot is silent**: the download hrefs still pointed at v0.2.1 filenames after eight version bumps (the visible version text was updated, the filenames weren't). Always verify BOTH the version label AND the asset filenames in hrefs when bumping versions.
32. **Check the CSS variable vocabulary before writing new styles**: the site uses `--raise/--panel/--bg/--accent`, not `--bg-raise/--pink` — appending a block with wrong var names silently renders as broken colors. Grep `:root` first.
33. **Producer/dedupe semantics must be tested as BEHAVIOR**: autoproduce skips existing premises and dedupes character names by design — assertions that count blind totals fail; assert the skip + dedupe happened instead.
34. **Native `<select>` popups ignore the app theme on Linux**: without `color-scheme: dark` on html + explicit `option { background/color }`, dropdown lists render system-white and become unreadable. Test select-heavy screens (Settings, New Project) on every styling change.
35. **The whole UI is rem-based — the root font-size is the responsiveness knob**: setting `document.documentElement.style.fontSize` (density 14/16px × uiScale) rescales EVERYTHING cleanly; no per-page responsive work needed.
36. **User-reported UI scale issues** = density/uiScale settings; the default (comfortable × 100%) may look oversized on small/laptop screens — direct users to Settings → General → UI scale.
37. **Bump tests with tier upgrades**: when changing encoding defaults (CRF/preset), builder unit tests assert the OLD values — update expectations in the same commit (the CINEMA integration test catches what unit tests miss).
38. **image-to-video is the consistency unlock**: passing the storyboard keyframe as `input_reference` keeps character design locked from board to clip — default ON; text-only fallback when the shot has no frame.
39. **NEVER hardcode window dimensions**: a fixed 1440×900 BrowserWindow was literally larger than laptop screens (1366×768) — the user's "app is off my screen" report. ALWAYS clamp to `screen.getPrimaryDisplay().workAreaSize` and maximize on small displays. Same class of bug: modals must be `max-h-[calc(100vh-…)] overflow-y-auto`, never assume viewport height.
40b. **Solid-color clips compress brutally**: a 4K CRF-14 render of a solid-color frame can be < 20KB — size floors in render tests must account for content trivially compressible (8KB floor), not bitrate expectations.
41. **"Still too big" reports usually mean an OLD BUILD**: screen fixes land only after the user installs the new release — always tell them WHICH version to download, and make the fix self-acting (autoFit) so no setting hunt is needed. When clamping windows, ALSO hard-clamp after ready-to-show (WMs restore session sizes) and use useContentSize (title bars steal height otherwise).
42. **Genre taxonomy = TWO lists**: ANIME_GENRES (genres.ts) holds the tags; MATURE_GENRES (license.ts) gates the adult block via filterGenres — add mature tags to BOTH or the filter and QC classification drift. Currently 293/41.
44. **The masquerade corruption**: a `}` silently replaced by `"` inside JSX (`onClick={onClose"`) breaks tsc AND esbuild at a line that LOOKS perfectly clean in sed/cat -A output — because eyes read what they expect. NEVER verify JSX by eyeball: run `bunx esbuild <file> --outfile=/dev/null --loader:.tsx=tsx` (2s) after every scripted edit batch. During the hunt, git stash/checkout/apply cycles MUTATED the file further — after ANY restore cycle, re-verify the whole file parses before debugging content.
45. **Python heredoc edits on TSX are radioactive**: two silent corruptions in ONE session (SubtitlesPage + ProductionPage), both in re-emitted JSX blocks. Rule: python is fine for .ts/.json/yaml anchors; for TSX use the Edit tool (exact oldString matching fails loudly, no escaping layers).
46. **`__dirname` depth math**: from packages/core/src/render, THREE `..` = packages/, not the repo root — probe with a temp test printing computed paths instead of assuming; vitest provides __dirname per real file location.
54. **Import cycles crash CJS boot at runtime, not at typecheck**: dossier.ts ⇄ project.ts (PROJECT_MEDIUMS vs CONTENT_RATINGS) — typecheck GREEN, vitest GREEN, smoke GREEN, and the PACKAGED APP died with 'Cannot access before initialization'. The boot test (timeout 20 + grep Uncaught) is the last line of defense — NEVER skip it. Rule: shared entities keep a strict hierarchy (dossier imports from project, never the reverse).
73. **Stale Electron SingletonLock kills every future launch**: `app.kill(9)` leaves `<user-data-dir>/SingletonLock` behind, and the NEXT instance with that --user-data-dir exits instantly (no window, no error) — CDP connects to ghosts and everything reads undefined. RULE: `rm -f <dir>/SingletonLock SingletonCookie SingletonSocket` before EVERY packaged-app CDP run. Also: a kill(9) storm once left the profile's app.sqlite WAL-corrupted and the registry was silently recreated empty — seed/verify the registry before blaming the app.
72. **UI releases verify through CDP DOM assertions, not eyes**: this model CANNOT read images (screenshots are unusable as direct evidence). The v0.26 UI polish was verified with CDP Runtime.evaluate assertions against the PACKAGED app (group labels, active-bar opacity, spine/description presence, computed transition properties) — quantitative, reproducible, honest. RULE: for UI work, ship a small shots/assert script under /tmp/opencode (see v26-verify.ts) and assert the DOM/computed styles; screenshots still go to docs/ for humans.
74. **Runtime.evaluate is PLAIN JavaScript — zero TypeScript**: `getDescriptor(...)!.set` is a SyntaxError in CDP ('Unexpected token !'). Hours lost to 'undefined' results that were really exceptionDetails. RULE: CDP expressions must be TS-free (no `!`, no type syntax); wrap the descriptor access in a null check; when an evaluate returns undefined, capture the RAW message first — exceptionDetails tell the truth (lesson 71's evidence-first rule, CDP edition).
75. **ffmpeg `-loop 1` hangs on a 1x1 PNG**: image-to-video assembly with a 1×1 frame (e.g. a smoke-test fixture) makes ffmpeg start but NEVER emit 'close' — the smoke V32 step hung for 10+ minutes at 0% CPU. Fix: use a real-size PNG (32×32 via makeRealPng, matching V30's real-media fixtures). RULE: never feed a 1×1 image into ffmpeg `-loop 1`; real frames are at least 32×32 (production frames are 768×1344+).
76. **A native module that loads its binding EAGERLY kills the main process at IMPORT time**: sharp resolves and dlopen()s its platform binary (`@img/sharp-<platform>`) the moment the module is first imported. `mangaService.ts` had a top-level `import sharp from 'sharp'`; because `sharp` was NOT in `apps/desktop/package.json`, `externalizeDepsPlugin()` did not externalize it → rollup BUNDLED sharp's JS into `out/main/index.js` → the bundled code still `require`d the native binary, which was never shipped → EVERY packaged release (deb/AppImage/exe/dmg) died in the main process BEFORE the window existed ("Could not load the 'sharp' module using the linux-x64 runtime"). The symptom (no window, nothing on screen) reads like a hung app; the dev build worked because it resolves sharp from the workspace `node_modules`. FIX — all four layers: (a) declare `sharp` in `apps/desktop` `dependencies` so it stays external and electron-builder ships it; (b) declare its FULL runtime closure explicitly, because with Bun's isolated layout electron-builder collects only the app's DIRECT deps (lesson 1): color, color-convert, color-name, color-string, detect-libc, is-arrayish, semver, simple-swizzle + the platform binaries in `optionalDependencies` (@img/sharp-*, @img/sharp-libvips-*); (c) `asarUnpack: node_modules/@img/**` — a `.node`/`.so` cannot be dlopen'ed from inside the asar; (d) defense in depth — load sharp LAZILY (`createRequire` + try/catch) so a missing binary degrades ONE feature instead of preventing startup. RULE: a native dependency that loads eagerly must NEVER be imported at module scope in a bundled core module.
77. **The PACKAGED app must be BOOTED before release — unit tests, the dev build and the backend smoke cannot see packaging regressions**: the manga-proof path only touches sharp when a proof is exported, so the backend smoke (68/68) stayed GREEN while every shipped package could not open. New gate `apps/desktop/scripts/smoke-packaged.mjs` (wired into release.yml: full window boot under xvfb on Linux, static+raster on Windows/macOS) asserts: the native runtime is unpacked in the archive, sharp rasterizes FROM THE ARCHIVE, and the main window becomes ready ("Main window ready" in the app log). Run locally with `bun run smoke:packaged` after `bun run package:dir`. RULE: a release is not green until the ARTIFACT boots — CI that only tests the source tree certifies nothing about the download.
78. **`asar extract-file` WRITES INTO THE CURRENT DIRECTORY**: it does NOT print to stdout — it EXTRACTS the file into the CWD, overwriting whatever is there. Running it from the repo root replaced the ROOT package.json with the app's (electron-builder sanitizes it: no `scripts`, no `devDependencies`), and running it from apps/desktop did the same to the desktop manifest — the corrupted manifests reached the commit. RULE: (a) never run `asar extract-file` inside a repo; use a READ-ONLY path (`ELECTRON_RUN_AS_NODE <electron> -e "require('<asar>/package.json').version"`); (b) after any command that can write, `git status` + `git diff package.json` — lesson 55 ('never trust the print') applies to file-modifying commands too; (c) **the safety net WORKED**: the CI's first step (`bun install --frozen-lockfile`) failed in 20 seconds with 'dependencies in package.json changed since bun.lock was saved: @electron/rebuild was removed'. Keep that step mandatory — it is the cheapest possible canary for a broken manifest.
79. **A SYSTEM libvips can SILENTLY REPLACE the bundled one (same SONAME) and abort the whole process**: sharp's addon is linked against `libvips-cpp.so.42`; the distro's libvips package ships a file with the SAME SONAME. When the bundled copy is not found where the addon's RPATH expects it, the dynamic linker silently loads the system one — a DIFFERENT ABI than the prebuilt addon was compiled against → the process dies inside libvips with `Bail out! ... VImage8.h:134: vips::VObject& vips::VObject::operator=(...) assertion failed: (!a.vobject || VIPS_IS_OBJECT(a.vobject))` (the abort happens in sharp's OWN inline C++ code, so the file path in the message is sharp's build path, not the system's). `SHARP_IGNORE_GLOBAL_LIBVIPS` is consulted ONLY at INSTALL time (`sharp/install/check.js`, `src/binding.gyp`) — it does NOT influence runtime resolution; the runtime path is the dynamic linker (the addon's DT_RPATH) plus the system library search path. FIX (runtime, portable): compare `sharp.versions.vips` with the version published by the bundled runtime (`@img/sharp-libvips-*/versions.json` → `"vips": "8.15.3"`) right after sharp is loaded and refuse to rasterize with an actionable error — the feature degrades instead of taking the app down. NOTE: `process.dlopen` CANNOT preload a plain C/C++ shared object (Node expects an N-API module and answers "Module did not self-register"); there is no portable way to force a library path at runtime — the fix is to GUARANTEE the packaged layout and to VERIFY what was loaded.
80. **A packaging gate must verify RESOLUTION, not only PRESENCE**: the first version of the packaged smoke only checked that SOME `@img/*` folder contained a `.node` — it happily passed a package whose bundled libvips was missing (the addon then falls back to the system libvips → the abort of lesson 79). The gate now asserts, in order: (a) the `@img` tree WITH versions and file sizes (so the CI log shows exactly what was published); (b) `ldd`/`otool -L` on the addon — the same lookup rules the loader uses — proving the libvips dependency resolves to a file INSIDE the package; (c) the system libvips that could conflict (`ldconfig -p`), printed as a diagnostic; (d) the SHIPPED bundle carries the guard, read READ-ONLY from inside `app.asar` (a ~30-line asar reader: the archive is a pickle header + the file bytes — `asar extract-file` is forbidden, lesson 78); (e) the raster probe prints the libvips version it actually loaded AND the file the kernel mapped (`/proc/self/maps`), which must equal the bundled one. RULE: a gate that only checks "the file exists" proves nothing about what the loader will do — assert the RESOLVED path.
81. **THE REAL CAUSE OF THE `VImage8.h` ABORT IS NOT A SUBSTITUTED libvips — IT IS ELECTRON'S GLIB**: the CI abort (`Bail out! ... VImage8.h:134 ... assertion failed: (!a.vobject || VIPS_IS_OBJECT(a.vobject))`) is the well-known Electron-on-Linux bug electron/electron#46323, documented by sharp itself ("Electron and Linux": "Binaries provided by Electron for use on Linux dynamically link against a globally-installed glib and leak its symbols into the process space"). EVIDENCE (measured locally with `readelf -d`, `nm -D` and `LD_DEBUG=bindings`): (a) the Electron binary has `libglib-2.0.so.0`/`libgobject-2.0.so.0` in DT_NEEDED, so the SYSTEM glib is ALWAYS in the global scope and is INITIALIZED BEFORE sharp's addon (the global scope wins over the local one in glibc); (b) the prebuilt `libvips-cpp.so.42` embeds glib STATICALLY (no glib in DT_NEEDED, 1739 exported `g_*` symbols) yet 10 of its own `g_*` calls still bind to the system glib (e.g. `g_ascii_table`, `g_timeout_funcs`) — the library is SPLIT; (c) sharp's addon has NO glib in DT_NEEDED, so its `g_type_check_instance_is_a`/`g_object_ref` resolve to the SYSTEM glib, while the GTypes of the libvips objects are registered in the STATIC glib. The two registries agree only BY COINCIDENCE (same glib version + same registration order) — on Ubuntu 26.04 (glib 2.84+, the current CI runner) they diverge and libvips' own C++ code aborts. Reproduced locally: sharp 0.35.5 + `LD_PRELOAD=libglib/libgobject` -> `GLib-GObject-CRITICAL **: g_object_ref: assertion 'G_IS_OBJECT (object)' failed`. CONSEQUENCES: (a) upgrading sharp does NOT help (0.34/0.35 only changed the libvips SONAME to `libvips-cpp.so.8.18.7`; the glib split is identical); (b) `RTLD_DEEPBIND` CANNOT be used — Node/Electron's `process.dlopen` accepts only RTLD_LAZY|NOW|NODELETE|NOLOAD and answers `ERR_DLOPEN_FAILED: invalid mode for dlopen(): Invalid argument` (the patch that was briefly committed BROKE the feature and had to be reverted); (c) `LD_PRELOAD` of the bundled libvips SEGFAULTS (two glibs in one process); (d) `ELECTRON_RUN_AS_NODE` does NOT avoid the system glib (it is in the binary's DT_NEEDED). FIX (the one the upstream projects use): on LINUX ship sharp's WEBASSEMBLY build (`@img/sharp-wasm32`) and DROP the native `@img/sharp-linux-*` / `@img/sharp-libvips-linux-*` packages — the WASM runtime carries its own glib inside the module, so no dynamic symbol interposition is possible and sharp's own loader falls back to it by itself. macOS/Windows keep the native build (no glib conflict, and it is ~2x faster). VERIFIED: the packaged app now maps the SYSTEM libglib AND rasterizes with zero GLib criticals.
82. **`@emnapi/runtime` >= 1.4 IS INCOMPATIBLE WITH `@img/sharp-wasm32@0.33.5`**: the WASM host runtime threw `TypeError: Cannot read properties of undefined (reading 'push')` from `sharp/lib/utility.js` -> `sharp.libvipsVersion()`. Tested matrix: 1.2.0 OK, 1.3.1 OK, 1.4.5 BROKEN, 1.5.0/1.6.0 BROKEN. RULE: pin `@emnapi/runtime` to an EXACT version (1.3.1) in `apps/desktop/package.json` AND add a root `overrides` entry for it — otherwise the lockfile silently resolves a newer one under `@img/sharp-wasm32` and the packaged app cannot even LOAD sharp.
83. **EVERY PACKAGE MANAGER SKIPS A PACKAGE WHOSE `cpu` FIELD DOES NOT MATCH — the WASM runtime must be fetched BY HAND**: `@img/sharp-wasm32` declares `cpu: ["wasm32"]`, so `bun install` reports `skipping @img/sharp-wasm32@0.33.5: unsupported platform (wants cpu "none")` and never puts it on disk (npm behaves the same — sharp's own hint is `npm install --cpu=wasm32 sharp`). It therefore has to be downloaded and extracted explicitly, exactly like the FFmpeg binaries (`apps/desktop/scripts/fetch-ffmpeg.mjs`). The new `apps/desktop/scripts/prepare-sharp-runtime.mjs` does it: it installs the pinned `@img/sharp-wasm32` + `@emnapi/runtime`, removes the native Linux @img packages, and (on macOS/Windows) keeps the native runtime and removes the WASM one. It only touches `node_modules` — `bun install` restores the original layout. RULE: a runtime whose platform does not match the build machine must be fetched by the packaging script, not by the package manager.
84. **electron-builder COLLECTS ONLY THE APP'S DIRECT DEPENDENCIES, and MISSING optionalDependencies ARE SILENTLY SKIPPED**: `app-builder node-dep-tree --dir apps/desktop` returns exactly the app's direct deps (NOT the transitive closure — `@emnapi/runtime`'s own dependency `tslib` does NOT appear, and the native @img packages appear only because they are declared in `optionalDependencies`). That is why the whole sharp closure is declared by hand (lesson 76). It also means the platform swap can be done purely in `node_modules`: after `prepare-sharp-runtime.mjs` removes `@img/sharp-linux-*`, the tree simply stops listing them (no error) and `@img/sharp-wasm32` — physically present, declared in `optionalDependencies` — IS collected. The asar unpack rule `node_modules/@img/**` already covers the `.wasm` file, and the pure-JS `@emnapi/runtime` stays inside the asar.
85. **THE MACOS PACKAGE LAYOUT HAS TWO `resources` FOLDERS**: `Mirai Studio.app/Contents/MacOS/resources` (NOT the app archive) and `Mirai Studio.app/Contents/Resources/app.asar` (the archive). The first version of the packaged smoke joined `<binary dir>/resources` blindly and failed with "app.asar.unpacked/node_modules is missing — the app archive is malformed" on macOS, which killed the whole release (the publish job needs all four jobs). The gate now resolves the resources dir by looking for the one that actually CONTAINS `app.asar`.
86. **BUN'S ISOLATED LAYOUT MAKES THE DEV RESOLUTION DIFFERENT FROM THE PACKAGED ONE**: in the workspace, `require('sharp')` resolves through the store (`node_modules/.bun/sharp@0.33.5/node_modules/sharp`) and therefore finds the native binding in `node_modules/.bun/@img+sharp-linux-x64@.../...`, even when `apps/desktop/node_modules/@img/sharp-linux-x64` was removed; inside the package there is no store, so the resolution walks `app.asar/node_modules/@img` and finds ONLY the WASM runtime. CONSEQUENCE: the dev build uses the native runtime and the release uses the WASM one — the packaged smoke gate is therefore the ONLY place where the shipped runtime is exercised, and it MUST rasterize a real SVG from the archive (it does). RULE: never validate a native runtime only in the workspace.
87. **sharp's PACKAGE LAYOUT IS NOT THE SAME ON EVERY PLATFORM**: on macOS and Linux the libvips ships in a SEPARATE package (`@img/sharp-libvips-darwin-arm64` / `@img/sharp-libvips-linux-x64`), but on **Windows there is no `@img/sharp-libvips-win32-*` package at all** — the DLLs (`libvips-cpp.dll`, `libvips-42.dll`) live INSIDE the addon package (`@img/sharp-win32-x64/lib/`), which is also the only one with a non-empty `versions.json` (the Linux/macOS addon packages ship an EMPTY one, so sharp falls back to the libvips package for the versions). A gate that requires a `sharp-libvips-*` package therefore passes on macOS/Linux and FAILS on Windows for the wrong reason — the Windows CI job died with "the bundled libvips is missing from the app archive" while the package was perfectly complete. RULE: assert the layout PER PLATFORM (Windows: the DLLs inside the addon package; macOS/Linux: a separate libvips package) and NEVER assume the npm package names are symmetric across platforms. The same gate now refuses the WASM runtime outside Linux and the native Linux runtime inside Linux.
71. **Dump before you assert on generated markup**: three failing 'proof' assertions were MY arithmetic (wrap break point, auto-stack regex matching the page border, un-rounded 633.84 vs 634) plus one backwards greaterThan — the CODE was right. When a generated-content test fails, write the artifact to /tmp and READ it before touching the code (the v0.22 lesson 63 'user logs first' applies to your own tests: evidence before theory).
70. **Never trust assumed column names — grep the migration before writing SQL**: ImpactService queried `shots.voice_asset_id` from memory; the real column is `audio_asset_id` (0005 named it audio). The test caught it instantly. Same session: kv_store has an `updated_at NOT NULL` the naive copy forgot. RULE: before writing SQL against an existing table, `grep 'CREATE TABLE x\|ALTER TABLE x' migrations.ts` — two minutes that save a failed release.
69. **Write-tool silently decodes XML entities in source code**: writing `.replace(/"/g, '"')` through the Write tool produced a NO-OP (`.replace(/"/g, '"')`) — the entity decoded into the raw char. The epub-era lesson (entities via python string concat: chr(38)+'quot;') applies to TS SOURCE too, not just heredocs. RULE: after writing any file that contains XML entities, grep the literal `amp;`/`quot;` — if the output shows a bare `&` followed by the entity name, it survived; if it shows the raw char, re-fix via python concat. The docx xmlEscape no-op was caught by a unit test, not by luck.
67. **Website download links MUST be asset-name-verified**: the site's download buttons had been pointing at `mirai-studio_0.10.0_*.deb` under every newer tag — 404ing for TWELVE releases. Nobody clicked them until now. RULE: every release checklist includes curl -L HEAD on every download URL (asset names carry their own version — they drift from tag labels); the site now derives them from the real names.
68. **gh release create + asset upload is all-or-nothing**: gh creates a DRAFT, uploads assets, then publishes — if ANY asset upload fails, it DELETES the draft and you get a bare 404 with `tail -1` hiding the first error. RULE: create the release with --notes-file ONLY, then `gh release upload ... --clobber` in a separate step so failures are attributable; and create the release BEFORE dispatching the CI (publish job = "release not found", lesson 62 repeated).
66. **git commit -am SKIPS UNTRACKED FILES**: three brand-new v0.21.0 files (component, service, test) never made it into the tag — the CI caught it (rollup: 'Could not resolve ./ai/aiUsage'), but the release notes were already published. RULE: feature commits are ALWAYS 'git add -A' first, verify 'git status' is EMPTY before committing; -am is only for edits to tracked files. The v0.21.0 tag had to be force-moved and CI re-run.
64. **Linux 'app shows with no icon'**: electron-builder's generated postinst runs update-desktop-database but NEVER gtk-update-icon-cache — Cinnamon/Mint keeps a stale hicolor cache. Custom deb hooks must reproduce the default steps VERBATIM (chrome-sandbox chmod 4755 or the app breaks) and append the cache refresh; verify inside the built package (dpkg-deb -e + grep).
65. **README screenshots from the running app**: CDP Page.captureScreenshot against the packaged app with the user's real profile copy; seed a showcase project through the real services first (registry lives in the profile's app.sqlite); navigate via DOM clicks; check md5s — identical hashes = a click that silently missed (hub==overview taught it). Cards on the hub are divs, not buttons.
63. **User bug reports are in the logs**: 'provider Error no docx' — read ~/.config/@mirai/desktop/logs BEFORE theorizing: the import size (119k chars), provider (NVIDIA), settings (maxTokens 2048) were all THERE; the fix wrote the exact token budgets the data demanded. Add logging on failure paths too (analyzeNotes logged nothing — now chatJsonCore logs retries).
61. **Local green ≠ CI green (ABI)**: every locally-boot-fine release shipped BROKEN from CI because node_modules was locally rebuilt against Electron's ABI once — CI installs fresh (Node ABI) and npmRebuild:false packs it as-is. ANY native module project MUST run its rebuild step inside every CI job that packages. ACCEPTANCE TEST for packaged apps: dpkg-deb -x (no root) + ELECTRON_RUN_AS_NODE require of the packed .node — ABI_FAIL/ABI_OK in one line; require the .node FILE directly (requiring the package hits 'bindings' resolution through the asar and fails misleadingly).
62. **The publish job needs the release to EXIST**: gh release upload <tag> fails when the release hasn't been created yet — create the release (can be local-artifacts-only) before the CI publish step, or give publish a 'gh release create || true' first step. Also: gh run rerun --failed may print 'cannot be rerun' yet work — verify conclusions after.
58. **electron-builder rpm is a 3-vocabulary minefield** (6 CI runs): (a) rpm without artifactName uses the package name "@mirai/desktop" — the SLASH creates a phantom directory and fpm dies; (b) RPM spec names cannot contain SPACES — productName 'Mirai Studio' lands raw in the spec; fix: rpm.packageName: mirai-studio; (c) compression: electron-builder rewrites ANY xz to xzmt (threaded) which Ubuntu rpmbuild rejects; the schema enum is gz|bzip2|xz|lzo, fpm's vocabulary is none|xz|xzmt|gzip|bzip2 — bzip2 is the ONLY value valid in all three layers; (d) inserting a YAML block by matching a PREFIX line dropped it INSIDE another target's properties (deb's priority leaked into rpm and broke the GLOBAL schema on every platform). LESSON: when a config edit breaks N unrelated jobs, suspect YOUR config, not the runners — the schema error named the exact property.
59. **Workflow tag-trigger chicken-and-egg**: a workflow file introduced IN the tagged commit does not fire on that tag push (GitHub registers triggers from existing workflows) — dispatch manually via workflow_dispatch --ref <tag> the first time; future tags fire normally. Moving a tag after creating its release: git tag -f + push --force refs/tags/<tag> — CI publish uses gh release upload --clobber so re-attaching works.
60. **Never guess download URLs**: the osxexperts path I invented 404'd on CI — verify asset names via the GitHub API (gh api repos/<owner>/<repo>/releases/latest --jq '.assets[].name') and curl -sI the raw URL BEFORE shipping them; eugeneware/ffmpeg-static + joshwnj/ffprobe-static are the verified macOS binary sources (direct download branch needs mkdir + chmod 755 — writeFileSync strips the exec bit).
56. **Focus thieves in modals**: an effect with deps [open, onClose] + ref.current?.focus() + an INLINE onClose lambda = the dialog steals focus from inputs on every keystroke — 'user types one letter, typing disappears'. Rules: (a) focus-on-open must depend on [open] ONLY; (b) never pass inline lambdas across components for effect deps — memoize; (c) PROVE UI bugs against the PACKAGED app with CDP (Runtime.evaluate + mark-the-node + real KeyboardEvents) — fresh-profile testing missed this because it is locale/state dependent ('Novo Projeto' broke the first probe regex).
57. **pkill -f self-match hangs the shell**: pkill -f mirai-studio matches the persistent shell's own command line → kills its own process group → tool calls die silently. Use pgrep -x + kill by PID.
55. **Silent python replaces again (twice in one session)**: (a) 'fixed typo' printed while the m.index+m.index typo stayed (quote-style mismatch in the pattern); (b) 'ok' printed while ctx.root stayed (projectCtx had already become ctx). ALWAYS assert `old in s` before s.replace in scripted edits, and grep the RESULT — never trust the print.
53. **git add -A swept a secret**: the license receipt (MIRAI-STUDIO-PRO-KEY.txt) lived in the repo root and was committed in v0.13.0 by an add -A — publicly leaking the user's Pro key for 3 releases. Response: filter-branch purge of all history (+ tag re-creation + force-push, verified 404 on raw.githubusercontent), key ROTATED (new 10-year key in /home/llinux/MIRAI-STUDIO-PRO-KEY.txt, holder 'rotated 2026-10'), receipt moved outside the repo. RULE: run git status BEFORE every add -A and name files explicitly when anything sensitive is near the worktree; filter-branch deletes local tags (recreate + force-push the rewritten ones).
50. **Backticks in bash heredocs are radioactive**: a backtick-quoted word inside a python heredoc string ran as a command substitution (the commit message lost the word "content" — harmless but real). Use plain words in strings inside heredocs. Verify the rendered result (git log --format=%B) after any scripted commit.
51. **cmdk 0.2 → 1.x broke Dialog semantics**: overlay/content are now SIBLINGS — overlay classes no longer center the content; the content needs its own fixed positioning + z-index (user saw a black screen). When upgrading UI libs, re-check every customization point against the new DOM shape.
52. **Settings full-object writes clobber**: any writer that spreads a cached object over shared settings can wipe concurrent fields (license!). Architecture fix beats merge fix: the patch schema makes destructive writes UNEXPRESSIBLE (omitted field), which survives every stale-cache race. Section granularity + dedicated handlers per privileged section.
49. **Dictionary keys silently duplicate**: adding a key that already exists = TS1117 (lucky) — but the SAME key added twice in one dict only errors at typecheck; grep the dict for the key before adding ('Episodes' duplicated within one session). Translation wiring: prefer the `<T k>` component for static JSX — zero hook surgery per page, key falls back to English automatically.
48. **Verify the LICENSE you actually bundled**: 'download the LGPL build' → the tarball ships GPLv3.txt because libx264 (needed for H.264 encoding!) is GPL — LGPL FFmpeg can't encode H.264. The legal posture is separate-process invocation + shipping the license + source pointer. NEVER write licensing claims in docs/release notes without checking the tarball contents first.
47. **ELECTRON_RUN_AS_NODE still has process.resourcesPath** (electron dist resources) — resource resolvers must try ALL candidate dirs (asar-unpacked, direct, dev repo), never return on the first dir found.
43. **Invisible scrollbars on dark UIs**: #2a3040 on #0a0c10 is invisible to many users — thumbs need ~#4a5478 minimum, with hover/active states; test scroll containers visually on every theme change.
40. **i18n with English-source keys** (`t(locale, 'Project Hub')`): wiring is a one-line wrap per string; the dictionary lives in `lib/i18n.ts`; no code-splitting of translations needed. JSX replace pitfalls: `placeholder={x ?? tr('…')}` is valid, but sed-style replaces inside JSX braces produce nested quotes — always re-typecheck immediately after scripted label swaps.

### 88–100. Lessons from the REAL-PROVIDER E2E (anime experimental, V1 Beta Experimental 14)

88. **`include_usage` is an OpenRouter EXTENSION — NVIDIA NIM rejects it with HTTP 400**: the OpenRouter chat adapter always asked for `include_usage: true`; NIM answers `400 Unsupported parameter(s): 'include_usage'`. RULE: send the flag ONLY when `providerConfig.id === 'openrouter'` — a parameter that is free for one vendor is fatal for another. Same class as lesson 25 (never assume a shared OpenAI-compatible surface is IDENTICAL).
89. **Reasoning models return `content: null` and put the text in `reasoning_content`**: the chat adapter read `choices[0].message.content`, got `null`, and reported "empty response" on a perfectly good answer. RULE: read the FIRST non-empty text among `content` → `reasoning_content` (streaming included) — never assume `content` is the payload.
90. **Pollinations HTTP 402 is a FREE-TIER RATE LIMIT, not "no credits"**: the free tier allows 1 image / 45s / IP and answers 402 with `Retry-After`. The body may be JSON (`{"error":"FREE_LIMIT"}`) OR a JPEG ("Free limit reached") — sniffing only JSON misses half of them. RULE: treat 402 as retryable and honour `Retry-After`; a vendor that returns a JPEG error MUST still be parsed by the status code, not by the content type.
91. **Pollinations 404 on an image endpoint is TRANSIENT**: the exact same URL works minutes later. RULE: retry with backoff `[2s, 5s, 12s]` before declaring the endpoint dead — a first-404 hard fail is a false negative, and "the vendor is down" is a much worse message than "retrying".
92. **Pollinations classic STAMPS A LOGO — `nologo=true` does NOT remove it**: measured, not assumed — the bytes are IDENTICAL with and without the parameter and the response carries the `X-Pollinations-Logo` header. RULE: `watermarkFree` is a MEASURED flag, not a promise; the curated card says `false` and the app logs `watermarked: true` at generation time. A marketplace that advertises "no watermark" without measuring is a fake button with a price tag.
93. **A local frame cannot go inline in a video query string (HTTP 414)**: image-to-video with a base64 frame in the URL blows the request line. RULE: upload the reference to the vendor's public media endpoint (`media.pollinations.ai/upload` — REQUIRES a key) and pass the public URL; with no key the adapter degrades to text-to-video and logs a WARNING. Never silently drop the reference without saying so.
94. **The default chat model `nvidia/z-ai/glm-5.3` NEVER EXISTED** in NIM's `/v1/models`; the real id is `z-ai/glm-5.3-flash`. RULE: a default model id must be validated against the vendor's LIVE catalog, not typed from memory — and the Marketplace now lists the live ids.
95. **`settings:update` REPLACES whole sections — it does NOT deep-merge**: sending `{ai: {chat: {...}}}` wipes the other `ai` sub-sections (image/video/tts) and silently resets the user to defaults. RULE: always send the FULL `ai` object. Same family as lesson 52 (section-level patches exist precisely because blind writes clobber).
96. **IPC request schemas that model an empty body REJECT `null`**: `emptyRequest.parse(null)` throws before the handler runs. RULE: send `{}`, not `null` — and when a contract's input is optional, send `undefined`/omit it instead of `null`.
97. **Headless Electron windows do NOT RENDER unless offscreen is enabled**: the on-screen window under `--ozone-platform=headless` produced an empty DOM. RULE: `webPreferences.offscreen: true` + `--ozone-platform=headless --disable-gpu --disable-software-rasterizer --in-process-gpu --disable-dev-shm-usage`, and drive the app through the REAL renderer IPC (`webContents.executeJavaScript` → `window.mirai.invoke`) — a harness that calls the services directly does not prove the app works.
98. **The E2E app profile is decided by `app.setName` + `app.setPath('userData')`**: without them the harness writes to Electron's default userData (a DIFFERENT profile than the user's) and "the app is broken" is an illusion. RULE: pin both before `app.whenReady()`; also remember `app.getPath('documents')` = `~/Documentos` on this machine (no "s") — the user's own project at `~/Documents/MiraiProjects` is a different directory and must NEVER be touched by a cleanup routine.
99. **A structured-output truncation must GROW the budget, not fail the call**: the Producer's JSON was cut at the token ceiling. RULE: on a truncation signal, re-request with a bigger budget (`MAX_STRUCTURED_TOKEN_FLOOR = 32768`) and a longer deadline (`STRUCTURED_CALL_TIMEOUT_MS = 300000`; the global default request timeout also moved 120s → 300s). A studio that silently drops half a screenplay is worse than one that takes 40s longer.
100. **A GATE THAT FLIPS ON MACHINE LOAD IS NOT A GATE**: the 4096×2160 CINEMA render (CRF 14, `slower`, `aq-mode=3`) took 36s alone and 126s while the rest of the suite rendered in parallel. RULE: size integration-test budgets for the PARALLEL case (300s), and re-run the failing test ALONE before touching the code — "flaky under load" and "regression" look identical until you measure.
101. **`pkill -f <pattern>` kills the shell that runs it** when the pattern matches the command line itself (lesson 57 again, paid twice). RULE: `pgrep -x electron` → kill by PID.
102. **A HARDCODED VERSION LABEL IN THE UI ROTS SILENTLY**: the sidebar footer said "V1 Beta Experimental 13" while the package was already `1.0.0-beta.14` — the exact same class of bug as the website download links (lesson 31), in a place nobody thinks to check because it "looks right". RULE: derive the label from the REAL source of truth (`system:health` → `app.getVersion()`), never type it. A label that must be bumped by hand WILL be forgotten.

103. **ADJETIVOS NÃO CORRIGEM DRIFT DE MÉDIO — e "anime style, high quality" não conserta um modelo geral**: o endpoint gratuito de imagem (`flux` via Pollinations classic) ignorou CADA frase estilística do prompt e entregou saída FOTORREALISTA (textura de pele, bokeh de lente, cabelo fotorealista) — a única coisa que um estúdio de anime japonês nunca produz. O prompt JÁ dizia "anime keyframe" e "TV-anime quality". RULE: nomeie o MÉDIO explicitamente e EXCLUA os médios indesejados POR NOME ("NOT a photograph, NOT photorealistic, NOT a 3D render, NOT live action") + um `negative_prompt` de anime — adjetivos competem com toda a distribuição de treino do modelo; exclusão nomeada não compete. E também: sem GPU/chave a régua de qualidade de estúdio **não existe de graça** — o que existe de graça é o PIPELINE (roteiro, storyboard, consistência, voz, timeline, render, dossiê). Documentar a diferença honestamente vale mais que prometer o impossível.

---

## 10. HOW TO RUN & BUILD

### Prerequisites
- Bun ≥ 1.1
- Node ≥ 18 (for electron installer script)
- Build tools (gcc, g++, make, python3) for native module rebuild
- FFmpeg on system PATH (for render)

### Setup from scratch
```bash
bun install
node apps/desktop/node_modules/electron/install.js   # if electron dist/ missing
bun run rebuild:native                                # compile better-sqlite3 for Electron
bun run verify                                         # full gate: typecheck + tests + build + smoke
bun run dev                                            # launch with HMR
```

### Key scripts
| Script | What it does |
|---|---|
| `bun run verify` | Typecheck → tests → build → 25-step E2E smoke |
| `bun run dev` | Electron + Vite HMR |
| `bun run build` | Production build (out/) |
| `bun run package:linux` | .deb + AppImage in release/ |
| `bun run rebuild:native` | Compile better-sqlite3 for Electron ABI |
| `bun run test` | Shared + AI tests |
| `bun run test:core` | Core tests (under Electron's Node for ABI) |
| `bun run lint` | ESLint (flat config) |
| `bun run icons` | Regenerate icon set from build/icon.svg |

### Packaging
```bash
bun run rebuild:native
bun run package:linux    # → apps/desktop/release/mirai-studio_X.Y.Z_amd64.deb + AppImage
# Boot-test the packaged binary:
timeout 30 apps/desktop/release/linux-unpacked/mirai-studio
```

---

## 11. VERSION HISTORY

| Version | Phase | Key additions |
|---|---|---|
| v0.1.0 | Phase 0 | Foundation: app shell, IPC, SQLite, projects, jobs, logger |
| v0.2.0 | Phase 1 + Phase 2 start | Creative Core (Bible/Characters/Locations/Episodes/Scenes), OpenRouter streaming AI Assist, Prompt Library, .deb packaging |
| v0.2.1 | Phase 3 | Storyboard Studio, real frames via mirai-asset://, Style Bible |
| v0.3.0 | Phase 2 complete + Phase 4 start | Scene Writer agent (human-in-the-loop), NVIDIA NIM (GLM 5.3) provider, Generate Frame with studio consistency, voice lines, full anime genre taxonomy (~55), providers UI |
| v0.4.0 | Phase 4 | Media Library (Music/SFX/Ambience + scene assignment), Render Engine (FFmpeg shot → MP4 H.264 animation-tuned) |
| v0.5.0 | Phase 5 | Master Timeline (canvas, real waveforms/thumbnails), clip editing (snap/trim/split/ripple), REAL Web Audio mixer + automation, Camera System + Keyframe Editor (linear/ease/bézier), preview compositing (blend/effects/vignette), configurable shortcuts + rebind UI, custom dockable panels |
| v0.6.0 | Phase 6 | Timeline → REAL MP4 (sceneRenderBuilder: zoompan camera, eq/hue/gblur effects, amix audio mixdown with automation), episode lossless stitching, Export Center (7 presets, PREVIEW/MASTER), outputs browser, master flow CLOSED end-to-end |
| v0.7.0 | Phase 7 | Production suite: kanban Task Board + crew, governed approval pipeline with audit log, entity versioning (snapshot/restore/diff with safety snapshots), QC (10 checks), production analytics dashboard |
| v0.8.0 | Phase 4 wrap-up + Render polish + Phase 8 | Subtitle Studio (SRT/VTT + preview overlay + render burn-in), video generation provider (sync+polling) with real shot attach/preview/render, blend modes + animated opacity in render, AI Screenplay Analysis + Continuity Engine + AI Director + orchestrated production review + personas + Workflows page |
| v0.9.0 | Phase 9 | Plugin system (strict manifests, enforced permissions, bundled examples), Provider SDK (declarative, user-applied), marketplace foundation, palette/prompt/preset deep integration, timeline undo/redo — ROADMAP COMPLETE |
| v0.10.0 | Pro features | Mature Content Mode (Ed25519 license keys, conscientization, adults-only enforcement in code, mature genres), Blender bridge (attach .blend → headless render → shot video), Producer Agent (idea → full episode end-to-end) |
| v0.10.1 | Polish | Website professional redesign (CSS app mockup, producer terminal, 12-card studio grid, full pipeline, Pro section, changelog; FIXED broken v0.2.1 download links), Hub capabilities strip, header genre/rating chips + Produce Episode CTA, sidebar version footer, richer EmptyStates, ambient gradients |
| v0.17.1→(as v0.18.0) | AI adapts the author's document + complete IP brief | projects:create persists the imported document to brief/ (brief.json + source-notes.txt); AiHost.adaptFromDocument — fidelity-first pipeline (document IS canon): bible extracted (never overwritten), cast from the doc, FULL season plan along the actual arc (≤24 eps), scenes+screenplays ep1, adapted flag; ai.adaptNotes job auto-queued after create, Overview retry card; medium-aware stage direction (anime minutes/TV beats, manga-webtoon pages/cliffhangers, LN/novel prose); ProjectConfig += targetAudience/inspirations/setting/endingVision/episodeLengthMinutes/pagesPerChapter; New Project 'Author brief' section; ai:analyzeNotes honors AUTHOR DECLARATIONS; smoke 48/48 with the REAL AiHost + transport-scripted fidelity fixtures; CI 5/5 green first try, ABI_OK re-verified on the shipped deb |
| v0.19.0 | IP season vision + demographic | config.seasonCount (1-50, optional — how many seasons/arcs the WHOLE IP plans; adaptation prompt: season 1 LANDS its arc while SEEDING the long one), config.demographic (SHOUNEN/SHOUJO/SEINEN/JOSEI/KODOMO/GENERAL); StoryNotesAnalysis.estimatedSeasons (AI estimates + Apply pre-fills); Author brief section COLLAPSIBLE (closed default, 'all fields optional'); dossier ficha técnica += temporadas/demografia/público/referências/desfecho; config editor += seasons+demographic; smoke flows both through ADAPT. 194 tests, 48/48, CI 5/5 first try |
| v0.20.0 | Icon + Mint fix + EPUB + GitHub pro | New sakura mark (5 gradient petals, aperture core, clefts — validated programmatically); MINT 'no icon' root-caused: electron-builder postinst never ran gtk-update-icon-cache — custom afterInstall/afterRemove (default steps VERBATIM incl. chrome-sandbox chmod) + cache refresh, verified inside the built deb; GitHub professionalization: README (hero banner, badges, 5 REAL CDP screenshots — hub/new-project/overview-seeded/themes-sakura/workflows), repo description+homepage+13 topics; EPUB 3 export (master §9): EpubService — real EPUB (mimetype stored-first, container, OPF dc-metadata+nav+spine, ncx, XHTML chapters with escaped prose), core zip writer extracted to import/zip.ts (reader shared with notes), Episodes→EPUB button, 3 structure tests + smoke step. 197 tests, 50/50 smoke |
| v0.34.0 | Animation Pipeline (§41) | AnimationPipelineService: keyframe (GENGA) → in-between (DOUGA) → cleanup (SEITO) → color (TOSO) → compositing (SATSUEI); cada etapa produz ativos reais travados pelo ConsistencyLock; novos IPC animation:pipeline/*; Smoke V34. 256 testes, 63/63 smoke (+V34), CI 5/5 green first try, 6/6 URLs 200. Tag v0.34.0 pushada; GitHub release publicada; CI release.yml dispatchado. |
| v0.35.0 | Visual consistency in image/video + UI consistency panel (§estúdio japonês) | buildImagePrompt aceita ConsistencyLock — injeta model sheets + palette hex + character canon em CADA prompt; OpenAIImagesProvider suporta imageB64 (image-to-image); generateFrame usa frame existente como referência + injeta ConsistencyLock; generateVideo herda ConsistencyLock; novos IPC visual:consistencyLock + visual:checkConsistency; novos hooks useConsistencyLock + useCheckConsistency; ShotEditor: Visual Consistency panel (lock status, palette swatches, model sheet count, check button). Smoke V35 (lock build, palette verification, model sheets, persist/reload, score >= 80). 256 testes, 64/64 smoke (+V35), CI 5/5 green first try, 6/6 URLs 200. Tag v0.35.0 pushada; GitHub release publicada; CI release.yml dispatchado. |
| v0.36.0 | Sound & Voice Studio (§42) | AudioMixService: mistura REAL de múltiplos tracks de áudio em arquivo WAV PCM f32le via FFmpeg + mastering loudnorm (-14 LUFS). createMaster/listMasters/getMaster/deleteMaster, addMixTrack/listMixTracks/removeMixTrack (volume, pan, startOffset), mixMaster. Migration 0021: audio_masters + audio_mix_tables. Novos IPC audio:master:* + audio:mix:track:* + audio:mix:run. Smoke V36. 256 testes, 65/65 smoke (+V36), CI 5/5 green first try, 6/6 URLs 200. Tag v0.36.0 pushada; GitHub release publicada; CI release.yml dispatchado. |
| **V1 Beta Experimental 5 (1.0.0-beta.5)** | **Localization Lab (§18) — governed translation workflow** | **Migration 0024: reviewed_by/reviewed_at/approved_by/approved_at/reviewer_comment/source_hash/source_version columns on scene_translations; new translation_audit_log table. LocalizationService: governed state machine DRAFT→REVIEW→APPROVED→FINAL with transitionStatus() (validates transitions + audit log), markStaleIfSourceChanged() (SHA-256 source-change detection), isStale(), matrix() (scenes × languages coverage + staleness), auditLog() (immutable history). New IPC: loc:transitions:validate/run, loc:translations:audit, loc:coverage:matrix, loc:epub:validate. New renderer queries: useTranslationTransition, useTranslationAudit, useTranslationMatrix, useEpubValidation. UI: TranslationMatrixPanel (scenes × languages grid with status badges + stale warnings), stale badge on side-by-side, reviewer comment field on status change, EPUB pre-flight validation (warns/blocks on DRAFT/stale). Smoke V40 (create translation → submit for review → approve → finalize → audit trail → detect stale → EPUB pre-flight check). 236 tests, 68/68 smoke (+V40 localization workflow), lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 6 (1.0.0-beta.6)** | **Light Novel Pro slice 3 (§9) + Experiments (§19) enhancements** | **Migration 0025_light_novel_volumes: volumes + chapters tables + scenes.pov_type/pov_character_id columns. Migration 0026: scenes.image_asset_id + manga_pages.cover_asset_id for experiment promotion targets. LightNovelService: CRUD volumes/chapters + scene POV get/set. New IPC: ln:volumes:list/create/update/delete, ln:chapters:list/create/update/delete, ln:scenes:setPov/getPov. New renderer queries: useVolumes, useVolumeMutations, useChapters, useChapterMutations, useScenePov, useScenePovMutation. UI: LightNovelPage — volumes → chapters tree + POV control (first/third limited/omniscient/second person + narrator character). ExperimentService promoteVariation now supports SCENE (scenes.image_asset_id), PAGE (manga_pages.cover_asset_id), PANEL (manga_panels.image_asset_id with previous asset tracked), SHOT (frame/audio/video/blend). targetColumn enum extended to cover_asset_id. Renderer: targetColumn dynamic by source entity type. Variation image preview (click-to-zoom lightbox). 236 tests, 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 7 (1.0.0-beta.7)** | **IP Graph (§4) — derived works + impact screen aprofundado** | **ImpactService exportado de @mirai/core (era apenas interno via OpenProjectContext.ip). ImpactPage dedicada: seletor de tipo de entidade (CHARACTER/SCENE/EPISODE/LOCATION/SHOT) + seletor de entidade + live counts de dependentes reais (scenes, panels, relationships, costumes, shots, subtitles, tasks, versions, assets, parent episode). Item de navegação "IP Impact" na seção Production & Delivery do AppShell. Tipo 'ip' adicionado a ProjectView e PROJECT_VIEWS. 236 testes, 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 8 (1.0.0-beta.8)** | **IP Graph (§4) — canon inheritance estendido** | **InheritFlags estendido: episodes, scenes, shots, manga, timeline, media, assets. createDerivedWork herda episódios, cenas, scene_characters, shots, manga_pages, manga_panels, timeline_tracks, timeline_clips, timeline_markers, media_tracks, scene_media, assets além de bible/style-bible/characters/locations existentes. DerivedWorksCard UI com toggles para todas as novas categorias de herança. createDerivedWork agora copia tabelas completas entre bancos pai e filho. 236 testes, 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 9 (1.0.0-beta.9)** | **Produção-grade polish: onboarding tour** | **Novo setting session.onboardingCompleted (default false). OnboardingTour componente com 6 steps: Hub → Bible → Characters → Episodes → Storyboard → Render. Mostrado automaticamente na primeira vez que o app abre sem projeto. Integrado no AppShell com estado persistente. 236 testes, 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 10 (1.0.0-beta.10)** | **Produção-grade polish: Blender custom path/presets** | **Novo setting blender (binaryPath + preset: fast/balanced/quality). BlenderBridge aceita preset e aplica fps diferente (fast=15, balanced=24, quality=30). SettingsService injetado no ProjectService para ler blender.* settings. 236 testes, 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 11 (1.0.0-beta.11)** | **Produção-grade polish: keyframe batch concurrency** | **AnimationPipelineService: batchRegisterKeyframes (múltiplos keyframes em uma transação) e batchGenerateInbetweens (in-betweens para múltiplos pares de keyframes em lote). Pipeline de animação japonês (GENGA→DOUGA→SEITO→TOSO→SATSUEI) agora processa keyframes em batch. 236 testes, 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 12 (1.0.0-beta.12)** | **Produção-grade polish: mature QC extras (age disclaimer burn-in)** | **sceneRenderBuilder: drawtext filtro queima "18+" no vídeo quando contentRating é 18+. renderService: SceneRenderOptions/EpisodeRenderOptions recebem contentRating. IPC handlers render:scene e render:episode passam contentRating do projeto. 236 testes, 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 13 (1.0.0-beta.13)** | **CRITICAL FIX: o app empacotado não abria (native module ausente no pacote)** | **Causa raiz: `import sharp from 'sharp'` no mangaService era empacotado pelo rollup, mas o binário nativo (`@img/sharp-linux-x64`) nunca era publicado → o main process morria no boot e a janela nunca aparecia. Correção em 4 camadas: (1) sharp declarado em `apps/desktop` `dependencies` (fica external, é empacotado); (2) closure runtime completo declarado (color, color-convert, color-name, color-string, detect-libc, is-arrayish, semver, simple-swizzle) + binários de plataforma em `optionalDependencies`; (3) `asarUnpack: node_modules/@img/**` (binário nativo não é dlopenável de dentro do asar); (4) carregamento LAZY do sharp com erro acionável — uma dependência nativa ausente degrada UMA feature, nunca o startup. Novo gate `apps/desktop/scripts/smoke-packaged.mjs` (boot do app empacotado + rasterização a partir do arquivo) wired no release.yml (Linux via xvfb, Windows/macOS estático). 236 testes, 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 13 (follow-up 2 — CAUSA RAIZ REAL)** | **O CI abortava em TODAS as plataformas Linux por CONFLITO DE GLIB com o Electron** | **A hipótese anterior (libvips do sistema substituindo o empacotado) estava incompleta: o guard funcionava, mas o `Bail out! VImage8.h:134` continuava. Diagnóstico definitivo com `readelf -d` + `nm -D` + `LD_DEBUG=bindings`: o binário do Electron tem `libglib-2.0.so.0`/`libgobject-2.0.so.0` em DT_NEEDED → o glib do SISTEMA entra no escopo global ANTES do addon do sharp; o `libvips-cpp.so.42` empacotado embute o glib ESTATICAMENTE (1739 símbolos `g_*` exportados, sem glib em NEEDED) mas 10 das próprias chamadas `g_*` ainda linked para o glib do sistema (biblioteca SPLIT); e o addon do sharp não tem glib em NEEDED → os `GType` registrados no glib embutido divergem dos do glib do sistema em distros novos (Ubuntu 26.04 / glib 2.84+) → abort dentro do C++ do próprio libvips. É o bug upstream electron/electron#46323, documentado pela própria sharp. Não há correção via JS: `process.dlopen` REJEITA `RTLD_DEEPBIND` ("invalid mode for dlopen()"), `LD_PRELOAD` do libvips segfaulta, `ELECTRON_RUN_AS_NODE` não evita o glib do sistema, e atualizar o sharp (0.34/0.35) NÃO corrige (o split de glib é idêntico). SOLUÇÃO (a mesma de 4 projetos upstream): no LINUX o app passa a embarcar o build WEBASSEMBLY do sharp (`@img/sharp-wasm32@0.33.5` + `@emnapi/runtime@1.3.1` EXATO, com `overrides` na raiz) e REMOVE os pacotes nativos `@img/sharp-linux-*`/`@img/sharp-libvips-linux-*` — o glib do WASM vive dentro do módulo, sem interposição de símbolos; macOS/Windows mantêm o runtime nativo. Novo `apps/desktop/scripts/prepare-sharp-runtime.mjs` (baixa o pacote WASM à mão — todo gerenciador pula pacotes com `cpu` incompatível — e faz o swap por plataforma), wired em TODOS os jobs do release.yml. Gate endurecido: o smoke agora é platform-aware (wasm no Linux, nativo no macOS/Windows), recusa o runtime nativo no Linux, recusa o WASM fora do Linux, verifica o `@emnapi/runtime` DENTRO do asar, exige que o binding carregado seja o esperado, e falha em qualquer `GLib-GObject-CRITICAL`/`GLib-ERROR` (o sintoma exato do CI). O patch quebrado de `RTLD_DEEPBIND` foi REMOVIDO do mangaService (quebrava o app com `ERR_DLOPEN_FAILED`). Verificado localmente: o app empacotado mapeia o glib do SISTEMA e rasteriza SVG→PNG com ZERO criticals. 236 testes, 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 13 (follow-up do CI)** | **O CI ainda abortava: libvips do SISTEMA substituía o empacotado** | **O primeiro CI da tag V13 passou pelo preflight (o gate antigo só exigia "algum `.node` em `@img/*`") e morreu na rasterização: `VImage8.h:134 assertion failed (!a.vobject || VIPS_IS_OBJECT(a.vobject))`. Causa: o libvips da distro tem o MESMO SONAME (`libvips-cpp.so.42`) do empacotado — se o empacotado não é encontrado, o linker dinâmico usa o do sistema (ABI diferente → abort em código C++ inline do próprio sharp). `SHARP_IGNORE_GLOBAL_LIBVIPS` só vale na INSTALAÇÃO. Correção: (a) GUARD de runtime no mangaService — compara `sharp.versions.vips` com a versão publicada pelo runtime empacotado (`@img/sharp-libvips-*/versions.json`) e recusa a rasterização com erro acionável (a feature degrada, o app NÃO morre); (b) gate de packaging endurecido — árvore `@img` com versões e tamanhos, `ldd`/`otool -L` provando que o addon resolve o libvips DENTRO do pacote, diagnóstico do libvips do sistema (`ldconfig -p`), leitura READ-ONLY do bundle dentro do `app.asar` para provar que o guard foi publicado, e a probe imprimindo a versão carregada + o arquivo mapeado (`/proc/self/maps`). 236 testes, 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 14 (1.0.0-beta.14)** | **AI MARKETPLACE com providers REAIS + E2E de anime experimental (16/16) + roadmap de processamento na NUVEM** | **Marketplace (novo módulo, zero mock): contratos `MarketplaceProvider`/`MarketplaceModel`/`MarketplaceCatalog` em `packages/shared/src/entities/marketplace.ts` (9 cards — TODOS implementados pelo app; `watermarkFree` é FATO MEDIDO, `cloud: true` é explícito); `MarketplaceService` busca o catálogo AO VIVO nos endpoints dos vendors (579 modelos medidos; falhas entram em `degraded`, nunca são fatais); UI `MarketplacePage` (cards por capability, badges key/free/watermark/cloud, "Apply to Settings" gravando a seção `ai` INTEIRA); IPC `marketplace:catalog` + `marketplace:apply`. Settings agora carrega `protocol` por capability (`openai|pollinations|google-translate`) + `noWatermark` + `requestTimeoutMs` (120s→300s) e o modelo default corrigido (`nvidia/z-ai/glm-5.3` NUNCA EXISTIU → `z-ai/glm-5.3-flash`). ADAPTERS NOVOS: `packages/ai/src/pollinations.ts` (imagem `flux` sem chave, vídeo `alibaba/wan-2.2-fast`, upload de referência p/ image-to-video, `normalizePrompt`, retry de 402 FREE_LIMIT/404 transitório, detecção de logo) e `packages/ai/src/googleTts.ts` (TTS sem chave, MP3 24kHz). BUGS REAIS CORRIGIDOS (todos encontrados pelo E2E): `include_usage` rejeitado pelo NVIDIA (400) → só OpenRouter; `content:null` + `reasoning_content` nos modelos de raciocínio; backoff de 429 ([10s,30s,60s]); truncamento de saída estruturada → orçamento cresce sozinho (piso 32768 tokens, deadline 300s); payload `null` → `{}`; modelo default inexistente; 404 de imagem → retry; 402 = FREE_LIMIT → retry com `Retry-After`; frame inline no query de vídeo → 414 → upload; `nologo=true` NÃO remove a marca do Pollinations (bytes idênticos) → card honesto + log `watermarked:true`. E2E REAL (`apps/desktop/scripts/e2e-anime.ts`): app Electron de verdade (offscreen, IPC via renderer) → projeto → Producer Agent (2 personagens, 3 cenas, 3 screenplays, 6 shots, 6 frames, 3 timelines, consistencyScore 100) → dubbing com ÁUDIO REAL → dossiê (21 páginas, TXT+PDF) → render MP4 real (FFmpeg) → DELETE em cascata (13 arquivos/1,3MB) → **ZERO RESÍDUO** (o projeto do usuário em `~/Documents/MiraiProjects` intacto). 300 testes (shared 20, ai 63, core 217), 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental 14 (anime quality — work in progress)** | **CONTRATO DE MÉDIA ANIME + ADAPTER LOCAL DE GPU (o caminho sem custo)** | **CAUSA RAIZ do "fotorrealista em vez de anime": o endpoint de imagem sem chave (Pollinations classic / `flux`) é um modelo GERAL — adjetivos não corrigem drift de médio, e o prompt JÁ dizia "anime keyframe". CORREÇÃO EM CÓDIGO: `buildImagePrompt()` ganhou `MEDIUM (non-negotiable): 2D JAPANESE ANIME CEL-ANIMATION KEYFRAME — NOT a photograph, NOT photorealistic, NOT a 3D render, NOT live action, NOT documentary, NOT a real person` + bloco `STUDIO QUALITY REFERENCE` (CloverWorks/My Dress-Up Darling, White Fox/Re:Zero, Studio Deen/KonoSuba, Toei, Kyoto Animation, A-1 Pictures, Wit Studio, Ufotable) traduzido em termos de pipeline (outline variável, cel-shading de blocos planos, olhos expressivos, pose com peso, fundo pintado com bokeh) + `ANIME KEYFRAME SPECS`. Exportado `ANIME_NEGATIVE_PROMPT` (exclusão nomeada de photorealistic/3d render/live action/DSLR/documentary…) enviado como `negative_prompt`. Testado em `packages/ai/test/consistency.test.ts` (trava o contrato — não pode regredir). ADAPTER LOCAL NOVO `packages/ai/src/local.ts` (`LocalImageProvider`): fala com Automatic1111 (`/sdapi/v1/txt2img` + `/img2img`, porta 7860) e ComfyUI (`/prompt` + poll `/history` + `/view`, porta 8188) — GPU do USUÁRIO, sem chave, sem fatura, sem logo de vendor. Vídeo local é WORKFLOW DO USUÁRIO com placeholders `{{prompt}}`/`{{negative}}`/`{{seed}}`/`{{image}}` — o app não adivinha o grafo. SEGURANÇA: recusa qualquer baseUrl não-loopback (as APIs SD WebUI/ComfyUI são sem autenticação por design). Settings ganharam `protocol: 'local'` + blocos `ai.image.local` / `ai.video.local`; Marketplace ganhou 2 cards (`local-image`, `local-video`) com `requiresKey:false`, `cloud:false`, `watermarkFree:true`. Documentação completa em `docs/anime-quality.md` (o que estava errado, o que o app força, GPU mínima, modelos anime de referência, checklist honesto). 320 testes, lint 0/0, typecheck 4/4. |
| **V1 Beta Experimental 4 (1.0.0-beta.4)** | **UI polish + CI fix for beta tags** | **Fixed release.yml to accept V* tags (beta releases) so CI builds and publishes binaries for all tags. Added PageHeader, StatCard, Separator components to the design system. Manga Studio page: PageHeader with stats cards (panels, bubbles, RTL/LTR). Asset Intelligence page: PageHeader with clean subtitle + refresh button. AppShell: version bumped to V1 Beta Experimental 4, download link to GitHub releases. 236 tests, 68/68 smoke, lint 0/0, typecheck 4/4.** |
| **V1 Beta Experimental (1.0.0-beta.1)** | **Manga Pro slice 3 (§8) — proofs PNG/PDF + auto-boarding** | **MangaService.exportProofs(episodeId, format) — render page proofs to PNG (via sharp SVG→PNG) and/or PDF (manual PDF with embedded PNG XObjects, B5 1200×1697). MangaService.autoBoard(episodeId, panelsPerPage) — create manga pages + link one panel per storyboard shot across pages. New IPC: manga:exportProofs + manga:autoBoard. New renderer queries: useMangaProofsExport + useMangaAutoBoard. UI: Proofs PNG/PDF button + Auto-board button in Manga Studio page. Smoke V37 (auto-board 4 panels/page → export PNG + PDF + both → verify files exist). 236 tests, 66/66 smoke (+V37 manga proofs), lint 0/0. Version bumped 0.4.0 → 1.0.0-beta.1 across all workspace packages.** |
| **V1 Beta Experimental 2 (1.0.0-beta.2)** | **Asset Intelligence (§14) — usage history + dependency graph** | **Migration 0022: asset_usage_history + asset_dependency_graph tables. AssetIntelligenceService: recordUsage/usageHistory/dependents/dependencies/summary/graph/addDependency/removeDependency. New IPC: assets:usageHistory + assets:dependents + assets:dependencies + assets:graph + assets:intelligence. New renderer queries: useAssetGraph + useAssetUsageHistory + useAssetDependencies + useAssetIntelligence. UI: AssetIntelligencePage — circular dependency graph SVG with color-coded nodes by asset kind, stats cards, dependency/usage panels. pruneAssetIfOrphan now checks ALL tables referencing assets (shots, media_tracks, manga_panels, moodboard_items, animation_frames, characters, audio_mix_tracks). Smoke V38 (record usage → verify history → verify dependents → verify summary → verify graph). 236 tests, 67/67 smoke (+V38 asset intelligence), lint 0/0.** |
| **V1 Beta Experimental 3 (1.0.0-beta.3)** | **Creative Experiments (§19) — generation lab with promote-to-project** | **Migration 0023: experiment_runs + experiment_variations + experiment_promotions tables. ExperimentService: createExperiment/listExperiments/getExperiment/deleteExperiment, createVariation/listVariations/updateVariation/deleteVariation, promoteVariation/listPromotions. New IPC: experiments:create/list/get/delete, experiments:variations:create/list/update/delete, experiments:promote, experiments:promotions:list. New renderer queries: useExperiments + useExperiment + useExperimentMutations + useExperimentVariations + useExperimentVariationMutations + useExperimentPromote + useExperimentPromotions. UI: ExperimentsPage — experiment list cards, side-by-side variation comparison grid, star rating (1-5), promote-to-project button (writes asset_id back to shot/panel), promotions history. Smoke V39 (create experiment → create variation → list/update → promote → delete variation → delete experiment). 236 tests, 68/68 smoke (+V39 experiments), lint 0/0. Version bumped to 1.0.0-beta.3.** |
| v0.33.0 | Visual Consistency Engine (§estúdio japonês) | VisualConsistencyService constrói ConsistencyLock (model sheets + palette lock + style bible) injetado em CADA geração de imagem/vídeo: generateFrame injeta fragmento de consistência no prompt; assembleEpisode herda via generateFrame; novos IPC visual:consistencyLock + visual:checkConsistency; Smoke V33 (model sheet name, palette hex, score >= 80, persistência). 256 testes, 62/62 smoke (+V33), CI 5/5 green first try, 6/6 URLs 200. Tag v0.33.0 pushada; GitHub release publicada; CI release.yml dispatchado. |
| v0.32.0 | Assembly keyframe batch (§40) | assembleEpisode draws missing keyframes BEFORE voice+video (frames-first); new `frames` option on `ai:assembleEpisode` IPC contract + handler; Smoke V32 (frames first → multi-speaker voice → honest video skip → real MP4 render); FIXED: 1x1 PNG froze ffmpeg `-loop 1` — now uses 32x32 via makeRealPng in smoke fixtures. 256 tests, 61/61 smoke (+V32), CI 5/5 green first try, 6/6 URLs 200. Tag v0.32.0 pushed; GitHub release published; CI release.yml dispatched. |
| v0.31.0 | AI quality loop: reference sheets + multi-speaker voices | Migration 0019 (characters.reference_asset_id) + CharacterSheetService (visual/): attachFile/registerSheet/clearSheet with the 4-consumer prune (shots/manga/moodboard/characters) + public pruneOrphanedSheet for the delete flow; AiHost.generateCharacterSheet — TURNAROUND prompt (front/side/back + expression insets, every canon detail + Style Bible, 'same person in all views'), bytes → the character's reference asset; CharacterSheet UI section (preview/Import/AI sheet/remove). Multi-speaker speakShot: parseSpeakerSegments (CAPS or 'NAME:' inline) + word-token cast matching ('AYAKA'→'Qual Ayaka', V30 regression caught the strict matcher) + first-voiced-cast narrator fallback + per-voice TTS + BUNDLED-FFmpeg concat (demuxer, -c copy, temp cleaned; single-voice stays one call; label 'voice1+voice2'). Smoke V31: sheet prompt carries canon (asserted), 2 voices requested once each, concat ~2× clip by margin (FFmpeg rewrites the WAV header — byte-exact is fragile). 256 tests (+4), 60/60 smoke (+V31), CI 5/5 (9th streak) |
| v0.30.0 | AI Anime Episode: TTS voice acting + one-click assembly (the Malfoid recipe) | RESEARCH-DRIVEN: the viral AI-anime trend (Malfoid = fem-Draco fan-art, ZZZ mod, malfoid.tv series; creators use reference sheets + image-to-video [Seedance] + AI voices [ElevenLabs]) — Mirai's answer: OpenAITtsProvider (packages/ai/tts.ts, POST /audio/speech, binary WAV, honest errors/retryables/empty-audio rejection) + per-character tts_voice (m.0018) with project default + AiHost.speakShot (dialogue parsed, cast voice resolved, registerGeneratedVoice → real asset → shot.audio_asset_id → the EXISTING player/mixer/render pipeline) + AiHost.assembleEpisode (voices + image-to-video via the v0.8 provider with reference frames + buildFromScene + renderEpisode youtube-1080 → REAL MP4; honest generated/skipped counts; persistent job) + 'AI Episode' button on Episodes + per-shot 'AI voice' button + Settings sections for video (finally) and voice providers. Smoke V30 proves it end-to-end: mocked TTS returning a REAL RIFF/PCM WAV → asset → assembly → FFmpeg MP4 with the AI voice. 252 tests (ai 31 +3, core 201 +2), 59/59 smoke (+V30), CI 5/5 (8th streak) |
| v0.29.0 | Localization Lab (§18): translations + glossary + side-by-side + AI translation + translated EPUB | Migration 0017: scene_translations (UNIQUE scene+language, DRAFT/REVIEW/APPROVED/FINAL, cascade) + glossary_terms (term base, UNIQUE source+language). LocalizationService (core/localization): upsert-in-place, coverage() live counts, effectiveScreenplay() = translation-else-original. AI: translateSceneInstruction + AiHost.translateScene — glossary baked in as MANDATORY, premise/tone register, temp 0.3, zod SceneTranslationDraft; draft lands as DRAFT, human saves. Translated EPUB via the existing EpubService with REAL fallback counts (translatedScenes/fallbackScenes). Localization view (Production & Delivery, Languages icon): coverage bars, scene chips, side-by-side editor (source=readonly div, translation=textarea), status select, save/delete, AI button; GlossaryPanel CRUD. 10 IPC channels. CDP-verified packaged (EN locale on the fresh profile; language added through the real UI flow). 247 tests (+6), 58/58 smoke (+V29 incl. the glossary-in-AI-context assertion), CI 5/5 (7th streak) |
| v0.28.0 | Poster Studio (§7 slice 2): key visual + AI taglines | PosterService (core/visual): pure SVG 1200×1800 composed from LIVING data — manifest title/genres, the MOODBOARD PALETTE as the color script (per-project hue fallback), the author's tagline persisted in kv 'poster' (PosterState zod); cinematic gradient + film-grain grid + glow orbs + 7 static sakura petals + medium eyebrow + display title (96px, 16-char wrap, 4-line cap) + italic serif tagline + genre chips (auto width) + color script strip (real swatches) + MIRAI STUDIO mark; XML entities via concat (lesson 69); exportPoster → exports/poster/<safe>-poster-<stamp>.svg + reveal. AI taglines: draftTaglinesInstruction (@mirai/ai) + AiHost.draftTaglines — EXACTLY 3 (zod length(3)) from bible premise/themes/tone via chatJsonCore; picking stays human (chips UI). IPC ×5 (build/save/export/reveal/draftTaglines). PosterCard in Style Bible: live SVG preview (data URI), tagline save-on-blur, candidates panel, export+reveal, pt-BR. CDP-verified packaged (preview is a real 1200px SVG; first pass failed on ASCII 'Poster' vs pt-BR 'Pôster' — script bug, app was right). 241 tests (+9), 57/57 smoke (+V28), CI 5/5 (6th streak) |
| v0.27.0 | Hub redesign + Visual Dev Lab moodboard (§7 slice 1) | PetalCanvas (drifting sakura petals, 2D canvas, reduced-motion + visibility aware) in the Hub hero; Hero v2 (display 5xl, gradient promise phrase, REAL stats line from the registry); project cards v2 (per-project gradient cover from a stable id-hash hue + status chip + Open→ affordance). MoodboardService (core/visual): image imports via the asset pipeline, captions, ONE palette color per item, move+renumber, palette() = color script strip, prune aware of shots/panels/board; migration 0016_moodboard_items; MoodboardCard in Style Bible (grid, hover controls, color picker, color script strip); 5 IPC channels. CDP-verified in the packaged app (petals render, hero pt-BR stats, cover gradient, Add reference button). 232 tests (+4), 56/56 smoke (+V27), CI 5/5 (5th streak) |
| v0.26.0 | UI polish — semantic sidebar, skeletons, card lift, theme transitions | Sidebar: the 18-item flat project list became 4 semantic groups by workflow phase (Story / Manga & Animatic / Production & Delivery absorbing Jobs+Backups / AI & Library) + gradient accent bar on the active item (pt-BR labels); system/Skeleton.tsx (Skeleton/SkeletonText/SkeletonCard/SkeletonRow/SkeletonList, pure Tailwind pulse) replacing naked spinners on the 4 heaviest lists (Hub cards, Episodes, Characters, Manga pages); Hub ProjectCard: description line-clamp-2 + gradient spine lighting on hover + card-lift (translateY+shadow); theme swap cross-fades surfaces (background-color/color/border-color 160ms on body/aside/main/nav/dialogs); animate-view-in content fade keyed by view. VERIFIED via CDP DOM assertions against the PACKAGED app (groups/activeBar opacity/hubCard spine+description/cardLift transition/themeTransition/mainAnim — all green). 228 tests, 55/55 smoke, CI 5/5 (4th first-try streak) |
| v0.25.0 | Manga Pro slice 2 (§8): layout editor + SVG proofs + chapter package + AI lettering | manga_panels x/y/w/h (m.0015, nullable=auto-stack); PageCanvas (B5 aspect, drag+resize, auto→manual on first drag, RTL mirrored via shared mirrorX/mirrorTail); pageProofSvg = dependency-free compositing 1200×1697 (art base64-embedded, typed bubbles drawn from data — ellipses/dashed-whisper/double-thought/rects/SFX stroke-outline, tails by enum mirrored RTL, greedy wrap, honest no-art placeholders); exportChapterPackage zip = proofs/page-NN.svg + lettering-script.txt (pure letteringScriptText builder) + manifest.json real facts; AI lettering: draftPanelLetteringInstruction (@mirai/ai) + AiHost.draftPanelLettering (requires shot link, screenplay+cast context, chatJsonCore full machinery, zod PanelLetteringDraft, name→id case-insensitive, human-in-the-loop apply). 228 tests (+6), 55/55 smoke (+V25), CI 5/5 |
| v0.24.0 | IP Graph (§4): derived works with canon inheritance + impact screen | App migration 0004_derived_works (UNIQUE parent+child); createDerivedWork spawns a REAL child project + copies canon into its DB (bible/style kv with updated_at, characters WITH relationships+costumes, locations optional); duplicate (parent,name) → ALREADY_EXISTS (uniquePath would silently 'Name 2'); listDerivedWorks both directions with real registry summaries; removeDerivedWork kills the LINK only. ImpactService: live dependents per entity — CHARACTER (scenes/panels-via-json_each/relationships/costumes + INDIRECT shots+subtitles/tasks/versions), SCENE (shots/subtitles/timeline tracks/cast/tasks/versions/parent episode), EPISODE (scenes/pages/shots-across-scenes), LOCATION, SHOT (frame+AUDIO+video+blend assets/tasks/versions/panels). UI: DerivedWorksCard on Overview (create modal with inherit toggles) + CharacterImpact panel. 222 tests (+5), 54/54 smoke (+V24) |
| v0.23.0 | Light Novel Pro slice II (§9): real DOCX export | DocxService (production/docxService.ts): episodes → chapters (Heading1, page-per-chapter), scenes → Heading2 sections, screenplays → justified first-line-indent prose; dependency-free OOXML zip on the shared zip util — [Content_Types].xml, _rels/.rels, word/_rels/document.xml.rels, styles.xml (Heading1/2 + docDefaults Georgia/Yu Gothic), docProps/core.xml, document.xml (sectPr A4); empty untitled scenes skipped honestly; XML entities via concat (lesson re-asserted by a caught no-op escape); VALIDATED END-TO-END: LibreOffice headless opened the file as a Writer doc and rendered title/chapters/scenes/prose to PDF. ln:exportDocx + ln:revealDocx (path-escape guard: exports/ + .docx); DOCX button beside EPUB; readZipEntries now exported from core. 217 tests (+4), 53/53 smoke (+V23), CI 5/5 first try (release-before-dispatch order respected) |
| v0.22.0 | Manga Pro slice 1 (§8): pages/panels/lettering as data + script export | manga_pages (m.0014; auto 1..n, UNIQUE-safe move via negative sentinel, renumber after delete) + manga_panels (ordered, optional shot link, real art via asset pipeline with orphan pruning that checks shots AND panels); LETTERING AS DATA: typed bubbles (SPEECH/THOUGHT/SHOUT/WHISPER/NARRATION/SFX/CAPTION, character attribution, 0..1 position, tail) validated by zod, server-assigned stable ids, record schema uses Bubble (with id) vs input BubbleInput; RTL default per page; Manga Studio view (episodes=chapters); lettering script export exports/manga/S{season}E{number}-lettering.txt (per-page panel numbering, attribution, direction) + reveal; 13 IPC channels; ALSO fixed website download links that had been 404ing since v0.10. 213 tests (core 165, +11 manga), 52/52 smoke (+V22 step) |
| v0.21.0 | Phase 1+2 core: relationships + costumes + FTS memory + fallback + usage | character_relationships (m.0012; 8 kinds, SVG radial graph in the character editor, bidirectional lists, cascade) + character_costumes (registry per character); PROJECT MEMORY: FTS5 virtual table (m.0013, unicode61 diacritic-insensitive) + INSERT/UPDATE/DELETE triggers over scenes+characters, memory:search + live results with snippets in the command palette; FALLBACK CHAIN: settings.ai.fallbackModel — after the primary fails twice, one attempt rides the fallback (configured in the AI card); USAGE DASHBOARD: ai_usage (app m.0003) + AiUsageService, every chatJsonAttempt records REAL provider facts (tokens/duration/status/error), Settings→AI shows totals + per-model + recent errors. 202 tests (core 154, +5 v21), 51/51 smoke (+V21 CORE step) |
| v0.19.1 | Provider resilience (user log-proven) | 'Provider Error' on .docx analysis root-caused from the USER'S logs: 119k chars imported, NVIDIA provider, maxTokens 2048 cut the analysis JSON mid-stream; fixes: per-call token budgets (analysis 6144/adapt 4096/dossier 3072), ONE auto-retry (1.5s backoff) for retryable errors, truncation detected with actionable message, provider errors always carry HTTP status, empty-message body errors are retryable, analysis excerpt 60k→24k + 'JSON TIGHT' instruction; smoke AI RESILIENCE step (49/49): scripted empty-error → auto-retry → full analysis, retry count asserted |
| v0.17.0 | CI ABI fix + themes + polish | CRITICAL: CI-built .deb/.exe/.dmg opened a window and died at bootstrap — better_sqlite3 compiled for NODE's ABI (workflow never ran rebuild:native; proven by dpkg-deb -x + ELECTRON_RUN_AS_NODE require of the packaged .node: v0.16.0 ABI_FAIL, v0.17.0 ABI_OK); rebuild:native added to all 3 desktop CI jobs. THEMES: appearance.theme enum (dark/black/light/sakura/custom) + customAccent #rrggbb; tokens.css [data-theme] var swaps (light flips color-scheme too); AppShell applies theme + accent overrides (accent-2/3 derive via color-mix); Settings picker with live-preview swatch cards + color input; schema regression test. VISUAL POLISH (global.css, all themes): panel depth, button press feedback, :focus-visible ring, brand ::selection, sliding sidebar indicator, input focus lift, deeper modal stage. 194 tests (settings 11), CI 5 jobs green, all six artifacts re-published |
| v0.16.0 | Multi-platform + mobile | GitHub Actions release workflow (.github/workflows/release.yml, tag-triggered + workflow_dispatch): linux (.deb+.AppImage+.rpm), windows (.exe NSIS, unsigned), macos (.dmg arm64, unsigned), android (companion APK), publish job attaches artifacts to the release; fetch-ffmpeg.mjs real per-platform (linux tar.xz / win32 gyan zip / darwin DIRECT binaries from eugeneware/ffmpeg-static b6.1.1 + joshwnj/ffprobe-static master — VERIFIED via API, chmod +x, mkdir in direct branch); ffmpegBin tries .exe names on win32; apps/mobile = Capacitor+Vite+React Android companion (dossier .txt reader, project .zip reader via pako zip parser, manifest fallback, mobile dark UI); author email added to app package.json (deb/rpm maintainer); ALL SIX artifacts shipped: apk 3.8MB, deb 119MB, arm64.dmg 148MB, x64-setup.exe 141MB, AppImage 171MB, rpm 154MB — CI green on run 7 after a 6-run debugging saga (see lessons 58-59) |
| v0.15.1 | Typing focus fix | CRITICAL: New Project typing died after one keystroke — Modal useEffect deps [open, onClose] with an inline lambda onClose re-ran focus on EVERY keystroke; the dialog DIV stole focus from the input (CDP-proven: sameNode true, activeTag DIV). Fix: focus contract — dialog focuses ONCE on open-transition; handleClose memoized in NewProjectModal; auto-reopen cancels when the modal is open. Evidence: before focusOnInput false ×3 keys, after true ×3 ('Sak') |
| v0.15.0 | Notes import + Project Dossier | NotesImportService (dependency-free readers: txt/md/csv/json, docx/odt zip+XML, pdf streams zlib+raw, zip stored+deflate 3-deep; honest guards, caps, skip report; 8 tests with in-test zip/pdf WRITERS); analyzeStoryNotes AI (professional dev-desk analysis, works pre-project via chatJsonCore refactor); New Project import panel + Apply-to-form; config.medium (ANIME/MANGA/LIGHT_NOVEL/NOVEL/WEBTOON/OTHER — taxonomy in entities/project.ts to keep the graph ACYCLIC); DossierService + PdfWriter (A4 Helvetica base-14, section page-breaks, footers): ficha técnica, bibles, page-per-character cast, per-episode beats+checklist, production status, commercial strategy, BR advocacy (CF/LDA/LGPD/8.685/14.216/SeAC + AI notes), risks/roadmap/improvements, originality declaration, glossary → .txt + 30-45+ page .pdf in exports/dossier/; job-based, aiEnriched best-effort; Overview card + dossier:last; i18n keys; 193 tests, 47/47 smoke (+2 real-fixture steps) |
| v0.14.0 | Total persistence + palette fix | Command palette painted BENEATH its overlay (cmdk 1.x siblings semantics — content now fixed+centered z-[71], overlay z-[70]); settings clobber ROOT-CAUSED and fixed with section-patch architecture (AppSettingsPatch omits content — the renderer cannot express license/mature writes; SettingsService.patch merges provided sections; 3 cards send only their sections; regression tests); session persistence: settings.session.lastViewByProject + lastProjectPath (auto-reopen last project on launch, restore last page per project, debounced 600ms writes); usePersistedState hook (Workflows episode/scene, Production tab); 183 tests (settings 10) |
| v0.13.1 | Quality pass | QC: task-overdue (CRITICAL=ERROR) + scene-subtitle-overlap checks; i18n now covers ALL visible surfaces (17 page h1s via new `<T>` component in system/T.tsx + SettingsPage General card wired — keys existed but were never called); overdue badge on board cards; fetch-ffmpeg platform-aware (win/mac config-ready, UNTESTED flag); 179 tests (core 131) |
| v0.13.0 | Backlog complete | ASS subtitles (V4+ codec, import/export, 5 tests), task due dates + Calendar view (migration 0011), BUNDLED GPL FFmpeg 7.0.2 (libx264, separate-process, license included) (fetch-ffmpeg.mjs at package time, ffmpegBin resolver: env → asar.unpacked → resources → dev → PATH; renders work with no system FFmpeg), Workflows Node Builder (drag-drop canvas, chain reorder, sequential run, localStorage positions) |
| v0.12.3 | Auto-fit + genres | appearance.autoFit (ON default): root font-size adapts to WINDOW HEIGHT on resize (12.5/13.5/14.5/16px breakpoints) — the UI shrinks itself on small screens; window double-clamped (useContentSize+center, post-ready-to-show hard clamp); visible scrollbars (#4a5478 thumbs); genres: 293 total (41 mature) |
| v0.12.2 | Mature Mode advanced | QC adults-only on 18+ productions (ambiguous/minor cast = QC ERROR before runtime block), 3 adult style presets in the Style Bible (Sensual Bishoujo/Seinen Erotic/Dark Fantasy Succubus, Pro-gated), provider compatibility notes in ContentCard; FOUNDER LICENSE minted for yuaberry (10-year, features [mature], receipt at ~/MIRAI-STUDIO-PRO-KEY.txt) |
| v0.12.1 | pt-BR + adaptive window | ROOT-CAUSE fix: window was FIXED 1440×900 (bigger than laptop screens!) — now clamped to workArea + auto-maximize on small screens; scrollable modals (sticky header/footer, overflow content); i18n foundation with pt-BR translation (nav, Hub, New Project, Settings; t(locale,key) with English-source keys in lib/i18n.ts) |
| v0.12.0 | POST-MVP | CINEMA archival render tier (CRF 14 + slower + aq3 params; MASTER upgraded to CRF16/slow), 7 new presets (Cinema 4K DCI 4096×2160, Cinemascope 2.39:1, Action 60fps, 8K, Vertical 4K, Square), IMAGE-TO-VIDEO (input_reference = storyboard keyframe), fps/quality options for AI video (HD default), batch keyframes, 170+ genres |
| v0.11.0 | Adaptability + Pro expansion | CRITICAL fix: native selects opened system-white (color-scheme:dark + option painting); RESPONSIVENESS: appearance.uiScale (85–140%) + density wired to root font-size (whole rem-based UI adapts); genres expanded to 140+ industry tags incl. 24-tag mature block; MATURE_PROMPT_PACK (8 Pro entries in Prompt Library, gated); New Project content-rating select + AUTO-18+ rating on mature genres; ContentCard unlock list |

---

## 12. CURRENT STATE (V1 Beta Experimental 14 / 1.0.0-beta.14 — authoritative)

### Machine & access
- **Repo**: https://github.com/yuaberry/mirai-studio (public, main; tags = releases)
- **Website**: https://yuaberry.github.io/mirai-studio (V1 Beta Experimental 14 — links verificados com HTTP 200)
- **Dev machine IS the user's machine** (Linux Mint): their real profile at `~/.config/@mirai/desktop/` — logs at `logs/mirai-*.log` (READ THE LOGS when the user reports a bug — lesson 63)
- **License private key**: `/home/llinux/mirai-license-private.pem` (OUTSIDE the repo); receipt `/home/llinux/MIRAI-STUDIO-PRO-KEY.txt` (rotated 2026-10 — the original leaked in git history v0.13.0-v0.14.0 and was purged via filter-branch)
- **Backup**: `/home/llinux/mirai-studio-backup-V1-Beta-Experimental-14.tar.gz` — **9.164.958.148 bytes (9,2 GB)**, integridade verificada (`tar -tzf` EXIT=0, 3343 entradas, inclui `apps/desktop/release/` com 392 artefatos e TODOS os arquivos novos da V14).

### Release & quality gates
- **Latest release**: V1 Beta Experimental 14 (1.0.0-beta.14) — **CI VERDE (run 42013690943: linux + windows + macos + android + publish, 5/5)**; GitHub release publicada com os **5 assets** (`mirai-studio_1.0.0-beta.14_amd64.deb` 122429504 B, `mirai-studio_1.0.0-beta.14_x86_64.AppImage` 175939359 B, `mirai-studio_1.0.0-beta.14_x64-setup.exe` 147736936 B, `mirai-studio_1.0.0-beta.14_arm64.dmg` 156187283 B, `mirai-companion-V1-Beta-Experimental-14.apk` 3814980 B). VERIFICADO: (a) as 5 URLs respondem **HTTP 200** (lição 67); (b) o `.deb` PUBLISHED foi baixado e o teste de ABI rodou → **ABI_OK** (`dpkg-deb -x` + `ELECTRON_RUN_AS_NODE require(better_sqlite3.node)`); (c) o gate de boot empacotado rodou no CI → `✓ sharp pinned to the bundled libvips` · `✓ sharp rasterizes from the package (RASTER_OK 268, libvips 8.15.3, wasm runtime)` · `✓ packaged app booted and showed its main window`.
- **Release anterior**: V1 Beta Experimental 13 (1.0.0-beta.13) — CI run 41936383125 (5/5), release com 5 assets, `.deb` baixado e testado (SÓ o runtime WASM; rasteriza SVG→PNG com zero criticals).
- **V1 Beta Experimental 14**: tag `V1-Beta-Experimental-14` (1.0.0-beta.14) — Marketplace + E2E de anime experimental. Release criada ANTES do dispatch do CI (lesson 62), assets upados em passo separado (lesson 68).
- **Releases are CI-built**: `git tag V1-Beta-Experimental-14` → `gh workflow run release.yml --ref <tag>` (tags `V*` and `v*` both trigger CI).
- **ABI acceptance test**: `dpkg-deb -x` + `ELECTRON_RUN_AS_NODE <binary> -e require('.../better_sqlite3.node')` → must print ABI_OK.
- **PACKAGED BOOT GATE (lessons 77 + 79 + 80)**: `bun run package:dir && bun run smoke:packaged` → asserts the native runtime is unpacked in the archive, prints the `@img` tree with versions/sizes, proves via `ldd`/`otool -L` that the sharp addon resolves the BUNDLED libvips (a system libvips with the same SONAME would abort the process — lesson 79), reads the shipped `app.asar` READ-ONLY to prove the runtime guard was published, rasterizes FROM the archive (printing the loaded libvips version and the file the kernel mapped), and asserts the main window becomes ready. Wired into release.yml (Linux: full boot via xvfb; Windows/macOS: static + raster).
- **SHARP RUNTIME PER PLATFORM (lesson 81 — electron/electron#46323)**: LINUX ships sharp's WEBASSEMBLY runtime (`@img/sharp-wasm32@0.33.5` + `@emnapi/runtime@1.3.1` EXACTLY pinned, root `overrides` enforced) and the native `@img/sharp-linux-*` / `@img/sharp-libvips-linux-*` packages are REMOVED by `apps/desktop/scripts/prepare-sharp-runtime.mjs`; macOS/Windows keep the native runtime and drop the WASM one. WHY: Electron's Linux binary links the SYSTEM glib and leaks its symbols into the process, while sharp's native libvips embeds its own glib — the two type registries diverge on newer distros (Ubuntu 26.04 / glib 2.84+) and libvips aborts the process (`VImage8.h:134`). The WASM runtime carries its glib inside the module, so no interposition is possible. The gate now also FAILS on any `GLib-GObject-CRITICAL` / `GLib-ERROR` output and asserts the bound runtime is the expected one (wasm on Linux, native elsewhere). `process.dlopen` CANNOT be used for this (`RTLD_DEEPBIND` is rejected by Node: "invalid mode for dlopen()").
- **prepare:sharp runs in EVERY release job** (`node apps/desktop/scripts/prepare-sharp-runtime.mjs --platform <linux|win32|darwin>`), right after `bun install` + `rebuild:native` and BEFORE electron-builder. It only mutates `node_modules` (bun install restores it).
- **Verify gate**: `bun run verify` = typecheck(4) + tests + build + smoke. Currently **300 tests** (shared 20, ai 63, core 217) + **68/68 smoke** (+V37 manga proofs + V38 asset intelligence + V39 experiments + V40 localization workflow + V41 light novel volumes + V42 experiments promotion + V43 IP impact page + V44 IP canon inheritance + V45 onboarding tour + V46 Blender custom path/presets + V47 keyframe batch concurrency + V48 age disclaimer burn-in + V49 packaged boot gate) + lint 0/0.
- **REAL-PROVIDER E2E (NEW, V1 Beta Experimental 14)**: `apps/desktop/scripts/e2e-anime.ts` — 16 passos, roda o app Electron DE VERDADE (offscreen; nada de `ELECTRON_RUN_AS_NODE`), dirige TUDO pelo IPC real do renderer (`window.mirai.invoke` via `webContents.executeJavaScript`), usa o perfil fixado (`app.setName('@mirai/desktop')` + `app.setPath('userData', ~/.config/@mirai/desktop)`), e tem **auto-limpeza em cascata (inclusive em falha)**. Passos: BOOT · PROVIDERS · CREDENTIALS · MARKETPLACE (9 providers / 579 modelos / Wan 2.2 presente) · CLEANUP · CREATE PROJECT · OPEN PROJECT · PRODUCER AGENT · DUBBING · CONSISTENCY · VIDEO (401 gracioso) · DOSSIÊ (21 páginas, TXT+PDF, 26555 bytes) · RENDER (MP4 175KB via FFmpeg 7.0.2) · DELETE (13 arquivos / 1,3 MB) · ZERO RESIDUE · APP STILL HEALTHY. Resultado medido: **16/16 PASSED**.
- **CLEANUP CONTRACT**: `ProjectService.deleteProject()` apaga o projeto INTEIRO em cascata (arquivos + DB + dossiê + frames + áudio + vídeo + renders) e `assertDeletableFolder()` recusa QUALQUER pasta fora do diretório de projetos. O E2E verificou ZERO RESÍDUO em `~/Documentos/MiraiProjects` — e o projeto do usuário (`~/Documents/MiraiProjects/Sakura-Chronicles`) ficou INTACTO (diretórios diferentes: `Documentos` vs `Documents` — armadilha real do ambiente).
- **Test env**: `ELECTRON_RUN_AS_NODE=1 apps/desktop/node_modules/.bin/electron ../../node_modules/vitest/vitest.mjs run <file>` from packages/core
- **Boot test**: `bun run package:dir && bun run smoke:packaged` → must print the three ✓ lines (supersedes the old 20s grep, which could not see packaging regressions)
- **Native runtime rule (lesson 76)**: every native runtime dependency must be declared DIRECTLY in `apps/desktop/package.json` (`dependencies` + `optionalDependencies` for platform binaries) and listed in `asarUnpack` — Bun's isolated layout means electron-builder collects only the app's direct deps.
- **gh-pages**: orphan flow `git checkout --orphan gh-pages-new && cp website/* . && git add index.html style.css app.js favicon.svg && commit && push --force origin gh-pages-new:gh-pages && checkout main && branch -D` — NEVER `git checkout main -- .` on gh-pages. VERIFY download URLs with curl after every release (lesson 67)

### Current architecture facts
- **Migrations**: Project DB 0001-0020 (0012 relationships+costumes, 0013 FTS5 project_memory with triggers, 0014 manga_pages+panels, 0019 character_reference_sheet, 0020 animation_pipelines+animation_frames); App DB 0001-0003 (0003 ai_usage)
- **IPC**: ~228 channels (… + character:attachReference/clearReference + ai:generateCharacterSheet + ai:speakShot + ai:assembleEpisode with `frames` option + visual:consistencyLock + visual:checkConsistency + animation:pipeline/* …). App DB 0001-0004; Project DB 0001-0019
- **Settings**: renderer may ONLY `settings:update` with AppSettingsPatch (section-level; `content` — license/mature — NOT in the patch schema; SettingsService.patch merges). theme ∈ dark/black/light/sakura/custom (+customAccent hex); session.lastViewByProject/lastProjectPath (auto-reopen + view restore)
- **Themes**: tokens.css `[data-theme]` var swaps; AppShell applies theme + accent overrides (accent-2/3 via color-mix)
- **AI**: chatJson → chatJsonCore (budgets: analysis 6144, adapt 4096-6144, dossier 3072; ONE auto-retry 1.5s for retryable; FALLBACK chain via settings.ai.fallbackModel after 2 primary failures; truncamento → orçamento CRESCE (piso 32768) + deadline 300s). AiUsageService records REAL provider facts per call → ai:usage → Settings card. Providers: NVIDIA NIM + OpenRouter, OpenAI-compat via baseUrl. **`protocol` por capability** (`openai|pollinations|google-translate`) decide qual adapter fala com o vendor; `requestTimeoutMs` default **300000**; modelo default `z-ai/glm-5.3-flash` (o id antigo nunca existiu).
- **MARKETPLACE (V1 Beta Experimental 14)**: 11 cards curadas (todas implementadas) + catálogo AO VIVO dos vendors (581 modelos medidos) + `degraded` sem fatalidade + IPC `marketplace:catalog` / `marketplace:apply`. `watermarkFree` = FATO MEDIDO (Pollinations classic = `false`, o logo é estamplado e `nologo=true` não remove); cards locais (`local-image`, `local-video`) são `watermarkFree: true`, `cloud: false`, `requiresKey: false`.
- **ADAPTERS REAIS SEM CHAVE**: `packages/ai/src/pollinations.ts` (imagem `flux`, vídeo `alibaba/wan-2.2-fast` PAID-ONLY, upload de referência, `normalizePrompt`, retry 402/404, detecção de logo) + `packages/ai/src/googleTts.ts` (TTS MP3 24kHz, 1 voz por locale).
- **ADAPTER LOCAL (GPU do usuário — caminho sem custo, detalhado em `docs/anime-quality.md`)**: `packages/ai/src/local.ts` (`LocalImageProvider`) fala com **Automatic1111** (`/sdapi/v1/txt2img` e `/img2img`, porta 7860) e **ComfyUI** (`/prompt` + poll de `/history` + `/view`, porta 8188). Vídeo local é **workflow do usuário** com placeholders `{{prompt}}`/`{{negative}}`/`{{seed}}`/`{{image}}` — o app NÃO adivinha o grafo do vendor. **SEGURANÇA: o adapter RECUSA qualquer baseUrl que não seja loopback** (`127.0.0.1`/`localhost`/`[::1]`) — as APIs de SD WebUI/ComfyUI são sem autenticação por design; serviço fora do ar vira `AI_OFFLINE` acionável. Timeout de 600 s (GPU doméstica precisa de minutos) e timeout do poll ComfyUI de 30 min, ambos injetáveis para teste.
- **CONTRATO DE MÉDIA (anime japonês, antes faltava)**: `buildImagePrompt()` agora carrega `MEDIUM (non-negotiable): 2D JAPANESE ANIME CEL-ANIMATION KEYFRAME — NOT a photograph, NOT photorealistic, NOT a 3D render, NOT live action…`, um bloco `STUDIO QUALITY REFERENCE` (CloverWorks, White Fox, Studio Deen, Toei, Kyoto Animation, A-1 Pictures, Wit Studio, Ufotable) traduzido em termos de pipeline (outline, cel-shading de blocos planos, olhos expressivos, pose com peso) e `ANIME KEYFRAME SPECS`. Exportado `ANIME_NEGATIVE_PROMPT` (exclusão nomeada de photorealistic/3d render/live action/DSLR/documentary…), enviado como `negative_prompt` no caminho local. **MOTIVO MEDIDO: o `flux` gratuito é um modelo GERAL — adjetivos não corrigem drift de médium; nomear o médio e EXCLUIR os indesejados é o que funciona** (as imagens do E2E saíram fotorealistas apesar de "anime keyframe" no prompt). Testado em `packages/ai/test/consistency.test.ts`.
- **Story adaptation**: <project>/brief/ (brief.json + source-notes.txt) from New Project import; `ai:adaptNotes` job → AiHost.adaptFromDocument (document IS canon; season 1 lands while seeding the seasonCount arc; medium-aware: anime TV beats / manga-webtoon chapter cliffhangers / LN prose)
- **New Project form**: identity, medium (ANIME/MANGA/LIGHT_NOVEL/NOVEL/WEBTOON/OTHER), author brief (ALL optional, collapsible): targetAudience, inspirations, setting, endingVision, episodeLengthMinutes, pagesPerChapter, seasonCount, demographic
- **Dossier**: Overview → Generate → exports/dossier/*.txt + 30-45+ page A4 .pdf (ficha técnica incl. seasons/demographic/audience/inspirations/ending, bibles, page-per-character cast, per-episode beats+checklist, production status, commercial strategy, BR advocacy CF/LDA/LGPD/8.685/14.216/SeAC, originality declaration, glossary); aiEnriched best-effort
- **EPUB 3**: Episodes → EPUB → exports/epub/*.epub (mimetype stored-first, container, OPF, nav, ncx, XHTML chapters) — core zip writer at packages/core/src/import/zip.ts
- **FTS memory**: command palette live search (scenes+characters, unicode61 diacritic-insensitive, snippet() results)
- **Mobile companion**: apps/mobile (Capacitor+Vite+React, id com.miraistudio.companion) — dossier reader, debug-signed APK from CI
- **Packaging**: fetch-ffmpeg.mjs per-platform (linux tar.xz, win gyan zip, darwin DIRECT binaries eugeneware/ffmpeg-static b6.1.1 + joshwnj/ffprobe-static, chmod +x); ffmpegBin resolves .exe on win32; deb postinst runs gtk-update-icon-cache (Mint fix); rpm needs artifactName+packageName+compression bzip2 (never xz/gz)
- **Icons**: build/icon.svg (sakura mark v2) → `bun run icons` (sharp)

### Feature inventory (everything REAL)
Project hub/session persistence · typed IPC (zod contracts end-to-end) · Story/Style bibles · characters (relationships graph, costumes, versioning, approvals) · locations · episodes/scenes with screenplay · Producer Agent (idea→episode) · document adaptation (fidelity-first) · notes analysis · AI Director/Continuity/Screenplay analysis · node builder workflows · prompts library (293 genres, 41 mature Pro-gated) · storyboard (10 framings, lenses, 10 movements, reorder, approval) · frame image-gen (OpenAI-compat) + video-gen (image-to-video) + **assembly keyframe batch (frames-first, v0.32)** + **Visual Consistency Engine: model sheet lock + palette lock + style bible enforcement (v0.33)** + **Animation Pipeline: keyframe → in-between → cleanup → color → compositing (v0.34)** + **Visual consistency in image/video generation (v0.35): buildImagePrompt injects ConsistencyLock (model sheets + palette hex + character canon) into every image/video prompt; OpenAIImagesProvider supports imageB64 reference; ShotEditor Visual Consistency panel** + **Sound & Voice Studio: AudioMixService — real audio mix + master via FFmpeg (v0.36)** + **Manga Pro slice 3 (V1 Beta Experimental): auto-boarding from storyboard shots + page proofs PNG/PDF via sharp + manual PDF** + **Asset Intelligence (§14, V1 Beta Experimental 2): asset usage history + dependency graph with SVG visualizer, stats cards, usage panels** + **Creative Experiments (§19, V1 Beta Experimental 3): generation lab with side-by-side variation comparison, star rating, promote-to-project** + **UI polish + CI fix (V1 Beta Experimental 4): PageHeader, StatCard, Separator components; release.yml accepts V* tags** + **Localization Lab (§18, V1 Beta Experimental 5): governed translation workflow DRAFT→REVIEW→APPROVED→FINAL with audit log, reviewer comments, stale detection, scenes × languages matrix, EPUB pre-flight validation** · Blender bridge · media library · timeline (keyframes, mixer) · subtitles (SRT/VTT/ASS + burn-in) · render (FFmpeg bundled, PREVIEW/MASTER/CINEMA, 14 presets) · EPUB 3 export · dossier (.txt+.pdf) · production (tasks+due dates+calendar, approvals+audit, versions, QC 12 checks, analytics) · jobs (queue, cancel, retry, recovery) · licensing (Ed25519 offline, Pro/mature) · plugins (permissions enforced) · themes×5 + pt-BR i18n · AI usage dashboard + fallback

### Next priorities (roadmap §7b, in order)
1. **Localization Lab (§18)** — SHIPPED V1 Beta Experimental 5 — governed translation workflow with audit trail, stale detection, EPUB pre-flight validation
2. **Light Novel Pro slice 3 (§9)** — POV control, volume structure UI
3. **Experiments (§19) enhancements** — more promotion targets (scene, page, panel), variation image preview
4. **Cloud generation lane (§7.1, NEW)** — paid video provider with a real reference-frame upload path + a watermark-free image tier + multi-voice TTS. NEVER local processing (locked decision).
5. **Marketplace remote install** — one-click plugin install from a hosted registry (needs hosting infra)
(manga Pro slice 3 SHIPPED V1 Beta Experimental — auto-board + proofs PNG/PDF)
(asset intelligence SHIPPED V1 Beta Experimental 2 — usage history + dependency graph + SVG visualizer)
(creative experiments SHIPPED V1 Beta Experimental 3 — generation lab + promote-to-project)
(ui polish SHIPPED V1 Beta Experimental 4 — PageHeader, StatCard, Separator, CI fix for V* tags)
(localization lab SHIPPED V1 Beta Experimental 5 — governed translation workflow + audit trail + stale detection + matrix)
(sound & voice studio SHIPPED v0.36 — AudioMixService: real audio mix + master via FFmpeg with loudnorm)
(visual consistency engine SHIPPED v0.33 — every image/video generation now locked to model sheets + palette + style bible)
(animation pipeline SHIPPED v0.34 — keyframe→in-between→cleanup→color→compositing with studio consistency)
(visual consistency in image/video + UI panel SHIPPED v0.35 — buildImagePrompt injects ConsistencyLock into every generation; ShotEditor consistency panel)
(assembly keyframe batch SHIPPED v0.32; reference sheets + multi-speaker SHIPPED v0.31; §18 Localization v0.29; §7 v0.27+v0.28; §8 v0.22+v0.25; §4 v0.24; §9 v0.23; UI v0.26-27; AI-anime pipeline v0.30)

## 13. IS MIRAI STUDIO "FINISHED"? — STATUS ANSWER (v0.12.0)

**The original vision (Phases 0-9) is COMPLETE and the MVP box was left at v0.12.0**: the app is a full AI-native anime production studio — idea → episode → studio-grade MP4 — with production management, extensibility, licensing (Pro), adult-content discipline, adaptive UI and world-class render encoding. What remains are NEW FRONTIERS, not missing pieces:

1. **Showcase production**: the app needs a real anime produced END-TO-END with it (a full episode published as the flagship demo) — content work, not code.
2. **Distribution frontiers**: multi-user/cloud sync (real team permissions), remote marketplace (one-click plugin install), dubbing/translation pipeline, web-companion for approvals.
3. **Production-grade polish**: keyframe batch concurrency, Blender custom path/presets, mature QC extras (age disclaimer burn-in), onboarding tour.
4. **Maintenance**: OS updates (Electron/node), provider API drift, community plugins.

## 14. RULES FOR THE NEXT SESSION

When continuing from this file after context compaction:

1. **Read this file completely** before doing anything.
2. **Run `bun run verify`** first to confirm everything is still green.
3. **Check `git log --oneline -5`** to see where we are.
4. **Check `git status`** — working tree should be clean.
5. **Never destroy working code** — always `git status` before destructive operations.
6. **Always run verify after changes** — this is the quality gate.
7. **The user speaks Portuguese (pt-BR)** — respond in their language.
8. **When the user says "crie o arquivo Plan.md"** — regenerate this file with updated state and commit to GitHub.
9. **Priority order**: FUNCTIONALITY > ARCHITECTURE > RELIABILITY > PERFORMANCE > UX > AESTHETIC.
10. **Never create fake buttons or mock data** — if a feature can't be real yet, create the contract + adapter + document the limitation.
11. **Back up after every milestone**: `tar -czf mirai-studio-backup-vX.Y.Z.tar.gz --exclude=node_modules mirai-studio/`
12. **The AI generation must ALWAYS bake in Style Bible + shot camera + scene context** for studio-quality consistency — this is the user's #1 quality requirement.

---

*Last updated: V2.1.2-Alfa1 (ENTREGA FINAL) — OS DOIS ANIMES GERADOS E ENTREGUES em /Downloads. ARTE DE TE PROVOCAR (inspirado Nagatoro-san): 18,1 min, 56 MB, 136/172 shots, dossier txt+pdf. DEPOIS DO CLUBE (+18): 14,3 min, 48 MB, dossier txt+pdf. PIPELINE (motor proprio, 100% gratuito): fundos anime por (locação, hora) + personagens cromados contra magenta + parallax de 3 camadas (0.45x/0.75x/1.25x) + voz Edge neural por personagem + legenda branca classica .ass queimada + dossiê. DESCOBERTA MEDDA QUE DESTRAVOU O VISUAL: o modelo de imagem ERA o problema — 'flux' (padrão) ignora assinatura de estilo e devolve semi-realista ~70% das vezes; 'z-image-turbo' devolve 2D cel-shaded CONSISTENTE com magenta limpo (testado A/B ao vivo, multiplos personagens). Corrigido e travado por teste (assinatura anime primeiro + descritor enxuto — descrição longa também pesava realista). BUGS CORRIGIDOS POR MEDIÇÃO: áudio (vozes 3s) mais curto que o vídeo trimava o burn (524s em vez de 1088s) → apad até a duração do corte; concat -c copy gerava NAL inválido → re-encode H.264; restart limpou /tmp e levou 2h de camadas → raiz PERSISTENTE ~/mirai-gen; hora do fundo derivava do título da cena em vez de timeOfDay; 1 mp3 corrompido a cada ~140 → validação ffprobe + retry; statSync não importado. LIMITAÇÃO HONESTA (não esconder): ~30-40% dos quadros saem com GHOSTING (face duplicada deslocada) — artefato do gerador gratuito em certas poses/close-ups; a camada fonte estava limpa em teste pontual. Para eliminar: (a) detectar layers com echo e regera-los (prompt varia), ou (b) token HF → LivePortrait/AnimateDiff (adapter pronto em packages/ai/src/huggingFaceVideo.ts, falta o token do usuário). Mobile APK lançado (V2.1.2-alpha.1, 5 assets HTTP 200). PROXIMO: regeração seletiva dos quadros com ghosting OU ligar o HF. Compact freely: this file carries the full state; after compaction ask 'read the Plan.md in the mirai-studio repo'..






*Repository: https://github.com/yuaberry/mirai-studio*
*Website: https://yuaberry.github.io/mirai-studio*

---

## SESSION 2026-12-05 — motor de anime trocado (pool Gradio/HF) + seção Hentai + inspirações

### O que mudou de verdade

1. **Motor de imagem novo: `packages/ai/src/huggingFaceSpace.ts`**
   - `AnimeSpacePool`: rodízio entre espaços Gradio públicos (Animagine XL 3.1/4.0, WAI-Illustrious),
     autodetecção do prefixo da API (`/call` vs `/gradio_api/call` — cada versão do Gradio publica um),
     cooldown por espaço, erro final com TODOS os motivos.
   - `HF_TOKEN` (conta gratuita) entra como `Bearer` — é o que aumenta a cota do ZeroGPU.
   - `MATURE_NEGATIVE_PROMPT`: tira o `nsfw` (senão o modelo censura a cena) e mantém as travas
     `loli, child, underage, minor` — produção adulta só com elenco adulto.
   - `pickAspect()`: cada espaço recebe um aspectRatio que ELE aceita (a lista do WAI não tem "1344 x 768").
   - Testes: `test/huggingFaceSpace.test.ts` (8) + `test/animeSpacePool.test.ts` (8) — 146 testes do pacote verdes.

2. **Gerador (`apps/desktop/scripts/generate-anime.ts`) reescrito na fase 3/5**
   - Saiu a folha única por personagem. Entra **arte própria POR SHOT** (`characterShotPrompt`):
     enquadramento do plano (corpo/cintura/busto/rosto) + expressão da fala, fundo branco,
     recorte por inundação, parallax real. Seed FIXO por personagem (é o que segura o rosto).
   - Prompts 100% em INGLÊS (tags booru): `visualDescriptorEn` agora com `1boy/1girl` (+ `adult` no +18),
     `locationEn()` traduz as locações, `expressionFor()` em inglês e SEM sensualidade fora do +18.
   - Saiu toda a remoção de marca d'água: o espaço devolve PNG limpo, e a remoção antiga estragava a arte.
   - Fallback por shot: se o clipe com personagem falha, o plano do cenário entra (sem buraco no episódio).

3. **App: seção Hentai/+18 no Hub** (`HentaiSection.tsx` novo)
   - Lista produções locais 18+ (ou com gênero adulto) E os animes publicados no servidor (`server:browse`).
   - **Zero imagens** (verificado ao vivo via CDP): só metadados — título, autor, tags, downloads.
   - NÃO exige Pro para LISTAR (o Mature Mode continua exigido para CRIAR conteúdo adulto).
   - `ProjectSummary` ganhou `genres`/`contentRating` (lidos do manifesto em `ProjectService.enrichSummary`).
   - Cards do Hub ganharam selo **18+** e as tags do projeto.

4. **Seletor de inspirações** (`packages/shared/src/entities/inspirations.ts` + chips no `NewProjectModal`)
   - `inspirationRefs` no `ProjectConfig` (campo NOVO — não quebra projetos antigos).
   - FECHADA A LACUNA: `genres`/`inspirations` agora chegam ao `buildImagePrompt` (antes só iam ao dossiê).
   - Testes novos em `packages/ai/test/consistency.test.ts` cobrindo os dois blocos.

### Medido ao vivo (não é suposição)

- Animagine XL 3.1 devolve **anime 2D cel-shaded real, SEM marca d'água**, em 6–9 s por quadro.
- **Mesmo seed + cena diferente = mesmo rosto** (testado com 2 cenas: sala de aula à noite e terraço ao pôr do sol).
- **Cota ZeroGPU anônima esgotada**: depois de 3 imagens, TODOS os espaços passaram a responder
  `event: error / data: null` — inclusive para payload inválido e em outro dia. A função SEM GPU do
  mesmo espaço (`load_example`) continua respondendo, ou seja: o espaço está vivo, a GPU é negada.
- 439 espaços sondados: **nenhum com GPU dedicada** (todos ZeroGPU ou CPU) → não há como fugir da cota por espaço.
- Máquina do usuário: sem GPU utilizável (driver NVIDIA fora), 4 núcleos/7 GB → SDXL local inviável.

### BLOQUEIO ATUAL (a entrega dos 2 animes)

A geração em escala precisa do **token gratuito do Hugging Face** (`HF_TOKEN`), porque a cota anônima
do ZeroGPU está esgotada. Sem ele o pool falha alto com o motivo (não entrega quadro pior de outro modelo).
Assim que o token existir: `HF_TOKEN=hf_... MIRAI_GEN_ROOT=$HOME/mirai-gen ELECTRON_RUN_AS_NODE=1
./node_modules/.bin/electron out/gen/gen-both.cjs --anime nagatoro` (de dentro de `apps/desktop`).

### Verificação ao vivo do app (CDP, sem screenshots)

- Seção `HENTAI · ADULTS ONLY` renderiza com o card da produção +18, **0 `<img>`**, selo 18+ e tags.
- Seletor de inspirações: 15 chips (sem Mature Mode), clique alterna o estado ativo.
- `projects:create` aceita `inspirationRefs`; `projects:list` devolve `genres`/`contentRating`.
- Projeto de teste removido pelo IPC `projects:delete` (arquivos apagados).

### Ambiente

- `better-sqlite3` está no ABI do **Electron** (o app e o gerador funcionam). Para rodar a suíte do core
  sob **Node**, é preciso rebuildar para Node antes (e voltar para Electron antes de gerar).

### 2026-12-05 (noite) — anime base, definição e o espaço que ENTREGA

**Novos recursos (verificados ao vivo via CDP, sem screenshots):**
- `ANIME_BASE_PRESETS` (`packages/shared/src/entities/animeBase.ts`): Re:Zero, Nagatoro-san, KONOSUBA,
  Frieren, Violet Evergarden, My Dress-Up Darling, genérico e um seinen adulto (atrás do Mature Mode).
  Cada base tem direção de arte/linha/paleta/luz + elenco opcional com descritor em INGLÊS (é o que o
  gerador lê) e descrição em PT (é o que o autor lê).
- Modal de criação: seletor **Base anime** + checkbox **"Importar o elenco da base (somente personagens)"**
  + seletor **Definição do anime** (rascunho/TV 720p/Full HD/filme) que aplica resolução e FPS de verdade.
- Config nova: `animeBase`, `animeBaseCast`, `qualityPreset` (todas opcionais — projetos antigos abrem).
- `baseDirection` entra no `buildImagePrompt` (a escolha da base muda o quadro, com teste).
- TESTE AO VIVO: projeto criado com Re:Zero + elenco → **Emilia e Rem nasceram no projeto** com os
  descritores; manifesto gravou `animeBase: rezero`, `animeBaseCast: true`, `qualityPreset: full-hd`,
  resolução 1920×1080. Projeto de teste apagado pelo IPC.

**Pool de imagem — o espaço que funciona:**
- `votepurchase/votepurchase-animagine-xl-3.1` :: `infer` (8 campos, Gradio 4.44, rota `/call`) ENTREGOU
  quando todos os outros negavam GPU. `randomize seed` precisa ser `false` (senão ignora o seed).
  Adapter `animagineInferAdapter` entrou PRIMEIRO no `DEFAULT_ANIME_SPACES`.
- `lehehroi/Illustrious130` devolveu **HTML** no lugar do PNG → o pool agora valida assinatura de imagem
  (`isImageBytes`: PNG/JPEG/WebP/GIF) e rejeita.
- O endpoint `infer` NÃO adiciona quality tags: o prompt precisa trazer
  `masterpiece, best quality, very aesthetic, absurdres` (o `run` tinha checkbox para isso).
  Sem as tags o personagem sai lavado/rascunho; com elas o FUNDO saiu bom (noite azul + lâmpadas quentes).

**Bug real de Full HD corrigido:** o compositor gerava altura ímpar (1080×2×0.78 = 1684.8 → 1685) e o
x264 abortava com `-22 Invalid argument`. Agora `canvasH` é par (`evenSize`) e o scale usa `w=-2`
(o FFmpeg arredonda para par). Teste novo cobre 7 escalas em 1920×1080.

---

## SESSION 2026-12-05/06 — qualidade de estúdio: QC de quadro, recorte e composição

**Pergunta do usuário:** "veja se a geração de vídeo ficou boa e, se não ficou, faça com que fique no
nível de uma grande empresa japonesa de produção, baseado nos animes de referência".

### O que estava QUEBRADO (medido, não suposto)

O clipe de amostra montado em 1920×1080 reprovava em três pontos, todos localizados:

1. **A arte chegava corrompida.** O VAE do SDXL estoura em fp16 e devolve NaN/clamp: o pixel vira
   branco com RUÍDO cromático (ex.: `237,252,247` onde um PNG sadio tem `255,255,255`). O resultado
   são FAIXAS VERTICAIS brancas atravessando o personagem, e olhos/cabelo saturados em neon.
   Medido em `char-medium.png` (riscado) e `char-close.png`/`V3` (neon). O recorte por inundação
   levava as riscas embora e o personagem chegava **retalhado** no vídeo — foi o que o usuário viu.

2. **O recorte tinha "ilhas".** A limpeza por componentes ficava em componentes ≥ 0,5% da imagem, o
   que mantinha qualquer moça de ruído: figura 43% com caixa 99,8%×100%.

3. **A composição colava duas fotos.** O personagem era escalado para `height*2*scale` num canvas de
   `width*2` e o `zoompan` reescalava o canvas INTEIRO para o quadro — a figura ficava SEMPRE em 100%
   da altura (cabeça e pés cortados), não havia luz da cena, sombra nem grade: literalmente dois
   retângulos sobrepostos.

### O que foi feito

**A. Portão de qualidade do quadro — `packages/core/src/render/frameQuality.ts` (NOVO)**
`evaluateFrameFile`/`evaluateFramePixels` medem três assinaturas e reprovam o quadro ANTES de ele
virar camada de vídeo:
- **listras do VAE**: fração de pixels claros com vizinho saturado a 2 px (janela 5×5, soma de área).
  Medido: **sadio 0,1–2,5% · corrompido 3,8–17,8%** → limite 4% no personagem.
- **neon**: fração com saturação > 0,72 e valor > 0,85. Limite 2% no personagem, 25% no cenário.
- **quadro sem desenho**: desvio da luminância < 8, ou > 99,5% de branco.
- **Dois limites por tipo de quadro** (`character`/`background`): num cenário, o branco da janela ao
  lado do azul saturado é ARTE (medido: fundos reais com 1,4–6,7% de neon passam) — o mesmo quadro
  reprova como personagem e passa como cenário. Testes em `test/frameQuality.test.ts` (9).

**B. Recorte — `packages/core/src/render/framePrep.ts`**
A limpeza agora mantém o **componente principal** mais os que tenham ≥ 25% dele (um cabelo solto,
uma mecha atrás do ombro são partes de verdade do desenho); o resto é ruído e sai. Sem componente
dominante (≥ 2% da imagem) o recorte devolve `EMPTY_CUTOUT` em vez de uma caixa inventada.
Medido antes/depois no fixture: caixa 0,25×0,63 (a silhueta real, mais alta que larga).

**C. Composição de estúdio — `packages/core/src/render/parallaxCompositor.ts`**
- **Enquadramento corrigido**: o personagem entra numa tela do **tamanho exato do quadro** e o `scale`
  decide só a fração da altura (`0.62 corpo · 0.84 cintura · 0.98 busto · 1.15 rosto`).
- **LIGHT WRAP no lugar certo**: a luz da cena (fundo desfocado) entra na **borda** da figura,
  multiplicada pelo INVERSO do alfa. A primeira tentativa (`screen` por cima da figura inteira)
  clareava o tronco num retângulo — medido e descartado. O alfa é **devololvido com `alphamerge`**
  depois do `blend`, que o descarta (sem isso sobra um retângulo opaco).
- **SOMBRA DE CONTATO**: a silhueta achatada (`charH*0.07`) e desfocada no chão, a `feetY` calculada
  pelo plano — a figura para de flutuar.
- **Perspectiva atmosférica** no fundo: `-2%` de brilho, `0.92` de saturação e um desfoque mínimo.
- **Grade cromática por hora** (`NIGHT` fria/`DUSK` quente/`DAY` neutra) + **vinheta** no quadro final:
  unifica a paleta de fundo e personagem, como um estúdio faz.
- `characterScale`/`characterOffsetY` agora somem com `finish: false` (a carreira antiga continua válida).

**D. Prompts medidos — `characterShotPrompt` (RECEITA, não gosto)**
A/B no espaço vencedor com a MESMA seed:
- prompt CURTO (qualidade na frente, `very aesthetic, absurdres`) → **4 de 4 limpos**;
- prompt LONGO (`fully colored`, `vibrant colors`, `detailed anime illustration`) → **2 de 4 corrompidos**.
- `portrait, face close-up` → **CORROMPIDO** (olhos gigantes e fluorescentes). O close-up agora é
  `close-up, face focus, head and shoulders`.
- Fundo ganhou **acento quente** (lâmpadas) — o de noite saía todo azul e chapado.

**E. Gerador (`apps/desktop/scripts/generate-anime.ts`)**
- **Escada de tentativas por shot**: (1) prompt base no bucket principal; (2) MESMA seed no bucket
  vertical do SDXL (832×1216) — outro recorte de ruído, mesmo rosto; (3) MESMA seed com o prompt
  reordenado; (4)/(5) as seeds seguintes — o rosto muda, então são o ÚLTIMO recurso.
- **QC antes do recorte**: quadro reprovado é descartado e o degrau seguinte é tentado (log diz o motivo).
- **`--quality` ligado de verdade**: resolução dos clipes, CRF final, passos e guidance vêm do preset
  (antes a montagem saía em 1014×580).
- **Teto do espaço**: `1344×768` era CLAMPADO no servidor (Width/Height max = 1216, step 32) e caía no
  bucket onde o VAE estoura. `genImage` agora pede `1216×832`; `animagineInferAdapter` traduz o que o
  espaço aceita (`clampToSlider`), como o `pickAspect` faz para os espaços por rádio.

### Armadilhas do FFmpeg desta build (7.0.2-static) — MEDIDO
- `colorbalance` só aceita `rs/rm/rh`, `gs/gm/gh`, `bs/bm/bh`. `hs`/`hm` derrubam o grafo com "Option not found".
- Um stream só alimenta UM filtro: toda reutilização precisa de `split` com a conta EXATA de saídas
  (saída desconectada = "Filter split has an unconnected output").
- O `blend` descarta o alfa — reattach com `alphamerge` ou sobra um retângulo opaco.

### Estado dos testes
- `packages/core`: **270 testes verdes** (o `syncAgent` falha por `node:sqlite` no Node 20 do Electron —
  **pré-existente no HEAD limpo**, confirmado com stash; não é desta sessão).
- `packages/ai`: 151 testes verdes, typecheck limpo.

### BLOQUEIO ATUAL — a entrega dos 2 animes continua dependente do token
A cota ZeroGPU anônima aceita ~2 imagens por janela e depois responde `event: error` em TODOS os
espaços (verificado de novo em 06/12 00:00). Nenhum endpoint pago/grátis sem token sobrou
(Dezgo agora exige chave → 401; Civitai → 404; Pollinations entrega JPEG com marca, estilo semi-realista).
`/tmp/opencode/quota-watch.mjs` vigia a cota a cada 3 min e, quando abrir, gera o kit de validação
(prompt medido + QC + recorte) sozinho.

**Assim que houver `HF_TOKEN`**: `HF_TOKEN=hf_... MIRAI_GEN_ROOT=$HOME/mirai-gen ... ` e rodar
`out/gen/gen-both.cjs --anime nagatoro` / `hentai` com `--quality full-hd`.
