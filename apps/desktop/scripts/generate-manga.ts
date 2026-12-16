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
import { STORIES, type Story } from './story-data'
import { MANGA_ARCS, type ArcLine } from './manga-arcs'
import { MANGA_ARCS_EXT } from './manga-arcs-extra'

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

/**
 * Quebra uma fala nas SUAS FRASES — cada uma vira um painel com o seu balão.
 * MEDIDO e pedido pelo autor: "mais painéis e balões por fala, se houver mais
 * de uma fala do personagem na fala". Sem isso, um parágrafo inteiro caberia
 * num único balão, o que não é como um mangá é desenhado.
 */
const sentences = (text: string): string[] => {
  const parts = text
    .split(/(?<=[.!?])\s+|(?<=…)\s+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
  return parts.length > 0 ? parts : [text]
}

/**
 * A DECOMPOSIÇÃO de uma linha do arco em PAINÉS — o ritmo de mangá.
 *
 * Cada linha de diálogo rende:
 *   · 1 painel por FRASE (o balão daquela frase)
 *   · 1 painel de REAÇÃO de quem ouve (o mangá respira entre as falas)
 * Cada linha de ação rende 2 painéis: o plano que abre e o detalhe que fecha.
 */
const panelsFor = (line: ArcLine, previousSpeaker: string): Array<{ title: string; dialogue: string; shotType: string }> => {
  const isAction = !line.who
  if (isAction) {
    return [
      { title: `Cena — ${line.text.slice(0, 44)}`, dialogue: line.text, shotType: 'WIDE' },
      { title: `Meio — ${line.text.slice(0, 40)}`, dialogue: '', shotType: 'OVER_THE_SHOULDER' },
      { title: `Detalhe — ${line.text.slice(0, 40)}`, dialogue: '', shotType: 'CLOSE_UP' },
    ]
  }
  const who = line.who
  const phrases = sentences(line.text)
  const out = phrases.map((phrase, i) => ({
    title: `${who} #${i + 1} — ${phrase.slice(0, 38)}`,
    dialogue: `${who}\n${phrase}`,
    shotType: i === 0 ? line.move : (i % 2 === 0 ? 'CLOSE_UP' : 'OVER_THE_SHOULDER'),
  }))
  /**
   * A REAÇÃO de quem ouve — sempre. MEDIDO: restringir ao "falador mudou"
   * deixava o capítulo em 24-26 páginas, abaixo dos 30 que o autor pediu. O
   * mangá de verdade respira: entre duas falas entra o rosto de quem escuta.
   */
  out.push({
    title: `Reação — ouve ${who}`,
    dialogue: '',
    shotType: 'OVER_THE_SHOULDER',
  })
  // O DETALHE: a cena ou o objeto enquanto a fala paira — o painel que dá
  // ritmo e dá respiro ao leitor (um mangá feito à mão tem muitos desses).
  out.push({
    title: `Detalhe — ${who}`,
    dialogue: '',
    shotType: 'CLOSE_UP',
  })
  return out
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

  // Os ARCOS deste mangá (um por capítulo) — é o material que dá 30+ páginas.
  /**
   * O arco completo do capítulo = a primeira metade + a segunda. Sem a
   * segunda, o capítulo parava em ~16 páginas (medido) — abaixo dos 30 que o
   * autor pediu.
   */
  const arcs = (MANGA_ARCS[mangaArg] ?? []).map((half, i) => [
    ...half,
    ...(MANGA_ARCS_EXT[mangaArg]?.[i] ?? []),
  ])
  const totalCaps = Math.max(chapters.length, arcs.length)

  for (let c = 0; c < totalCaps; c++) {
    const chapter = chapters[c] ?? { title: `Capítulo ${c + 1}`, synopsis: story.premise }
    // O arco deste capítulo; sem arco, o mangá não tem página.
    const arc = arcs[c] ?? []
    if (arc.length === 0) continue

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
      /**
       * O arco vira CENAS em blocos de 9 linhas (um "momento" por cena), e
       * cada LINHA vira 2-4 PAINÉIS pela decomposição (frases + reação de quem
       * ouve). É o que leva o capítulo a 30+ páginas sem inventar história:
       * o mangá respira entre as falas, como um feito à mão.
       */
      const BLOCK = 9
      for (let b = 0; b < arc.length; b += BLOCK) {
        const bloco = arc.slice(b, b + BLOCK)
        const primeira = bloco[0]!.text
        const scene = creative.createScene(episodeId, {
          title: `${chapter.title} — painel ${b + 1}..${Math.min(b + BLOCK, arc.length)}`,
          timeOfDay: MATURE ? 'NIGHT' : c % 2 === 0 ? 'DAY' : 'DUSK',
          synopsis: primeira.slice(0, 600),
          characterIds: [],
        })
        let anterior = ''
        for (const line of bloco) {
          for (const panel of panelsFor(line, anterior)) {
            storyboard.createShot(scene.id, {
              title: panel.title,
              dialogue: panel.dialogue || undefined,
              shotType: panel.shotType,
              durationSeconds: 3,
            })
          }
          if (line.who) anterior = line.who
        }
      }
    }

    // ------------------------------------------------------------- 5. autoBoard
    const board = manga.autoBoard(episodeId, 5)

    /**
     * Os BALÕES: o `autoBoard` cria o painel com `lettering: []` (medido) —
     * sem este passo o roteiro de letra nasce com "(no lettering)" em todos
     * os painéis, e um mangá sem balão não é mangá. Aqui cada painel recebe a
     * fala do shot que ele referencia, com o tipo de balão pelo conteúdo
     * (grito = balão de explosão, sussurro = balão trêmulo).
     */
    const personagemPorNome = new Map(cast.map((c) => [c.name, c.id]))
    /**
   * O tipo do balão pelo CONTEÚDO e por quem fala.
   * MEDIDO: linha de AÇÃO (narração de cena, `who` vazio) estava caindo em
   * balão de fala — "Manhã seguinte. A biblioteca, quase vazia" virava um
   * sussurro dentro de balão. Narração de cena é `NARRATION` (caixa de
   * legenda), sem personagem.
   */
    const bubbleKind = (text: string, who: string): 'NARRATION' | 'SPEECH' | 'SHOUT' | 'WHISPER' | 'THOUGHT' => {
      if (!who) return 'NARRATION'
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
        /**
         * MEDIDO: o `split('\n')` assumia "quem\ntexto". Numa linha de AÇÃO a
         * fala é só o texto (sem o "quem"), então o texto INTEIRO entrava no
         * lugar do nome e a narração de cena nascia como balão de fala.
         * Sem newline = narração, com newline = (quem, texto).
         */
        const hasSpeaker = dialogue.includes('\n')
        const [whoLine, ...resto] = dialogue.split('\n')
        const who = (hasSpeaker ? (whoLine ?? '') : '').trim()
        const text = (hasSpeaker ? resto.join('\n') : (whoLine ?? '')).trim()
        if (!text) continue
        manga.updatePanel(panel.id, {
          shotId: panel.shotId,
          lettering: [
            {
              kind: bubbleKind(text, (who ?? '').trim()),
              // Narração de cena não tem personagem (e o balão fica solto).
              characterId: (who ?? '').trim() ? personagemPorNome.get((who ?? '').trim()) : undefined,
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