/**
 * generate-anime.ts — o gerador dos dois episódios, pela máquina do usuário,
 * pelo caminho 100% gratuito.
 *
 *   bun scripts/generate-anime.ts --anime nagatoro   (23 min)
 *   bun scripts/generate-anime.ts --anime hentai     (19 min)
 *
 * FASE A FASE, tudo REAL e RETOMÁVEL (o estado vive no JSON do projeto —
 * um reboot do propósito continua de onde parou):
 *   1. bootstrap: projeto, bíblia, estilo, elenco (Edge voz por personagem)
 *   2. roteiro: cenas-chave + beats intercalados → shots de 8 s até o alvo
 *   3. frames: Pollinations (1 imagem / 45 s — o rate limit é respeitado
 *      com espera e nova tentativa, não com gambiarra)
 *   4. voz: Edge neural por personagem, com o polish FFmpeg do app
 *   5. clipes: movimento de câmera real (zoompan) por shot — o caminho
 *      grátis de motion para episódio longo
 *   6. montagem: concat + mixagem de voz + legenda branca clássica (.ass)
 *      queimada + MP4 final 1080p
 *   7. dossiê: o DossierService do app, txt + pdf
 *
 * Nada de mock: cada fase toca o provider/encoder real e falha alto com o
 * motivo quando o mundo real recusa.
 */
import { mkdtempSync, mkdirSync, existsSync, writeFileSync, readFileSync, statSync, renameSync, readdirSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  ProjectService,
  CreativeService,
  StoryboardService,
  RenderService,
  LoggerService,
  DossierService,
  openDatabase,
  runMigrations,
  systemClock,
  plaintextCodec,
  ffprobeBin,
  APP_DB_MIGRATIONS,
  SettingsService,
  CredentialStore,
  suggestMotion,
  characterShotPrompt,
  SHOT_FRAMING,
  sceneBackgroundPrompt,
  parallaxClipArgs,
  cutoutBackground,
  imageStdDev,
  evaluateFrameFile,
  describeQuality,
  type AppDirs,
} from '@mirai/core'
import { AiHost } from '../src/main/ai/aiHost'
import { AnimeSpacePool } from '@mirai/ai'
import { ProjectConfig, qualityPresetById } from '@mirai/shared'
import { STORIES, type Story, type StoryLine } from './story-data'


// ------------------------------------------------------------------ argumentos

/**
 * Lê o `.env` local (ignorado pelo git) para achar o HF_TOKEN.
 * O gerador roda fora do app, então ele não herda o ambiente do Electron:
 * sem isto o token teria de ser passado na linha de comando — e linha de
 * comando vira histórico de shell.
 *
 * A busca é ASCENDENTE porque o `__dirname` do bundle aponta para a pasta do
 * FONTE (`apps/desktop/scripts`) e o bundle roda de `apps/desktop/out/gen` —
 * MEDIDO: uma caminhada fixa de 4 níveis caía em `/home/llinux/.env`.
 */
function readEnvFile(): Record<string, string> {
  try {
    let dir = __dirname
    for (let depth = 0; depth < 8; depth++) {
      const candidate = join(dir, '.env')
      if (existsSync(candidate)) {
        const out: Record<string, string> = {}
        for (const line of readFileSync(candidate, 'utf8').split('\n')) {
          const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line.trim())
          if (m && m[1] && m[2] !== undefined) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
        }
        return out
      }
      const parent = dirname(dir)
      if (parent === dir) break
      dir = parent
    }
    return {}
  } catch {
    return {}
  }
}

const args = process.argv.slice(2)
const animeArg = args[args.indexOf('--anime') + 1]
const downloadsArg = args.indexOf('--downloads') >= 0 ? args[args.indexOf('--downloads') + 1] : '/home/llinux/Downloads'
if (!animeArg || !(animeArg in STORIES)) {
  console.error('uso: bun scripts/generate-anime.ts --anime <nagatoro|hentai> [--downloads DIR]')
  process.exit(1)
}
/**
 * A DEFINIÇÃO do episódio (a mesma que o autor escolhe no app).
 * Antes o clipe era montado em 1014×580 e o MP4 final herdava isso — a
 * "baixa definição" que o usuário viu. Agora a resolução vem do preset.
 */
const qualityArg = args.indexOf('--quality') >= 0 ? args[args.indexOf('--quality') + 1] : 'full-hd'
/**
 * O VÍDEO JÁ PRONTO (do notebook do Kaggle, que roda em GPU de verdade).
 *
 * Quando o autor passa `--import-video DIR`, o gerador NÃO gera imagem nem
 * clipe: ele importa os `shot*.mp4` daquele diretório e vai direto para a
 * montagem (voz + mix + legenda branca + MP4 + dossiê). É a costura entre o
 * estúdio da GPU gratuita e o app.
 */
const importVideoDir = args.indexOf('--import-video') >= 0 ? args[args.indexOf('--import-video') + 1] : ''
/**
 * --gpu kaggle: roda o estúdio inteiro na GPU GRATUITA do Kaggle AUTOMATICAMENTE.
 * O gerador sobe o notebook com o elenco deste projeto, dispara a execução,
 * espera e baixa os planos — sem nenhum clique do usuário. Depois segue o
 * fluxo normal (importa os planos → voz → legenda → MP4 → dossiê).
 *
 * As credenciais vêm do ambiente (KAGGLE_USERNAME/KAGGLE_KEY) ou do arquivo
 * ~/.kaggle/kaggle.json — o app as grava quando o usuário faz o único setup.
 */
const gpuBackend = args.indexOf('--gpu') >= 0 ? args[args.indexOf('--gpu') + 1] : ''
const QUALITY = qualityPresetById(qualityArg)
const story: Story = STORIES[animeArg]!
/** O episódio adulto só usa os espaços que permitem NSFW (e o elenco é adulto). */
const MATURE = animeArg === 'hentai'
const DOWNLOADS = downloadsArg!
const FFMPEG = '/home/llinux/mirai-studio/apps/desktop/resources/ffmpeg/ffmpeg'
const log = (...parts: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...parts)

// ------------------------------------------------------------------ bootstrap

async function main() {
  // RAIZ PERSISTENTE: a geração roda por HORAS e um restart do servidor
// limpou /tmp levando ~2h de camadas. Fora do /tmp ela sobrevive a reboot.
const GEN_ROOT = process.env.MIRAI_GEN_ROOT ?? join(homedir(), 'mirai-gen')
const root = GEN_ROOT
  const dirs: AppDirs = {
    root,
    logs: join(root, 'logs'),
    backups: join(root, 'backups'),
    projectsDefaultDir: join(root, 'projects'),
    appDb: join(root, 'app.sqlite'),
  }
  mkdirSync(dirs.projectsDefaultDir, { recursive: true })
  mkdirSync(dirs.backups, { recursive: true })

  const logger = new LoggerService({ logDir: dirs.logs })
  const appDb = openDatabase(dirs.appDb)
  runMigrations(appDb, APP_DB_MIGRATIONS)
  const projects = new ProjectService({
    appDb,
    dirs,
    clock: systemClock,
    appVersion: '2.1.1-alpha.2-gen',
    logger,
    onJobUpdated: () => undefined,
  })

  // idempotente: reusar o projeto se a execução anterior chegou até aqui
  const existing = projects.list(true).find((p) => p.name === story.projectName)
  const summary = existing ?? projects.create({
    name: story.projectName,
    description: story.description,
    dir: dirs.projectsDefaultDir,
    config: ProjectConfig.parse({
      title: story.title,
      genres: [story.genre],
      contentRating: story.contentRating,
      episodeCount: 1,
      seasonCount: 1,
      aspectRatio: '16:9',
      fps: 24,
      inspirations: animeArg === 'nagatoro' ? 'Nagatoro-san (comédia romântica de clube de arte)' : 'Nagatoro-san — variação adulta de seminário',
    }),
  })
  log('projeto:', summary.name, '→', summary.path, existing ? '(reaproveitado)' : '(novo)')

  const ctx = await projects.open(summary.path)
  const creative = ctx.creative as CreativeService
  const storyboard = ctx.storyboard as StoryboardService
  const render = ctx.render as RenderService

  // settings: imagem Pollinations (sem chave), voz Edge (sem chave)
  // v2.1: MOTOR PRÓPRIO POR CAMADAS — fundo + personagem + parallax.
  const settingsSvc = new SettingsService(appDb)
  settingsSvc.patch({
    ai: {
      ...settingsSvc.get().ai,
      image: {
        ...settingsSvc.get().ai.image,
        protocol: 'pollinations',
        baseUrl: 'https://image.pollinations.ai',
        model: 'flux',
        size: '1344x768',
        noWatermark: true,
      },
      tts: { ...settingsSvc.get().ai.tts, protocol: 'edge', voice: '' },
      video: { ...settingsSvc.get().ai.video, protocol: 'pollinations' },
    },
    content: { ...settingsSvc.get().content, matureEnabled: true },
  })

  const ai = new AiHost({
    credentials: new CredentialStore(appDb, plaintextCodec, systemClock),
    settings: settingsSvc,
    projects,
    logger,
    emitter: { send: () => undefined, window: null } as never,
  })

  // ------------------------------------------------------------------ 1. conteúdo

  const statePath = join(summary.path, 'generation-state.json')
  const state = existsSync(statePath)
    ? (JSON.parse(readFileSync(statePath, 'utf8')) as { shotsTotal: number; frames: number; voices: number; clips: number })
    : { shotsTotal: 0, frames: 0, voices: 0, clips: 0 }

  const SAVE = () => writeFileSync(statePath, JSON.stringify(state, null, 2))

  creative.updateBible({
    ...creative.getBible(),
    premise: story.premise,
    themes: story.themes,
    tone: story.tone,
  })
  storyboard.updateStyleBible({
    ...storyboard.getStyleBible(),
    artDirection: story.artDirection,
    lineart: 'traço limpo de anime televisivo, linhas finas com variação de espessura',
    shading: 'cel shading suave, duas etapas',
    palette: animeArg === 'hentai' ? 'âmbar quente, violeta, pele rosada, sombras profundas' : 'quente de poente, rosa sakura, azul escola',
    lighting: animeArg === 'hentai' ? 'luz baixa e intimista, lâmpadas quentes' : 'luz suave de poente e janelas altas',
    proportions: 'anime moderno, 7.5 cabeças',
    eyesAndHair: 'olhos grandes e expressivos, cabelo com mechas definidas',
    backgrounds: 'cenários de escola e interiores quentes, estilo Doga Kobo',
    cameraLanguage: 'planos médios e close-ups, movimento sutil de câmera',
  })

  // elenco (idempotente)
  const existingChars = creative.listCharacters()
  const cast = new Map<string, string>()
  for (const c of story.characters) {
    const found = existingChars.find((e) => e.name === c.name)
    if (found) cast.set(c.id, found.id)
    else {
      const created = creative.createCharacter({
        name: c.name,
        role: c.role as never,
        // A idade adulta EXPLÍCITA: o guarda de maturidade do app recusa
        // conteúdo +18 para personagens sem idade declarada — e ele tem razão.
        age: String(c.age ?? ''),
        appearance: c.appearance,
        personality: c.personality,
        ttsVoice: c.voice,
      })
      cast.set(c.id, created.id)
    }
  }
  log('elenco:', [...cast.keys()].join(', '))

  // ------------------------------------------------------------------ 2. roteiro

  const shotsOverride = args.indexOf('--shots') >= 0 ? Number(args[args.indexOf('--shots') + 1]) : 0
  // A duração média de um shot agora acompanha a fala (~6,4 s) — o alvo de
  // minutos é calculado por essa média, não por 8 s fixos.
  const TARGET_SHOTS = shotsOverride > 0 ? shotsOverride : Math.ceil((story.targetMinutes * 60) / 6.4)

  /** Compõe as cenas: as-chave primeiro, beats intercalados até o alvo. */
  function composeScenes(): Array<{ loc: string; time: Story['scenes'][number]['time']; lines: StoryLine[] }> {
    const out: Array<{ loc: string; time: Story['scenes'][number]['time']; lines: StoryLine[] }> = []
    const beatNames = Object.keys(story.beats)
    const locs = story.locations
    let beatIndex = 0
    const keyScenes = story.scenes
    while (out.length * 4 < TARGET_SHOTS) {
      for (const key of keyScenes) {
        out.push({ loc: key.loc, time: key.time, lines: key.lines })
        if (out.length * 4 >= TARGET_SHOTS) break
        const beatName = beatNames[beatIndex % beatNames.length]!
        const beat = story.beats[beatName]!
        beatIndex += 1
        const loc = locs[beatIndex % locs.length]!
        out.push({ loc: loc.name, time: animeArg === 'hentai' ? 'NIGHT' : (['DAY', 'DUSK'] as const)[beatIndex % 2], lines: beat })
      }
    }
    return out.slice(0, Math.ceil(TARGET_SHOTS / 4))
  }


  let episode = creative.listEpisodes()[0]
  if (!episode) {
    episode = creative.createEpisode({ season: 1, number: 1, title: `${story.title} — Episódio 1` })
  }
  const existingScenes = creative.listScenes(episode.id)
  if (existingScenes.length === 0) {
    const scenes = composeScenes()
    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i]!
      const scene = creative.createScene(episode.id, {
        title: `Cena ${String(i + 1).padStart(2, '0')} — ${sc.loc}`,
        timeOfDay: sc.time as never,
        characterIds: [...new Set(sc.lines.filter((l) => l.who).map((l) => cast.get(l.who)!))],
      })
      creative.updateScene(scene.id, {
        ...scene,
        synopsis: sc.lines.map((l) => (l.who ? story.characters.find((c) => c.id === l.who)!.name : 'Narração') + ': ' + l.text).join('\n'),
        screenplay: sc.lines.map((l) => (l.who ? story.characters.find((c) => c.id === l.who)!.name.toUpperCase() : '') + '\n' + l.text).join('\n\n'),
      } as never)
      for (let j = 0; j < 4 && (i * 4 + j) < TARGET_SHOTS; j++) {
        const line = sc.lines[Math.min(j, sc.lines.length - 1)]!
        storyboard.createShot(scene.id, {
          title: `S${String(i + 1).padStart(2, '0')}·${j + 1} — ${sc.loc}`,
          // A variety de planos é o que impede a sensação de "loop": o
          // mesmo local muda de enquadramento a cada corte.
          shotType: (['WIDE', 'MEDIUM', 'OVER_THE_SHOULDER', 'CLOSE_UP', 'TWO_SHOT', 'EXTREME_CLOSE_UP'][
            (i + j) % 6
          ]) as never,
          cameraMovement: line.move,
          durationSeconds: 6.4,
          dialogue: line.who ? story.characters.find((c) => c.id === line.who)!.name + '\n' + line.text : line.text,
        } as never)
      }
      if ((i + 1) % 5 === 0) log(`roteiro: ${Math.min((i + 1) * 4, TARGET_SHOTS)}/${TARGET_SHOTS} shots criados`)
    }
  }

  const allShots: Array<{ id: string; sceneId: string; shot: ReturnType<StoryboardService['listShots']>[number] }> = []
  for (const scene of creative.listScenes(episode.id)) {
    for (const shot of storyboard.listShots(scene.id)) allShots.push({ id: shot.id, sceneId: scene.id, shot })
  }
  log(`TOTAL: ${allShots.length} shots (~${Math.round((allShots.length * 8) / 60)} min)`)
  state.shotsTotal = allShots.length
  SAVE()

  // ------------------------------------------------------------------ helpers

  /**
   * O SEED FIXO por nome: a mesma folha de personagem (e o mesmo fundo de
   * cena) em TODA execução. MEDIDO: no endpoint gratuito o mesmo seed
   * devolve sempre a mesma imagem e seeds aleatórios devolvem personagens
   * diferentes a cada shot — era a origem da inconsistência do episódio
   * anterior (136 rostos). O seed estável é o que dá o MESMO rosto no
   * episódio inteiro.
   */
  const stableSeed = (text: string): number => {
    let hash = 0x811c9dc5
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i)
      hash = Math.imul(hash, 0x01000193) >>> 0
    }
    return (hash % 900_000_000) + 1000
  }

  /** A largura/altura reais de uma imagem (ffprobe, sem dependência extra). */
  const probeSize = (file: string): { width: number; height: number } => {
    const r = spawnSync(ffprobeBin(), [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file,
    ])
    const [w, h] = String(r.stdout ?? '')
      .trim()
      .split(',')
      .map((v) => Number(v.trim()))
    return { width: w || 0, height: h || 0 }
  }

  // NÃO existe mais remoção de marca d'água neste pipeline: as imagens vêm
  // dos espaços de anime (Gradio/ZeroGPU), que devolvem PNG limpo. A etapa
  // antiga preenchia o canto da arte e estragava o quadro — medido.

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

  /** Ação explícita por shot (+18): o prompt extra carrega o ato. */
  function extraPromptFor(shot: ReturnType<StoryboardService['listShots']>[number]): string | undefined {
    if (animeArg !== 'hentai') return undefined
    const text = (shot.dialogue ?? '').toLowerCase()
    if (/autorizo|me beija|deita aqui|contorno|bonita que o meu desenho/i.test(shot.dialogue ?? '')) {
      return 'cena sensual e explícita, casal adulto em intimidade, iluminação baixa quente, traço delicado, alta qualidade'
    }
    void text
    return undefined
  }

  /**
   * Roda a geração do frame com paciência pelo rate limit do Pollinations
   * (1 imagem / 45 s): espera a janela e tenta de novo, sem esconder nada.
   */
  async function frameWithRetry(shotId: string, extraPrompt: string | undefined): Promise<boolean> {
    for (let attempt = 1; attempt <= 8; attempt++) {
      try {
        await ai.generateFrame(shotId, extraPrompt, AbortSignal.timeout(180_000), () => undefined)
        return true
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        const limited = /FREE_LIMIT|429|402|rate/i.test(message)
        if (!limited || attempt === 8) {
          log(`  FALHA frame ${shotId}: ${err instanceof Error ? (err.stack ?? message) : message}`)
          return false
        }
        log(`  rate limit — aguardando a janela de 45 s (tentativa ${attempt})`)
        await sleep(46_000)
      }
    }
    return false
  }

  // ------------------------------------------------- CAMADAS (motor próprio)
  const layersDir = join(summary.path, 'layers')
  mkdirSync(layersDir, { recursive: true })
  const { spawnSync: spawnFF } = await import('node:child_process')

  /**
   * Descritor ENXUTO (medido ao vivo: a descrição longa — "garota de 16
   * anos, cabelo castanho claro com franja chançada, olhos âmbar
   * provocantes..." — pesa mais que a assinatura e devolve semi-realista).
   * Só o essencial visual: cabelo, olhos, roupa. A assinatura 2D vem
   * primeiro no prompt, então o enxuto é o que mantém o resultado anime.
   */
  /**
   * O descritor visual EM INGLÊS e ENXUTO.
   * MEDIDO no A/B: o descritor longo em PT pesava no prompt e o modelo
   * devolvia semi-realista (ou uma parede). A forma curta em EN — cabelo,
   * olhos, roupa — devolve a folha de personagem certa. É determinístico
   * (sem depender de um chat traduzir): o dicionário cobre o vocabulário
   * visual do elenco.
   */
  const visualDescriptorEn = (appearance: string): string => {
    const t = appearance.toLowerCase()
    const out: string[] = []
    // O modelo lê tags de elenco: sem isto ele escolhe o gênero sozinho.
    const isMale = /rapaz|homem|garoto/.test(t)
    out.push(isMale ? '1boy' : '1girl')
    if (MATURE) out.push(isMale ? 'adult man' : 'adult woman')
    const hair =
      /cabelo preto/.test(t) ? 'black hair'
        : /castanho claro/.test(t) ? 'light brown hair'
          : /cabelo castanho/.test(t) ? 'brown hair'
            : /louro escuro/.test(t) ? 'dark blond hair'
              : /cabelo louro|cabelo loiro/.test(t) ? 'blond hair'
                : /ruivo/.test(t) ? 'red hair'
                  : ''
    const hairLength = /até a cintura/.test(t)
      ? 'waist-length'
      : /cabelo curto/.test(t)
        ? 'short'
        : /longo|longo e/.test(t)
          ? 'long'
          : ''
    if (hair) out.push(hairLength ? `${hairLength} ${hair}` : hair)
    if (/franja|blunt bangs/.test(t)) out.push('blunt bangs')
    if (/marias-chiquinhas/.test(t)) out.push('twin tails')
    const eyes =
      /olhos âmbar|âmbar/.test(t) ? 'amber eyes'
        : /olhos verdes/.test(t) ? 'green eyes'
          : /olhos violeta|violeta/.test(t) ? 'violet eyes'
            : /olhos cinzentos|cinzentos/.test(t) ? 'gray eyes'
              : /olhos azuis/.test(t) ? 'blue eyes'
                : /olhos escuros|amendoados/.test(t) ? 'dark eyes'
                  : ''
    if (eyes) out.push(eyes)
    const outfit =
      /uniforme escolar/.test(t) ? 'school uniform'
        : /uniforme/.test(t) ? 'school uniform'
          : /blusa branca/.test(t) ? 'white blouse'
            : /pulôver|pulover/.test(t) ? 'loose sweater'
              : /camisa/.test(t) ? 'button shirt'
                : ''
    if (outfit) out.push(outfit)
    if (/saia/.test(t) && !/lápis/.test(t)) out.push('pleated skirt')
    if (/saia lápis/.test(t)) out.push('pencil skirt')
    if (/óculos/.test(t)) out.push('glasses')
    if (/esguio|magro/.test(t)) out.push('slim build')
    if (/atlético/.test(t)) out.push('athletic build')
    if (out.length === 0) out.push('anime character')
    return out.slice(0, 7).join(', ')
  }

  const shortDescriptor = (appearance: string): string => {
    const parts = appearance.split(',').map((p) => p.trim()).filter(Boolean)
    const keep = parts.filter((p) => /cabelo|olho|uniforme|kimono|blusa|saia|óculos|corpo|pele/i.test(p))
    const desc = (keep.length > 0 ? keep : parts.slice(0, 3)).join(', ')
    return desc.length > 90 ? desc.slice(0, 90) : desc
  }

  /** A expressão do personagem pelo texto da fala. */
  const expressionFor = (dialogue: string): string => {
    const t = dialogue.toLowerCase()
    if (!MATURE) {
      // Comédia escolar: expressão de ANIME, nunca sensual.
      if (/provoc|rir|zoar|deixa eu ver/i.test(t)) return 'smug teasing smile, half closed eyes, blushing'
      if (/não|neg|para|chega/i.test(t)) return 'embarrassed awkward smile, hand behind head, blushing'
      if (/senpai|você/i.test(t)) return 'gentle warm smile, soft eyes'
      return 'calm expression, soft eyes'
    }
    if (/autorizo|beija|deita|contorno|vem/i.test(t)) return 'heavy lidded eyes, parted lips, blushing, sensual'
    if (/provoc|rir|zoar/i.test(t)) return 'smug teasing smile, blushing'
    return 'calm expression, soft eyes'
  }
  /**
   * O PLANO do personagem por tipo de shot — é o que dá a variety de planos
   * que o anime de verdade tem (corpo inteiro → cintura → busto → rosto),
   * sem gerar uma imagem nova por shot.
   */
  /**
   * A escala do personagem por ENQUADRAMENTO. A arte já nasce no plano do
   * shot (corpo inteiro / cintura / busto / rosto), então o compositor só
   * ajusta o quanto ela ocupa do quadro — sem o zoom agressivo que
   * desfocava o close-up quando havia uma folha única.
   */
  /**
   * A FRACÇÃO DA ALTURA DO QUADRO que o personagem ocupa — o "plano".
   * MEDIDO: o cálculo antigo (`h = height * 2 * scale` com pad e zoompan na
   * tela cheia) ficava SEMPRE em 100% da altura: o zoompan reescalava o
   * canvas inteiro, então a cabeça e os pés ficavam CORTADOS em todos os
   * planos. Agora o personagem entra numa tela do tamanho exato do quadro.
   */
  const FRAMING_SCALE: Record<string, number> = { full: 0.62, cowboy: 0.84, upper: 0.98, close: 1.15 }

  /**
   * A ARTE DO PERSONAGEM DESTE SHOT — uma imagem nova por plano.
   *
   * O seed é FIXO por personagem (MEDIDO: mesmo seed + cena diferente =
   * mesmo rosto), e a pose/expressão vêm do prompt. É assim que o episódio
   * tem variedade de verdade sem trocar o rosto do elenco.
   *
   * O PORTÃO DE QUALIDADE (medido em dez/2026): o espaço entrega às vezes um
   * quadro CORROMPIDO pelo VAE — listras brancas atravessando o personagem ou
   * olhos neon. Suchado no vídeo, isso é exatamente o "slide show quebrado"
   * que o usuário viu. Então o quadro passa por `evaluateFrameFile` ANTES
   * do recorte: reprovado, ele é descartado e refeito.
   *
   * A ESCADA DE TENTATIVAS preserva o rosto:
   *   1) o prompt base com a seed do personagem;
   *   2) e 3) a MESMA seed com o prompt reordenado (muda a composição, não o
   *      rosto — o VAE estourou num ponto específico do latente);
   *   4) a próxima seed da CALIBRAÇÃO do personagem (a primeira seed que
   *      passou no QC para aquele rosto).
   */
  /**
   * A ARTE DO SHOT — agora uma ESCADA DE POSES, não uma folha única.
   *
   * MEDIDO e decidido pelo usuário: com UMA arte por plano o resultado era
   * PARALLAX SOBRE IMAGEM PARADA — slides, exatamente o que ele rejeitou
   * ("se ainda estiver gerando imagem por imagem (slides) eu também não
   * quero"). Um anime de TV é LIMITED ANIMATION: 3 a 5 pose-chave por plano,
   * interpoladas. Aqui cada pose é uma arte NOVA (o modelo redesenha a
   * figura), com o MESMO seed — o rosto não muda, a pose muda. É o que dá
   * MOVIMENTO de verdade.
   */
  const characterArtFor = async (
    shot: ReturnType<StoryboardService['listShots']>[number],
    speakerId: string | null,
    index: number,
  ): Promise<string[]> => {
    if (!speakerId) return []
    const c = creative.listCharacters().find((x) => x.id === speakerId)
    if (!c) return []
    const slug = c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const framing = SHOT_FRAMING[shot.shotType] ?? 'cowboy'
    const poses = SHOT_POSE_LADDER[framing] ?? SHOT_POSE_LADDER.cowboy
    const expression = expressionFor(shot.dialogue ?? '')
    const baseSeed = stableSeed(`char:${c.name}`)
    const size = framing === 'close' ? { width: 1024, height: 1024 } : { width: 768, height: 1024 }
    const made: string[] = []
    for (let poseIndex = 0; poseIndex < poses.length; poseIndex++) {
      const pose = poses[poseIndex]!
      const raw = join(layersDir, `char-${String(index).padStart(3, '0')}-${slug}-p${poseIndex}-raw.png`)
      const cut = join(layersDir, `char-${String(index).padStart(3, '0')}-${slug}-p${poseIndex}.png`)
      if (existsSync(cut) && statSync(cut).size > 3000) {
        made.push(cut)
        continue
      }
      // O prompt da pose: expressão da fala na primeira pose, as tags da
      // escada nas seguintes (a variação é o movimento).
      const posePrompt =
        poseIndex === 0
          ? characterShotPrompt(visualDescriptorEn(c.appearance ?? ''), expression, framing, MATURE)
          : characterPosePrompt(visualDescriptorEn(c.appearance ?? ''), pose, framing, MATURE)
      const prompt = posePrompt
      /**
       * A ESCADA DE TENTATIVAS — cada degrau muda o LATENTE, não o personagem:
     *   1) o prompt base no bucket principal;
     *   2) a MESMA seed no bucket vertical do SDXL (832×1216): outro
     *      recorte de ruído, mesmo rosto;
     *   3) a MESMA seed com o prompt reordenado (expressão antes do plano):
     *      outra ordem de-conditioning, mesmo rosto;
     *   4) e 5) as seeds seguintes da calibração — o rosto muda, então são o
     *      ÚLTIMO recurso (só entra quando o resto falhou).
     */
    /**
     * A semente da POSE: a mesma base do personagem (o rosto não muda)
     * deslocada por pose. Duas poses com a MESMA seed e o MESMO bucket
     * devolveriam a MESMA imagem (medido: o espaço é determinístico) — o
     * deslocamento é o que faz o modelo redesenhar a figura de verdade.
     */
    const poseSeed = baseSeed + poseIndex * 104729
    const ladder: Array<{ prompt: string; seed: number; size: { width: number; height: number } }> = [
      { prompt, seed: poseSeed, size },
      { prompt, seed: poseSeed, size: framing === 'close' ? { width: 1024, height: 1024 } : { width: 832, height: 1216 } },
      { prompt, seed: poseSeed, size },
      { prompt, seed: poseSeed + 7919, size },
      { prompt, seed: poseSeed + 15838, size },
    ]
    for (let variant = 0; variant < ladder.length; variant++) {
      const attempt = ladder[variant]!
      const ok = await genImage(attempt.prompt, raw, attempt.seed, attempt.size)
      if (!ok) break
      // O PORTÃO: quadro corrompido (listras do VAE / neon) não entra.
      const quality = await evaluateFrameFile(raw, { kind: 'character' })
      if (!quality.ok) {
        rmSyncSafe(raw)
        log(`  pose ${poseIndex} arte ${index} ${c.name}: REPROVADO no QC (${describeQuality(quality)}) — degrau ${variant + 1}`)
        await sleep(3_000)
        continue
      }
      // O recorte por inundação tira o fundo branco e devolve alfa real.
      const result = await cutoutBackground(raw, cut)
      const figure =
        result.ok &&
        result.foregroundRatio >= 0.1 &&
        result.foregroundRatio <= 0.82 &&
        result.box.h >= 0.3 &&
        result.box.w >= 0.12 &&
        result.removedRatio >= 0.15
      if (figure) {
        log(`  pose ${poseIndex} ${c.name}: figura ${(result.foregroundRatio * 100).toFixed(0)}% · qc ok`)
        made.push(cut)
        break
      }
      rmSyncSafe(cut)
      rmSyncSafe(raw)
      log(`  recorte da pose ${poseIndex} rejeitado (${c.name}, shot ${index}) — nova tentativa`)
    } // fim do for das tentativas (a escada)

    // Sem nenhuma pose aprovada, o shot fica sem personagem (o fallback do
    // cenário limpa o buraco) — mas o log registra.
    } // fim do for das poses
    if (made.length === 0) log(`  shot ${index}: NENHUMA pose aprovada para ${c.name}`)
    return made
  }

  /**
   * O clipe em PARALLAX de um shot: o fundo da cena (ângulo alternado) + a
   * folha recortada do personagem, com a COR REAL de cada um — a câmera
   * viaja e o personagem respira.
   */
  const composeShot = async (
    shot: ReturnType<StoryboardService['listShots']>[number],
    sceneId: string,
    angle: 'wide' | 'medium' | 'detail',
    speakerId: string | null,
    durationSec: number,
    index: number,
    timeOfDay: 'NIGHT' | 'DUSK' | 'DAY',
  ): Promise<string | null> => {
    const bgFile = sceneBackgrounds.get(`${sceneId}|${angle}`)
    if (!bgFile) return null
    const out = join(
      summary.path,
      'exports',
      `parallax-${shot.orderIndex + 1}-${shot.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.mp4`,
    )
    if (existsSync(out) && statSync(out).size > 5000) return out
    const framing = SHOT_FRAMING[shot.shotType] ?? 'cowboy'
    // As POSES do shot (arte nova por pose) — é o que dá movimento.
    const characterPaths = await characterArtFor(shot, speakerId, index)
    const motion = suggestMotion(shot)
    const args = parallaxClipArgs(
      out,
      {
        preset: motion === 'locked' ? 'pushIn' : motion,
        durationSec,
        fps: 24,
        width: QUALITY.width,
        height: QUALITY.height,
        // O ACABAMENTO DE ESTÚDIO: a luz da cena emoldurando a figura, a
        // sombra de contato e a grade cromática que unifica o quadro. Sem
        // isso o personagem fica "colado" sobre o cenário (medido no quadro
        // de amostra) — com isso é um plano de anime.
        finish: true,
        timeOfDay,
        layers: {
          backgroundPath: bgFile,
          // A escada de poses: o compositor cruza uma na outra ao longo do
          // plano (limited animation), em vez de mostrar uma imagem parada.
          characterPaths: characterPaths.length > 0 ? characterPaths : undefined,
          characterHasAlpha: true,
          characterScale: FRAMING_SCALE[framing] ?? 0.84,
          characterOffsetY: framing === 'full' ? 0.14 : 0,
        },
      },
      'DRAFT',
    )
    const r = spawnFF(FFMPEG, args)
    if (r.status === 0 && existsSync(out)) return out
    // Se o clipe falhou com a camada do personagem, tenta o plano só com o
    // cenário: um shot a menos de personagem é melhor que um buraco no
    // episódio (e a falha fica registrada no log e no dossiê).
    if (characterPaths.length > 0) {
      log(`  clipe com personagem falhou (${index}) — plano do cenário`)
      const fallback = parallaxClipArgs(
        out,
        {
          preset: 'pushIn',
          durationSec,
          fps: 24,
          width: QUALITY.width,
          height: QUALITY.height,
          finish: true,
          timeOfDay,
          layers: { backgroundPath: bgFile },
        },
        'DRAFT',
      )
      const r2 = spawnFF(FFMPEG, fallback)
      if (r2.status === 0 && existsSync(out)) return out
    }
    return null
  }

  /**
   * MODO GPU REMOTA (Kaggle): delega a geração dos planos à GPU gratuita e
   * devolve a pasta com os shot*.mp4. É aqui que o "tudo automático" acontece:
   * o autor não clica em nada depois do setup único das credenciais.
   */
  const runRemoteGpu = async (): Promise<string> => {
    /**
     * Os caminhos são resolvidos a partir do DIRETÓRIO DO SCRIPT, não do
     * `process.cwd()` — MEDIDO: o gerador roda de `apps/desktop`, e o caminho
     * relativo montava `/home/llinux/tools/kaggle/…` (inexistente).
     * A busca sobe até achar a pasta `tools/kaggle`.
     */
    const findRepoDir = (): string => {
      let dir = __dirname
      for (let d = 0; d < 8; d++) {
        const candidate = join(dir, 'tools', 'kaggle')
        if (existsSync(candidate)) return candidate
        const parent = dirname(dir)
        if (parent === dir) break
        dir = parent
      }
      return join(__dirname, '..', '..', '..', 'tools', 'kaggle')
    }
    const kaggleDir = findRepoDir()
    const runner = join(kaggleDir, 'kaggle_runner.py')
    const notebook = join(kaggleDir, 'anime_gpu.ipynb')
    const pipeline = join(kaggleDir, 'anime_pipeline.py')
    const outDir = join(root, 'kaggle-planos')
    const cast = creative.listCharacters().map((c) => ({
      name: c.name,
      descriptor: visualDescriptorEn(c.appearance ?? ''),
      seed: stableSeed(`char:${c.name}`),
    }))
    const shots = Math.min(allShots.length, Number(args.indexOf('--shots') >= 0 ? args[args.indexOf('--shots') + 1] : 40))
    const username = process.env.KAGGLE_USERNAME ?? ''
    const key = process.env.KAGGLE_KEY ?? ''
    log(`GPU remota (Kaggle): ${shots} planos, ${cast.length} personagens`)
    const r = spawnSync('python3', [
      runner, 'run',
      '--notebook', notebook,
      '--pipeline', pipeline,
      '--cast', JSON.stringify(cast),
      '--shots', String(shots),
      // A duração de casa plano: o alvo do episódio dividido pelos planos.
      // O alvo vem daqui porque `targetSeconds` e `manifest` só existem nas
      // fases 6 e 7 (MEDIDO: usá-los antes dava "Cannot access … before
      // initialization"). 23 min é o alvo do Nagatoro.
      '--seconds', String(Math.round(((story.targetMinutes ?? 23) * 60 / shots) * 10) / 10),
      '--animate',
      '--timeout', '21600',
      '--out', outDir,
      ...(username && key ? ['--username', username, '--key', key] : []),
    ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    if (r.status !== 0 || !existsSync(outDir)) {
      log(`GPU remota falhou: ${(r.stderr ?? '').slice(-400)}`)
      throw new Error('a GPU remota não entregou os planos')
    }
    log(`GPU remota entregou os planos em ${outDir}`)
    return outDir
  }

  // A GPU remota roda ANTES de qualquer uso de `effectiveImportDir`.
  const remoteDir = gpuBackend === 'kaggle' && !importVideoDir ? await runRemoteGpu() : ''
  const effectiveImportDir = importVideoDir || remoteDir

  // ------------------------------------------------------------------ 3. camadas

  log(`definição: ${QUALITY.label} — ${QUALITY.width}x${QUALITY.height} · crf ${QUALITY.crf} · ${QUALITY.steps} passos`)

  /**
   * MODO IMPORTAÇÃO: o vídeo veio do notebook do Kaggle (GPU de verdade).
   * Copia os planos para `exports/` com o nome que a montagem espera e pula
   * a geração de imagem e a composição — nada de cota, nada de slides.
   */
  const importados: Array<{ clip: string; dur: number }> = []
  if (effectiveImportDir) {
    const src = readdirSync(effectiveImportDir).filter((f) => /^shot.*\.mp4$/i.test(f)).sort()
    log(`=== IMPORTANDO ${src.length} PLANOS DE ${effectiveImportDir} ===`)
    if (src.length === 0) {
      console.error(`nenhum shot*.mp4 em ${importVideoDir}`)
      process.exit(1)
    }
    const exportsDir = join(summary.path, 'exports')
    mkdirSync(exportsDir, { recursive: true })
    for (const [i, f] of src.entries()) {
      const dest = join(exportsDir, `importado-${String(i).padStart(3, '0')}.mp4`)
      copyFileSync(join(importVideoDir, f), dest)
      importados.push({ clip: dest, dur: 0 })
      log(`  plano ${i + 1}/${src.length}: ${f}`)
    }
  }

  const rmSyncSafe = (file: string) => {
    try {
      const { rmSync } = require('node:fs') as typeof import('node:fs')
      rmSync(file, { force: true })
    } catch {
      /* um arquivo que não some não impede a retentativa */
    }
  }

  /** O volume médio de um arquivo (dB). O FFmpeg reporta -91 dB no silêncio. */
  const meanVolumeDb = (file: string): number => {
    try {
      const r = spawnSync(FFMPEG, ['-i', file, '-af', 'volumedetect', '-f', 'null', '-'])
      const m = /mean_volume: (-?[\d.]+) dB/.exec(String(r.stderr ?? ''))
      return m ? Number(m[1]) : -100
    } catch {
      return -100
    }
  }

  /**
   * Um mp3 só é voz se DECODIFICAR **E** TER SOM.
   * MEDIDO: um mp3 de 3 s com o áudio mudo passa na checagem de duração e
   * entra na montagem — e o resultado é um episódio sem voz nenhuma (foi o
   * "não estou ouvindo nada"). Agora o volume é medido antes de usar.
   */
  const audioIsValid = (file: string): boolean => {
    try {
      const p = spawnSync(ffprobeBin(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file])
      const d = Number(p.stdout.toString().trim())
      if (!Number.isFinite(d) || d <= 0.1) return false
      const mean = meanVolumeDb(file)
      if (mean <= -45) {
        log(`  voz mula (${mean} dB) — descartando`)
        return false
      }
      return true
    } catch {
      return false
    }
  }

  if (!effectiveImportDir) {
  log('=== FASE 3: FUNDOS DE CENA (3 ângulos de arte por cena) ===')
  let frameFailures = 0

  /**
   * Gera UMA imagem no endpoint gratuito.
   *
   * MEDIDO: o tier anônimo ignora o `model=` pedido e entrega SEMPRE o
   * 'sana' (o único gratuitamente liberado) — é ele que devolve o 2D
   * cel-shaded. O `seed` é explícito: fixo para as folhas (o mesmo rosto),
   * derivado do nome para os fundos (a mesma cena, sempre igual).
   */
  /**
   * Gera UMA imagem de anime num espaço Gradio (ZeroGPU), pelo POOL.
   *
   * MEDIDO ao vivo: o espaço devolve PNG de anime cel-shaded SEM marca
   * d'água — por isso não existe mais "remoção de marca" neste pipeline
   * (a remoção anterior preenchia o canto da arte e estragava o quadro).
   *
   * O token gratuito do HF (HF_TOKEN) aumenta a cota do ZeroGPU. Sem ele o
   * pool roda na cota anônima e pode esgotar: nesse caso o gerador espera e
   * tenta o próximo espaço, e falha alto com o motivo em vez de entregar um
   * quadro pior de outro modelo.
   */
  const animePool = new AnimeSpacePool({
    fetchFn: fetch as unknown as ConstructorParameters<typeof AnimeSpacePool>[0]['fetchFn'],
    // O token gratuito do HF multiplica a cota do ZeroGPU (MEDIDO: ~5 imagens
    // em 52 s com token contra ~2 por janela sem ele — a diferença entre um
    // episódio em 30 min e um episódio em dias). Ele vive no `.env` local
    // (ignorado pelo git, permissão 600) e NUNCA no repositório.
    token: (process.env.HF_TOKEN ?? readEnvFile()['HF_TOKEN'])?.trim() || undefined,
    timeoutMs: 300_000,
    onLog: (line) => log(`  ${line}`),
  })

  const genImage = async (
    prompt: string,
    file: string,
    seed: number,
    // O teto do espaço é 1216 px (medido no /config) — 1344 era CLAMPADO no
    // servidor e devolvia um quadro com outro aspecto do que o pedido, no
    // bucket onde o VAE estourou. 1216×832 é o 16:9 mais próximo do teto.
    size: { width: number; height: number } = { width: 1216, height: 832 },
  ): Promise<boolean> => {
    if (existsSync(file) && statSync(file).size > 3000) return true
    /**
     * A COTA DO ZeroGPU MEDIDA COM TOKEN GRATUITO: ~34 imagens por janela
     * (ou seja, ~35 min de GPU) e depois `event: error` em todos os espaços.
     * Um episódio de 23 min precisa de ~400 quadros — são umas 12 janelas.
     *
     * Desistir depois de 4 tentativas (o que estava escrito) entregava um
     * episódio com BUracos: as cenas sem fundo eram puladas e o corte saía
     * incompleto. Agora o gerador ESPERA a janela: 5 min entre tentativas,
     * até 6 h por quadro. Quando a cota volta, ele continua exatamente de
     * onde parou (os quadros já gerados ficam no disco).
     */
    const WAIT_MS = 300_000
    const MAX_ATTEMPTS = 72 // 72 × 5 min = 6 h de paciência por quadro
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const result = await animePool.generate({
          prompt,
          seed,
          width: size.width,
          height: size.height,
          steps: QUALITY.steps,
          guidance: QUALITY.guidance,
          mature: MATURE,
        })
        if (result.bytes.length > 1000) {
          writeFileSync(file, result.bytes)
          return true
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        const quota = /event error|Nenhum espaço|AI_OFFLINE/.test(message)
        if (!quota || attempt === MAX_ATTEMPTS) {
          log(`  imagem (${attempt}/${MAX_ATTEMPTS}): ${message.slice(0, 220)}`)
          if (!quota) return false
        }
      }
      if (attempt % 6 === 0) log(`  cota do ZeroGPU esgotada — aguardando a janela (tentativa ${attempt}/${MAX_ATTEMPTS})`)
      await sleep(WAIT_MS)
    }
    return false
  }

  // A arte do personagem é gerada POR SHOT (fase 5), não por folha única:
  // cada plano tem pose, expressão e enquadramento próprios — é o fim do
  // "loop de cenas" que uma folha repetida causava.

  /**
   * A locação em INGLÊS — o modelo de anime desenha o cenário pelas tags,
   * então "Sala do Clube de Arte" precisa virar "art club room, easels…".
   */
  const locationEn = (loc: string): string => {
    const t = loc.toLowerCase()
    if (/clube de arte/.test(t)) return 'school art club room, easels, canvases, paint tubes, art supplies, large windows'
    if (/corredor/.test(t)) return 'school hallway, lockers, windows, polished floor'
    if (/apartamento/.test(t)) return 'small japanese apartment bedroom, bed, desk, bookshelves, warm lamp'
    if (/avenida|rua/.test(t)) return 'wet city street, neon signs reflecting on wet asphalt'
    if (/pátio|patio/.test(t)) return 'school courtyard, school building, trees'
    if (/seminário|seminario|sala 2/.test(t)) return 'seminar classroom, desks, projector screen, blackboard'
    if (/sala de aula/.test(t)) return 'classroom, desks, blackboard, windows'
    return 'detailed anime interior, room'
  }

  // 3b. FUNDOS DE CENA — 3 ângulos por cena, arte nova para cada.
  type Angle = 'wide' | 'medium' | 'detail'
  const ANGLES: Angle[] = ['wide', 'medium', 'detail']
  const sceneBackgrounds = new Map<string, string>()
  const scenes = creative.listScenes(episode.id)
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i]!
    const loc = scene.title.split('—').slice(1).join('—').trim() || scene.title
    for (const angle of ANGLES) {
      const file = join(layersDir, `bg-${String(i + 1).padStart(2, '0')}-${angle}.png`)
      if (existsSync(file) && statSync(file).size > 3000) {
        sceneBackgrounds.set(`${scene.id}|${angle}`, file)
        continue
      }
      let accepted = false
      for (let variant = 0; variant < 3 && !accepted; variant++) {
        const ok = await genImage(
          sceneBackgroundPrompt(locationEn(loc), scene.timeOfDay, angle, story.artDirection),
          file,
          stableSeed(`bg:${scene.title}:${angle}`) + variant * 7919,
        )
        if (!ok) break
        // Portão de quadro vazio: uma imagem quase chapada não é cenário.
        const deviation = await imageStdDev(file)
        if (deviation < 12) {
          log(`  fundo quase vazio (desvio ${deviation.toFixed(1)}) — outra semente`)
          rmSyncSafe(file)
          continue
        }
        sceneBackgrounds.set(`${scene.id}|${angle}`, file)
        accepted = true
      }
      if (!accepted) frameFailures++
    }
    if ((i + 1) % 3 === 0) log(`fundos: ${sceneBackgrounds.size}/${scenes.length * ANGLES.length}`)
  }
  log(`fundos prontos: ${sceneBackgrounds.size}/${scenes.length * ANGLES.length}`)
  state.frames = sceneBackgrounds.size
  SAVE()
  log(`fundos prontos: ${sceneBackgrounds.size} (falhas: ${frameFailures})`)

  /** Um mp3 só é voz se DECODIFICAR: um corte de resposta do Edge (medido:
   *  1 em 140) tem 33 KB e não toca. Prova antes de usar. */
  } // fim do bloco das fases 3 (fundos) — a voz roda SEMPRE

  // ------------------------------------------------------------------ 4. vozes

  log('=== FASE 4: VOZ (Edge neural + polish) ===')
  for (let i = 0; i < allShots.length; i++) {
    const entry = allShots[i]!
    if (entry.shot.voiceAssetId) continue
    const dialogue = (entry.shot.dialogue ?? '').trim()
    if (!dialogue || !dialogue.includes('\n')) continue // narração pura não é dublada
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const shot = storyboard.getShotById(entry.id)
        const voiceFile = shot.voiceAssetId ? storyboard.assetAbsolutePath(shot.voiceAssetId) : null
        if (voiceFile && audioIsValid(voiceFile)) {
          state.voices += 1
          break
        }
        if (voiceFile && existsSync(voiceFile)) rmSyncSafe(voiceFile)
        await ai.speakShot(entry.id, AbortSignal.timeout(120_000))
        const spoken = storyboard.getShotById(entry.id)
        const newFile = spoken.voiceAssetId ? storyboard.assetAbsolutePath(spoken.voiceAssetId) : null
        if (newFile && audioIsValid(newFile)) {
          state.voices += 1
          if (state.voices % 20 === 0) {
            SAVE()
            log(`vozes: ${state.voices}`)
          }
          break
        }
        if (newFile && existsSync(newFile)) rmSyncSafe(newFile)
        log(`  voz ${entry.id}: mp3 inválido — retentando (${attempt})`)
      } catch (err) {
        log(`  FALHA voz ${entry.id}: ${err instanceof Error ? err.message : String(err)}`)
        break
      }
    }
  }
  SAVE()
  log(`vozes prontas: ${state.voices}`)

  // ------------------------------------------------------------------ 5. clipes

  // Sem importação: gera os clipes em parallax normalmente.
  // Com importação: os clipes JÁ existêm (vieram do notebook) — a fase 5 é pulada.
  if (!importVideoDir) {
  log('=== FASE 5: CLIPES EM PARALLAX (fundo + personagem recortado) ===')
  let composed = 0
  const ANGLES_CYCLE: Array<'wide' | 'medium' | 'detail'> = ['wide', 'medium', 'detail']

  /** A duração real de um arquivo de áudio (segundos). */
  const durationOf = (file: string): number => {
    const r = spawnSync(ffprobeBin(), [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file,
    ])
    const d = Number(String(r.stdout ?? '').trim())
    return Number.isFinite(d) ? d : 0
  }

  /**
   * A duração do shot acompanha a FALA (a pausa entre as linhas é a de um
   * anime: a voz começa logo e a cena respira depois dela). Antes era 8 s
   * fixos, o que deixava ~5 s de silêncio depois de cada frase — e silêncio
   * demais é exatamente o que o usuário ouviu como "sem áudio".
   */
  const shotDuration = (shot: ReturnType<StoryboardService['listShots']>[number]): number => {
    const dialogue = (shot.dialogue ?? '').trim()
    if (!dialogue.includes('\n')) return 6.2
    const voiceFile = shot.voiceAssetId ? storyboard.assetAbsolutePath(shot.voiceAssetId) : null
    const voiceSec = voiceFile && existsSync(voiceFile) ? durationOf(voiceFile) : 0
    if (voiceSec <= 0) return 6.2
    return Math.min(8, Math.max(3.6, voiceSec + 1.6))
  }

  for (let i = 0; i < allShots.length; i++) {
    const entry = allShots[i]!
    const shot = storyboard.getShotById(entry.id)
    const scene = creative.getSceneById(shot.sceneId)
    const dialogue = (shot.dialogue ?? '').trim()
    const hasChar = dialogue.includes('\n')
    // o ângulo do fundo alterna dentro da cena: a arte muda a cada plano
    const angle = ANGLES_CYCLE[(shot.orderIndex ?? i) % 3]
    let speakerId: string | null = null
    if (hasChar) {
      const speakerName = dialogue.split('\n')[0]!.trim()
      const sceneChars = creative.listCharacters().filter((c) => scene.characterIds.includes(c.id))
      const who =
        sceneChars.find((c) => c.name.toUpperCase() === speakerName.toUpperCase()) ?? sceneChars[0]
      speakerId = who?.id ?? null
    }
    const tod = (scene.timeOfDay ?? 'DAY') as 'NIGHT' | 'DUSK' | 'DAY'
    const out = await composeShot(shot, scene.id, angle, speakerId, shotDuration(shot), i, tod)
    if (out) {
      composed++
      if (composed % 20 === 0) log(`clipes: ${composed}/${allShots.length}`)
    } else {
      frameFailures += 1
      log(`  FALHA parallax shot ${entry.id}`)
    }
  }
  state.clips = composed
  SAVE()
  log(`clipes prontos: ${composed}/${allShots.length}`)
  } // fim do bloco da fase 5 — com importação os clipes já existem

  // ------------------------------------------------------------------ 6. montagem

  log('=== FASE 6: MONTAGEM (concat + voz + legenda branca) ===')

  interface Segment { clip: string; voice: string | null; text: string | null; duration: number }
  const segments: Segment[] = []

  if (importados.length > 0) {
    // MODO IMPORTAÇÃO: os planos vieram do notebook do Kaggle (GPU de vero).
    // A voz e a legenda continuam vindo do roteiro do app, na mesma ordem.
    // MEDIDO: `listShots` recebe o ID da CENA, não do episódio — passar o
    // episódio devolvia "Scene not found" e derrubava a montagem.
    const todos = creative.listScenes(episode.id).flatMap((sc) => storyboard.listShots(sc.id))
    for (const [i, imp] of importados.entries()) {
      const shot = todos[i]
      segments.push({
        clip: imp.clip,
        voice: shot?.voiceAssetId ? storyboard.assetAbsolutePath(shot.voiceAssetId) : null,
        text: shot?.dialogue ? shot.dialogue.split('\n').slice(1).join(' ').trim() : null,
        // a duração do plano importado é a do arquivo (medida de verdade)
        duration: Number(spawnSync(ffprobeBin(), ['-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1', imp.clip]).stdout.toString().trim()) || 6,
      })
    }
  }

  for (const scene of creative.listScenes(episode.id)) {
    for (const shot of storyboard.listShots(scene.id)) {
      // Os clipes do motor próprio são `parallax-<n>-<titulo>.mp4` (o nome
      // antigo `shot-*` era do camera-motion simples).
      const clip = join(
        summary.path,
        'exports',
        `parallax-${shot.orderIndex + 1}-${shot.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.mp4`,
      )
      if (!existsSync(clip)) continue
      segments.push({
        clip,
        voice: shot.voiceAssetId ? storyboard.assetAbsolutePath(shot.voiceAssetId) : null,
        text: shot.dialogue ? shot.dialogue.split('\n').slice(1).join(' ').trim() : null,
        duration: shotDuration(shot),
      })
    }
  }
  log(`segmentos para montar: ${segments.length}`)

  // 6.1 — vídeo: concat demuxer com os clipes na ordem
  const concatList = segments.map((s) => `file '${s.clip}'`).join('\n')
  const concatFile = join(root, 'concat.txt')
  writeFileSync(concatFile, concatList)
  const videoOnly = join(root, 'video.mp4')
  // RE-ENCODE no concat: com `-c copy` o muxer empacota clipes de timebases
  // ligeiramente diferentes e o arquivo final nasce com NAL inválido
  // (MEDIDO: o hentai anterior decodia com "Invalid NAL unit size" aos
  // montes). Re-encodar em H.264 com o mesmo preset do burn é alguns minutos
  // e entrega um arquivo limpo.
  let r = spawnSync(FFMPEG, [
    '-y', '-f', 'concat', '-safe', '0', '-i', concatFile,
    '-c:v', 'libx264', '-tune', 'animation', '-preset', 'medium', '-crf', '17',
    '-pix_fmt', 'yuv420p', '-r', '24',
    videoOnly,
  ])
  if (r.status !== 0) {
    console.error('concat de vídeo falhou:', r.stderr?.toString().slice(-400))
    process.exit(1)
  }

  // 6.2 — legendas: o .ass clássico (branco, contorno preto, base central)
  const assPath = join(root, 'legendas.ass')
  const assLines: string[] = [
    '[Script Info]',
    'Title: ' + story.title,
    'ScriptType: v4.00+',
    'PlayResX: 1920',
    'PlayResY: 1080',
    'WrapStyle: 0',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    // legenda branca clássica: preenchimento branco, contorno preto, base central
    'Style: Default,DejaVu Sans,20,&H00FFFFFF,&H000019FF,&H00000000,&H96000000,-1,0,0,0,100,100,0,0,1,2.2,1,2,60,60,34,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ]
  const fmtTime = (t: number) => {
    const h = Math.floor(t / 3600)
    const m = Math.floor((t % 3600) / 60)
    const s = Math.floor(t % 60)
    const cs = Math.round((t % 1) * 100)
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`
  }
  let cursor = 0
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!
    const from = cursor
    cursor += seg.duration
    if (!seg.text || !seg.voice) continue
    const dur = Number(
      spawnSync(ffprobeBin(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', seg.voice])
        .stdout.toString()
        .trim(),
    )
    const end = from + (Number.isFinite(dur) ? Math.min(dur, 7.4) : 7)
    const speaker = seg.text.split(':')[0]
    const text = seg.text.includes(':') ? seg.text.split(':').slice(1).join(':').trim() : seg.text
    assLines.push(`Dialogue: 0,${fmtTime(from + 0.35)},${fmtTime(end)},Default,${speaker ?? ''},0,0,0,,${(text ?? '').replace(/([{}\\]])/g, '$1')}`)
  }
  writeFileSync(assPath, assLines.join('\n'))

  // A faixa de áudio é RE-ENCODADA: os mp3 do Edge têm taxas e quadros
  // ligeiramente diferentes, e o concat com `-c copy` engasga neles
  // ("invalid dropping st:0"). Re-encodar em AAC normaliza a pista inteira.
  const audioTrack = join(root, 'audio.m4a')
  {
    const segFiles: string[] = []
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!
      if (seg.voice) {
        segFiles.push(`file '${seg.voice}'`)
      } else {
        const silence = join(root, `sil-${i}.m4a`)
        spawnSync(FFMPEG, [
          '-y', '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${seg.duration.toFixed(3)}`,
          '-c:a', 'aac', '-b:a', '192k', silence,
        ])
        segFiles.push(`file '${silence}'`)
      }
    }
    writeFileSync(concatFile, segFiles.join('\n'))
    r = spawnSync(FFMPEG, [
      '-y', '-f', 'concat', '-safe', '0', '-i', concatFile,
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
      audioTrack,
    ])
    if (r.status !== 0) {
      console.error('concat de áudio falhou:', r.stderr?.toString().slice(-300))
      process.exit(1)
    }
  }

  // 6.4 — casamento final: vídeo + áudio + legenda queimada
  // A pista de áudio precisa ter A MESMA duraçăo do vídeo: as vozes do Edge
  // duram ~3 s e o silêncio 8 s, então a faixa somada fica MENOR que o vídeo
  // e o burn sai cortado (MEDIDO: 524 s em vez de 1088 s). O apad estica a
  // faixa com silêncio até a duraçăo exata do corte.
  const targetSeconds = segments.reduce((sum, seg) => sum + seg.duration, 0)
  // A voz normalizada: loudnorm para -16 LUFS (o alvo de streaming) e o
  // apad estica até a duração EXATA do corte. Sem normalizar, as vozes do
  // Edge saem baixas e o episódio "não tem áudio" no alto-falante.
  const audioNormalized = join(root, 'audio-normalized.m4a')
  r = spawnSync(FFMPEG, [
    '-y', '-i', audioTrack,
    '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
    audioNormalized,
  ])
  if (r.status !== 0) {
    console.error('normalização do áudio falhou:', r.stderr?.toString().slice(-300))
    process.exit(1)
  }
  const audioPadded = join(root, 'audio-padded.m4a')
  r = spawnSync(FFMPEG, [
    '-y', '-i', audioNormalized,
    '-af', `apad`, '-t', targetSeconds.toFixed(3),
    '-c:a', 'aac', '-b:a', '192k',
    audioPadded,
  ])
  if (r.status !== 0) {
    console.error('apad do áudio falhou:', r.stderr?.toString().slice(-300))
    process.exit(1)
  }

  const finalBurned = join(root, 'final-burned.mp4')
  const finalName = `${story.projectName.replace(/[^a-z0-9]+/gi, '-')}.mp4`
  r = spawnSync(FFMPEG, [
    '-y',
    '-i', videoOnly,
    '-i', audioPadded,
    '-vf', `subtitles='${assPath}'`,
    '-c:v', 'libx264', '-tune', 'animation', '-preset', 'slow', '-crf', String(QUALITY.crf), '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k',
    '-movflags', '+faststart',
    finalBurned,
  ])
  if (r.status !== 0) {
    console.error('queima da legenda falhou:', r.stderr?.toString().slice(-500))
    process.exit(1)
  }

  const duration = Number(spawnSync(ffprobeBin(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', finalBurned]).stdout.toString().trim())
  log(`MP4 final: ${finalBurned} — ${duration ? (duration / 60).toFixed(1) : '?'} min`)

  // VERIFICAÇÃO DE ÁUDIO (o usuário reportou silêncio): medir o volume real
  // da pista. Se estiver mudo, FALHA ALTO — não entrega vídeo sem som.
  const probe = spawnSync(FFMPEG, ['-i', finalBurned, '-af', 'volumedetect', '-f', 'null', '-'])
  const volOut = String(probe.stderr ?? '')
  const meanVol = /mean_volume: (-?[\d.]+) dB/.exec(volOut)?.[1]
  const maxVol = /max_volume: (-?[\d.]+) dB/.exec(volOut)?.[1]
  const hasAudioStream = /Audio:/.test(String(probe.stdout)) || /Audio:/.test(volOut)
  log(`áudio: stream=${hasAudioStream} mean=${meanVol ?? '?'}dB max=${maxVol ?? '?'}dB`)
  if (!hasAudioStream || meanVol === undefined || Number(meanVol) <= -40) {
    console.error('FALHA: o MP4 final está SEM ÁUDIO audível (mean=' + meanVol + 'dB). Corrija antes de entregar.')
    process.exit(1)
  }

  // ------------------------------------------------------------------ 7. dossiê

  log('=== FASE 7: DOSSIÊ ===')
  const dossierService = new DossierService(summary.path, systemClock)
  const dossierChars = creative.listCharacters()
  const episodesData = creative.listEpisodes().map((ep) => ({
    season: ep.season,
    number: ep.number,
    title: ep.title,
    synopsis: ep.synopsis ?? '',
    scenes: [] as string[],
  }))
  const manifest = ctx.manifest
  const dossierResult = dossierService.generate(
    {
      name: manifest.name,
      description: manifest.description ?? '',
      medium: 'anime',
      title: manifest.config.title,
      genres: manifest.config.genres,
      contentRating: manifest.config.contentRating ?? '12',
      language: 'pt-BR',
      aspectRatio: manifest.config.aspectRatio,
      resolution: '1920x1080',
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
      licenseTier: 'Mirai Studio (free)',
      storyBible: {
        premise: creative.getBible().premise,
        themes: creative.getBible().themes,
        tone: creative.getBible().tone,
        message: creative.getBible().message,
        narrativeRules: creative.getBible().narrativeRules,
        coreConcepts: creative.getBible().coreConcepts,
        genreNotes: creative.getBible().genreNotes,
      },
      styleBible: storyboard.getStyleBible(),
      characters: dossierChars.map((ch) => ({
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
      episodes: episodesData,
      tasks: ctx.production.listTasks().map((t) => ({ title: t.title, status: t.status, priority: t.priority, dueDate: t.dueDate })),
      // o QC real do projeto, mapeado como o handler do app faz
      qc: (() => {
        const qcReport = ctx.production.runQc(manifest.config.contentRating ?? null)
        return {
          errors: qcReport.errorCount,
          warnings: qcReport.warningCount,
          infos: qcReport.infoCount,
          top: qcReport.findings
            .filter((f) => f.severity === 'ERROR' || f.severity === 'WARNING')
            .slice(0, 8),
        }
      })(),
    } as never,
    null,
    '2.1.1-alpha.2-gen',
  )
  log('dossiê:', dossierResult.txtPath, '|', dossierResult.pdfPath)

  // ------------------------------------------------------------------ entrega

  log('=== ENTREGA ===')
  const outDir = join(DOWNLOADS, story.projectName.replace(/[^a-z0-9]+/gi, '-'))
  mkdirSync(outDir, { recursive: true })
  spawnSync('cp', [finalBurned, join(outDir, finalName)])
  spawnSync('cp', [dossierResult.txtPath, join(outDir, 'dossier.txt')])
  if (existsSync(dossierResult.pdfPath)) spawnSync('cp', [dossierResult.pdfPath, join(outDir, 'dossier.pdf')])
  log('ENTREGUE em:', outDir)
  log('  -', finalName, `(${duration ? (duration / 60).toFixed(1) : '?'} min)`)
  log('  - dossier.txt / dossier.pdf')
  projects.close()
}

void main()
