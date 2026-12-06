/**
 * New Project modal — creates a REAL project on disk (folder structure,
 * manifest, database, prompt library seed) and opens it.
 */
import { useCallback, useMemo, useState } from 'react'
import { FolderOpen, Loader2, Sparkles } from 'lucide-react'
import {
  ANIME_GENRES,
  CONTENT_RATINGS,
  filterGenres,
  isMatureGenre,
  ASPECT_RATIOS,
  FPS_OPTIONS,
  HOT_GENRES,
  MiraiError,
  ProjectConfig,
  PROJECT_PRESETS,
  filterInspirations,
  type ProjectPreset,

  ANIME_QUALITY_PRESETS,
  animeBaseById,
  filterAnimeBases,
  qualityPresetById,
  ANIME_STUDIOS,
  studioById,
  studioTvTitles,
  studioTitleCount,
} from '@mirai/shared'
import { Modal } from '../../system/Modal'
import { Button, FieldError, Input, Label, Select, Textarea } from '../../system/ui'
import { invoke } from '../../lib/ipc'
import { useAnalyzeNotes, useCreateProject, useHealth, useImportNotes, useOpenProject, useSettings } from '../../lib/queries'
import { t } from '../../lib/i18n'
import { useAppStore, toast } from '../../store/appStore'
import { DEMOGRAPHICS, MEDIUM_LABEL, PROJECT_MEDIUMS, type NotesImportResult, type ProjectMedium, type StoryNotesAnalysis } from '@mirai/shared'

interface FormState {
  name: string
  description: string
  dir: string
  presetId: string
  title: string
  genre: string
  genres: string[]
  medium: string
  language: string
  aspectRatio: string
  fps: string
  resolution: string
  episodeCount: string
  contentRating: string
  /* v0.18+ complete brief — the author's IP answers (all optional). */
  targetAudience: string
  inspirations: string
  /** As inspirações escolhidas por chip (ids de INSPIRATION_PRESETS). */
  inspirationRefs: string[]
  /** O anime base escolhido (Re:Zero, Nagatoro-san…) — guia a arte. */
  animeBase: string
  /** Traz o elenco da base ("personagens somente"). */
  animeBaseCast: boolean
  /** A definição do episódio (rascunho / TV / Full HD / filme). */
  qualityPreset: string
  /** O estúdio de referência (id do catálogo) e o anime dele. */
  referenceStudioId: string
  referenceAnimeTitle: string
  referenceAnimeYear: string
  setting: string
  endingVision: string
  episodeLengthMinutes: string
  pagesPerChapter: string
  seasonCount: string
  demographic: string
}

function toggleGenre(list: string[], genre: string): string[] {
  if (list.includes(genre)) return list.filter((g) => g !== genre)
  if (list.length >= 12) return list
  return [...list, genre]
}

const RESOLUTIONS: Record<string, { width: number; height: number }> = {
  '1280x720 (HD)': { width: 1280, height: 720 },
  '1920x1080 (Full HD)': { width: 1920, height: 1080 },
  '2560x1440 (QHD)': { width: 2560, height: 1440 },
  '3840x2160 (4K)': { width: 3840, height: 2160 },
  '1600x900 (HD+)': { width: 1600, height: 900 },
  '1080x1920 (Vertical)': { width: 1080, height: 1920 },
}

const LANGUAGES = [
  { value: 'ja', label: 'Japanese' },
  { value: 'en', label: 'English' },
  { value: 'pt-BR', label: 'Portuguese (BR)' },
  { value: 'ko', label: 'Korean' },
  { value: 'zh', label: 'Chinese' },
  { value: 'es', label: 'Spanish' },
]

const EMPTY_FORM: FormState = {
  name: '',
  description: '',
  dir: '',
  presetId: 'anime-12',
  title: '',
  genre: '',
  genres: [],
  medium: '',
  language: 'ja',
  aspectRatio: '16:9',
  fps: '24',
  resolution: '1920x1080 (Full HD)',
  episodeCount: '12',
  contentRating: '13+',
  targetAudience: '',
  inspirations: '',
  inspirationRefs: [],
  animeBase: 'generic-tv',
  animeBaseCast: false,
  qualityPreset: 'tv-hd',
    referenceStudioId: '',
    referenceAnimeTitle: '',
    referenceAnimeYear: '',
  setting: '',
  endingVision: '',
  episodeLengthMinutes: '',
  pagesPerChapter: '',
  seasonCount: '',
  demographic: '',
}

export function NewProjectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: health } = useHealth()
  const createProject = useCreateProject()
  const openProject = useOpenProject()
  const setView = useAppStore((s) => s.setView)

  const { data: settingsData } = useSettings()
  const matureEnabled = settingsData?.content?.matureEnabled ?? false
  const tr = (k: string) => t(settingsData?.general.locale ?? 'en', k)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const handleClose = useCallback(() => {
    if (!createProject.isPending && !openProject.isPending) onClose()
  }, [createProject.isPending, openProject.isPending, onClose])
  const importNotes = useImportNotes()
  const analyzeNotes = useAnalyzeNotes()
  const [notes, setNotes] = useState<NotesImportResult | null>(null)
  const [briefOpen, setBriefOpen] = useState(false)
  const [analysis, setAnalysis] = useState<StoryNotesAnalysis | null>(null)

  /** Applies the AI analysis to the form — never overwrites what the user typed. */
  const applyAnalysis = (a: StoryNotesAnalysis) => {
    setForm((f) => ({
      ...f,
      name: f.name.trim() ? f.name : a.titleSuggestion.slice(0, 80),
      title: f.title.trim() ? f.title : a.titleSuggestion,
      description: f.description.trim() ? f.description : a.premise,
      medium: f.medium || a.medium,
      episodeCount:
        f.episodeCount.trim() && f.episodeCount !== '12' ? f.episodeCount : String(Math.min(a.estimatedEpisodes, 999)),
      seasonCount: f.seasonCount || (a.estimatedSeasons > 1 ? String(Math.min(a.estimatedSeasons, 50)) : ''),
      contentRating:
        f.contentRating !== '13+' || a.contentRating === '18+'
          ? a.contentRating && f.contentRating === '13+'
            ? a.contentRating
            : f.contentRating
          : f.contentRating,
      // Only genre tags that exist in the taxonomy — the rest stay visible
      // in the analysis panel for the user to map.
      genres: Array.from(new Set([...f.genres, ...a.genres]))
        .filter((g) => (ANIME_GENRES as readonly string[]).includes(g))
        .slice(0, 12),
    }))
  }

  const runAnalysis = () => {
    if (!notes) return
    analyzeNotes.mutate(
      {
        notesText: notes.combined,
        context: {
          medium: form.medium || undefined,
          demographic: form.demographic || undefined,
          seasonCount: form.seasonCount === '' ? undefined : Number(form.seasonCount),
          targetAudience: form.targetAudience.trim() || undefined,
          inspirations: form.inspirations.trim() || undefined,
          setting: form.setting.trim() || undefined,
          endingVision: form.endingVision.trim() || undefined,
        },
      },
      {
      onSuccess: (a) => {
        setAnalysis(a)
        applyAnalysis(a)
        toast({ kind: 'success', title: tr('Notes analyzed'), description: a.titleSuggestion })
      },
      onError: (err) => toast({ kind: 'error', title: tr('Analysis failed'), description: err.message }),
    })
  }

  const preset: ProjectPreset | undefined = useMemo(
    () => PROJECT_PRESETS.find((p) => p.id === form.presetId),
    [form.presetId],
  )

  const set = (key: keyof FormState, value: string) => {
    setForm((f) => ({ ...f, [key]: value }))
    setFieldErrors((e) => {
      if (!e[key]) return e
      const next = { ...e }
      delete next[key]
      return next
    })
  }

  const applyPreset = (presetId: string) => {
    const p = PROJECT_PRESETS.find((x) => x.id === presetId)
    setForm((f) => ({
      ...f,
      presetId,
      ...(p?.config.episodeCount !== undefined ? { episodeCount: String(p.config.episodeCount) } : {}),
      ...(p?.config.aspectRatio ? { aspectRatio: p.config.aspectRatio } : {}),
      ...(p?.config.fps ? { fps: String(p.config.fps) } : {}),
      ...(p?.config.resolution
        ? {
            resolution:
              Object.entries(RESOLUTIONS).find(
                ([, r]) => r.width === p.config.resolution?.width && r.height === p.config.resolution?.height,
              )?.[0] ?? f.resolution,
          }
        : {}),
    }))
  }

  const browse = async () => {
    try {
      const { path } = await invoke('projects:pickDirectory')
      if (path) set('dir', path)
    } catch (err) {
      toast({ kind: 'error', title: 'Folder picker failed', description: (err as Error).message })
    }
  }

  const submit = async () => {
    setServerError(null)
    const errors: Record<string, string> = {}
    if (!form.name.trim()) errors.name = 'Give your project a name.'
    if (!form.title.trim()) errors.title = 'The work needs a title.'
    const dir = form.dir.trim() || health?.projectsDefaultDir || ''
    if (!dir) errors.dir = 'Choose where the project folder will live.'
    if (form.episodeCount !== '' && !/^\d+$/.test(form.episodeCount)) {
      errors.episodeCount = 'Episodes must be a number (or empty).'
    }
    const resolution = RESOLUTIONS[form.resolution] ?? { width: 1920, height: 1080 }
    const parsed = ProjectConfig.safeParse({
      title: form.title.trim(),
      genre: form.genre.trim() || undefined,
      genres: form.genres,
      medium: (form.medium || undefined) as ProjectMedium | undefined,
      language: form.language,
      aspectRatio: form.aspectRatio,
      fps: Number(form.fps),
      resolution,
      episodeCount: form.episodeCount === '' ? undefined : Number(form.episodeCount),
      visualStyle: preset?.config.visualStyle,
      contentRating: (form.contentRating as 'ALL' | '7+' | '13+' | '16+' | '18+') ?? undefined,
      targetAudience: form.targetAudience.trim() || undefined,
      inspirations: form.inspirations.trim() || undefined,
      animeBase: form.animeBase || undefined,
      animeBaseCast: form.animeBaseCast || undefined,
      qualityPreset: form.qualityPreset || undefined,
      referenceStudioId: form.referenceStudioId || undefined,
      referenceAnimeTitle: form.referenceAnimeTitle || undefined,
      referenceAnimeYear: form.referenceAnimeYear || undefined,
      inspirationRefs: form.inspirationRefs.length > 0 ? form.inspirationRefs : undefined,
      setting: form.setting.trim() || undefined,
      endingVision: form.endingVision.trim() || undefined,
      episodeLengthMinutes: form.episodeLengthMinutes === '' ? undefined : Number(form.episodeLengthMinutes),
      pagesPerChapter: form.pagesPerChapter === '' ? undefined : Number(form.pagesPerChapter),
      seasonCount: form.seasonCount === '' ? undefined : Number(form.seasonCount),
      demographic: (form.demographic || undefined) as (typeof DEMOGRAPHICS)[number] | undefined,
    })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors[String(issue.path[0] ?? 'config')] = issue.message
      }
    }
    setFieldErrors(errors)
    if (!parsed.success || Object.keys(errors).length > 0) return

    // Capturado ANTES do submit: o formulário é limpo no sucesso.
    const chosenBase = animeBaseById(form.animeBase)
    const wantsBaseCast = form.animeBaseCast
    const briefPayload = notes
      ? {
          notesText: notes.combined,
          sourceFiles: notes.files.map((f) => ({ name: f.name, format: f.format, chars: f.chars })),
          analysis,
        }
      : undefined
    createProject.mutate(
      {
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        dir,
        config: parsed.data,
        brief: briefPayload,
      },
      {
        onSuccess: (project) => {
          toast({ kind: 'success', title: `Project “${project.name}” created` })
          openProject.mutate(project.path, {
            onSuccess: () => {
              setView('overview')
              onClose()
              // O ELENCO DA BASE ("personagens somente"): personagens reais
              // criados no projeto, com o descritor visual em inglês que o
              // gerador de imagem lê e a descrição em PT para o autor.
              if (wantsBaseCast && chosenBase && chosenBase.cast.length > 0) {
                void (async () => {
                  let created = 0
                  for (const member of chosenBase.cast) {
                    try {
                      await invoke('characters:create', {
                        input: {
                          name: member.name,
                          role: member.role,
                          appearance: member.appearanceEn,
                          personality: member.personality,
                          bio: member.appearancePt,
                          status: 'DRAFT',
                        },
                      })
                      created += 1
                    } catch {
                      /* um personagem que falha não impede os demais */
                    }
                  }
                  if (created > 0) {
                    toast({
                      kind: 'success',
                      title: tr('Base cast imported'),
                      description: `${created}/${chosenBase.cast.length} — ${chosenBase.label}`,
                    })
                  }
                })()
              }
              setForm({ ...EMPTY_FORM })
              // The AI adapts the author's document into the project.
              if (briefPayload) {
                void invoke('ai:adaptNotes')
                  .then(() =>
                    toast({
                      kind: 'success',
                      title: tr('Building the story from your document'),
                      description: tr('adapt-queued'),
                    }),
                  )
                  .catch(() => {
                    /* the Overview card offers a manual retry */
                  })
              }
            },
            onError: (err) =>
              setServerError(err instanceof MiraiError ? err.message : `Open failed: ${err.message}`),
          })
        },
        onError: (err) =>
          setServerError(err instanceof MiraiError ? err.message : `Create failed: ${err.message}`),
      },
    )
  }

  const busy = createProject.isPending || openProject.isPending

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="New Project"
      description="Mirai creates the full production folder, database, manifest and a curated prompt library — no placeholders."
      width="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={() => (busy ? undefined : onClose())}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy}>
            <Sparkles className="h-4 w-4" /> Create & Open
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2">
          <Label htmlFor="np-name">{tr('Project name')}</Label>
          <Input
            id="np-name"
            placeholder="Sakura Chronicles"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            autoFocus
          />
          <FieldError message={fieldErrors.name} />
        </div>

        <div className="col-span-2">
          <Label htmlFor="np-desc">{tr('Description')}</Label>
          <Textarea
            id="np-desc"
            rows={2}
            placeholder="A yuri romance set in a school of magic — optional, helps the AI later."
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </div>

        {/* ---- Story-notes import + AI analysis (v0.15) ---- */}
        <div className="col-span-2 rounded-lg border border-mirai-border bg-mirai-panel p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              loading={importNotes.isPending}
              onClick={() =>
                importNotes.mutate(undefined, {
                  onSuccess: (result) => {
                    setNotes(result)
                    setAnalysis(null)
                    toast({
                      kind: 'success',
                      title: tr('Notes imported'),
                      description: `${result.files.length} ${tr('files')} · ${result.totalChars.toLocaleString()} ${tr('characters')}`,
                    })
                  },
                  onError: (err) => toast({ kind: 'error', title: tr('Import failed'), description: err.message }),
                })
              }
            >
              {tr('Import story notes…')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!notes}
              loading={analyzeNotes.isPending}
              onClick={runAnalysis}
            >
              {tr('Analyze with AI')}
            </Button>
            <span className="text-[10px] text-mirai-faint">
              .txt · .md · .docx · .odt · .pdf · .zip — {tr('Google Docs exports included')}
            </span>
          </div>
          {notes && (
            <div className="mt-2 space-y-1">
              <p className="text-[10px] font-bold tracking-wider text-mirai-faint uppercase">
                {tr('Imported')} ({notes.files.length})
              </p>
              {notes.files.map((f) => (
                <p key={f.name} className="truncate text-[11px] text-mirai-dim">
                  📄 {f.name} · {f.format} · {f.chars.toLocaleString()} {tr('characters')}
                  {f.truncated && <span className="text-amber-400"> · {tr('truncated')}</span>}
                </p>
              ))}
              {notes.skipped.map((s) => (
                <p key={s.name} className="truncate text-[11px] text-amber-400/80">
                  ⚠ {s.name} — {s.reason}
                </p>
              ))}
            </div>
          )}
          {analysis && (
            <div className="mt-3 space-y-2 rounded-md border border-mirai-border-strong bg-mirai-raise/50 p-2.5">
              <p className="text-[10px] font-bold tracking-wider text-mirai-accent uppercase">
                {tr('AI professional analysis')}
              </p>
              <p className="text-[11px] leading-relaxed text-mirai-dim">{analysis.premise}</p>
              <p className="text-[11px] leading-relaxed text-mirai-dim">
                <span className="font-bold text-mirai-text">{tr('Suggested')}:</span> {analysis.titleSuggestion} ·{' '}
                {analysis.medium} · {analysis.estimatedEpisodes} {tr('episodes')} · {analysis.estimatedSeasons}{' '}
                {tr('seasons')} · {analysis.suggestedAudience}
              </p>
              {analysis.improvements.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold text-mirai-text">{tr('Improvements')}</p>
                  <ul className="mt-0.5 space-y-0.5">
                    {analysis.improvements.slice(0, 6).map((i, idx) => (
                      <li key={idx} className="text-[11px] leading-snug text-mirai-dim">
                        • {i}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {analysis.risks.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold text-mirai-text">{tr('Risks')}</p>
                  <ul className="mt-0.5 space-y-0.5">
                    {analysis.risks.slice(0, 4).map((r, idx) => (
                      <li key={idx} className="text-[11px] leading-snug text-amber-300/90">
                        • {r}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-[11px] leading-relaxed text-mirai-faint">
                <span className="font-bold text-mirai-dim">{tr('Commercial notes')}:</span> {analysis.commercialNotes}
              </p>
              <Button size="sm" variant="outline" onClick={() => applyAnalysis(analysis)}>
                {tr('Apply to form')}
              </Button>
            </div>
          )}
        </div>

        <div>
          <Label htmlFor="np-preset">{tr('Template')}</Label>
          <Select id="np-preset" value={form.presetId} onChange={(e) => applyPreset(e.target.value)}>
            {PROJECT_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label htmlFor="np-medium">{tr('Medium')}</Label>
          <Select id="np-medium" value={form.medium} onChange={(e) => set('medium', e.target.value)}>
            <option value="">{tr('Choose…')}</option>
            {PROJECT_MEDIUMS.map((m) => (
              <option key={m} value={m}>
                {tr(MEDIUM_LABEL[m])}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label htmlFor="np-dir">{tr('Location')}</Label>
          <div className="flex gap-2">
            <Input
              id="np-dir"
              readOnly
              placeholder={health?.projectsDefaultDir ?? tr('Choose folder…')}
              value={form.dir}
              className="cursor-pointer text-mirai-faint"
              onClick={() => void browse()}
            />
            <Button variant="outline" onClick={() => void browse()} className="shrink-0">
              <FolderOpen className="h-4 w-4" /> {tr('Choose folder…')}
            </Button>
          </div>
          <p className="mt-1 truncate text-[10px] text-mirai-faint">
            {form.dir || health?.projectsDefaultDir || ''}
          </p>
          <FieldError message={fieldErrors.dir} />
        </div>

        <div>
          <Label>
            {tr('Base anime')}
            <span className="ml-2 font-normal text-mirai-faint">
              {tr('pick a reference — the AI matches its visual language')}
            </span>
          </Label>
          <Select id="np-anime-base" value={form.animeBase} onChange={(e) => set('animeBase', e.target.value)}>
            {filterAnimeBases(matureEnabled).map((base) => (
              <option key={base.id} value={base.id}>
                {base.label}
              </option>
            ))}
          </Select>
          <p className="mt-1 text-[10px] text-mirai-faint">{animeBaseById(form.animeBase)?.summary}</p>

          {/* ---- o ESTÚDIO e o ANIME de referência (catálogo de estúdios) ---- */}
          <div className="mt-3 rounded-md border border-mirai-line bg-mirai-panel p-2">
            <Label htmlFor="np-ref-studio">
              {tr('Reference studio')}
              <span className="ml-2 font-normal text-mirai-faint">
                {tr('from the studio catalog — 122 studios, 6000+ titles')}
              </span>
            </Label>
            <Select
              id="np-ref-studio"
              value={form.referenceStudioId}
              onChange={(e) => {
                const id = e.target.value
                const studio = studioById(ANIME_STUDIOS, id)
                setForm((f) => ({
                  ...f,
                  referenceStudioId: id,
                  // Trocar de estúdio limpa o anime: o título pertence ao estúdio.
                  referenceAnimeTitle: '',
                  referenceAnimeYear: '',
                  ...(studio?.name && !f.inspirations.includes(studio.name)
                    ? { inspirations: [...f.inspirations, studio.name].slice(0, 3) }
                    : {}),
                }))
              }}
            >
              <option value="">{tr('No studio reference')}</option>
              {ANIME_STUDIOS.filter((s) => s.biography).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {studioTitleCount(s)} {tr('titles')}
                </option>
              ))}
              {ANIME_STUDIOS.filter((s) => !s.biography).length > 0 && (
                <option disabled>
                  ── {ANIME_STUDIOS.filter((s) => !s.biography).length} {tr('more studios (filmography only)')} ──
                </option>
              )}
            </Select>

            {form.referenceStudioId && (
              <>
                <Label htmlFor="np-ref-anime" className="mt-2">
                  {tr('Reference anime')}
                  <span className="ml-2 font-normal text-mirai-faint">
                    {tr('the title that guides the art')}
                  </span>
                </Label>
                <Select
                  id="np-ref-anime"
                  value={form.referenceAnimeTitle}
                  onChange={(e) => {
                    const title = e.target.value
                    const hit = studioTvTitles(studioById(ANIME_STUDIOS, form.referenceStudioId)!).find(
                      (tt) => tt.title === title,
                    )
                    setForm((f) => ({ ...f, referenceAnimeTitle: title, referenceAnimeYear: hit?.year ?? '' }))
                  }}
                >
                  <option value="">{tr('Pick a title…')}</option>
                  {studioTvTitles(studioById(ANIME_STUDIOS, form.referenceStudioId)!).map((tt, i) => (
                    <option key={`${tt.title}-${i}`} value={tt.title}>
                      {tt.year ? `${tt.year} — ` : ''}
                      {tt.title}
                    </option>
                  ))}
                </Select>
                <p className="mt-1 text-[10px] text-mirai-faint">
                  {form.referenceAnimeTitle
                    ? `${tr('The AI will match')} ${form.referenceAnimeTitle}${form.referenceAnimeYear ? ` (${form.referenceAnimeYear})` : ''} — ${tr('line quality, palette, shading and framing')}.`
                    : tr('Pick a title from this studio to lock the visual reference.')}
                </p>
              </>
            )}
          </div>

          {(animeBaseById(form.animeBase)?.cast.length ?? 0) > 0 && (
            <label className="mt-2 flex cursor-pointer items-start gap-2 rounded-md border border-mirai-line bg-mirai-panel p-2">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={form.animeBaseCast}
                onChange={(e) => setForm((f) => ({ ...f, animeBaseCast: e.target.checked }))}
              />
              <span className="text-[11px] text-mirai-dim">
                {tr('Import the base cast (characters only)')}
                <span className="mt-0.5 block text-[10px] text-mirai-faint">
                  {tr('Your story, their characters — created in the project with ready-made visual descriptors.')}
                </span>
              </span>
            </label>
          )}
        </div>

        <div>
          <Label htmlFor="np-title">{tr('Work title')}</Label>
          <Input
            id="np-title"
            placeholder="Sakura Chronicles"
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
          />
          <FieldError message={fieldErrors.title} />
        </div>

        <div>
          <Label htmlFor="np-genre">{tr('Genre (free text)')}</Label>
          <Input
            id="np-genre"
            placeholder="Romance, Fantasy, Drama"
            value={form.genre}
            onChange={(e) => set('genre', e.target.value)}
          />
        </div>

        <div>
          <Label>
            Anime genres
            <span className="ml-2 font-normal text-mirai-faint">
              tap to tag — Isekai, Ecchi, Psychological… (max 12)
            </span>
          </Label>
          <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-md border border-mirai-border bg-mirai-panel p-2">
            {filterGenres(ANIME_GENRES, matureEnabled).map((genre) => {
              const active = form.genres.includes(genre)
              const hot = HOT_GENRES.has(genre)
              return (
                <button
                  key={genre}
                  type="button"
                  onClick={() =>
                    setForm((f) => {
                      const genres = toggleGenre(f.genres, genre)
                      // Auto-rate 18+ when a mature genre is picked with Mature Mode on.
                      const autoRating =
                        matureEnabled && genres.some(isMatureGenre) && f.contentRating !== '18+'
                          ? '18+'
                          : f.contentRating
                      return { ...f, genres, contentRating: autoRating }
                    })
                  }
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? hot
                        ? 'border-mirai-accent/40 bg-mirai-accent/15 text-mirai-accent'
                        : 'border-mirai-accent-2/40 bg-mirai-accent-2/15 text-mirai-accent-2'
                      : 'border-mirai-border-strong bg-mirai-raise text-mirai-faint hover:text-mirai-dim'
                  }`}
                >
                  {genre}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <Label htmlFor="np-lang">{tr('Language')}</Label>
          <Select id="np-lang" value={form.language} onChange={(e) => set('language', e.target.value)}>
            {LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label htmlFor="np-eps">{tr('Episodes')}</Label>
          <Input
            id="np-eps"
            inputMode="numeric"
            placeholder="12"
            value={form.episodeCount}
            onChange={(e) => set('episodeCount', e.target.value)}
          />
          <FieldError message={fieldErrors.episodeCount} />
        </div>

        <div>
          <Label htmlFor="np-aspect">{tr('Aspect ratio')}</Label>
          <Select
            id="np-aspect"
            value={form.aspectRatio}
            onChange={(e) => set('aspectRatio', e.target.value)}
          >
            {ASPECT_RATIOS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label htmlFor="np-quality">
            {tr('Anime definition')}
            <span className="ml-2 font-normal text-mirai-faint">{tr('resolution + image polish')}</span>
          </Label>
          <Select
            id="np-quality"
            value={form.qualityPreset}
            onChange={(e) => {
              const q = qualityPresetById(e.target.value)
              setForm((f) => ({
                ...f,
                qualityPreset: q.id,
                // A definição escolhida ajusta a resolução e o FPS de verdade.
                resolution:
                  Object.entries(RESOLUTIONS).find(([, r]) => r.width === q.width && r.height === q.height)?.[0] ??
                  f.resolution,
                fps: String(q.fps),
              }))
            }}
          >
            {ANIME_QUALITY_PRESETS.map((q) => (
              <option key={q.id} value={q.id}>
                {q.label}
              </option>
            ))}
          </Select>
          <p className="mt-1 text-[10px] text-mirai-faint">{qualityPresetById(form.qualityPreset).summary}</p>
        </div>

        <div>
          <Label htmlFor="np-res">{tr('Resolution')}</Label>
          <Select
            id="np-res"
            value={form.resolution}
            onChange={(e) => set('resolution', e.target.value)}
          >
            {Object.keys(RESOLUTIONS).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label htmlFor="np-fps">{tr('FPS')}</Label>
          <Select id="np-fps" value={form.fps} onChange={(e) => set('fps', e.target.value)}>
            {FPS_OPTIONS.map((f) => (
              <option key={f} value={String(f)}>
                {f}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label htmlFor="np-rating">
            Content rating
            {form.contentRating === '18+' && (
              <span className="ml-2 font-bold text-mirai-danger">{tr('18+ — adult content enabled for this production')}</span>
            )}
          </Label>
          <Select id="np-rating" value={form.contentRating} onChange={(e) => set('contentRating', e.target.value)}>
            {CONTENT_RATINGS.map((r) => (
              <option key={r} value={r}>
                {r === 'ALL' ? tr('All ages') : r === '18+' ? tr('18+ — adults only (Mature Mode)') : r}
              </option>
            ))}
          </Select>
          <FieldError message={fieldErrors.config} />
          {matureEnabled && form.genres.some(isMatureGenre) && (
            <p className="mt-1 text-[10px] font-semibold text-mirai-danger">
              {tr('Mature genre selected — rating locked to 18+ by the adults-only policy.')}
            </p>
          )}
        </div>

        {/* ---- v0.18+: the complete author brief — ALL OPTIONAL, collapsible ---- */}
        <div className="col-span-2 mt-2 border-t border-mirai-border pt-3">
          <button
            type="button"
            className="flex w-full items-center justify-between text-left"
            onClick={() => setBriefOpen((v) => !v)}
          >
            <span className="text-[10px] font-bold tracking-[0.16em] text-mirai-faint uppercase">
              {tr('Author brief — optional, powers the AI')}
              <span className="ml-2 font-normal normal-case">({tr('all fields optional')})</span>
            </span>
            <span className="text-[10px] font-bold text-mirai-dim">{briefOpen ? '▾' : '▸'}</span>
          </button>
          {briefOpen && (
          <>
          <div className="mt-3 grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="np-seasons">{tr('Seasons planned for the IP')}</Label>
              <Input
                id="np-seasons"
                inputMode="numeric"
                placeholder={tr('e.g. 2 · 4 — how many seasons/arcs the whole IP plans')}
                value={form.seasonCount}
                onChange={(e) => set('seasonCount', e.target.value)}
              />
              <p className="mt-0.5 text-[10px] text-mirai-faint">
                {tr('A temporada 1 fecha seu arco e semeia o grande arco da IP.')}
              </p>
            </div>
            <div>
              <Label htmlFor="np-demo">{tr('Demographic')}</Label>
              <Select id="np-demo" value={form.demographic} onChange={(e) => set('demographic', e.target.value)}>
                <option value="">{tr('Choose…')}</option>
                {DEMOGRAPHICS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="np-audience">{tr('Target audience')}</Label>
              <Input
                id="np-audience"
                placeholder={tr('e.g. shounen 14-19 · seinen adults · josei 25+')}
                value={form.targetAudience}
                onChange={(e) => set('targetAudience', e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="np-inspirations">{tr('References & inspirations')}</Label>
              <Input
                id="np-inspirations"
                placeholder={tr('e.g. Mushishi x Violet Evergarden')}
                value={form.inspirations}
                onChange={(e) => set('inspirations', e.target.value)}
              />
            </div>

            {/* O seletor de inspirações: a escolha vai para o PROMPT DE
                IMAGEM (buildImagePrompt), então ela muda o quadro gerado —
                não é só um campo de texto que o gerador ignora. */}
            <div>
              <Label>
                {tr('Inspirations for the AI')}
                <span className="ml-2 font-normal text-mirai-faint">
                  {tr('tap to pick — the AI orients itself by these choices')}
                </span>
              </Label>
              <div className="mt-1 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-md border border-mirai-line bg-mirai-panel p-2">
                {filterInspirations(matureEnabled).map((preset) => {
                  const active = form.inspirationRefs.includes(preset.id)
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.direction}
                      onClick={() =>
                        setForm((f) => {
                          const selected = f.inspirationRefs
                          const next = selected.includes(preset.id)
                            ? selected.filter((id) => id !== preset.id)
                            : selected.length >= 20
                              ? selected
                              : [...selected, preset.id]
                          return { ...f, inspirationRefs: next }
                        })
                      }
                      className={`rounded-full border px-2.5 py-1 text-[10px] transition-all duration-[var(--motion-ms)] ${
                        active
                          ? 'border-mirai-accent bg-mirai-accent/15 text-mirai-accent'
                          : 'border-mirai-line bg-mirai-bg text-mirai-dim hover:border-mirai-accent/40 hover:text-mirai-text'
                      }`}
                    >
                      {preset.mature ? '18+ ' : ''}{preset.label}
                    </button>
                  )
                })}
              </div>
              {form.inspirationRefs.length > 0 && (
                <p className="mt-1 text-[10px] text-mirai-faint">
                  {form.inspirationRefs.length} {tr('inspirations selected — they steer the generated frames')}
                </p>
              )}
            </div>
            <div className="col-span-2">
              <Label htmlFor="np-setting">{tr('World & era')}</Label>
              <Input
                id="np-setting"
                placeholder={tr('e.g. Taishō-era Kyoto with spirit telegraphy')}
                value={form.setting}
                onChange={(e) => set('setting', e.target.value)}
              />
            </div>
            <div className="col-span-2">
              <Label htmlFor="np-ending">{tr('Ending vision')}</Label>
              <Textarea
                id="np-ending"
                rows={2}
                placeholder={tr('Where the story lands — the ending you are building toward')}
                value={form.endingVision}
                onChange={(e) => set('endingVision', e.target.value)}
              />
            </div>
            {form.medium === 'MANGA' || form.medium === 'WEBTOON' ? (
              <div>
                <Label htmlFor="np-pages">{tr('Pages per chapter')}</Label>
                <Input
                  id="np-pages"
                  inputMode="numeric"
                  placeholder="40"
                  value={form.pagesPerChapter}
                  onChange={(e) => set('pagesPerChapter', e.target.value)}
                />
              </div>
            ) : (
              <div>
                <Label htmlFor="np-eplen">{tr('Minutes per episode')}</Label>
                <Input
                  id="np-eplen"
                  inputMode="numeric"
                  placeholder="22"
                  value={form.episodeLengthMinutes}
                  onChange={(e) => set('episodeLengthMinutes', e.target.value)}
                />
              </div>
            )}
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-mirai-faint">
            {tr('brief-hint')}
          </p>
          </>
          )}
        </div>

        {serverError && (
          <div className="col-span-2 rounded-md border border-mirai-danger/30 bg-mirai-danger/10 px-3 py-2 text-xs text-mirai-danger">
            {serverError}
          </div>
        )}
        {busy && (
          <p className="col-span-2 flex items-center gap-2 text-xs text-mirai-dim">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Creating project on disk…
          </p>
        )}
      </div>
    </Modal>
  )
}
