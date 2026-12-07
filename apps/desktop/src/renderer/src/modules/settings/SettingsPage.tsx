/**
 * Settings — General, AI (OpenRouter credentials + live model catalog),
 * appearance, shortcuts reference.
 */
import { useEffect, useState } from 'react'
import { RefreshCw, Save, Search } from 'lucide-react'
import { MiraiError, type AppSettings } from '@mirai/shared'
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_ACTIONS,
  actionsBoundTo,
  effectiveShortcuts,
  isValidCombo,
  prettyCombo,
} from '@mirai/shared'
import { comboFromEvent } from '../../lib/shortcuts'
import { cn } from '../../lib/utils'
import { useT } from '../../lib/i18n'
import { ContentCard } from './ContentCard'
import { ProfileCard } from './ProfileCard'
import { MotionCard } from './MotionCard'
import { TtsVoiceCard } from './TtsVoiceCard'
import { SyncCard } from './SyncCard'
import { LocalGpuPanel } from './LocalGpuPanel'
import { KaggleGpuCard } from './KaggleGpuCard'
import { Badge, Button, Card, Input, Label, SectionTitle, Select, Spinner } from '../../system/ui'
import { ErrorState } from '../../system/EmptyState'
import { Kbd } from '../../system/ui'
import {
  useSettings,
  useUpdateSettings,
  useCredentialsStatus,
  useSetCredential,
  useClearCredential,
  useAiModels,
  useAiStatus,
  useAiUsage,
} from '../../lib/queries'
import { toast } from '../../store/appStore'

export function SettingsPage() {
  const tr = useT()
  const { data: settings, isLoading, isError, error, refetch } = useSettings()

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner className="h-6 w-6" />
      </div>
    )
  }
  if (isError || !settings) {
    return (
      <ErrorState
        title="Settings failed to load"
        message={error instanceof MiraiError ? error.message : 'Unknown error'}
        onRetry={() => void refetch()}
      />
    )
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-8 py-10">
      <h1 className="mb-8 font-display text-2xl font-bold text-mirai-text">{tr('Settings')}</h1>
      <div className="space-y-6">
        <ProfileCard />
        <MotionCard />
        <GeneralCard settings={settings} />
        <ProvidersCard />
        <ContentCard />
        <ShortcutsCard />
      </div>
    </div>
  )
}

function GeneralCard({ settings }: { settings: AppSettings }) {
  const tr = useT()
  const update = useUpdateSettings()
  const [locale, setLocale] = useState<string>(settings.general.locale)
  const [autosave, setAutosave] = useState(String(settings.general.autosaveIntervalMs))
  const [confirmDestructive, setConfirmDestructive] = useState(settings.general.confirmDestructive)
  const [density, setDensity] = useState(settings.appearance.density)
  const [uiScale, setUiScale] = useState(String(settings.appearance.uiScale ?? 1))
  const [autoFit, setAutoFit] = useState(settings.appearance.autoFit ?? true)
  const [theme, setTheme] = useState(settings.appearance.theme)
  const [customAccent, setCustomAccent] = useState(settings.appearance.customAccent ?? '#f472b6')

  // Live preview: apply the chosen theme instantly while picking.
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    if (theme === 'custom' && /^#[0-9a-fA-F]{6}$/.test(customAccent)) {
      document.documentElement.style.setProperty('--accent', customAccent)
      document.documentElement.style.setProperty('--accent-2', `color-mix(in srgb, ${customAccent} 55%, #a78bfa)`)
      document.documentElement.style.setProperty('--accent-3', `color-mix(in srgb, ${customAccent} 35%, #22d3ee)`)
    } else {
      document.documentElement.style.removeProperty('--accent')
      document.documentElement.style.removeProperty('--accent-2')
      document.documentElement.style.removeProperty('--accent-3')
    }
  }, [theme, customAccent])

  const save = () =>
    update.mutate(
      {
        general: {
          locale: locale as AppSettings['general']['locale'],
          autosaveIntervalMs: Number(autosave) || 5000,
          confirmDestructive,
        },
        appearance: {
          ...settings.appearance,
          theme,
          customAccent: theme === 'custom' ? customAccent : null,
          density: density as AppSettings['appearance']['density'],
          uiScale: Number(uiScale) || 1,
          autoFit,
        },
      },
      {
        onSuccess: () => toast({ kind: 'success', title: tr('Settings saved') }),
        onError: (err) => toast({ kind: 'error', title: 'Save failed', description: err.message }),
      },
    )

  return (
    <Card className="p-5">
      <SectionTitle>{tr('General')}</SectionTitle>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label htmlFor="st-locale">{tr('Interface language')}</Label>
          <Select id="st-locale" value={locale} onChange={(e) => setLocale(e.target.value)}>
            <option value="en">English</option>
            <option value="pt-BR">Português (BR)</option>
            <option value="ja">日本語</option>
          </Select>
        </div>
        <div>
          <Label htmlFor="st-autosave">{tr('Autosave interval (ms)')}</Label>
          <Input
            id="st-autosave"
            inputMode="numeric"
            value={autosave}
            onChange={(e) => setAutosave(e.target.value)}
          />
          <p className="mt-1 text-[10px] text-mirai-faint">Editors autosave draft state (Story Bible today, more in Phase 1+).</p>
        </div>
        <div className="col-span-2">
          <Label>{tr('Theme')}</Label>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            {(
              [
                { id: 'dark', label: 'Cinematic Dark', base: '#0a0c10', accent: '#f472b6' },
                { id: 'black', label: 'Preto (OLED)', base: '#000000', accent: '#f472b6' },
                { id: 'light', label: 'Branco', base: '#f4f5f8', accent: '#d6337c' },
                { id: 'sakura', label: 'Sakura', base: '#120a10', accent: '#fb7fbd' },
                { id: 'custom', label: 'Personalizado', base: '#0a0c10', accent: customAccent },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className={cn(
                  'flex flex-col gap-2 rounded-lg border p-2 text-left transition-colors',
                  theme === t.id
                    ? 'border-mirai-accent bg-mirai-hover'
                    : 'border-mirai-border bg-mirai-panel hover:border-mirai-border-strong',
                )}
              >
                <span
                  className="flex h-10 items-center justify-center rounded-md border border-black/10"
                  style={{ background: t.base }}
                >
                  <span className="h-4 w-10 rounded-full" style={{ background: t.accent }} />
                </span>
                <span className="text-[10px] font-bold text-mirai-text">{t.label}</span>
              </button>
            ))}
          </div>
          {theme === 'custom' && (
            <div className="mt-2 flex items-center gap-2">
              <input
                type="color"
                value={customAccent}
                onChange={(e) => setCustomAccent(e.target.value)}
                className="h-8 w-12 cursor-pointer rounded border border-mirai-border bg-mirai-panel"
                aria-label={tr('Custom accent color')}
              />
              <code className="rounded bg-mirai-hover px-2 py-1 text-[11px] text-mirai-dim">{customAccent}</code>
              <span className="text-[10px] text-mirai-faint">{tr('Pick the accent color of your studio.')}</span>
            </div>
          )}
        </div>
        <div>
          <Label htmlFor="st-density">{tr('Interface density')}</Label>
          <Select id="st-density" value={density} onChange={(e) => setDensity(e.target.value as 'comfortable' | 'compact')}>
            <option value="comfortable">{tr('Comfortable')}</option>
            <option value="compact">{tr('Compact (smaller text & spacing)')}</option>
          </Select>
        </div>
        <div>
          <Label htmlFor="st-scale">{tr('UI scale')}</Label>
          <Select id="st-scale" value={uiScale} onChange={(e) => setUiScale(e.target.value)}>
            <option value="0.85">{tr('85% — small screens')}</option>
            <option value="1">{tr('100% — default')}</option>
            <option value="1.1">{tr('110%')}</option>
            <option value="1.25">{tr('125% — large screens')}</option>
            <option value="1.4">{tr('140% — reading comfort')}</option>
          </Select>
          <p className="mt-1 text-[10px] text-mirai-faint">Rescales the entire interface — the window adapts to any screen size.</p>
        </div>
        <div className="col-span-2 flex items-center justify-between rounded-lg border border-mirai-border bg-mirai-panel px-4 py-3">
          <div>
            <p className="text-xs font-semibold text-mirai-text">{tr('Auto-fit small screens')}</p>
            <p className="text-[11px] text-mirai-dim">
              {tr('The interface shrinks itself automatically on short windows — recommended ON. Uncheck if you prefer the fixed scale above.')}
            </p>
          </div>
          <Button
            size="sm"
            variant={autoFit ? 'primary' : 'outline'}
            onClick={() => setAutoFit((v) => !v)}
          >
            {autoFit ? tr('ON') : tr('OFF')}
          </Button>
        </div>
        <div className="col-span-2 flex items-center justify-between rounded-lg border border-mirai-border bg-mirai-panel px-4 py-3">
          <div>
            <p className="text-xs font-semibold text-mirai-text">{tr('Confirm destructive actions')}</p>
            <p className="text-[11px] text-mirai-dim">{tr('Ask before anything irreversible.')}</p>
          </div>
          <Button
            size="sm"
            variant={confirmDestructive ? 'outline' : 'ghost'}
            onClick={() => setConfirmDestructive((v) => !v)}
          >
            {confirmDestructive ? 'On' : 'Off'}
          </Button>
        </div>
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="primary" loading={update.isPending} onClick={save}>
          <Save className="h-4 w-4" /> {tr('Save Settings')}
        </Button>
      </div>
    </Card>
  )
}

function ProvidersCard() {
  const { data: credentials, isLoading } = useCredentialsStatus()
  const { data: aiStatus } = useAiStatus()
  const { data: settings } = useSettings()
  const updateSettings = useUpdateSettings()
  const setCredential = useSetCredential()
  const clearCredential = useClearCredential()
  const { data: models, isLoading: modelsLoading, refetch: refetchModels } = useAiModels()

  const [openrouterKey, setOpenrouterKey] = useState('')
  const [nvidiaKey, setNvidiaKey] = useState('')
  const [imageKey, setImageKey] = useState('')
  const [nvidiaModel, setNvidiaModel] = useState(settings?.ai.nvidia.model ?? 'z-ai/glm-5.3-flash')
  const [imageBaseUrl, setImageBaseUrl] = useState(settings?.ai.image.baseUrl ?? '')
  const [imageModel, setImageModel] = useState(settings?.ai.image.model ?? '')
  const [imageSize, setImageSize] = useState(settings?.ai.image.size ?? '1344x768')
  const [videoKey, setVideoKey] = useState('')
  const [videoBaseUrl, setVideoBaseUrl] = useState(settings?.ai.video.baseUrl ?? '')
  const [videoModel, setVideoModel] = useState(settings?.ai.video.model ?? '')
  const [videoUseRef, setVideoUseRef] = useState(settings?.ai.video.useReferenceFrame ?? true)
  // The LOCAL GPU backend (Automatic1111 / ComfyUI) — the zero-cost anime path.
  const [localImageUrl, setLocalImageUrl] = useState(settings?.ai.image.local?.baseUrl ?? 'http://127.0.0.1:7860')
  const [localCheckpoint, setLocalCheckpoint] = useState(settings?.ai.image.local?.checkpoint ?? '')
  const [localImageSteps, setLocalImageSteps] = useState(settings?.ai.image.local?.steps ?? 28)
  const [localImageCfg, setLocalImageCfg] = useState(settings?.ai.image.local?.cfgScale ?? 7)
  const [localImageSampler, setLocalImageSampler] = useState(settings?.ai.image.local?.samplerName ?? 'DPM++ 2M Karras')
  const [localVideoUrl, setLocalVideoUrl] = useState(settings?.ai.video.local?.baseUrl ?? 'http://127.0.0.1:8188')
  const [localWorkflow, setLocalWorkflow] = useState(settings?.ai.video.local?.workflowJson ?? '')
  const [ttsKey, setTtsKey] = useState('')
  const [ttsBaseUrl, setTtsBaseUrl] = useState(settings?.ai.tts?.baseUrl ?? '')
  const [ttsModel, setTtsModel] = useState(settings?.ai.tts?.model ?? '')
  const [ttsVoice, setTtsVoice] = useState(settings?.ai.tts?.voice ?? '')

  useEffect(() => {
    if (settings) {
      setNvidiaModel(settings.ai.nvidia.model)
      setImageBaseUrl(settings.ai.image.baseUrl ?? '')
      setImageModel(settings.ai.image.model ?? '')
      setImageSize(settings.ai.image.size)
      setVideoBaseUrl(settings.ai.video.baseUrl ?? '')
      setVideoModel(settings.ai.video.model ?? '')
      setVideoUseRef(settings.ai.video.useReferenceFrame ?? true)
      setTtsBaseUrl(settings.ai.tts?.baseUrl ?? '')
      setTtsModel(settings.ai.tts?.model ?? '')
      setTtsVoice(settings.ai.tts?.voice ?? '')
    }
  }, [settings?.ai.nvidia.model, settings?.ai.nvidia.baseUrl, settings?.ai.image.baseUrl, settings?.ai.image.model, settings?.ai.image.size, settings?.ai.video.baseUrl, settings?.ai.video.model, settings?.ai.video.useReferenceFrame, settings?.ai.tts?.baseUrl, settings?.ai.tts?.model, settings?.ai.tts?.voice]) // eslint-disable-line react-hooks/exhaustive-deps

  const cred = (key: string) => credentials?.find((c) => c.key === key)

  const saveKey = (key: 'openrouter' | 'nvidia' | 'image' | 'videogen' | 'tts', value: string, clear: () => void) => {
    if (!value.trim()) {
      toast({ kind: 'warning', title: 'Paste the key first' })
      return
    }
    setCredential.mutate(
      { key, value: value.trim() },
      {
        onSuccess: (secure) => {
          clear()
          toast({
            kind: secure ? 'success' : 'warning',
            title: `${key === 'nvidia' ? 'NVIDIA' : key === 'image' ? 'Image provider' : key === 'videogen' ? 'Video provider' : key === 'tts' ? 'Voice provider' : 'OpenRouter'} key stored`,
            description: secure
              ? 'Encrypted with your OS keychain.'
              : 'Stored WITHOUT encryption — OS secure storage unavailable.',
          })
        },
        onError: (err) => toast({ kind: 'error', title: 'Failed to store key', description: err.message }),
      },
    )
  }

  const { data: usage } = useAiUsage()
  const [fallbackModel, setFallbackModel] = useState(settings?.ai.fallbackModel ?? '')

  const saveProviderPrefs = (patch: Record<string, unknown>) => {
    if (!settings) return
    updateSettings.mutate(
      { ai: { ...settings.ai, ...patch } },
      {
        onSuccess: () => toast({ kind: 'success', title: 'Provider preferences saved' }),
        onError: (err) => toast({ kind: 'error', title: 'Save failed', description: err.message }),
      },
    )
  }

  return (
    <Card className="p-5">
      <SectionTitle
        right={
          isLoading ? (
            <Spinner className="h-4 w-4" />
          ) : (
            <Badge tone={aiStatus?.configured ? 'success' : 'neutral'}>
              {aiStatus ? `chat: ${aiStatus.provider}` : 'not configured'}
            </Badge>
          )
        }
      >
        Providers
      </SectionTitle>

      {/* -------------------------------------------- chat provider choice */}
      <p className="mb-3 text-xs leading-relaxed text-mirai-dim">
        Choose who powers chat, screenplay drafting and future text agents. Both are
        OpenAI-compatible; keys are encrypted and never leave this machine except to call the
        provider you pick.
      </p>
      <div className="mb-4 grid grid-cols-2 gap-3">
        <button
          onClick={() => saveProviderPrefs({ chatProvider: 'openrouter' })}
          className={`rounded-lg border p-3 text-left transition-colors ${
            settings?.ai.chatProvider === 'openrouter'
              ? 'border-mirai-accent/40 bg-mirai-accent/10'
              : 'border-mirai-border bg-mirai-panel hover:border-mirai-border-strong'
          }`}
        >
          <p className="text-xs font-semibold text-mirai-text">OpenRouter</p>
          <p className="mt-0.5 text-[10px] text-mirai-faint">many models, free-tier discovery</p>
          <p className="mt-1 text-[10px] text-mirai-accent-3">
            {cred('openrouter')?.configured ? 'key stored' : 'no key'}
          </p>
        </button>
        <button
          onClick={() => saveProviderPrefs({ chatProvider: 'nvidia' })}
          className={`rounded-lg border p-3 text-left transition-colors ${
            settings?.ai.chatProvider === 'nvidia'
              ? 'border-mirai-success/40 bg-mirai-success/10'
              : 'border-mirai-border bg-mirai-panel hover:border-mirai-border-strong'
          }`}
        >
          <p className="text-xs font-semibold text-mirai-text">NVIDIA NIM (GLM)</p>
          <p className="mt-0.5 text-[10px] text-mirai-faint">your NVIDIA endpoint & GLM model</p>
          <p className="mt-1 text-[10px] text-mirai-accent-3">
            {cred('nvidia')?.configured ? 'key stored' : 'no key'}
          </p>
        </button>
      </div>

      {/* -------------------------------------------------- provider blocks */}
      <div className="space-y-5">
        {/* OpenRouter */}
        <div className="rounded-lg border border-mirai-border bg-mirai-panel p-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold text-mirai-text">OpenRouter key</p>
            {cred('openrouter')?.configured && (
              <Button
                size="sm"
                variant="ghost"
                loading={clearCredential.isPending}
                onClick={() =>
                  clearCredential.mutate('openrouter', {
                    onSuccess: () => toast({ kind: 'success', title: 'Key removed' }),
                  })
                }
              >
                Remove
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Input
              type="password"
              placeholder={cred('openrouter')?.configured ? 'Replace stored key…' : 'sk-or-v1-…'}
              value={openrouterKey}
              onChange={(e) => setOpenrouterKey(e.target.value)}
            />
            <Button
              variant="primary"
              className="shrink-0"
              loading={setCredential.isPending}
              onClick={() => saveKey('openrouter', openrouterKey, () => setOpenrouterKey(''))}
            >
              Save
            </Button>
          </div>
          {settings?.ai.chatProvider === 'openrouter' && (
            <div className="mt-3">
              <Label htmlFor="pv-ormodel">Default model</Label>
              <Select
                id="pv-ormodel"
                className="h-8 text-xs"
                value={settings.ai.defaultModel ?? ''}
                onChange={(e) => saveProviderPrefs({ defaultModel: e.target.value || undefined })}
                disabled={modelsLoading}
              >
                <option value="">{modelsLoading ? 'Loading catalog…' : '— choose a model —'}</option>
                {(models?.models ?? [])
                  .slice()
                  .sort((a, b) => Number(b.isFree) - Number(a.isFree) || a.id.localeCompare(b.id))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.isFree ? 'FREE · ' : ''}
                      {m.id}
                      {m.contextLength ? ` · ${Math.round(m.contextLength / 1000)}k` : ''}
                    </option>
                  ))}
              </Select>
              <div className="mt-1.5 flex items-center justify-between">
                <p className="text-[10px] text-mirai-faint">
                  {models
                    ? `${models.models.length} models · ${models.models.filter((m) => m.isFree).length} free · ${models.cached ? 'cached' : 'live'}`
                    : 'catalog needs connection'}
                </p>
                <Button size="sm" variant="ghost" loading={modelsLoading} onClick={() => void refetchModels()}>
                  <RefreshCw className="h-3 w-3" /> Refresh
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* NVIDIA NIM (GLM) */}
        <div className="rounded-lg border border-mirai-border bg-mirai-panel p-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold text-mirai-text">
              NVIDIA NIM key
              <span className="ml-2 font-normal text-mirai-faint">build.nvidia.com</span>
            </p>
            {cred('nvidia')?.configured && (
              <Button
                size="sm"
                variant="ghost"
                loading={clearCredential.isPending}
                onClick={() =>
                  clearCredential.mutate('nvidia', {
                    onSuccess: () => toast({ kind: 'success', title: 'Key removed' }),
                  })
                }
              >
                Remove
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Input
              type="password"
              placeholder="nvapi-…"
              value={nvidiaKey}
              onChange={(e) => setNvidiaKey(e.target.value)}
            />
            <Button
              variant="primary"
              className="shrink-0"
              loading={setCredential.isPending}
              onClick={() => saveKey('nvidia', nvidiaKey, () => setNvidiaKey(''))}
            >
              Save
            </Button>
          </div>
          {settings?.ai.chatProvider === 'nvidia' && (
            <div className="mt-3">
              <Label htmlFor="pv-glmodel">
                GLM model id
                <span className="ml-1 font-normal text-mirai-faint">(NVIDIA catalog id)</span>
              </Label>
              <div className="flex gap-2">
                <Input
                  id="pv-glmodel"
                  className="h-8 text-xs"
                  value={nvidiaModel}
                  onChange={(e) => setNvidiaModel(e.target.value)}
                  placeholder="z-ai/glm-5.3-flash"
                />
                <Button
                  size="sm"
                  variant="primary"
                  className="shrink-0"
                  loading={updateSettings.isPending}
                  disabled={nvidiaModel.trim() === (settings?.ai.nvidia.model ?? '')}
                  onClick={() => saveProviderPrefs({ nvidia: { ...settings!.ai.nvidia, model: nvidiaModel.trim() } })}
                >
                  Save
                </Button>
              </div>
              <p className="mt-1 text-[10px] text-mirai-faint">
                Endpoint: {settings?.ai.nvidia.baseUrl}
              </p>
            </div>
          )}
        </div>

        {/* Image provider */}
        <div className="rounded-lg border border-mirai-border bg-mirai-panel p-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold text-mirai-text">
              Image provider
              <span className="ml-2 font-normal text-mirai-faint">OpenAI Images-compatible</span>
            </p>
            <Badge tone={aiStatus?.imageConfigured ? 'success' : 'neutral'}>
              {aiStatus?.imageConfigured ? 'ready' : 'not set'}
            </Badge>
          </div>
          <p className="mb-2 text-[11px] leading-relaxed text-mirai-dim">
            Any endpoint speaking <code>POST /images/generations</code> (b64 response) — NVIDIA
            hosted diffusion models, local bridges, any compatible service you own. Generation
            bakes in your Style Bible + shot camera for studio consistency.
          </p>
          <div className="flex gap-2">
            <Input
              type="password"
              placeholder={cred('image')?.configured ? 'Replace image provider key…' : 'API key'}
              value={imageKey}
              onChange={(e) => setImageKey(e.target.value)}
            />
            <Button
              variant="primary"
              className="shrink-0"
              loading={setCredential.isPending}
              onClick={() => saveKey('image', imageKey, () => setImageKey(''))}
            >
              Save
            </Button>
          </div>
          <div className="mt-3 grid grid-cols-[1fr_170px_110px_auto] gap-2">
            <div>
              <Label htmlFor="pv-imgbase">Base URL</Label>
              <Input
                id="pv-imgbase"
                className="h-8 text-xs"
                placeholder="https://…/v1"
                value={imageBaseUrl}
                onChange={(e) => setImageBaseUrl(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="pv-imgmodel">Model</Label>
              <Input
                id="pv-imgmodel"
                className="h-8 text-xs"
                placeholder="sd3.5 / flux / …"
                value={imageModel}
                onChange={(e) => setImageModel(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="pv-imgsize">Size</Label>
              <Select
                id="pv-imgsize"
                className="h-8 text-xs"
                value={imageSize}
                onChange={(e) => setImageSize(e.target.value)}
              >
                <option value="1344x768">1344×768</option>
                <option value="1024x1024">1024×1024</option>
                <option value="768x1344">768×1344</option>
              </Select>
            </div>
            <div className="flex items-end">
              <Button
                size="sm"
                variant="primary"
                loading={updateSettings.isPending}
                disabled={!imageBaseUrl.trim() || !imageModel.trim()}
                onClick={() =>
                  saveProviderPrefs({
                    image: {
                      baseUrl: imageBaseUrl.trim(),
                      model: imageModel.trim(),
                      size: imageSize,
                    },
                  })
                }
              >
                Save
              </Button>
            </div>
          </div>
          <p className="mt-1.5 text-[10px] text-mirai-faint">
            All three fields (key, URL, model) enable the “Generate (AI)” button on storyboard shots.
          </p>
          {/* A GPU GRATUITA na nuvem — o caminho de quem não tem GPU própria. */}
          <KaggleGpuCard />

          {/* The user's OWN GPU — configured and diagnosed here, never guessed. */}
          <LocalGpuPanel
            capability="image"
            protocol={settings?.ai.image.protocol ?? 'openai'}
            baseUrl={localImageUrl}
            checkpoint={localCheckpoint}
            onBaseUrlChange={setLocalImageUrl}
            onCheckpointChange={setLocalCheckpoint}
            remoteOptIn={settings?.ai.image.local?.allowRemote === true}
            onRemoteOptInChange={(on) =>
              saveProviderPrefs({
                image: {
                  ...settings!.ai.image,
                  local: { ...settings!.ai.image.local, allowRemote: on },
                },
              })
            }
          />
          {settings?.ai.image.protocol === 'local' && (
            <div className="mt-2 grid grid-cols-[80px_70px_1fr_auto] items-end gap-2">
              <div>
                <Label htmlFor="lg-steps">Steps</Label>
                <Input
                  id="lg-steps"
                  type="number"
                  className="h-8 text-xs"
                  min={4}
                  max={150}
                  value={localImageSteps}
                  onChange={(e) => setLocalImageSteps(Number(e.target.value) || 28)}
                />
              </div>
              <div>
                <Label htmlFor="lg-cfg">CFG</Label>
                <Input
                  id="lg-cfg"
                  type="number"
                  className="h-8 text-xs"
                  min={1}
                  max={30}
                  step={0.5}
                  value={localImageCfg}
                  onChange={(e) => setLocalImageCfg(Number(e.target.value) || 7)}
                />
              </div>
              <div>
                <Label htmlFor="lg-sampler">Sampler</Label>
                <Input
                  id="lg-sampler"
                  className="h-8 text-xs"
                  value={localImageSampler}
                  onChange={(e) => setLocalImageSampler(e.target.value)}
                />
              </div>
              <Button
                size="sm"
                variant="primary"
                loading={updateSettings.isPending}
                onClick={() =>
                  saveProviderPrefs({
                    image: {
                      ...settings!.ai.image,
                      protocol: 'local',
                      local: {
                        ...settings!.ai.image.local,
                        baseUrl: localImageUrl.trim(),
                        checkpoint: localCheckpoint,
                        allowRemote: settings!.ai.image.local?.allowRemote === true,
                        steps: localImageSteps,
                        cfgScale: localImageCfg,
                        samplerName: localImageSampler.trim() || 'DPM++ 2M Karras',
                      },
                    },
                  })
                }
              >
                Save
              </Button>
            </div>
          )}
        </div>

        {/* Video provider (image-to-video — the AI-anime motion piece) */}
        <div className="rounded-lg border border-mirai-border bg-mirai-panel p-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold text-mirai-text">
              Video provider
              <span className="ml-2 font-normal text-mirai-faint">image-to-video — animates your frames</span>
            </p>
            <Badge tone={cred('videogen')?.configured ? 'success' : 'neutral'}>
              {cred('videogen')?.configured ? 'key stored' : 'not set'}
            </Badge>
          </div>
          <p className="mb-2 text-[11px] leading-relaxed text-mirai-dim">
            Any endpoint speaking <code>POST /videos/generations</code>. The shot's storyboard
            keyframe is sent as the reference — the clip keeps YOUR character designs (the
            consistency recipe behind AI-anime shorts).
          </p>
          <div className="flex gap-2">
            <Input
              type="password"
              placeholder={cred('videogen')?.configured ? 'Replace video provider key…' : 'API key'}
              value={videoKey}
              onChange={(e) => setVideoKey(e.target.value)}
            />
            <Button
              variant="primary"
              className="shrink-0"
              loading={setCredential.isPending}
              onClick={() => saveKey('videogen', videoKey, () => setVideoKey(''))}
            >
              Save
            </Button>
          </div>
          <div className="mt-3 grid grid-cols-[1fr_1fr_auto] gap-2">
            <div>
              <Label htmlFor="pv-vidbase">Base URL</Label>
              <Input id="pv-vidbase" className="h-8 text-xs" placeholder="https://…/v1" value={videoBaseUrl} onChange={(e) => setVideoBaseUrl(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="pv-vidmodel">Model</Label>
              <Input id="pv-vidmodel" className="h-8 text-xs" placeholder="seedance / kling / …" value={videoModel} onChange={(e) => setVideoModel(e.target.value)} />
            </div>
            <div className="flex items-end">
              <Button
                size="sm"
                variant="primary"
                loading={updateSettings.isPending}
                disabled={!videoBaseUrl.trim() || !videoModel.trim()}
                onClick={() =>
                  saveProviderPrefs({
                    video: {
                      ...(settings?.ai.video ?? {}),
                      baseUrl: videoBaseUrl.trim(),
                      model: videoModel.trim(),
                      useReferenceFrame: videoUseRef,
                    },
                  })
                }
              >
                Save
              </Button>
            </div>
          </div>
          <label className="mt-2 flex items-center gap-2 text-[11px] text-mirai-dim">
            <input
              type="checkbox"
              checked={videoUseRef}
              onChange={(e) => setVideoUseRef(e.target.checked)}
              className="accent-mirai-accent"
            />
            animate the shot's storyboard frame (image-to-video — recommended)
          </label>
          {/* ComfyUI on the user's own GPU — the only free 2D-anime video path. */}
          <LocalGpuPanel
            capability="video"
            protocol={settings?.ai.video.protocol ?? 'openai'}
            baseUrl={localVideoUrl}
            checkpoint=""
            onBaseUrlChange={setLocalVideoUrl}
            onCheckpointChange={() => undefined}
            remoteOptIn={settings?.ai.video.local?.allowRemote === true}
            onRemoteOptInChange={(on) =>
              saveProviderPrefs({
                video: {
                  ...settings!.ai.video,
                  local: { ...settings!.ai.video.local, allowRemote: on },
                },
              })
            }
          />
          {settings?.ai.video.protocol === 'local' && (
            <div className="mt-2">
              <Label htmlFor="lg-workflow">ComfyUI workflow (API format)</Label>
              <textarea
                id="lg-workflow"
                value={localWorkflow}
                onChange={(e) => setLocalWorkflow(e.target.value)}
                rows={6}
                spellCheck={false}
                placeholder={'{ "prompt": { "1": { "inputs": { "text": "{{prompt}}" } } } }'}
                className="w-full rounded-md border border-mirai-border bg-mirai-bg px-2 py-1.5 font-mono text-[10px] text-mirai-dim outline-none placeholder:text-mirai-faint/40 focus:border-mirai-accent"
              />
              <p className="mt-1 text-[10px] text-mirai-faint">
                Paste the workflow from ComfyUI → <strong>Save (API Format)</strong>. The app injects{' '}
                <code>{'{{prompt}}'}</code>, <code>{'{{negative}}'}</code>, <code>{'{{seed}}'}</code> and{' '}
                <code>{'{{image}}'}</code> (your storyboard frame) before submitting.
              </p>
              <Button
                className="mt-2"
                size="sm"
                variant="primary"
                loading={updateSettings.isPending}
                onClick={() =>
                  saveProviderPrefs({
                    video: {
                      ...settings!.ai.video,
                      protocol: 'local',
                      local: {
                        ...settings!.ai.video.local,
                        baseUrl: localVideoUrl.trim(),
                        workflowJson: localWorkflow.trim(),
                        allowRemote: settings!.ai.video.local?.allowRemote === true,
                      },
                    },
                  })
                }
              >
                Save workflow
              </Button>
            </div>
          )}
        </div>

        {/* v2.1: the ENGINE lives in its own card (Edge / OpenAI / Google);
            the endpoint fields below still configure the OpenAI-compatible
            engine, and stay visible for it. */}
        <TtsVoiceCard />
        <SyncCard />

        {/* AI Voice provider endpoint (TTS — the openai-compatible engine) */}
        <div className="rounded-lg border border-mirai-border bg-mirai-panel p-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold text-mirai-text">
              AI voice endpoint <span className="ml-2 font-normal text-mirai-faint">OpenAI audio/speech-compatible</span>
            </p>
            <Badge tone={cred('tts')?.configured ? 'success' : 'neutral'}>
              {cred('tts')?.configured ? 'key stored' : 'not set'}
            </Badge>
          </div>
          <p className="mb-2 text-[11px] leading-relaxed text-mirai-dim">
            Any endpoint speaking <code>POST /audio/speech</code>. Each character can have a
            TTS voice id (Characters → voice); shots speak their dialogue into REAL audio that
            flows into the mixer and the final render.
          </p>
          <div className="flex gap-2">
            <Input
              type="password"
              placeholder={cred('tts')?.configured ? 'Replace voice provider key…' : 'API key'}
              value={ttsKey}
              onChange={(e) => setTtsKey(e.target.value)}
            />
            <Button
              variant="primary"
              className="shrink-0"
              loading={setCredential.isPending}
              onClick={() => saveKey('tts', ttsKey, () => setTtsKey(''))}
            >
              Save
            </Button>
          </div>
          <div className="mt-3 grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
            <div>
              <Label htmlFor="pv-ttsbase">Base URL</Label>
              <Input id="pv-ttsbase" className="h-8 text-xs" placeholder="https://…/v1" value={ttsBaseUrl} onChange={(e) => setTtsBaseUrl(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="pv-ttsmodel">Model</Label>
              <Input id="pv-ttsmodel" className="h-8 text-xs" placeholder="tts-1 / eleven-v3 / …" value={ttsModel} onChange={(e) => setTtsModel(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="pv-ttsvoice">Default voice</Label>
              <Input id="pv-ttsvoice" className="h-8 text-xs" placeholder="voice id" value={ttsVoice} onChange={(e) => setTtsVoice(e.target.value)} />
            </div>
            <div className="flex items-end">
              <Button
                size="sm"
                variant="primary"
                loading={updateSettings.isPending}
                disabled={!ttsBaseUrl.trim() || !ttsModel.trim()}
                onClick={() =>
                  saveProviderPrefs({
                    tts: {
                      baseUrl: ttsBaseUrl.trim(),
                      model: ttsModel.trim(),
                      ...(ttsVoice.trim() ? { voice: ttsVoice.trim() } : {}),
                    },
                  })
                }
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4 rounded-lg border border-mirai-border bg-mirai-panel p-3">
        <p className="text-[10px] font-bold tracking-wider text-mirai-faint uppercase">AI usage on this machine</p>
        {usage ? (
          <>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-mirai-dim">
              <span><span className="font-bold text-mirai-text">{usage.totalCalls.toLocaleString()}</span> calls</span>
              <span><span className="font-bold text-mirai-text">{usage.totalErrors.toLocaleString()}</span> errors</span>
              <span><span className="font-bold text-mirai-text">{usage.totalPromptTokens.toLocaleString()}</span> prompt tokens</span>
              <span><span className="font-bold text-mirai-text">{usage.totalCompletionTokens.toLocaleString()}</span> completion tokens</span>
              <span><span className="font-bold text-mirai-text">{(usage.totalDurationMs / 1000).toFixed(0)}s</span> de tempo de IA</span>
            </div>
            {usage.byModel.length > 0 && (
              <ul className="mt-2 space-y-0.5">
                {usage.byModel.map((m: (typeof usage.byModel)[number]) => (
                  <li key={m.model} className="flex items-center justify-between text-[10px] text-mirai-faint">
                    <span className="truncate">{m.model}</span>
                    <span>{m.calls} calls · {(m.promptTokens + m.completionTokens).toLocaleString()} tokens</span>
                  </li>
                ))}
              </ul>
            )}
            {usage.recentErrors.length > 0 && (
              <p className="mt-2 text-[10px] text-amber-400/80">últimos erros: {usage.recentErrors.length} (ver Diagnostics)</p>
            )}
          </>
        ) : (
          <p className="mt-1 text-[11px] text-mirai-faint">—</p>
        )}
        <div className="mt-3 flex items-end gap-2">
          <div className="flex-1">
            <Label className="text-[10px]">Modelo de fallback (opcional)</Label>
            <Input
              value={fallbackModel}
              onChange={(e) => setFallbackModel(e.target.value)}
              placeholder="ex.: openrouter/anthropic/claude-sonnet"
              className="h-8 font-mono text-xs"
            />
            <p className="mt-1 text-[10px] text-mirai-faint">
              Quando o modelo principal falhar 2×, a IA tenta este antes de desistir.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            loading={updateSettings.isPending}
            onClick={() => saveProviderPrefs({ fallbackModel: fallbackModel.trim() || undefined })}
          >
            Save
          </Button>
        </div>
      </div>
    </Card>
  )
}

function ShortcutsCard() {
  const { data: settings } = useSettings()
  const updateSettings = useUpdateSettings()
  const [capturing, setCapturing] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const effective = effectiveShortcuts(settings?.shortcuts ?? {})
  const groups = ['Timeline', 'Application'] as const

  const saveOverride = (actionId: string, combo: string | null) => {
    if (!settings) return
    const overrides: Record<string, string> = { ...settings.shortcuts }
    if (combo === null || combo === DEFAULT_SHORTCUTS[actionId]) delete overrides[actionId]
    else overrides[actionId] = combo
    void updateSettings.mutateAsync({ shortcuts: overrides })
  }

  const onCaptureKey = (e: KeyboardEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') {
      setCapturing(null)
      return
    }
    const combo = comboFromEvent(e)
    if (!isValidCombo(combo)) return
    if (capturing) saveOverride(capturing, combo)
    setCapturing(null)
  }

  useEffect(() => {
    if (!capturing) return
    window.addEventListener('keydown', onCaptureKey, true)
    return () => window.removeEventListener('keydown', onCaptureKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capturing, settings])

  const visible = SHORTCUT_ACTIONS.filter((a) =>
    a.label.toLowerCase().includes(search.trim().toLowerCase()),
  )

  return (
    <Card className="p-5">
      <SectionTitle right={<span className="text-[10px] text-mirai-faint">Click Rebind, then press keys — Esc cancels</span>}>
        Keyboard shortcuts
      </SectionTitle>
      <div className="relative mb-3 w-64">
        <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-mirai-faint" />
        <Input
          className="h-8 pl-8 text-xs"
          placeholder="Search actions…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="space-y-4">
        {groups.map((group) => {
          const actions = visible.filter((a) => a.group === group)
          if (actions.length === 0) return null
          return (
            <div key={group}>
              <p className="mb-1 text-[10px] font-bold tracking-[0.16em] text-mirai-faint uppercase">
                {group}
              </p>
              <div className="space-y-1.5">
                {actions.map((action) => {
                  const combo = effective[action.id] ?? action.defaultCombo
                  const isDefault = combo === action.defaultCombo
                  const conflicts = actionsBoundTo(combo, effective).filter((id) => id !== action.id)
                  return (
                    <div key={action.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-mirai-dim">{action.label}</span>
                      <span className="flex items-center gap-2">
                        {conflicts.length > 0 && (
                          <span className="text-[10px] text-amber-400" title={`Also bound to: ${conflicts.length} other action(s)`}>
                            ⚠ conflict
                          </span>
                        )}
                        {capturing === action.id ? (
                          <span className="flex h-7 items-center rounded-md border border-mirai-pink bg-mirai-pink/10 px-2 text-[11px] text-mirai-pink">
                            Press keys…
                          </span>
                        ) : (
                          <span className={cn('flex gap-1', !isDefault && 'text-mirai-pink')}>
                            {prettyCombo(combo).split('+').map((part, i) => (
                              <Kbd key={i}>{part}</Kbd>
                            ))}
                          </span>
                        )}
                        <button
                          className="text-[10px] font-semibold text-mirai-faint transition-colors hover:text-mirai-text"
                          onClick={() => setCapturing(action.id)}
                        >
                          Rebind
                        </button>
                        {!isDefault && (
                          <button
                            className="text-[10px] font-semibold text-mirai-faint transition-colors hover:text-mirai-pink"
                            onClick={() => saveOverride(action.id, null)}
                          >
                            Reset
                          </button>
                        )}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
