/**
 * generate-manga.ts — o gerador dos dois MANGÁS (normal e +18), pela mesma
 * estrada do anime: serviços REAIS do app, nada de mock.
 *
 *   bun scripts/generate-manga.ts --manga nagatoro   (mangá normal)
 *   bun scripts/generate-manga.ts --manga hentai     (mangá +18)
 *
 * O QUE ELE CRIA, de verdade e retomável:
 *   1. projeto com medium MANGA (manifesto, banco, pastas)
 *   2. bíblia, estilo, elenco e locações da história
 *   3. CAPÍTULOS (episódios) com título e sinopse próprios
 *   4. roteiro: cenas → shots (o storyboard que o mangá vira página)
 *   5. PÁGINAS e PAINÉS pelo `autoBoard` do MangaService
 *   6. pacote do capítulo (.zip) + roteiro de letra (.ass)
 *
 * As IMAGENS dos painéis dependem de GPU (espaço do HF/Kaggle). Sem cota, o
 * mangá nasce com a estrutura completa e os painéis marcados como TODO — o
 * app os preenche quando houver GPU, sem precisar regerar nada.
 */
import { mkdirSync, existsSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  CreativeService,
  LoggerService,
  ProjectService,
  StoryboardService,
  openDatabase,
  runMigrations,
  systemClock,
  APP_DB_MIGRATIONS,
  type AppDirs,
  type MangaService,
} from '@mirai/core'
import { ProjectConfig, type ProjectMedium } from '@mirai/shared'
import { STORIES, type Story, type StoryScene, type StoryCharacter } from './story-data'

// ------------------------------------------------------------------ argumentos

const args = process.argv.slice(2)
const mangaArg = args[args.indexOf('--manga') + 1]
const downloadsArg = args.indexOf('--downloads') >= 0 ? args[args.indexOf('--downloads') + 1] : `${process.env.HOME}/Downloads`
if (!mangaArg || !(mangaArg in STORIES)) {
  console.error('uso: bun scripts/generate-manga.ts --manga <nagatoro|hentai> [--downloads DIR]')
  process.exit(1)
}

/**
 * Os CAPÍTULOS do mangá. O anime usa uma história contínua de 23 min; o mangá
 * precisa de CAPÍTULOS com começo, meio e fim próprios — é a unidade que o
 * leitor consume. Cada capítulo puxa as cenas da história que cabem nele.
 */
const CHAPTERS: Record<string, Array<{ title: string; synopsis: string }>> = {
  nagatoro: [
    {
      title: 'Capítulo 1 — O Caderno Secreto',
      synopsis:
        'Rui Toma desenha escondido no clube de arte quando Hina Semura invade o seu caderno. A provocação começa — e o segredo dele deixa de ser só dele.',
    },
    {
      title: 'Capítulo 2 — a Provocação tem Método',
      synopsis:
        'Hina descobre que basta um elogio para o senpai travar. Ela transforma isso em rotina; ele começa a desenhar, de propósito, o que a faz calar.',
    },
    {
      title: 'Capítulo 3 — o Festival',
      synopsis:
        'A antologia do clube de arte precisa ficar pronta. Rui oferece uma história sem mostrar o nome; Hina insiste em assinar junto.',
    },
    {
      title: 'Capítulo 4 — Assinar com o Nome',
      synopsis:
        'O senpai finalmente mostra o que desenha. A provocação vira outra coisa — e nenhum dos dois sabe o que fazer com isso.',
    },
  ],
  hentai: [
    {
      title: 'Capítulo 1 — a Modelo e o Caderno',
      synopsis:
        'O clube de arte à noite, a modelo que posa e o caderno que não devia estar aberto. A provocação deixa de ser brincadeira quando a porta fecha.',
    },
    {
      title: 'Capítulo 2 — Pose Depois da Pose',
      synopsis:
        'O estudo do corpo humano vira desculpa. Cada pose pedida dura mais que o necessário, e o lápis começa a tremer.',
    },
    {
      title: 'Capítulo 3 — a Antologia Não Publicada',
      synopsis:
        'O que era para ser um estudo técnico se transforma numa história que nenhum dos dois vai conseguir olhar de novo da mesma forma.',
    },
    {
      title: 'Capítulo 4 — o Nome no Rodapé',
      synopsis:
        'A página final fica sem desenho. O que sobrou foi combinado — e assinado.',
    },
  ],
}

const MATURE = mangaArg === 'hentai'
const story: Story = STORIES[mangaArg]!
const DOWNLOADS = downloadsArg!
const FFMPEG = '/home/llinux/mirai-studio/apps/desktop/resources/ffmpeg/ffmpeg'
const log = (...parts: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...parts)

/**
 * O tipo de plano pelo texto — o padrão que dá ritmo de mangá (a página
 * alterna plano aberto e close; painel repetido vira monotonia).
 */
const pickShotType = (text: string): 'WIDE' | 'MEDIUM' | 'CLOSE_UP' | 'OVER_THE_SHOULDER' => {
  const t = text.toLowerCase()
  if (/grita|berra|explode|correu|saiu|bateu|porta/i.test(t)) return 'WIDE'
  if (/olha|olhou|encara|fita/i.test(t)) return 'CLOSE_UP'
  if (/sussurr|baixo|segredo|conta/i.test(t)) return 'OVER_THE_SHOULDER'
  return 'MEDIUM'
}

// ------------------------------------------------------------------ bootstrap

const GEN_ROOT = process.env.MIRAI_GEN_ROOT ?? join(homedir(), 'mirai-gen')

async function main() {
  // O MESMO bootstrap do gerador de anime: raiz persistente, dirs no formato
  // que os serviços esperam (logs/backups/appDb) e banco migrado.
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
  runMigrations(appDb, APP_DB_MIGRATIONS, systemClock)
  const projects = new ProjectService({
    appDb,
    dirs,
    clock: systemClock,
    appVersion: '2.1.1-alpha.2-manga',
    logger,
    onJobUpdated: () => undefined,
  })

  // ------------------------------------------------------------- 1. projeto
  const projectName = `${story.title}${MATURE ? ' +18' : ''} — Mangá`
  const existing = projects.list().find((p) => p.name === projectName)
  /** O CAMINHO do projeto — o `open` trabalha com ele, não com o id. */
  let projectPath: string
  if (existing) {
    projectPath = existing.path
    log('projeto reaproveitado:', projectPath)
  } else {
    // MEDIDO: ProjectService.create EXIGE que o diretório do projeto já
    // exista (ele apenas entra e escreve o manifesto dentro).
    const projectDir = join(dirs.projectsDefaultDir, projectName.replace(/[^a-z0-9]+/gi, '-'))
    mkdirSync(projectDir, { recursive: true })
    const created = projects.create({
      name: projectName,
      description: story.description,
      dir: projectDir,
      config: {
        title: story.title,
        medium: 'MANGA' as ProjectMedium,
        language: 'pt-BR',
        aspectRatio: '4:3',
        episodeCount: CHAPTERS[mangaArg].length,
        pagesPerChapter: 18,
        contentRating: (MATURE ? '18+' : '13+') as '18+' | '13+',
        genres: story.genre.split(',').map((g) => g.trim()),
        resolution: { width: 1600, height: 1800 },
        fps: 24,
      } as Partial<ProjectConfig>,
    })
    projectPath = created.path
    log('projeto criado:', projectName)
  }
  /**
   * `projects.create` devolve um `ProjectSummary` (tem `.path`), e `open`
   * recebe o CAMINHO, não o id — MEDIDO: passar o id fazia `opened.summary`
   nacer undefined e estourar em "Cannot read properties of undefined".
   */
  const opened = await projects.open(projectPath)
  const creative = opened.creative as CreativeService
  const storyboard = opened.storyboard as StoryboardService
  const manga = opened.manga as MangaService
  log('projeto aberto:', opened.summary.path)

  // ------------------------------------------------------------- 2. bíblia/elenco
  const bible = creative.getBible()
  creative.updateBible({
    ...bible,
    premise: story.premise,
    themes: story.themes,
    tone: story.tone,
    message: MATURE
      ? 'O consentimento e o respeito são a linha: a provocação só continua enquanto os dois quiserem.'
      : 'A coragem de ser visto é o que transforma a provocação em afeto.',
    // MEDIDO: `narrativeRules` é uma STRING única (não array) — passar array
    // dava "Invalid story bible" e não deixava o mangá nascer.
    narrativeRules: [
      'Cena a cena, o painel seguinte nunca repete o enquadramento do anterior.',
      'A expressão do personagem carrega a fala — o painel sem balão ainda fala.',
      'O silêncio entre dois painéis é ritmo, não buraco.',
    ].join('\n'),
  })
  log('bíblia gravada')

  const existingChars = creative.listCharacters()
  for (const c of story.characters as StoryCharacter[]) {
    if (existingChars.some((x) => x.name === c.name)) continue
    creative.createCharacter({
      name: c.name,
      role: c.role as never,
      // MEDIDO: `age` do CharacterInput é uma STRING ("17"), não número —
      // passar o número dava "Invalid character" e o mangá nascia sem elenco.
      age: c.age === undefined ? undefined : String(c.age),
      appearance: c.appearance,
      personality: c.personality,
      voice: c.voice,
      bio: c.bio,
    })
  }
  const cast = creative.listCharacters()
  log('elenco:', cast.map((c) => c.name).join(', '))

  for (const loc of story.locations) {
    if (creative.listLocations().some((l) => l.name === loc.name)) continue
    creative.createLocation({ name: loc.name, description: loc.description, timeOfDay: 'UNSPECIFIED' })
  }
  const locations = creative.listLocations()
  log('locações:', locations.length)

  // ------------------------------------------------------------- 3-6. capítulos
  const chapters = CHAPTERS[mangaArg]!
  const entregues: Array<{ title: string; pages: number; panels: number; zip: string; lettering: string }> = []

  for (let c = 0; c < chapters.length; c++) {
    const chapter = chapters[c]!
    const scenesDaHistoria: StoryScene[] = story.scenes.slice(
      Math.floor((c * story.scenes.length) / chapters.length),
      Math.ceil(((c + 1) * story.scenes.length) / chapters.length),
    )
    if (scenesDaHistoria.length === 0) continue

    const eps = creative.listEpisodes()
    let episodeId: string
    const jaExiste = eps.find((e) => e.title === chapter.title)
    if (jaExiste) {
      episodeId = jaExiste.id
    } else {
      // createEpisode NÃO recebe projectId: o CreativeService trabalha no
      // projeto ABERTO (medido: o campo não existe no EpisodeInput).
      const ep = creative.createEpisode({
        season: 1,
        number: c + 1,
        title: chapter.title,
        synopsis: chapter.synopsis,
      })
      episodeId = ep.id
      // as cenas deste capítulo
      for (const sc of scenesDaHistoria) {
        const scene = creative.createScene(episodeId, {
          title: `${sc.loc} — ${sc.time}`,
          locationId: locations.find((l) => l.name === sc.loc)?.id,
          timeOfDay: sc.time,
          synopsis: sc.lines.map((l) => `${l.who}: ${l.text}`).join('\n').slice(0, 600),
          characterIds: [],
        })
        // Os shots = as falas da cena, na ordem (é o que o autoBoard vira
        // painel). MEDIDO: createShot recebe (sceneId, input) e o input NÃO
        // tem `orderIndex` nem `sceneId` — a ordem é a da inserção, e passar
        // os campos errados dava "Too few parameter values were provided".
        for (const line of sc.lines) {
          storyboard.createShot(scene.id, {
            title: `${line.who} — ${line.text.slice(0, 40)}`,
            dialogue: `${line.who}\n${line.text}`,
            shotType: pickShotType(line.text),
            durationSeconds: 3,
          })
        }
      }
    }

    // ------------------------------------------------------------- 5. autoBoard
    const board = manga.autoBoard(episodeId, 4)

    /**
     * Os BALÕES: o `autoBoard` cria o painel com `lettering: []` (medido) —
     * sem este passo o roteiro de letra nasce com "(no lettering)" em todos
     * os painéis, e um mangá sem balão não é mangá. Aqui cada painel recebe a
     * fala do shot que ele referencia, com o tipo de balão pelo conteúdo
     * (grito = balão de explosão, sussurro = balão trêmulo).
     */
    const personagemPorNome = new Map(cast.map((c) => [c.name, c.id]))
    const bubbleKind = (text: string): 'SPEECH' | 'SHOUT' | 'WHISPER' | 'THOUGHT' => {
      const t = text.toLowerCase()
      if (/grita|berra|explode|não aguento|sai de perto/i.test(t)) return 'SHOUT'
      if (/sussurr|baixo|segredo|ninguém pode|entre nós/i.test(t)) return 'WHISPER'
      if (/pens|será que|e se|hm+$/i.test(t)) return 'THOUGHT'
      return 'SPEECH'
    }
    let bubbles = 0
    const pages = manga.listPages(episodeId)
    for (const page of pages) {
      for (const panel of manga.listPanels(page.id)) {
        if (!panel.shotId) continue
        // `requireShot` é privado; a leitura vai direto ao banco do projeto
        // (é a mesma consulta que o serviço faz, sem API nova).
        const shot = opened.db
          .prepare('SELECT dialogue FROM shots WHERE id = ?')
          .get(panel.shotId) as { dialogue: string | null } | undefined
        const dialogue = (shot?.dialogue ?? '').trim()
        if (!dialogue) continue
        const [who, ...resto] = dialogue.split('\n')
        const text = (resto.join('\n') || who || '').trim()
        if (!text) continue
        manga.updatePanel(panel.id, {
          shotId: panel.shotId,
          lettering: [
            {
              kind: bubbleKind(text),
              characterId: personagemPorNome.get((who ?? '').trim()),
              text,
              x: 0.5,
              y: 0.14,
              width: 0.62,
              tail: 'BOTTOM_LEFT',
              orderIndex: 0,
            },
          ],
        })
        bubbles++
      }
    }
    log(`  ${bubbles} balões preenchidos no capítulo ${c + 1}`)

    const panelCount = pages.reduce((n, p) => n + manga.listPanels(p.id).length, 0)

    // ------------------------------------------------------------- 6. pacotes
    const zip = manga.exportChapterPackage(episodeId)
    const lettering = manga.exportLetteringScript(episodeId)
    log(
      `capítulo ${c + 1}/${chapters.length}: ${chapter.title} → ${board.pages} páginas, ${panelCount} painéis · ` +
        `zip ${(zip.bytes / 1024).toFixed(0)} KB · lettering ${(lettering.bubbles)} balões`,
    )
    entregues.push({ title: chapter.title, pages: board.pages, panels: panelCount, zip: zip.path, lettering: lettering.path })
  }

  // ------------------------------------------------------------------ entrega
  const outDir = join(DOWNLOADS, projectName.replace(/[^a-z0-9]+/gi, '-'))
  mkdirSync(outDir, { recursive: true })
  for (const e of entregues) {
    if (existsSync(e.zip)) spawnSync('cp', [e.zip, join(outDir, `${e.title.replace(/[^a-z0-9]+/gi, '-')}.zip`)])
    if (existsSync(e.lettering)) spawnSync('cp', [e.lettering, join(outDir, `${e.title.replace(/[^a-z0-9]+/gi, '-')}-lettering.ass`)])
  }
  log('ENTREGUE em:', outDir)
  for (const e of entregues) log(`  · ${e.title} — ${e.pages} páginas / ${e.panels} painéis`)
}

void main().catch((err) => {
  console.error('FALHA:', err instanceof Error ? (err.stack ?? err.message) : String(err))
  process.exit(1)
})