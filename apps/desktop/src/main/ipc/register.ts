/**
 * All IPC handlers, grouped by domain. This is a THIN layer:
 * every call delegates to a core service — no business logic lives here.
 */
import { clipboard, dialog, shell } from 'electron'
import { createHash } from 'node:crypto'
import { MiraiError, MARKETPLACE_PROVIDERS, type ProjectConfig, validateTransition } from '@mirai/shared'
import { handleIpc } from './router'
import { toOpenedProject, type Container } from '../bootstrap'
import { readdirSync } from 'node:fs'
import { join, sep } from 'node:path'
import { homedir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { newEntityId, LicenseService } from '@mirai/core'
import { RenderService, NotesImportService, DossierService, EpubService, DocxService, type DossierData } from '@mirai/core'
import { MEDIUM_LABEL, StoredBrief, type DossierResult } from '@mirai/shared'
import { LocalImageProvider, parseLocalBaseUrl } from '@mirai/ai'

export function registerIpcHandlers(c: Container): void {
  // ---------------------------------------------------------------- projects
  handleIpc('projects:list', (req) => ({ projects: c.projects.list(req.includeArchived) }))

  handleIpc('projects:create', async (req) => {
    const project = c.projects.create({
      name: req.name,
      description: req.description,
      dir: req.dir,
      config: req.config,
    })
    // v0.18: persist the imported story document for the AI adaptation.
    if (req.brief) {
      const briefDir = join(project.path, 'brief')
      mkdirSync(briefDir, { recursive: true })
      const stored: StoredBrief = { ...req.brief, adapted: false }
      writeFileSync(join(briefDir, 'brief.json'), JSON.stringify(stored, null, 2), 'utf8')
      writeFileSync(join(briefDir, 'source-notes.txt'), req.brief.notesText, 'utf8')
      c.logger.info('PROJECT', `Story brief stored: ${req.brief.sourceFiles.length} files, ${req.brief.notesText.length} chars`, {
        project: project.name,
      })
    }
    return { project }
  })

  handleIpc('projects:open', async (req) => {
    const ctx = await c.projects.open(req.path)
    if (ctx.recoveredCount > 0) {
      c.emitter.send('notify', {
        kind: 'recovered',
        title: `Recovered ${ctx.recoveredCount} interrupted ${ctx.recoveredCount === 1 ? 'job' : 'jobs'}`,
        description: 'They were paused when the app closed. Resume or discard them in the Jobs panel.',
      })
    }
    c.emitter.send('project:changed', { project: toOpenedProject(ctx) })
    return { project: toOpenedProject(ctx) }
  })

  handleIpc('projects:close', async () => {
    await c.projects.close()
    c.emitter.send('project:changed', { project: null })
    return { ok: true }
  })

  handleIpc('projects:current', () => {
    const ctx = c.projects.current()
    return { project: ctx ? toOpenedProject(ctx) : null }
  })

  handleIpc('projects:duplicate', (req) => ({ project: c.projects.duplicate(req.id) }))

  handleIpc('projects:archive', (req) => ({ project: c.projects.archive(req.id) }))

  handleIpc('projects:restore', (req) => ({ project: c.projects.restore(req.id) }))

  handleIpc('projects:removeFromList', (req) => {
    c.projects.removeFromList(req.id)
    return { ok: true }
  })

  /**
   * DELETES THE PROJECT FOREVER — folder, database, assets, exports (the
   * dossier included), backups and the registry entry.
   */
  handleIpc('projects:delete', async (req) => {
    const result = await c.projects.deleteProject(req.id)
    c.logger.warn('PROJECT', `Project deleted permanently: ${req.id}`, result)
    return result
  })

  handleIpc('projects:revealInFolder', (req) => {
    const summary = c.projects.summaryById(req.id)
    shell.showItemInFolder(join(summary.path, 'project.mirai'))
    return { ok: true }
  })

  handleIpc('projects:pickDirectory', async () => {
    const win = c.emitter.window
    const result = await dialog.showOpenDialog(win!, {
      title: 'Choose a location for your project',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: c.dirs.projectsDefaultDir,
    })
    return { path: result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]! }
  })

  handleIpc('projects:updateConfig', (req) => {
    const manifest = c.projects.updateActiveConfig(req.config as ProjectConfig)
    const ctx = c.projects.current()
    if (ctx) c.emitter.send('project:changed', { project: toOpenedProject(ctx) })
    return { manifest }
  })

  handleIpc('projects:validate', async () => {
    const ctx = c.projects.current()
    if (!ctx) {
      throw new MiraiError('NOT_FOUND', 'Open a project first — validation runs on the active project.')
    }
    const job = await ctx.jobs.enqueue(
      'project.validate',
      { projectId: ctx.summary.id },
      { priority: 8 },
    )
    return { jobId: job.id }
  })

  handleIpc('projects:backup', (req) => ({ backup: c.projects.backup(req.id) }))

  handleIpc('projects:listBackups', (req) => ({ backups: c.projects.listBackups(req.id) }))

  handleIpc('projects:restoreBackup', async (req) => {
    await c.projects.restoreBackup(req.id, req.backupId)
    return { ok: true }
  })

  handleIpc('projects:deleteBackup', (req) => {
    c.projects.deleteBackup(req.id, req.backupId)
    return { ok: true }
  })

  // ----------------------------------------------------------------- creative
  handleIpc('story-bible:get', () => ({ bible: requireActive(c).creative.getBible() }))

  handleIpc('story-bible:update', (req) => ({
    bible: requireActive(c).creative.updateBible(req.bible),
  }))

  handleIpc('characters:list', () => ({ characters: requireActive(c).creative.listCharacters() }))

  handleIpc('characters:create', (req) => ({
    character: requireActive(c).creative.createCharacter(req.input),
  }))

  handleIpc('characters:update', (req) => ({
    character: requireActive(c).creative.updateCharacter(req.id, req.input),
  }))

  handleIpc('characters:delete', (req) => {
    requireActive(c).creative.deleteCharacter(req.id)
    return { ok: true }
  })

  handleIpc('locations:list', () => ({ locations: requireActive(c).creative.listLocations() }))

  handleIpc('locations:create', (req) => ({
    location: requireActive(c).creative.createLocation(req.input),
  }))

  handleIpc('locations:update', (req) => ({
    location: requireActive(c).creative.updateLocation(req.id, req.input),
  }))

  handleIpc('locations:delete', (req) => {
    requireActive(c).creative.deleteLocation(req.id)
    return { ok: true }
  })

  handleIpc('episodes:list', () => ({ episodes: requireActive(c).creative.listEpisodes() }))

  handleIpc('episodes:create', (req) => ({
    episode: requireActive(c).creative.createEpisode(req.input),
  }))

  handleIpc('episodes:update', (req) => ({
    episode: requireActive(c).creative.updateEpisode(req.id, req.input),
  }))

  handleIpc('episodes:delete', (req) => {
    requireActive(c).creative.deleteEpisode(req.id)
    return { ok: true }
  })

  handleIpc('scenes:list', (req) => ({ scenes: requireActive(c).creative.listScenes(req.episodeId) }))

  handleIpc('scenes:create', (req) => ({
    scene: requireActive(c).creative.createScene(req.episodeId, req.input),
  }))

  handleIpc('scenes:update', (req) => ({
    scene: requireActive(c).creative.updateScene(req.id, req.input),
  }))

  handleIpc('scenes:delete', (req) => {
    requireActive(c).creative.deleteScene(req.id)
    return { ok: true }
  })

  handleIpc('scenes:move', (req) => {
    requireActive(c).creative.moveScene(req.id, req.direction)
    return { ok: true }
  })

  // -------------------------------------------------------------- prompt library
  handleIpc('prompts:list', () => ({ prompts: requireActive(c).prompts.list() }))

  handleIpc('prompts:create', (req) => ({
    prompt: requireActive(c).prompts.create(req.input),
  }))

  handleIpc('prompts:update', (req) => ({
    prompt: requireActive(c).prompts.update(req.id, req.input),
  }))

  handleIpc('prompts:delete', (req) => {
    requireActive(c).prompts.delete(req.id)
    return { ok: true }
  })

  // -------------------------------------------------------------- Storyboard
  handleIpc('shots:list', (req) => ({
    shots: requireActive(c).storyboard.listShots(req.sceneId),
  }))

  handleIpc('shots:create', (req) => ({
    shot: requireActive(c).storyboard.createShot(req.sceneId, req.input),
  }))

  handleIpc('shots:update', (req) => ({
    shot: requireActive(c).storyboard.updateShot(req.id, req.input),
  }))

  handleIpc('shots:delete', (req) => {
    const ctx = requireActive(c)
    ctx.storyboard.deleteShot(req.id)
    // Orphaned camera keyframes must not linger (orchestration lives here by design).
    ctx.timeline.keyframes.deleteAll('CAMERA', req.id)
    return { ok: true }
  })

  handleIpc('shots:move', (req) => {
    requireActive(c).storyboard.moveShot(req.id, req.direction)
    return { ok: true }
  })

  handleIpc('shots:importFrame', async (req) => {
    const ctx = requireActive(c)
    const win = c.emitter.window
    const result = await dialog.showOpenDialog(win!, {
      title: 'Import a frame image',
      properties: ['openFile'],
      filters: [
        {
          name: 'Images',
          extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'],
        },
      ],
    })
    if (result.canceled || result.filePaths.length === 0) {
      throw new MiraiError('CANCELLED', 'Frame import cancelled.')
    }
    const asset = ctx.storyboard.importFrame(req.shotId, result.filePaths[0]!)
    c.logger.info('MEDIA', `Frame imported for shot ${req.shotId}`, { assetId: asset.id, bytes: asset.bytes })
    return { asset }
  })

  handleIpc('shots:clearFrame', (req) => {
    requireActive(c).storyboard.clearFrame(req.shotId)
    return { ok: true }
  })

  handleIpc('assets:reveal', (req) => {
    const ctx = requireActive(c)
    shell.showItemInFolder(ctx.storyboard.revealAssetPath(req.assetId))
    return { ok: true }
  })

  // ------------------------------------------------------------------- manga (§8)
  handleIpc('manga:pages:list', (req) => ({ pages: requireActive(c).manga.listPages(req.episodeId) }))
  handleIpc('manga:pages:create', (req) => ({ page: requireActive(c).manga.createPage(req.episodeId, req.input) }))
  handleIpc('manga:pages:update', (req) => ({ page: requireActive(c).manga.updatePage(req.id, req.input) }))
  handleIpc('manga:pages:delete', (req) => {
    requireActive(c).manga.deletePage(req.id)
    return { ok: true }
  })
  handleIpc('manga:pages:move', (req) => {
    requireActive(c).manga.movePage(req.id, req.direction)
    return { ok: true }
  })
  handleIpc('manga:panels:list', (req) => ({ panels: requireActive(c).manga.listPanels(req.pageId) }))
  handleIpc('manga:panels:create', (req) => ({ panel: requireActive(c).manga.createPanel(req.pageId, req.input) }))
  handleIpc('manga:panels:update', (req) => ({ panel: requireActive(c).manga.updatePanel(req.id, req.input) }))
  handleIpc('manga:panels:delete', (req) => {
    requireActive(c).manga.deletePanel(req.id)
    return { ok: true }
  })
  handleIpc('manga:panels:move', (req) => {
    requireActive(c).manga.movePanel(req.id, req.direction)
    return { ok: true }
  })
  handleIpc('manga:panels:attachImage', async (req) => {
    const ctx = requireActive(c)
    const win = c.emitter.window
    const result = await dialog.showOpenDialog(win!, {
      title: 'Import panel art',
      properties: ['openFile'],
      filters: [
        {
          name: 'Images',
          extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'],
        },
      ],
    })
    if (result.canceled || result.filePaths.length === 0) {
      throw new MiraiError('CANCELLED', 'Panel art import cancelled.')
    }
    const panel = ctx.manga.attachPanelImage(req.id, result.filePaths[0]!)
    c.logger.info('MEDIA', `Panel art imported for panel ${req.id}`, { assetId: panel.imageAssetId })
    return { panel }
  })
  handleIpc('manga:exportScript', (req) => {
    const result = requireActive(c).manga.exportLetteringScript(req.episodeId)
    c.logger.info('RENDER', `Lettering script exported: ${result.path}`, { pages: result.pages, bubbles: result.bubbles })
    return result
  })
  handleIpc('manga:revealScript', (req) => {
    const ctx = requireActive(c)
    shell.showItemInFolder(ctx.manga.letteringScriptPath(req.episodeId))
    return { ok: true }
  })
  handleIpc('manga:exportPackage', (req) => {
    const result = requireActive(c).manga.exportChapterPackage(req.episodeId)
    c.logger.info('RENDER', `Manga chapter package exported: ${result.path}`, {
      pages: result.pages,
      bubbles: result.bubbles,
      bytes: result.bytes,
    })
    return result
  })
  handleIpc('manga:revealPackage', (req) => {
    const ctx = requireActive(c)
    shell.showItemInFolder(ctx.manga.chapterPackagePath(req.episodeId))
    return { ok: true }
  })
  handleIpc('manga:exportProofs', async (req) => {
    const result = await requireActive(c).manga.exportProofs(req.episodeId, req.format)
    c.logger.info('RENDER', `Manga proofs exported: ${result.path}`, { format: result.format, pages: result.pages, bytes: result.bytes })
    return result
  })
  handleIpc('manga:autoBoard', (req) => {
    const result = requireActive(c).manga.autoBoard(req.episodeId, req.panelsPerPage)
    c.logger.info('RENDER', `Auto-boarded episode ${req.episodeId}: ${result.pages} pages, ${result.panels} panels`)
    return result
  })
  // ---------------------------------------------------------------- Asset Intelligence (§14)
  handleIpc('assets:usageHistory', (req) => {
    const history = requireActive(c).assetIntelligence.usageHistory(req.assetId)
    return { history }
  })
  handleIpc('assets:dependents', (req) => {
    const dependents = requireActive(c).assetIntelligence.dependents(req.assetId)
    return { dependents }
  })
  handleIpc('assets:dependencies', (req) => {
    const dependencies = requireActive(c).assetIntelligence.dependencies(req.assetId)
    return { dependencies }
  })
  handleIpc('assets:graph', () => {
    const graph = requireActive(c).assetIntelligence.graph()
    return { graph }
  })
  handleIpc('assets:intelligence', (req) => {
    const summary = requireActive(c).assetIntelligence.summary(req.assetId)
    return { summary }
  })
  // --------------------------------------------------- Creative Experiments (§19)
  handleIpc('experiments:create', (req) => {
    const exp = requireActive(c).experiments.createExperiment({
      name: req.name,
      description: req.description,
      sourceEntityType: req.sourceEntityType,
      sourceEntityId: req.sourceEntityId,
    })
    return { experiment: exp }
  })
  handleIpc('experiments:list', () => {
    const experiments = requireActive(c).experiments.listExperiments()
    return { experiments }
  })
  handleIpc('experiments:get', (req) => {
    const experiment = requireActive(c).experiments.getExperiment(req.id)
    return { experiment }
  })
  handleIpc('experiments:delete', (req) => {
    requireActive(c).experiments.deleteExperiment(req.id)
    return { ok: true }
  })
  handleIpc('experiments:variations:create', (req) => {
    const variation = requireActive(c).experiments.createVariation({
      experimentId: req.experimentId,
      variationIndex: req.variationIndex,
      name: req.name,
      prompt: req.prompt,
      model: req.model,
      assetKind: req.assetKind,
      assetId: req.assetId,
      generatedBytes: req.generatedBytes,
      score: req.score,
      notes: req.notes,
    })
    return { variation }
  })
  handleIpc('experiments:variations:list', (req) => {
    const variations = requireActive(c).experiments.listVariations(req.experimentId)
    return { variations }
  })
  handleIpc('experiments:variations:update', (req) => {
    const variation = requireActive(c).experiments.updateVariation(req.id, {
      score: req.score,
      notes: req.notes,
    })
    return { variation }
  })
  handleIpc('experiments:variations:delete', (req) => {
    requireActive(c).experiments.deleteVariation(req.id)
    return { ok: true }
  })
  handleIpc('experiments:promote', (req) => {
    const promotion = requireActive(c).experiments.promoteVariation({
      experimentId: req.experimentId,
      variationId: req.variationId,
      targetEntityType: req.targetEntityType,
      targetEntityId: req.targetEntityId,
      targetColumn: req.targetColumn,
    })
    return { promotion }
  })
  handleIpc('experiments:promotions:list', (req) => {
    const promotions = requireActive(c).experiments.listPromotions(req.experimentId)
    return { promotions }
  })
  // --------------------------------------------------- Light Novel Pro (§9 slice 3)
  handleIpc('ln:volumes:list', () => {
    const volumes = requireActive(c).lightNovel.listVolumes()
    return { volumes }
  })
  handleIpc('ln:volumes:create', (req) => {
    const volume = requireActive(c).lightNovel.createVolume(req.input)
    return { volume }
  })
  handleIpc('ln:volumes:update', (req) => {
    const volume = requireActive(c).lightNovel.updateVolume(req.id, req.input)
    return { volume }
  })
  handleIpc('ln:volumes:delete', (req) => {
    requireActive(c).lightNovel.deleteVolume(req.id)
    return { ok: true }
  })
  handleIpc('ln:chapters:list', (req) => {
    const chapters = requireActive(c).lightNovel.listChapters(req.volumeId)
    return { chapters }
  })
  handleIpc('ln:chapters:create', (req) => {
    const chapter = requireActive(c).lightNovel.createChapter(req.input)
    return { chapter }
  })
  handleIpc('ln:chapters:update', (req) => {
    const chapter = requireActive(c).lightNovel.updateChapter(req.id, req.input)
    return { chapter }
  })
  handleIpc('ln:chapters:delete', (req) => {
    requireActive(c).lightNovel.deleteChapter(req.id)
    return { ok: true }
  })
  handleIpc('ln:scenes:setPov', (req) => {
    requireActive(c).lightNovel.setScenePov(req.id, req.input)
    const pov = requireActive(c).lightNovel.getScenePov(req.id)
    return { pov: pov ?? { povType: 'THIRD_PERSON_LIMITED' } }
  })
  handleIpc('ln:scenes:getPov', (req) => {
    const pov = requireActive(c).lightNovel.getScenePov(req.id)
    return { pov: pov ?? null }
  })
  // -------------------------------------------- character reference sheets (v0.31)
  handleIpc('character:attachReference', async (req) => {
    const ctx = requireActive(c)
    const win = c.emitter.window
    const result = await dialog.showOpenDialog(win!, {
      title: 'Import the character reference sheet',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
    })
    if (result.canceled || result.filePaths.length === 0) {
      throw new MiraiError('CANCELLED', 'Reference sheet import cancelled.')
    }
    const asset = ctx.sheets.attachFile(req.characterId, result.filePaths[0]!)
    c.logger.info('MEDIA', `Reference sheet attached`, { characterId: req.characterId, assetId: asset.id })
    return { asset }
  })
  handleIpc('character:clearReference', (req) => {
    requireActive(c).sheets.clearSheet(req.characterId)
    return { ok: true }
  })
  handleIpc('ai:generateCharacterSheet', async (req) => {
    requireActive(c)
    const result = await c.ai.generateCharacterSheet(req.characterId)
    return result
  })

  // -------------------------------------------------- AI voice acting + episode assembly (v0.30)
  handleIpc('ai:speakShot', async (req) => {
    requireActive(c)
    const result = await c.ai.speakShot(req.shotId)
    return result
  })
  // EDGE TTS (v2.1): the keyless voice catalog, read in the main process.
  // An honest refusal is an ANSWER, not an empty list.
  handleIpc('ai:edgeVoices', async (req) => {
    try {
      const { listEdgeVoices } = await import('@mirai/ai')
      const voices = await listEdgeVoices()
      return {
        ok: true,
        voices: req.locale
          ? voices.filter((v) => v.locale.toLowerCase().startsWith(req.locale!.toLowerCase()))
          : voices,
      }
    } catch (err) {
      c.logger.warn('AI', 'Edge voice catalog unavailable', {
        message: err instanceof Error ? err.message : String(err),
      })
      return {
        ok: false,
        voices: [],
        message: err instanceof Error ? err.message : 'The Edge voice catalog could not be read.',
      }
    }
  })
  handleIpc('ai:autoEpisode', async (req) => {
    const ctx = requireActive(c)
    // ONE job for the whole episode, so an interruption parks it and the app's
    // boot-time recovery + the idempotent assembly resume only finish what is
    // missing — never redo the finished clips.
    ctx.jobs.register('ai.autoEpisode', async (_job, jobCtx) => {
      return c.ai.autoEpisode(
        {
          idea: req.idea,
          season: req.season,
          targetMinutes: req.targetMinutes,
          generateFrames: req.generateFrames,
          assemble: req.assemble,
        },
        jobCtx.reportProgress,
        { aborted: jobCtx.signal.aborted },
      )
    })
    const job = await ctx.jobs.enqueue('ai.autoEpisode', { ...req }, { priority: 9, maxAttempts: 1 })
    c.logger.info('AI', 'Auto episode started', {
      season: req.season ?? 1,
      targetMinutes: req.targetMinutes ?? null,
      assemble: req.assemble,
      frames: req.generateFrames,
    })
    return { jobId: job.id }
  })

  handleIpc('ai:assembleEpisode', async (req) => {
    const ctx = requireActive(c)
    ctx.jobs.register('ai.assembleEpisode', async (job, jobCtx) => {
      const payload = (job.payload ?? {}) as { episodeId: string; frames: boolean; voices: boolean; videos: boolean; render: boolean }
      if (!payload?.episodeId) throw new MiraiError('VALIDATION_ERROR', 'assembly payload missing episodeId.')
      return c.ai.assembleEpisode(
        payload.episodeId,
        { frames: payload.frames, voices: payload.voices, videos: payload.videos, render: payload.render },
        jobCtx.reportProgress,
        { aborted: jobCtx.signal.aborted },
      )
    })
    const job = await ctx.jobs.enqueue('ai.assembleEpisode', { ...req }, { priority: 10, maxAttempts: 1 })
    c.logger.info('AI', 'AI anime episode assembly started', { episodeId: req.episodeId, voices: req.voices, videos: req.videos, render: req.render })
    return { jobId: job.id }
  })

  // -------------------------------------------------------- Localization Lab (§18)
  handleIpc('loc:translations:list', (req) => ({
    translations: requireActive(c).localization.listTranslations(req.sceneId),
  }))
  handleIpc('loc:translations:upsert', (req) => ({
    translation: requireActive(c).localization.upsertTranslation(req.sceneId, req.input),
  }))
  handleIpc('loc:translations:delete', (req) => {
    requireActive(c).localization.deleteTranslation(req.sceneId, req.language)
    return { ok: true }
  })
  handleIpc('loc:coverage', () => {
    const ctx = requireActive(c)
    const total = ctx.creative
      .listEpisodes()
      .reduce((acc, ep) => acc + ctx.creative.listScenes(ep.id).length, 0)
    return { coverage: ctx.localization.coverage(total) }
  })
  handleIpc('loc:glossary:list', (req) => ({
    terms: requireActive(c).localization.listGlossary(req.language),
  }))
  handleIpc('loc:glossary:upsert', (req) => ({
    term: requireActive(c).localization.upsertGlossary(req.input),
  }))
  handleIpc('loc:glossary:delete', (req) => {
    requireActive(c).localization.deleteGlossary(req.id)
    return { ok: true }
  })
  handleIpc('ai:translateScene', async (req) => {
    requireActive(c)
    const draft = await c.ai.translateScene(req.sceneId, req.language)
    return { screenplay: draft.screenplay, model: draft.model, durationMs: draft.durationMs }
  })
  handleIpc('loc:exportEpub', (req) => {
    const ctx = requireActive(c)
    const manifest = ctx.manifest
    let translatedScenes = 0
    let fallbackScenes = 0
    const chapters = ctx.creative.listEpisodes().map((ep) => {
      const scenes = ctx.creative.listScenes(ep.id)
      const sceneBodies = scenes
        .map((sc) => {
          const original = (sc.screenplay ?? sc.synopsis ?? '').trim()
          const effective = ctx.localization.effectiveScreenplay(sc.id, original, req.language)
          if (effective.translated && effective.text.trim().length > 0) translatedScenes += 1
          else fallbackScenes += 1
          return effective.text.trim()
        })
        .filter((b) => b.length > 0)
        .join('\n\n')
      const intro = ep.synopsis ? `${ep.synopsis.trim()}\n\n` : ''
      return { title: `Capítulo ${ep.number}: ${ep.title}`, body: intro + sceneBodies }
    })
    const svc = new EpubService(ctx.summary.path, { now: () => new Date(), isoNow: () => new Date().toISOString() })
    const result = svc.export({
      title: `${manifest.config.title} (${req.language})`,
      author: 'Mirai Studio Author',
      language: req.language,
      chapters,
    })
    c.logger.info('SYSTEM', `Translated EPUB exported (${req.language}): ${result.path}`, {
      translatedScenes,
      fallbackScenes,
    })
    return {
      epubPath: result.path,
      chapters: result.chapters,
      translatedScenes,
      fallbackScenes,
      bytes: result.bytes,
    }
  })
  handleIpc('loc:revealEpub', (req) => {
    const ctx = requireActive(c)
    const dir = join(ctx.summary.path, 'exports', 'epub')
    const safe = `${ctx.manifest.config.title} (${req.language})`
      .replace(/[^a-z0-9]+/gi, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase()
    const candidates = existsSync(dir)
      ? readdirSync(dir).filter((f) => f.startsWith(safe) && f.endsWith('.epub'))
      .sort()
      : []
    if (candidates.length === 0) {
      throw new MiraiError('NOT_FOUND', `No ${req.language} EPUB exported yet.`)
    }
    shell.showItemInFolder(join(dir, candidates[candidates.length - 1]!))
    return { ok: true }
  })
  // --------------------------------------------------- Localization workflow (§18 v5)
  handleIpc('loc:transitions:validate', (req) => {
    const validation = validateTransition(req.fromStatus, req.toStatus)
    return { ok: validation.ok, reason: validation.ok ? undefined : validation.reason }
  })
  handleIpc('loc:transitions:run', (req) => {
    const result = requireActive(c).localization.transitionStatus(req.sceneId, req.language, {
      fromStatus: req.fromStatus,
      toStatus: req.toStatus,
      changedBy: req.changedBy,
      comment: req.comment,
    })
    return result
  })
  handleIpc('loc:translations:audit', (req) => {
    const audit = requireActive(c).localization.auditLog(req.sceneId, req.language)
    return { audit }
  })
  handleIpc('loc:coverage:matrix', (req) => {
    const matrix = requireActive(c).localization.matrix(req.episodeId)
    return { matrix }
  })
  handleIpc('loc:epub:validate', (req) => {
    const ctx = requireActive(c)
    const language = req.language
    // Build warnings: count DRAFT + stale translations for this language
    const episodes = ctx.creative.listEpisodes()
    let draftCount = 0
    let staleCount = 0
    for (const ep of episodes) {
      const scenes = ctx.creative.listScenes(ep.id)
      for (const sc of scenes) {
        const t = ctx.localization.getTranslation(sc.id, language)
        if (t) {
          if (t.status === 'DRAFT') draftCount += 1
          // staleness: compare source hash
          const sourceHash = createHash('sha256').update(sc.screenplay ?? sc.synopsis ?? '', 'utf8').digest('hex')
          if (!t.sourceHash || t.sourceHash !== sourceHash) staleCount += 1
        }
      }
    }
    const warnings: string[] = []
    if (draftCount > 0) warnings.push(`${draftCount} translation(s) still in DRAFT — review before export`)
    if (staleCount > 0) warnings.push(`${staleCount} translation(s) are stale — source changed since last save`)
    return { ok: draftCount === 0 && staleCount === 0, warnings, draftCount, staleCount }
  })


  // ----------------------------------------------- Visual Dev Lab poster studio (§7)
  const posterInput = () => {
    const ctx = requireActive(c)
    const config = ctx.manifest.config
    const state = ctx.poster.getState()
    const palette = state.paletteOverride && state.paletteOverride.length > 0
      ? state.paletteOverride
      : ctx.poster.moodboardPalette(ctx.moodboard)
    const hue = [...ctx.summary.id].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 360, 7)
    return {
      ctx,
      input: {
        title: config.title,
        mediumLabel: MEDIUM_LABEL[config.medium ?? 'ANIME'],
        genres: config.genres ?? [],
        tagline: state.tagline,
        palette,
        hue,
      },
    }
  }

  handleIpc('poster:build', () => {
    const { ctx, input } = posterInput()
    const poster = ctx.poster.buildPoster(input)
    return {
      svg: poster.svg,
      width: poster.width,
      height: poster.height,
      palette: poster.palette,
      tagline: input.tagline ?? null,
      state: ctx.poster.getState(),
    }
  })
  handleIpc('poster:save', (req) => {
    const state = requireActive(c).poster.updateState(req.state)
    return { state }
  })
  handleIpc('poster:export', () => {
    const { ctx, input } = posterInput()
    const result = ctx.poster.exportPoster(input)
    c.logger.info('RENDER', `Poster exported: ${result.path}`, { bytes: result.bytes })
    return result
  })
  handleIpc('poster:reveal', () => {
    const ctx = requireActive(c)
    shell.showItemInFolder(ctx.poster.posterPath(ctx.manifest.config.title))
    return { ok: true }
  })
  handleIpc('ai:draftTaglines', async () => {
    requireActive(c)
    const draft = await c.ai.draftTaglines()
    return { taglines: draft.taglines, model: draft.model, durationMs: draft.durationMs }
  })

  // -------------------------------------------------- Visual Dev Lab moodboard (§7)
  handleIpc('moodboard:list', () => ({ items: requireActive(c).moodboard.list() }))
  handleIpc('moodboard:attach', async () => {
    const ctx = requireActive(c)
    const win = c.emitter.window
    const result = await dialog.showOpenDialog(win!, {
      title: 'Import a moodboard reference',
      properties: ['openFile'],
      filters: [
        {
          name: 'Images',
          extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'],
        },
      ],
    })
    if (result.canceled || result.filePaths.length === 0) {
      throw new MiraiError('CANCELLED', 'Moodboard import cancelled.')
    }
    const item = ctx.moodboard.attachImage(result.filePaths[0]!)
    c.logger.info('MEDIA', `Moodboard reference imported`, { itemId: item.id, assetId: item.imageAssetId })
    return { item }
  })
  handleIpc('moodboard:update', (req) => ({ item: requireActive(c).moodboard.update(req.id, req.input) }))
  handleIpc('moodboard:remove', (req) => {
    requireActive(c).moodboard.remove(req.id)
    return { ok: true }
  })
  handleIpc('moodboard:move', (req) => {
    requireActive(c).moodboard.move(req.id, req.direction)
    return { ok: true }
  })

  handleIpc('ai:draftPanelLettering', async (req) => {
    requireActive(c) // honest NOT_FOUND when no project is open
    const draft = await c.ai.draftPanelLettering(req.panelId)
    return { bubbles: draft.bubbles, model: draft.model, durationMs: draft.durationMs }
  })

  // ------------------------------------------------------------------ IP graph (§4)
  handleIpc('ip:impact', (req) => ({ impact: requireActive(c).ip.impact(req.kind, req.id) }))
  handleIpc('ip:derived:list', (req) => ({ works: c.projects.listDerivedWorks(req.projectId) }))
  handleIpc('ip:derived:create', async (req) => {
    const dir = await dialog.showOpenDialog(c.emitter.window!, {
      title: 'Choose where the derived work will live',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (dir.canceled || dir.filePaths.length === 0) {
      throw new MiraiError('CANCELLED', 'Derived work creation cancelled.')
    }
    const result = c.projects.createDerivedWork({
      parentId: req.input.parentId,
      name: req.input.name,
      description: req.input.description,
      kind: req.input.kind,
      notes: req.input.notes,
      inherit: req.input.inherit,
      dir: dir.filePaths[0]!,
    })
    c.logger.info('SYSTEM', `Derived work created: ${result.summary.name}`, { workId: result.workId })
    return { summary: result.summary, workId: result.workId }
  })
  handleIpc('ip:derived:remove', (req) => {
    c.projects.removeDerivedWork(req.id)
    return { ok: true }
  })

  // ---- Style Bible (Module 23)
  handleIpc('style-bible:get', () => ({ style: requireActive(c).storyboard.getStyleBible() }))

  handleIpc('style-bible:update', (req) => ({
    style: requireActive(c).storyboard.updateStyleBible(req.style),
  }))

  // -------------------------------------------------------------------- AI Core
  handleIpc('ai:status', () => c.ai.status())

  handleIpc('ai:models', async (req) => {
    try {
      return await c.ai.listModels(req.force)
    } catch (err) {
      c.logger.warn('AI', 'Model discovery failed', {
        message: err instanceof Error ? err.message : String(err),
      })
      throw err
    }
  })

  handleIpc('ai:chat', (req) => {
    const requestId = newEntityId()
    c.ai.startChat(requestId, {
      messages: req.messages,
      context: req.context,
      model: req.model,
    })
    return { requestId }
  })

  handleIpc('ai:abort', (req) => ({ ok: c.ai.abort(req.requestId) }))

  // ---- Scene Writer agent (draft + explicit approval) -----------------------
  handleIpc('ai:draftScreenplay', async (req) => c.ai.draftScreenplay(req.sceneId, req.guidance))

  handleIpc('ai:recordDecision', (req) => {
    const ctx = requireActive(c)
    ctx.storyboard.addDecision({
      kind: req.kind,
      summary: req.summary,
      sceneId: req.sceneId,
      shotId: req.shotId,
    })
    c.logger.log('info', 'AI', `Decision recorded: ${req.kind}`)
    return { ok: true }
  })

  handleIpc('ai:decisions:list', (req) => {
    const ctx = requireActive(c)
    return { decisions: ctx.storyboard.listDecisions(req.limit) }
  })

  // ---- Frame generation (Phase 4) -------------------------------------------
  handleIpc('ai:generateFrame', async (req) => {
    const ctx = requireActive(c)
    ctx.jobs.register('ai.generateFrame', async (job, jobCtx) => {
      const payload = (job.payload ?? {}) as { shotId?: string; extraPrompt?: string }
      if (!payload.shotId) {
        throw new MiraiError('VALIDATION_ERROR', 'generateFrame payload missing shotId.')
      }
      // Bridge the cooperative flag to a real AbortSignal for fetch.
      const controller = new AbortController()
      const watcher = setInterval(() => {
        if (jobCtx.signal.aborted) controller.abort()
      }, 100)
      try {
        return await c.ai.generateFrame(
          payload.shotId,
          payload.extraPrompt,
          controller.signal,
          jobCtx.reportProgress,
        )
      } finally {
        clearInterval(watcher)
      }
    })
    const job = await ctx.jobs.enqueue(
      'ai.generateFrame',
      { shotId: req.shotId, extraPrompt: req.extraPrompt },
      { priority: 8, maxAttempts: 2 },
    )
    return { jobId: job.id }
  })

  // ---- Media Library (Phase 4) -----------------------------------------------
  handleIpc('media:list', (req) => ({
    tracks: requireActive(c).media.list(req.kind),
  }))

  handleIpc('media:import', async (req) => {
    const ctx = requireActive(c)
    const win = c.emitter.window
    const result = await dialog.showOpenDialog(win!, {
      title: `Import ${String(req.kind).toLowerCase()} file`,
      properties: ['openFile'],
      filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'weba'] }],
    })
    if (result.canceled || result.filePaths.length === 0) throw new MiraiError('CANCELLED', 'Import cancelled.')
    const track = ctx.media.import(req.kind, result.filePaths[0]!)
    c.logger.info('MEDIA', `Imported ${String(req.kind)}: "${track.title}"`, { trackId: track.id })
    return { track }
  })

  handleIpc('media:update', (req) => ({
    track: requireActive(c).media.update(req.id, { title: req.title, tags: req.tags }),
  }))

  handleIpc('media:delete', (req) => {
    const ctx = requireActive(c)
    // Clips referencing this media become dangling — remove them first.
    const db = ctx.db
    const orphans = db
      .prepare(`SELECT tc.id FROM timeline_clips tc WHERE tc.source_type = 'MEDIA' AND tc.source_id = ?`)
      .all(req.id) as Array<{ id: string }>
    for (const clip of orphans) {
      ctx.timeline.deleteClip(clip.id, false)
    }
    ctx.media.delete(req.id)
    return { ok: true }
  })

  handleIpc('media:assignToScene', (req) => {
    requireActive(c).media.assignToScene(req.sceneId, req.mediaId, req.role, req.volume)
    return { ok: true }
  })

  handleIpc('media:removeFromScene', (req) => {
    requireActive(c).media.removeFromScene(req.sceneId, req.mediaId)
    return { ok: true }
  })

  handleIpc('media:listSceneMedia', (req) => ({
    assignments: requireActive(c).media.listSceneMedia(req.sceneId),
  }))

  handleIpc('media:reveal', (req) => {
    const ctx = requireActive(c)
    const track = ctx.media.get(req.id)
    const assetPath = ctx.media.assetAbsolutePath(track.assetId)
    shell.showItemInFolder(assetPath)
    return { ok: true }
  })

  // ---- Render Engine (Phase 4) -------------------------------------------------
  handleIpc('render:status', () => {
    const detect = RenderService.detect()
    return { available: detect.available, version: detect.version }
  })

  handleIpc('render:cameraClip', async (req) => {
    const ctx = requireActive(c)
    ctx.jobs.register('render.cameraClip', async (job, jobCtx) => {
      const payload = (job.payload ?? {}) as {
        shotId?: string
        motion?: 'locked' | 'pushIn' | 'pushOut' | 'panLeft' | 'panRight' | 'tiltUp' | 'tiltDown' | 'drift' | 'handheld'
        amount?: number
        presetId?: string
        quality?: 'PREVIEW' | 'MASTER' | 'CINEMA'
      }
      if (!payload.shotId) throw new MiraiError('VALIDATION_ERROR', 'render.cameraClip payload missing shotId.')
      const controller = new AbortController()
      const watcher = setInterval(() => {
        if (jobCtx.signal.aborted) controller.abort()
      }, 100)
      try {
        const result = await ctx.render.renderCameraClip({
          shotId: payload.shotId,
          motion: payload.motion,
          amount: payload.amount,
          presetId: payload.presetId,
          quality: payload.quality,
          reportProgress: jobCtx.reportProgress,
          signal: controller.signal,
        })
        c.logger.info('RENDER', `Camera-move clip rendered: ${result.outputPath}`, { bytes: result.fileBytes })
        return result
      } finally {
        clearInterval(watcher)
      }
    })
    const job = await ctx.jobs.enqueue(
      'render.cameraClip',
      { shotId: req.shotId, motion: req.motion, amount: req.amount, presetId: req.presetId, quality: req.quality },
      { priority: 9, maxAttempts: 2 },
    )
    return { jobId: job.id }
  })

  handleIpc('render:cameraEpisode', async (req) => {
    const ctx = requireActive(c)
    // The episode's scenes → shots, server-side: one job per FRAMED shot.
    const scenes = ctx.creative.listScenes(req.episodeId)
    const jobIds: string[] = []
    let skippedNoFrame = 0
    for (const scene of scenes) {
      for (const shot of ctx.storyboard.listShots(scene.id)) {
        if (!shot.frameAssetId) {
          skippedNoFrame += 1
          continue
        }
        const job = await ctx.jobs.enqueue(
          'render.cameraClip',
          { shotId: shot.id, quality: req.quality ?? 'PREVIEW' },
          { priority: 8, maxAttempts: 2 },
        )
        jobIds.push(job.id)
      }
    }
    c.logger.info('RENDER', `Camera-move pass: ${jobIds.length} queued, ${skippedNoFrame} without frame`, {
      episodeId: req.episodeId,
    })
    return { queued: jobIds.length, skippedNoFrame, jobIds }
  })

  handleIpc('render:shot', async (req) => {
    const ctx = requireActive(c)
    ctx.jobs.register('render.shot', async (job, jobCtx) => {
      const payload = (job.payload ?? {}) as { shotId?: string }
      if (!payload.shotId) throw new MiraiError('VALIDATION_ERROR', 'render.shot payload missing shotId.')
      const controller = new AbortController()
      const watcher = setInterval(() => {
        if (jobCtx.signal.aborted) controller.abort()
      }, 100)
      try {
        const result = await ctx.render.renderShot({
          shotId: payload.shotId,
          reportProgress: jobCtx.reportProgress,
          signal: controller.signal,
        })
        c.logger.info('RENDER', `Shot rendered: ${result.outputPath}`, { bytes: result.fileBytes })
        return result
      } finally {
        clearInterval(watcher)
      }
    })
    const job = await ctx.jobs.enqueue('render.shot', { shotId: req.shotId }, { priority: 9, maxAttempts: 2 })
    return { jobId: job.id }
  })

  // ---- Scene & episode renders (Phase 6) -------------------------------------
  handleIpc('render:scene', async (req) => {
    const ctx = requireActive(c)
    const contentRating = ctx.manifest.config.contentRating
    ctx.jobs.register('render.scene', async (job, jobCtx) => {
      const payload = (job.payload ?? {}) as {
        sceneId?: string
        presetId?: string
        quality?: 'PREVIEW' | 'MASTER'
      }
      if (!payload.sceneId) throw new MiraiError('VALIDATION_ERROR', 'render.scene payload missing sceneId.')
      const controller = new AbortController()
      const watcher = setInterval(() => {
        if (jobCtx.signal.aborted) controller.abort()
      }, 100)
      try {
        const result = await ctx.render.renderScene({
          sceneId: payload.sceneId,
          presetId: payload.presetId ?? 'youtube-1080',
          quality: payload.quality ?? 'MASTER',
          reportProgress: jobCtx.reportProgress,
          signal: controller.signal,
          contentRating,
        })
        c.logger.info('RENDER', `Scene rendered: ${result.outputPath}`, { bytes: result.fileBytes })
        return result
      } finally {
        clearInterval(watcher)
      }
    })
    const job = await ctx.jobs.enqueue(
      'render.scene',
      { sceneId: req.sceneId, presetId: req.presetId, quality: req.quality },
      { priority: 9, maxAttempts: 2 },
    )
    return { jobId: job.id }
  })

  handleIpc('render:episode', async (req) => {
    const ctx = requireActive(c)
    const contentRating = ctx.manifest.config.contentRating
    ctx.jobs.register('render.episode', async (job, jobCtx) => {
      const payload = (job.payload ?? {}) as {
        episodeId?: string
        presetId?: string
        quality?: 'PREVIEW' | 'MASTER'
      }
      if (!payload.episodeId) throw new MiraiError('VALIDATION_ERROR', 'render.episode payload missing episodeId.')
      const controller = new AbortController()
      const watcher = setInterval(() => {
        if (jobCtx.signal.aborted) controller.abort()
      }, 100)
      try {
        const result = await ctx.render.renderEpisode({
          episodeId: payload.episodeId,
          presetId: payload.presetId ?? 'youtube-1080',
          quality: payload.quality ?? 'MASTER',
          reportProgress: jobCtx.reportProgress,
          signal: controller.signal,
          contentRating,
        })
        c.logger.info('RENDER', `Episode rendered: ${result.outputPath}`, { bytes: result.fileBytes })
        return result
      } finally {
        clearInterval(watcher)
      }
    })
    const job = await ctx.jobs.enqueue(
      'render.episode',
      { episodeId: req.episodeId, presetId: req.presetId, quality: req.quality },
      { priority: 9, maxAttempts: 2 },
    )
    return { jobId: job.id }
  })

  // ---- Export Center (Phase 6) ------------------------------------------------
  handleIpc('render:outputs', () => ({ outputs: requireActive(c).render.listOutputs() }))

  handleIpc('render:revealOutput', (req) => {
    const ctx = requireActive(c)
    // Path validation happens in the service — the handler only reveals.
    const outputs = ctx.render.listOutputs()
    const match = outputs.find((o) => o.path === req.path)
    if (!match) throw new MiraiError('NOT_FOUND', 'Output not found in exports/.')
    shell.showItemInFolder(match.path)
    return { ok: true }
  })

  handleIpc('render:deleteOutput', (req) => {
    requireActive(c).render.deleteOutput(req.path)
    return { ok: true }
  })

  // ---- Timeline & Editing (Phase 5) -------------------------------------------
  handleIpc('timeline:get', (req) => ({
    timeline: requireActive(c).timeline.getTimeline(req.sceneId),
  }))

  handleIpc('timeline:build', (req) => ({
    timeline: requireActive(c).timeline.buildFromScene(req.sceneId, req.reset),
  }))

  handleIpc('timeline:reset', (req) => {
    requireActive(c).timeline.resetScene(req.sceneId)
    return { ok: true }
  })

  handleIpc('timeline:trackCreate', (req) => ({
    track: requireActive(c).timeline.createTrack(req.sceneId, req.kind, req.name),
  }))

  handleIpc('timeline:trackUpdate', (req) => ({
    track: requireActive(c).timeline.updateTrack(req.id, req.patch),
  }))

  handleIpc('timeline:trackDelete', (req) => {
    requireActive(c).timeline.deleteTrack(req.id)
    return { ok: true }
  })

  handleIpc('timeline:trackMove', (req) => {
    requireActive(c).timeline.moveTrack(req.id, req.toIndex)
    return { ok: true }
  })

  handleIpc('timeline:clipCreate', (req) => ({ clip: requireActive(c).timeline.createClip(req) }))

  handleIpc('timeline:clipUpdate', (req) => ({
    clip: requireActive(c).timeline.updateClip(req.id, req.patch),
  }))

  handleIpc('timeline:clipMove', (req) => ({
    clip: requireActive(c).timeline.moveClip(req.id, req.toTrackId, req.startSec),
  }))

  handleIpc('timeline:clipSplit', (req) => requireActive(c).timeline.splitClip(req.id, req.atSec))

  handleIpc('timeline:clipDelete', (req) => {
    requireActive(c).timeline.deleteClip(req.id, req.ripple)
    return { ok: true }
  })

  handleIpc('timeline:markerCreate', (req) => ({
    marker: requireActive(c).timeline.createMarker(req.sceneId, req.atSec, req.label),
  }))

  handleIpc('timeline:markerDelete', (req) => {
    requireActive(c).timeline.deleteMarker(req.id)
    return { ok: true }
  })

  handleIpc('timeline:keyframesForScene', (req) => ({
    keyframes: requireActive(c).timeline.keyframesForScene(req.sceneId),
  }))

  handleIpc('timeline:keyframeList', (req) => ({
    keyframes: requireActive(c).timeline.keyframes.list(req.targetType, req.targetId, req.param),
  }))

  handleIpc('timeline:keyframeUpsert', (req) => ({
    keyframe: requireActive(c).timeline.keyframes.upsert(req.keyframe),
  }))

  handleIpc('timeline:keyframeDelete', (req) => {
    requireActive(c).timeline.keyframes.delete(req.id)
    return { ok: true }
  })

  // ---- Licensing & Mature Content Mode (v0.10) ------------------------------------
  const licenses = new LicenseService()

  handleIpc('license:activate', (req) => {
    const status = licenses.validate(req.key)
    const current = c.settings.get()
    const content = current.content
    if (status.valid) {
      c.settings.update({
        ...current,
        content: { ...content, licenseKey: req.key.trim(), license: status.payload },
      })
      c.logger.info('SYSTEM', `Pro license activated: ${status.payload?.holder}`, {
        tier: status.payload?.tier,
      })
    } else {
      c.settings.update({ ...current, content: { ...content, license: null } })
    }
    return { status }
  })

  handleIpc('license:status', () => {
    const content = c.settings.get().content
    if (!content.licenseKey) {
      return { status: { valid: false, reason: 'No license key activated.', payload: null } }
    }
    return { status: licenses.validate(content.licenseKey) }
  })

  handleIpc('content:setMature', (req) => {
    const content = c.settings.get().content
    if (!req.enabled) {
      c.settings.update({ ...c.settings.get(), content: { ...content, matureEnabled: false } })
      return { enabled: false }
    }
    if (!req.ageConfirmed) {
      throw new MiraiError(
        'POLICY_VIOLATION',
        'The 18+ responsibility notice must be confirmed to enable Mature Content Mode.',
      )
    }
    const key = content.licenseKey
    if (!key) {
      throw new MiraiError(
        'LICENSE_INVALID',
        'Mature Content Mode requires an active Mirai Studio Pro license — activate one first.',
      )
    }
    const status = licenses.validate(key)
    if (!status.valid || !status.payload?.features.includes('mature')) {
      throw new MiraiError(
        'LICENSE_INVALID',
        status.valid
          ? 'This license does not include Mature Content Mode.'
          : (status.reason ?? 'License invalid.'),
      )
    }
    c.settings.update({
      ...c.settings.get(),
      content: { ...content, matureEnabled: true, matureConfirmedAt: new Date().toISOString() },
    })
    c.logger.info('SYSTEM', 'Mature Content Mode enabled (Pro)', {})
    return { enabled: true }
  })

  // ---- Blender bridge (v0.10) ------------------------------------------------------
  handleIpc('blender:status', () => {
    const ctx = c.projects.current()
    if (!ctx) return { available: false, version: null }
    return ctx.blender.detect()
  })

  handleIpc('blender:attachBlend', async (req) => {
    const ctx = requireActive(c)
    const win = c.emitter.window
    const result = await dialog.showOpenDialog(win!, {
      title: 'Attach a Blender scene (.blend)',
      properties: ['openFile'],
      filters: [{ name: 'Blender', extensions: ['blend', 'blend1'] }],
    })
    if (result.canceled || result.filePaths.length === 0) {
      throw new MiraiError('CANCELLED', 'Blender attach cancelled.')
    }
    const asset = ctx.blender.attachBlend(req.shotId, result.filePaths[0]!)
    c.logger.info('MEDIA', `Blender scene attached to shot ${req.shotId}`, { assetId: asset.id })
    return { asset }
  })

  handleIpc('blender:renderShot', async (req) => {
    const ctx = requireActive(c)
    ctx.jobs.register('blender.renderShot', async (job, jobCtx) => {
      const payload = (job.payload ?? {}) as { shotId?: string }
      if (!payload.shotId) throw new MiraiError('VALIDATION_ERROR', 'blender.renderShot payload missing shotId.')
      const shot = ctx.storyboard.getShotById(payload.shotId)
      return ctx.blender.renderShot(shot, shot.durationSeconds, jobCtx.reportProgress, jobCtx.signal)
    })
    const job = await ctx.jobs.enqueue('blender.renderShot', { shotId: req.shotId }, { priority: 9, maxAttempts: 2 })
    return { jobId: job.id }
  })

  // ---- Producer Agent (v0.10) -----------------------------------------------------
  handleIpc('ai:autoproduce', async (req) => {
    const ctx = requireActive(c)
    ctx.jobs.register('ai.autoproduce', async (job, jobCtx) => {
      const payload = (job.payload ?? {}) as import('@mirai/shared').AutoproduceOptions | undefined
      if (!payload?.idea) throw new MiraiError('VALIDATION_ERROR', 'autoproduce payload missing idea.')
      return c.ai.autoproduce(payload, jobCtx.reportProgress, jobCtx.signal)
    })
    const job = await ctx.jobs.enqueue('ai.autoproduce', req, { priority: 10, maxAttempts: 1 })
    c.logger.info('AI', 'Producer Agent started', { idea: req.idea.slice(0, 200) })
    return { jobId: job.id }
  })

  // ---- Plugins (Phase 9) ---------------------------------------------------------
  handleIpc('plugins:list', () => ({ plugins: c.plugins.list() }))

  handleIpc('plugins:setEnabled', (req) => {
    const plugin = c.plugins.setEnabled(req.id, req.enabled)
    c.logger.info('PLUGINS', `Plugin ${req.id} ${req.enabled ? 'enabled' : 'disabled'}`)
    return { plugin }
  })

  handleIpc('plugins:installFromFolder', async () => {
    const win = c.emitter.window
    const result = await dialog.showOpenDialog(win!, {
      title: 'Choose a plugin folder (manifest.json + index.js)',
      properties: ['openDirectory'],
    })
    if (result.canceled || result.filePaths.length === 0) {
      throw new MiraiError('CANCELLED', 'Plugin install cancelled.')
    }
    const plugin = c.plugins.installFromFolder(result.filePaths[0]!)
    c.logger.info('PLUGINS', `Plugin installed: ${plugin.manifest.id}`, {
      version: plugin.manifest.version,
    })
    return { plugin }
  })

  handleIpc('plugins:delete', (req) => {
    c.plugins.delete(req.id)
    c.logger.info('PLUGINS', `Plugin deleted: ${req.id}`)
    return { ok: true }
  })

  handleIpc('plugins:runCommand', async (req) => {
    const result = await c.pluginHost.runCommand(req.pluginId, req.commandId)
    return { result }
  })

  // ---- Subtitle Studio (Phase 4 wrap-up) ---------------------------------------
  handleIpc('subtitles:list', (req) => ({
    subtitles: requireActive(c).subtitles.list(req.sceneId),
  }))

  handleIpc('subtitles:create', (req) => ({
    subtitle: requireActive(c).subtitles.create(req),
  }))

  handleIpc('subtitles:update', (req) => ({
    subtitle: requireActive(c).subtitles.update(req.id, req.patch),
  }))

  handleIpc('subtitles:delete', (req) => {
    requireActive(c).subtitles.delete(req.id)
    return { ok: true }
  })

  handleIpc('subtitles:importFile', async (req) => {
    const ctx = requireActive(c)
    const win = c.emitter.window
    const result = await dialog.showOpenDialog(win!, {
      title: 'Import subtitles (.srt / .vtt / .ass)',
      properties: ['openFile'],
      filters: [{ name: 'Subtitles', extensions: ['srt', 'vtt', 'ass'] }],
    })
    if (result.canceled || result.filePaths.length === 0) {
      throw new MiraiError('CANCELLED', 'Subtitle import cancelled.')
    }
    const imported = ctx.subtitles.importFile(req.sceneId, result.filePaths[0]!)
    c.logger.info('MEDIA', `Subtitles imported: ${imported} cues`, { sceneId: req.sceneId })
    return { imported }
  })

  handleIpc('subtitles:exportFile', (req) => {
    const out = requireActive(c).subtitles.exportFile(req.sceneId, req.format)
    c.logger.info('MEDIA', `Subtitles exported: ${out.path}`, { count: out.count })
    return out
  })

  // ---- Advanced AI (Phase 8) ----------------------------------------------------
  handleIpc('ai:analyzeScreenplay', async (req) => {
    const analysis = await c.ai.analyzeScreenplay(req.sceneId)
    return { analysis }
  })

  handleIpc('ai:directorNotes', async (req) => {
    const notes = await c.ai.directorNotes(req.sceneId)
    return { notes }
  })

  handleIpc('ai:continuityCheck', async (req) => {
    const findings = await c.ai.continuityCheck(req.sceneId)
    return { findings }
  })

  handleIpc('ai:productionReview', async (req) => {
    const ctx = requireActive(c)
    ctx.jobs.register('ai.productionReview', async (job, jobCtx) => {
      const payload = (job.payload ?? {}) as { sceneId?: string }
      if (!payload.sceneId) throw new MiraiError('VALIDATION_ERROR', 'review payload missing sceneId.')
      const controller = new AbortController()
      const watcher = setInterval(() => {
        if (jobCtx.signal.aborted) controller.abort()
      }, 100)
      try {
        return await c.ai.productionReview(payload.sceneId, jobCtx.reportProgress, controller.signal)
      } finally {
        clearInterval(watcher)
      }
    })
    const job = await ctx.jobs.enqueue('ai.productionReview', { sceneId: req.sceneId }, { priority: 7, maxAttempts: 2 })
    return { jobId: job.id }
  })

  handleIpc('ai:generateAllFrames', async (req) => {
    const ctx = requireActive(c)
    ctx.jobs.register('ai.generateAllFrames', async (job, jobCtx) => {
      const payload = (job.payload ?? {}) as { sceneId?: string }
      if (!payload.sceneId) throw new MiraiError('VALIDATION_ERROR', 'generateAllFrames payload missing sceneId.')
      const shots = ctx.storyboard.listShots(payload.sceneId).filter((s) => !s.frameAssetId)
      const controller = new AbortController()
      const watcher = setInterval(() => {
        if (jobCtx.signal.aborted) controller.abort()
      }, 100)
      let generated = 0
      try {
        for (const [i, shot] of shots.entries()) {
          if (jobCtx.signal.aborted) throw new MiraiError('CANCELLED', 'Batch cancelled.')
          try {
            await c.ai.generateFrame(shot.id, undefined, controller.signal, (p) =>
              jobCtx.reportProgress(Math.round(5 + (i / Math.max(1, shots.length)) * 85 + (p / 100) * (85 / Math.max(1, shots.length)))),
            )
            generated++
          } catch (err) {
            c.logger.warn('AI', `Batch frame failed for shot ${shot.id}: ${(err as Error).message}`)
            break // provider issue — stop hammering; report partial
          }
        }
        return { generated, total: shots.length }
      } finally {
        clearInterval(watcher)
      }
    })
    const job = await ctx.jobs.enqueue('ai.generateAllFrames', { sceneId: req.sceneId }, { priority: 8, maxAttempts: 1 })
    return { jobId: job.id }
  })

  handleIpc('ai:generateVideo', async (req) => {
    const ctx = requireActive(c)
    ctx.jobs.register('ai.generateVideo', async (job, jobCtx) => {
      const payload = (job.payload ?? {}) as { shotId?: string; extraPrompt?: string; seconds?: number }
      if (!payload.shotId) throw new MiraiError('VALIDATION_ERROR', 'generateVideo payload missing shotId.')
      const controller = new AbortController()
      const watcher = setInterval(() => {
        if (jobCtx.signal.aborted) controller.abort()
      }, 100)
      try {
        return await c.ai.generateVideo(
          payload.shotId,
          payload.extraPrompt,
          payload.seconds ?? 4,
          controller.signal,
          jobCtx.reportProgress,
        )
      } finally {
        clearInterval(watcher)
      }
    })
    const job = await ctx.jobs.enqueue(
      'ai.generateVideo',
      { shotId: req.shotId, extraPrompt: req.extraPrompt, seconds: req.seconds },
      { priority: 8, maxAttempts: 2 },
    )
    return { jobId: job.id }
  })

  // ---- Production suite (Phase 7) ---------------------------------------------
  handleIpc('tasks:list', (req) => ({ tasks: requireActive(c).production.listTasks(req.status) }))

  handleIpc('tasks:create', (req) => ({ task: requireActive(c).production.createTask(req) }))

  handleIpc('tasks:update', (req) => ({
    task: requireActive(c).production.updateTask(req.id, req.patch),
  }))

  handleIpc('tasks:setStatus', (req) => ({
    task: requireActive(c).production.setTaskStatus(req.id, req.status),
  }))

  handleIpc('tasks:delete', (req) => {
    requireActive(c).production.deleteTask(req.id)
    return { ok: true }
  })

  handleIpc('crew:list', () => ({ members: requireActive(c).production.listCrew() }))

  handleIpc('crew:create', (req) => ({
    member: requireActive(c).production.createCrewMember(req.name, req.role),
  }))

  handleIpc('crew:delete', (req) => {
    requireActive(c).production.deleteCrewMember(req.id)
    return { ok: true }
  })

  handleIpc('approvals:transition', (req) => {
    const event = requireActive(c).production.transition(
      req.entityType,
      req.entityId,
      req.toStatus,
      req.note,
      req.actorName,
    )
    c.logger.info('PROJECT', `Approval: ${req.entityType} ${event.fromStatus} → ${event.toStatus}`, {
      entityId: req.entityId,
    })
    return { event }
  })

  handleIpc('approvals:log', (req) => ({
    events: requireActive(c).production.listApprovals(req.entityType, req.entityId),
  }))

  handleIpc('versions:list', (req) => ({
    versions: requireActive(c).production.listVersions(req.entityType, req.entityId),
  }))

  handleIpc('versions:snapshot', (req) => ({
    version: requireActive(c).production.snapshotVersion(req.entityType, req.entityId, req.label),
  }))

  handleIpc('versions:restore', (req) => ({
    version: requireActive(c).production.restoreVersion(req.versionId),
  }))

  handleIpc('versions:diff', (req) => ({
    entries: requireActive(c).production.diffVersions(req.fromVersionId, req.toVersionId),
  }))

  handleIpc('qc:run', () => {
    const ctx = requireActive(c)
    return { report: ctx.production.runQc(ctx.manifest.config.contentRating ?? null) }
  })

  handleIpc('analytics:overview', () => ({ analytics: requireActive(c).production.overview() }))

  // ---- Voice import (Phase 4) -------------------------------------------------
  handleIpc('media:importVoice', async (req) => {
    const ctx = requireActive(c)
    const win = c.emitter.window
    const result = await dialog.showOpenDialog(win!, {
      title: 'Import a voice line',
      properties: ['openFile'],
      filters: [
        { name: 'Audio', extensions: ['wav', 'mp3', 'ogg', 'm4a', 'flac', 'aac', 'weba'] },
      ],
    })
    if (result.canceled || result.filePaths.length === 0) {
      throw new MiraiError('CANCELLED', 'Voice import cancelled.')
    }
    const asset = ctx.storyboard.importVoice(req.shotId, result.filePaths[0]!)
    c.logger.info('MEDIA', `Voice imported for shot ${req.shotId}`, { assetId: asset.id })
    return { asset }
  })

  handleIpc('shots:clearVoice', (req) => {
    requireActive(c).storyboard.clearVoice(req.shotId)
    return { ok: true }
  })

  // ---------------------------------------------------------------- settings
  handleIpc('settings:get', () => ({ settings: c.settings.get() }))

  handleIpc('settings:update', (req) => ({ settings: c.settings.patch(req.settings) }))

  // -------------------------------------------------------------- marketplace
  handleIpc('marketplace:catalog', async () => {
    try {
      return await c.marketplace.catalog()
    } catch (err) {
      c.logger.warn('AI', 'Marketplace catalog failed', {
        message: err instanceof Error ? err.message : String(err),
      })
      throw err
    }
  })

  // ---- Collaboration (v2.1) ----------------------------------------------
  handleIpc('server:status', () => c.collaboration.status())
  handleIpc('server:publish', (req) => c.collaboration.publish(c.projects.current()!.summary.path, req.title, req.tagline, req.tags))
  handleIpc('server:browse', () => c.collaboration.browse())
  handleIpc('server:import', (req) => c.collaboration.import(req.id))
  // ---- conta (local ou Google) e projetos públicos -----------------------
  handleIpc('account:register', (req) => c.collaboration.register(req.handle, req.password))
  handleIpc('account:login', (req) => c.collaboration.login(req.handle, req.password))
  handleIpc('account:google', (req) => c.collaboration.loginWithGoogle(req.idToken, req.clientId))
  handleIpc('account:me', () => c.collaboration.me())
  handleIpc('account:logout', () => c.collaboration.logout())
  handleIpc('server:publishVisibility', (req) =>
    c.collaboration.publish(c.projects.current()!.summary.path, req.title, req.tagline, req.tags, req.visibility),
  )

  handleIpc('profile:get', () => c.profile.get())
  handleIpc('profile:update', (req) => c.profile.patch(req))
  handleIpc('profile:card', () => c.profile.publicCard())
  handleIpc('profile:avatar:set', (req) => c.profile.setAvatar(Buffer.from(req.bytes, 'base64'), req.fileName))
  handleIpc('profile:avatar:read', () => {
    const bytes = c.profile.avatarBytes()
    if (!bytes) return { hasAvatar: false, mimeType: '', bytes: '' }
    const ext = c.profile.get().avatarPath.slice(c.profile.get().avatarPath.lastIndexOf('.'))
    const mimeType =
      ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
    return { hasAvatar: true, mimeType, bytes: bytes.toString('base64') }
  })

  handleIpc('local:preflight', async (req) => {
    // The answer to "will my machine die trying this?" — asked BEFORE the user
    // clicks generate, so an unusable GPU is diagnosed now and not after an
    // hour of a frozen laptop.
    const gate = await c.ai.preflightLocal(req.capability)
    // A1111 can list its installed checkpoints — that is how the Settings UI
    // offers the anime models the user ACTUALLY has, never a hardcoded list.
    let checkpoints: string[] = []
    const localSettings = c.settings.get().ai
    const localUrl =
      req.capability === 'video'
        ? localSettings.video.local?.baseUrl?.trim()
        : localSettings.image.local?.baseUrl?.trim()
    if (localUrl && req.capability === 'image') {
      try {
        const { baseUrl, flavor } = parseLocalBaseUrl(localUrl)
        if (flavor === 'a1111') {
          const provider = new LocalImageProvider({
            baseUrl,
            flavor,
            fetchFn: globalThis.fetch as never,
            // Same opt-in as generation — otherwise a Colab address is refused
            // here and the checkpoint list stays empty for no reason.
            allowRemote: c.settings.get().ai.image.local?.allowRemote === true,
          })
          checkpoints = await provider.listCheckpoints()
        }
      } catch {
        // An unreachable backend reports no checkpoints — the page says so.
      }
    }
    c.logger.log('info', 'AI', 'Local preflight', {
      capability: req.capability,
      ok: gate.ok,
      vram: gate.vramTotalBytes,
      gpu: gate.gpuName,
      checkpoints: checkpoints.length,
    })
    return { ...gate, checkpoints }
  })

  // ---- GPU gratuita do Kaggle: credencial + teste real --------------------
  // A credencial vive em ~/.kaggle/kaggle.json (permissão 600) e NUNCA no
  // repositório. O teste é real: o CLI do Kagaclea valida a chave.
  const kaggleDir = () => join(homedir(), '.kaggle')
  const kaggleFile = () => join(kaggleDir(), 'kaggle.json')

  handleIpc('gpu:kaggleStatus', () => {
    try {
      const raw = readFileSync(kaggleFile(), 'utf8')
      const parsed = JSON.parse(raw) as { username?: string; key?: string }
      const configured = Boolean(parsed?.username && parsed?.key)
      return { configured, valid: configured, username: parsed?.username ?? '', error: '' }
    } catch {
      return { configured: false, valid: false, username: '', error: 'kaggle.json não encontrado em ~/.kaggle' }
    }
  })

  handleIpc('gpu:kaggleSave', (req) => {
    const payload = String(req.payload ?? '').trim()
    let parsed: { username?: string; key?: string }
    try {
      parsed = JSON.parse(payload)
    } catch {
      return { configured: false, valid: false, username: '', error: 'Isso não é um JSON válido — cole o conteúdo inteiro do arquivo.' }
    }
    if (!parsed?.username || !parsed?.key) {
      return { configured: false, valid: false, username: '', error: 'Faltam "username" ou "key" no JSON.' }
    }
    // grava com permissão 600 (só o dono lê)
    mkdirSync(kaggleDir(), { recursive: true })
    writeFileSync(kaggleFile(), JSON.stringify({ username: parsed.username, key: parsed.key }), { mode: 0o600 })
    // TESTE REAL: o CLI do Kaggle valida a chave contra a API
    const probe = spawnSync('python3', ['-m', 'kaggle', 'kernels', 'list', '--user', parsed.username, '-p', '1'], {
      encoding: 'utf8',
      env: { ...process.env, KAGGLE_CONFIG_DIR: kaggleDir() },
      timeout: 60_000,
    })
    const out = `${probe.stdout ?? ''}${probe.stderr ?? ''}`
    /**
     * O teste REAL, e por que ele é assim.
     * MEDIDO: com credencial inválida o CLI do Kaggle imprime
     * "Authentication required to call the Kaggle API." e SAI COM CÓDIGO 0 —
     * confiar no `status` aceitava qualquer credencial. E uma frase como
     * "No kernels found" (sem kernel algum) é SUCESSO legítimo.
     * Por isso o veredito olha o TEXTO, não o código de saída.
     */
    if (probe.error) {
      return { configured: true, valid: false, username: parsed.username, error: `CLI do Kaggle ausente: ${probe.error.message}` }
    }
    /**
     * O VEREDITO — medido ao vivo com a credencial real do autor (usuário
     * aishuyua18) contra uma credencial podre, no mesmo comando:
     *
     *   credencial VÁLIDA  → "Not found"          (autenticado, sem kernels)
     *   credencial INVÁLIDA→ "Authentication required to call the Kaggle API."
     *
     * O erro que o autor viu ("Resposta inesperada: Not Found") nasceu daqui:
     * eu exigia uma tabela de kernels como prova de sucesso, e "Not found" —
     * que É o sucesso de quem nunca subiu notebook — caía no "desconhecido".
     */
    const recusado = /Authentication required|Unauthorized|403 Forbidden|\b401\b|Invalid credentials|invalid api key|Forbidden/i.test(out)
    if (recusado) {
      return { configured: true, valid: false, username: parsed.username, error: 'A chave foi recusada pelo Kaggle — gere um novo token em kaggle.com/settings → API.' }
    }
    // SUCESSO autenticado: tabela de kernels, ou "Not found" (sem kernels ainda)
    if (/Not found/i.test(out)) {
      return { configured: true, valid: true, username: parsed.username, error: '' }
    }
    if (/Ref|Title|Language|Last Run|kernel/i.test(out)) {
      return { configured: true, valid: true, username: parsed.username, error: '' }
    }
    // saída realmente desconhecida: NÃO afirma que está conectado
    return { configured: true, valid: false, username: parsed.username, error: `Resposta inesperada do Kaggle: ${out.trim().slice(0, 120)}` }
  })

  // O estado do agente de tempo real — o celular só confia no botão se esta
  // resposta disser que há alguém do outro lado.
  handleIpc('collaboration:status', () => {
    const collab = c.settings.get().ai.collaboration
    const agent = c.syncAgent ?? null
    return {
      configured: Boolean(collab.url),
      agentActive: agent !== null,
      lastPollAt: agent?.lastPollAt ?? 0,
      lastError: agent?.lastError ?? null,
      url: collab.url,
    }
  })

  handleIpc('marketplace:apply', (req) => {
    // 'active-chat' is the pseudo-provider of the LIVE chat catalog: those
    // models belong to whichever chat provider is configured right now.
    if (req.providerId === 'active-chat') {
      const ai = c.settings.get().ai
      const model = req.model
      if (!model) {
        throw new MiraiError('VALIDATION_ERROR', 'Pick a model to apply.')
      }
      if (ai.chatProvider === 'nvidia') {
        c.settings.patch({
          ai: { ...ai, nvidia: { ...ai.nvidia, model } },
        })
      } else {
        c.settings.patch({ ai: { ...ai, defaultModel: model } })
      }
      const chatKey = ai.chatProvider === 'nvidia' ? 'nvidia' : 'openrouter'
      const hasChatKey = c.credentials.get(chatKey) !== null
      c.logger.info('AI', `Marketplace model applied: ${model}`, { provider: chatKey })
      return {
        applied: true,
        needsManualSetup: false,
        requiresKey: !hasChatKey,
        credentialKey: hasChatKey ? null : chatKey,
        message: hasChatKey
          ? `Model applied: ${model}.`
          : `Model applied: ${model} — add the ${chatKey === 'nvidia' ? 'NVIDIA' : 'OpenRouter'} key to start generating.`,
      }
    }

    const provider = MARKETPLACE_PROVIDERS.find((p) => p.id === req.providerId)
    if (!provider) {
      throw new MiraiError('NOT_FOUND', `Unknown provider: ${req.providerId}`)
    }
    // The image/video sections accept a NARROWER protocol set than the whole
    // Marketplace (no 'google-translate', no 'edge'), so the value is narrowed
    // here. A voice protocol applied to an image section would be a silent
    // misroute.
    const mediaProtocol: 'openai' | 'pollinations' | 'local' =
      provider.protocol === 'google-translate' || provider.protocol === 'edge' ? 'openai' : provider.protocol
    // "Bring your own" cards have no base URL: we still switch the protocol
    // and tell the user exactly what is left to type.
    const manual = provider.baseUrl.trim().length === 0
    // A model picked in the LIVE catalog wins over the card's suggestion.
    const model = req.model ?? provider.model

    if (provider.capability === 'chat') {
      if (provider.id === 'nvidia-chat') {
        c.settings.patch({
          ai: {
            ...c.settings.get().ai,
            chatProvider: 'nvidia',
            nvidia: { baseUrl: provider.baseUrl, model: model ?? '' },
          },
        })
      } else {
        c.settings.patch({
          ai: {
            ...c.settings.get().ai,
            chatProvider: 'openrouter',
            ...(model ? { defaultModel: model } : {}),
          },
        })
      }
    } else if (provider.capability === 'image') {
      const current = c.settings.get().ai.image
      // The protocol is written VERBATIM — including 'local'. Degrading it to
      // 'openai' would silently send the user's own-GPU setup to a cloud
      // endpoint that needs a key they never provided.
      c.settings.patch({
        ai: {
          ...c.settings.get().ai,
          image: {
            ...current,
            protocol: mediaProtocol,
            ...(manual ? {} : { baseUrl: provider.baseUrl, model: model ?? current.model }),
            // The local backend's address lives in its own block.
            ...(provider.protocol === 'local' ? { local: { ...current.local, baseUrl: provider.baseUrl } } : {}),
          },
        },
      })
    } else if (provider.capability === 'video') {
      const current = c.settings.get().ai.video
      c.settings.patch({
        ai: {
          ...c.settings.get().ai,
          video: {
            ...current,
            protocol: mediaProtocol,
            ...(manual ? {} : { baseUrl: provider.baseUrl, model: model ?? current.model }),
            ...(provider.protocol === 'local' ? { local: { ...current.local, baseUrl: provider.baseUrl } } : {}),
          },
        },
      })
    } else {
      const current = c.settings.get().ai.tts
      c.settings.patch({
        ai: {
          ...c.settings.get().ai,
          tts: {
            ...current,
            // The engine the CARD names — 'edge' is the keyless neural path
            // (v2.1) and must not be flattened into 'openai'.
            protocol:
              provider.protocol === 'google-translate'
                ? 'google-translate'
                : provider.protocol === 'edge'
                  ? 'edge'
                  : 'openai',
            ...(manual ? {} : { baseUrl: provider.baseUrl, model: model ?? current.model }),
          },
        },
      })
    }

    // The Marketplace's own answer for a local card must name the real
    // prerequisite (the backend + an anime model), not pretend a key is missing.
    if (provider.protocol === 'local') {
      return {
        applied: true,
        needsManualSetup: false,
        requiresKey: false,
        credentialKey: null,
        message:
          `Backend selected: ${provider.name}. ` +
          (provider.capability === 'video'
            ? 'Paste a ComfyUI “Save (API Format)” workflow into Settings → Providers → Video.'
            : 'Start it with --api and load an anime checkpoint (Pony / Illustrious / Anything V5).'),
      }
    }

    const hasKey = provider.credentialKey ? c.credentials.get(provider.credentialKey) !== null : true
    c.logger.info('AI', `Marketplace provider applied: ${provider.id}`, {
      capability: provider.capability,
      model: model ?? null,
      manual,
      hasKey,
    })
    return {
      applied: !manual,
      needsManualSetup: manual,
      requiresKey: provider.requiresKey && !hasKey,
      credentialKey: provider.credentialKey ?? null,
      message: manual
        ? 'Protocol selected — paste the base URL and the model in Settings → Providers.'
        : provider.requiresKey && !hasKey
          ? `Provider selected — add the API key in Settings → Providers (or right here) to start generating.`
          : `Provider selected: ${provider.name}${model ? ` (${model})` : ''}.`,
    }
  })

  // -------------------------------------------------------------- credentials
  handleIpc('credentials:set', (req) => {
    // The value NEVER gets logged or pushed back to the renderer.
    const { secure } = c.credentials.set(req.key, req.value)
    c.logger.info('AI', `Credential configured: ${req.key}`, { secure })
    return { ok: true, secure }
  })

  handleIpc('credentials:status', () => ({ credentials: c.credentials.status() }))

  handleIpc('credentials:clear', (req) => {
    c.credentials.clear(req.key)
    c.logger.info('AI', `Credential cleared: ${req.key}`)
    return { ok: true }
  })


  // ---- Story-notes import + Project Dossier (v0.15) ---------------------------
  const notesImporter = new NotesImportService()

  handleIpc('notes:importFiles', async () => {
    const win = c.emitter.window
    const result = await dialog.showOpenDialog(win!, {
      title: 'Importar notas do projeto (.txt, .md, .docx, .odt, .pdf, .zip)',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Documentos de texto',
          extensions: ['txt', 'md', 'markdown', 'docx', 'odt', 'pdf', 'zip', 'csv', 'json'],
        },
      ],
    })
    if (result.canceled || result.filePaths.length === 0) {
      throw new MiraiError('CANCELLED', 'Notes import cancelled.')
    }
    const imported = notesImporter.importFiles(result.filePaths)
    c.logger.info('SYSTEM', `Notes imported: ${imported.totalChars} chars from ${imported.files.length} files`, {
      skipped: imported.skipped.length,
    })
    return { import: imported }
  })

  handleIpc('ai:analyzeNotes', async (req) => {
    const analysis = await c.ai.analyzeStoryNotes(req.notesText, req.context)
    c.logger.info('AI', `Story-notes analyzed: "${analysis.titleSuggestion}" (${analysis.medium})`)
    return { analysis }
  })

  handleIpc('dossier:generate', async () => {
    const ctx = requireActive(c)
    ctx.jobs.register('dossier.generate', async (_job, jobCtx) => {
      const manifest = ctx.manifest
      const characters = ctx.creative.listCharacters()
      const episodes = ctx.creative.listEpisodes()
      const episodeData = episodes.map((ep) => ({
        season: ep.season,
        number: ep.number,
        title: ep.title,
        synopsis: ep.synopsis ?? '',
        scenes: [] as string[],
      }))
      let shotsCount = 0
      for (let i = 0; i < episodes.length; i++) {
        for (const scene of ctx.creative.listScenes(episodes[i]!.id)) {
          episodeData[i]!.scenes.push(scene.title)
          shotsCount += ctx.storyboard.listShots(scene.id).length
        }
      }
      const tasks = ctx.production.listTasks()
      const qcReport = ctx.production.runQc(manifest.config.contentRating ?? null)
      const sb = ctx.creative.getBible()
      const st = ctx.storyboard.getStyleBible()
      const settings = c.settings.get()
      const data: DossierData = {
        name: manifest.name,
        description: manifest.description ?? '',
        medium: manifest.config.medium ? (MEDIUM_LABEL[manifest.config.medium as keyof typeof MEDIUM_LABEL] ?? manifest.config.medium) : 'a definir',
        title: manifest.config.title,
        genres: manifest.config.genres,
        contentRating: manifest.config.contentRating ?? 'a definir',
        language: manifest.config.language,
        aspectRatio: manifest.config.aspectRatio,
        resolution: `${manifest.config.resolution.width}x${manifest.config.resolution.height}`,
        fps: manifest.config.fps,
        plannedEpisodes: manifest.config.episodeCount ?? null,
        plannedSeasons: manifest.config.seasonCount ?? null,
        demographic: manifest.config.demographic ?? '',
        targetAudience: manifest.config.targetAudience,
        inspirations: manifest.config.inspirations,
        endingVision: manifest.config.endingVision,
        appVersion: manifest.appVersion,
        createdAt: manifest.createdAt,
        updatedAt: manifest.updatedAt,
        licenseTier: settings.content.license?.tier === 'pro' ? 'Mirai Studio Pro' : 'Mirai Studio (free)',
        storyBible: {
          premise: sb.premise,
          themes: sb.themes,
          tone: sb.tone,
          message: sb.message,
          narrativeRules: sb.narrativeRules,
          coreConcepts: sb.coreConcepts,
          genreNotes: sb.genreNotes,
        },
        styleBible: {
          artDirection: st.artDirection,
          lineart: st.lineart,
          shading: st.shading,
          palette: st.palette,
          lighting: st.lighting,
          proportions: st.proportions,
          eyesAndHair: st.eyesAndHair,
          backgrounds: st.backgrounds,
          cameraLanguage: st.cameraLanguage,
        },
        characters: characters.map((ch) => ({
          name: ch.name,
          role: ch.role,
          age: ch.age,
          appearance: ch.appearance,
          personality: ch.personality,
          voice: ch.voice,
          backstory: [ch.bio, ch.goals ? `Objetivos: ${ch.goals}` : '', ch.fears ? `Medos: ${ch.fears}` : '', ch.notes]
            .filter((x) => x && x.trim().length > 0)
            .join(' — ') || undefined,
        })),
        episodes: episodeData,
        tasks: tasks.map((t) => ({ title: t.title, status: t.status, priority: t.priority, dueDate: t.dueDate })),
        qc: {
          errors: qcReport.errorCount,
          warnings: qcReport.warningCount,
          infos: qcReport.infoCount,
          top: qcReport.findings
            .filter((f) => f.severity === 'ERROR' || f.severity === 'WARNING')
            .slice(0, 8)
            .map((f) => `${f.severity}: ${f.title}`),
        },
        mediaCount: ctx.media.list().length,
        shotsCount,
      }
      jobCtx.reportProgress(3)

      // AI enrichment is best-effort: without a configured provider the
      // dossier still renders every data section (aiEnriched=false).
      let ai: import('@mirai/core').DossierAiSections | null = null
      try {
        const controller = new AbortController()
        const watcher = setInterval(() => {
          if (jobCtx.signal.aborted) controller.abort()
        }, 100)
        try {
          ai = await c.ai.dossierAiSections(data, jobCtx.reportProgress, controller.signal)
        } finally {
          clearInterval(watcher)
        }
      } catch (err) {
        if (jobCtx.signal.aborted) throw new MiraiError('CANCELLED', 'Dossier generation cancelled.')
        c.logger.warn('SYSTEM', `Dossier AI sections unavailable: ${(err as Error).message}`)
      }
      jobCtx.reportProgress(97)

      // Dossier version = completed dossier jobs before this one + 1.
      const prior = ctx.jobs.list().filter((j) => j.type === 'dossier.generate' && j.status === 'COMPLETED')
      const clock = { now: () => new Date(), isoNow: () => new Date().toISOString() }
      const svc = new DossierService(ctx.summary.path, clock)
      const result = svc.generate(data, ai, String(prior.length + 1))
      c.logger.info('SYSTEM', `Dossier generated: ${result.pages} pages -> ${result.pdfPath}`, {
        aiEnriched: result.aiEnriched,
      })
      return { dossier: result }
    })
    const job = await ctx.jobs.enqueue('dossier.generate', {}, { priority: 5, maxAttempts: 1 })
    return { jobId: job.id }
  })

  handleIpc('ai:adaptNotes', async () => {
    const ctx = requireActive(c)
    ctx.jobs.register('ai.adaptNotes', async (_job, jobCtx) => {
      const controller = new AbortController()
      const watcher = setInterval(() => {
        if (jobCtx.signal.aborted) controller.abort()
      }, 100)
      try {
        return await c.ai.adaptFromDocument(jobCtx.reportProgress, controller.signal)
      } finally {
        clearInterval(watcher)
      }
    })
    const job = await ctx.jobs.enqueue('ai.adaptNotes', {}, { priority: 6, maxAttempts: 1 })
    return { jobId: job.id }
  })

  // ---- Relationships + costumes + memory + usage (v0.21) -----------------------
  handleIpc('relationships:list', () => ({ relationships: requireActive(c).creative.listRelationships() }))

  handleIpc('relationships:create', (req) => ({ relationship: requireActive(c).creative.createRelationship(req) }))

  handleIpc('relationships:delete', (req) => {
    requireActive(c).creative.deleteRelationship(req.id)
    return { ok: true }
  })

  handleIpc('costumes:list', (req) => ({ costumes: requireActive(c).creative.listCostumes(req.characterId) }))

  handleIpc('costumes:create', (req) => ({ costume: requireActive(c).creative.createCostume(req) }))

  handleIpc('costumes:delete', (req) => {
    requireActive(c).creative.deleteCostume(req.id)
    return { ok: true }
  })

  handleIpc('memory:search', (req) => ({ results: requireActive(c).creative.searchProjectMemory(req.query) }))

  handleIpc('ai:usage', () => ({ summary: c.aiUsage.summary() }))

  // ---- Visual Consistency Engine (v0.33, estúdio japonês) ---------------
  handleIpc('visual:consistencyLock', async () => {
    const ctx = requireActive(c)
    const styleBible = ctx.storyboard.getStyleBible()
    const characters = ctx.creative.listCharacters()
    const moodboardPalette = ctx.moodboard.palette()
    const lock = ctx.visualConsistency.buildLock(
      ctx.summary.id,
      styleBible,
      characters,
      moodboardPalette,
    )
    ctx.visualConsistency.saveLock(lock)
    return { lock }
  })

  handleIpc('visual:checkConsistency', async (req) => {
    const ctx = requireActive(c)
    const styleBible = ctx.storyboard.getStyleBible()
    const characters = ctx.creative.listCharacters()
    const moodboardPalette = ctx.moodboard.palette()
    const lock = ctx.visualConsistency.buildLock(
      ctx.summary.id,
      styleBible,
      characters,
      moodboardPalette,
    )
    const check = ctx.visualConsistency.checkConsistency(
      lock,
      req.frameAssetId,
      req.generationPrompt,
    )
    return check
  })

  // ---- Sound & Voice Studio (v0.36) ---------------------------------------
  handleIpc('audio:master:create', async (req) => {
    const master = c.audio.createMaster(req)
    return { master }
  })

  handleIpc('audio:master:list', async (req) => {
    const masters = c.audio.listMasters(req.sceneId)
    return { masters }
  })

  handleIpc('audio:master:get', async (req) => {
    const master = c.audio.getMaster(req.id)
    return { master }
  })

  handleIpc('audio:master:delete', async (req) => {
    c.audio.deleteMaster(req.id)
    return { ok: true }
  })

  handleIpc('audio:mix:track:add', async (req) => {
    const track = c.audio.addMixTrack(req)
    return { track }
  })

  handleIpc('audio:mix:track:list', async (req) => {
    const tracks = c.audio.listMixTracks(req.masterId)
    return { tracks }
  })

  handleIpc('audio:mix:track:remove', async (req) => {
    c.audio.removeMixTrack(req.id)
    return { ok: true }
  })

  handleIpc('audio:mix:run', async (req) => {
    const result = c.audio.mixMaster(req.masterId)
    return { result }
  })

  // ---- Animation Pipeline (v0.34, estúdio japonês) -----------------------
  handleIpc('animation:pipeline', async (req) => {
    const ctx = requireActive(c)
    const pipeline = ctx.animation.getOrCreatePipeline(req.sceneId)
    return { pipeline }
  })

  handleIpc('animation:pipeline:update', async (req) => {
    const ctx = requireActive(c)
    const pipeline = ctx.animation.updatePipeline(req.sceneId, {
      fps: req.fps,
      inbetweenCount: req.inbetweenCount,
      inbetweenEasing: req.inbetweenEasing,
      enforceConsistency: req.enforceConsistency,
      currentStage: req.currentStage,
    })
    return { pipeline }
  })

  handleIpc('animation:pipeline:advance', async (req) => {
    const ctx = requireActive(c)
    const pipeline = ctx.animation.advanceStage(req.sceneId)
    return { pipeline }
  })

  handleIpc('animation:registerKeyframe', async (req) => {
    const ctx = requireActive(c)
    const frame = ctx.animation.registerKeyframe(req.sceneId, req.atSec, req.assetId)
    return { frame }
  })

  handleIpc('animation:generateInbetweens', async (req) => {
    const ctx = requireActive(c)
    const frames = ctx.animation.generateInbetweens(
      req.sceneId,
      req.fromKeyframeId,
      req.toKeyframeId,
      req.count,
    )
    return { frames }
  })

  handleIpc('animation:listFrames', async (req) => {
    const ctx = requireActive(c)
    const frames = ctx.animation.listFrames(req.sceneId, req.stage)
    return { frames }
  })

  handleIpc('animation:cleanupPass', async (req) => {
    const ctx = requireActive(c)
    const frame = ctx.animation.cleanupPass(req.sceneId, req.sourceFrameId)
    return { frame }
  })

  handleIpc('animation:colorPass', async (req) => {
    const ctx = requireActive(c)
    const frame = ctx.animation.colorPass(
      req.sceneId,
      req.sourceFrameId,
      req.palette,
    )
    return { frame }
  })

  handleIpc('animation:compositingPass', async (req) => {
    const ctx = requireActive(c)
    const frame = ctx.animation.compositingPass(req.sceneId, req.sourceFrameId)
    return { frame }
  })

  handleIpc('epub:export', () => {
    const ctx = requireActive(c)
    const manifest = ctx.manifest
    const chapters = ctx.creative.listEpisodes().map((ep) => {
      const scenes = ctx.creative.listScenes(ep.id)
      const sceneBodies = scenes
        .map((sc) => `${sc.screenplay ? sc.screenplay.trim() : (sc.synopsis ?? '').trim()}`.trim())
        .filter((b) => b.length > 0)
        .map((b) => b)
        .join('\n\n')
      const intro = ep.synopsis ? `${ep.synopsis.trim()}\n\n` : ''
      return { title: `Capítulo ${ep.number}: ${ep.title}`, body: intro + sceneBodies }
    })
    const svc = new EpubService(ctx.summary.path, { now: () => new Date(), isoNow: () => new Date().toISOString() })
    const result = svc.export({
      title: manifest.config.title,
      author: 'Mirai Studio Author',
      language: manifest.config.language,
      chapters,
    })
    c.logger.info('SYSTEM', `EPUB exported: ${result.chapters} chapters -> ${result.path}`)
    return { epubPath: result.path, chapters: result.chapters, bytes: result.bytes }
  })

  handleIpc('ln:exportDocx', () => {
    const ctx = requireActive(c)
    const manifest = ctx.manifest
    const chapters = ctx.creative.listEpisodes().map((ep) => {
      const scenes = ctx.creative
        .listScenes(ep.id)
        .map((sc) => ({
          title: sc.title,
          body: `${sc.screenplay ? sc.screenplay.trim() : (sc.synopsis ?? '').trim()}`.trim(),
        }))
        .filter((sc) => sc.body.length > 0 || sc.title.length > 0)
      return { title: `Capítulo ${ep.number}: ${ep.title}`, scenes }
    })
    const svc = new DocxService(ctx.summary.path, { now: () => new Date(), isoNow: () => new Date().toISOString() })
    const result = svc.export({
      title: manifest.config.title,
      author: 'Mirai Studio Author',
      language: manifest.config.language,
      chapters,
    })
    c.logger.info('SYSTEM', `DOCX exported: ${result.chapters} chapters, ${result.scenes} scenes -> ${result.path}`)
    return { docxPath: result.path, chapters: result.chapters, scenes: result.scenes, bytes: result.bytes }
  })
  handleIpc('ln:revealDocx', (req) => {
    const ctx = requireActive(c)
    // Path-escape guard: only paths inside this project's exports/ are revealable.
    const exportsRoot = join(ctx.summary.path, 'exports') + sep
    if (!req.path.startsWith(exportsRoot) || !req.path.endsWith('.docx')) {
      throw new MiraiError('VALIDATION_ERROR', 'Only exported .docx files inside exports/ can be revealed.')
    }
    shell.showItemInFolder(req.path)
    return { ok: true }
  })

  handleIpc('brief:status', () => {
    const ctx = requireActive(c)
    const briefPath = join(ctx.summary.path, 'brief', 'brief.json')
    if (!existsSync(briefPath)) {
      return { exists: false, adapted: false, sourceFiles: [], title: null }
    }
    const stored = StoredBrief.parse(JSON.parse(readFileSync(briefPath, 'utf8')))
    return {
      exists: true,
      adapted: stored.adapted,
      sourceFiles: stored.sourceFiles.map((f) => ({ name: f.name, format: f.format, chars: f.chars })),
      title: stored.analysis?.titleSuggestion ?? null,
    }
  })

  handleIpc('dossier:last', () => {
    const ctx = requireActive(c)
    const done = ctx.jobs
      .list()
      .filter((j) => j.type === 'dossier.generate' && j.status === 'COMPLETED')
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    const last = done[0]
    const result = (last?.result as { dossier?: DossierResult } | undefined)?.dossier ?? null
    return { result }
  })

  // --------------------------------------------------------------------- jobs
  handleIpc('jobs:list', () => {
    const ctx = c.projects.current()
    return { jobs: ctx ? ctx.jobs.list() : [] }
  })

  handleIpc('jobs:retry', (req) => {
    requireActive(c).jobs.retry(req.id)
    return { ok: true }
  })

  handleIpc('jobs:cancel', (req) => {
    requireActive(c).jobs.cancel(req.id)
    return { ok: true }
  })

  handleIpc('jobs:resumeInterrupted', () => {
    const ctx = requireActive(c)
    const resumed = ctx.jobs.resumePaused()
    if (resumed > 0) {
      c.emitter.send('notify', {
        kind: 'success',
        title: `Resumed ${resumed} ${resumed === 1 ? 'job' : 'jobs'}`,
      })
    }
    return { resumed }
  })

  handleIpc('jobs:discardInterrupted', () => {
    const ctx = requireActive(c)
    const discarded = ctx.jobs.discardPaused()
    if (discarded > 0) {
      c.emitter.send('notify', {
        kind: 'info',
        title: `Discarded ${discarded} interrupted ${discarded === 1 ? 'job' : 'jobs'}`,
      })
    }
    return { discarded }
  })

  // --------------------------------------------------------------------- logs
  handleIpc('logs:recent', (req) => ({ entries: c.logger.recent(req) }))

  handleIpc('logs:clear', () => {
    c.logger.clear()
    return { ok: true }
  })

  handleIpc('logs:revealLogsFolder', () => {
    void shell.openPath(c.logger.logsDir)
    return { ok: true }
  })

  // ------------------------------------------------------------------- system
  handleIpc('system:health', () => ({ health: c.health.report() }))

  handleIpc('system:copyText', (req) => {
    clipboard.writeText(req.text)
    return { ok: true }
  })

  handleIpc('window:minimize', () => {
    c.emitter.window?.minimize()
    return { ok: true }
  })

  handleIpc('window:toggleMaximize', () => {
    const win = c.emitter.window
    if (win) {
      if (win.isMaximized()) {
        win.unmaximize()
      } else {
        win.maximize()
      }
    }
    return { ok: true }
  })

  handleIpc('window:close', () => {
    c.emitter.window?.close()
    return { ok: true }
  })

  handleIpc('app:reload', () => {
    c.emitter.window?.webContents.reload()
    return { ok: true }
  })

  handleIpc('app:toggleDevtools', () => {
    c.emitter.window?.webContents.toggleDevTools()
    return { ok: true }
  })

  c.logger.info('IPC', 'Registered handlers for all channels')
}

function requireActive(c: Container) {
  const ctx = c.projects.current()
  if (!ctx) throw new MiraiError('NOT_FOUND', 'No project is open.')
  return ctx
}


