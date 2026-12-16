/**
 * generate-novel.ts — o gerador das LIGHT NOVELS e WEB NOVELS.
 *
 *   bun scripts/generate-novel.ts --novel nagatoro   (light novel, 13+)
 *   bun scripts/generate-novel.ts --novel hentai     (web novel, +18)
 *
 * Pelo MESMO princípio do mangá: serviços REAIS do app, nada mock. O
 * `LightNovelService` (pacote shared, entidade lightNovel) já tem volumes,
 * capítulos, sinopse e ponto de vista — o que este gerador faz é puxar os
 * ARCOS do mangá e transformá-los em PROSA.
 *
 * A diferença entre o mangá e a novel é o MEIO, não a história: o mangá
 * decompõe a fala em painéis; a novel costura a mesma fala em parágrafos,
 * com narração, ação e ritmo. O arco é o mesmo — a página é outra.
 */
import { mkdirSync, existsSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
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
} from '@mirai/core'
import { type ProjectMedium } from '@mirai/shared'
import { STORIES } from './story-data'
import { MANGA_ARCS } from './manga-arcs'
import { MANGA_ARCS_EXT } from './manga-arcs-extra'

// ------------------------------------------------------------------ argumentos

const args = process.argv.slice(2)
const novelArg = args.indexOf('--novel') >= 0 ? args[args.indexOf('--novel') + 1] : ''
const downloadsArg = args.indexOf('--downloads') >= 0 ? args[args.indexOf('--downloads') + 1] : `${homedir()}/Downloads`
/** O meio: LIGHT_NOVEL (volume encadernado, 13+) ou WEB_NOVEL (serializada, +18). */
const mediumArg = args.indexOf('--medium') >= 0 ? args[args.indexOf('--medium') + 1] : ''
if (!novelArg || !(novelArg in STORIES)) {
  console.error('uso: bun scripts/generate-novel.ts --novel <nagatoro|hentai> [--medium LIGHT_NOVEL|WEB_NOVEL] [--downloads DIR]')
  process.exit(1)
}

const MATURE = novelArg === 'hentai'
const MEDIUM: ProjectMedium = (mediumArg.toUpperCase() as ProjectMedium) || (MATURE ? 'WEB_NOVEL' : 'LIGHT_NOVEL')
const QUALITY_LABEL = MEDIUM === 'WEB_NOVEL' ? 'Web Novel' : 'Light Novel'
const story = STORIES[novelArg]!
const DOWNLOADS = downloadsArg!
const log = (...parts: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...parts)

const GEN_ROOT = process.env.MIRAI_GEN_ROOT ?? join(homedir(), 'mirai-gen')

// ------------------------------------------------------------------ prosa

/**
 * A FALA de um personagem, com o verbo dicendi que a prosa pede.
 * O mangá põe a fala num balão; a novel precisa de quem a trouxe, com a
 * pontuação e o gesto — por isso o dicionário por personagem.
 */
const SPEAKING: Record<string, string> = {
  hina: 'Hina respondeu',
  rui: 'Rui murmurou',
  mika: 'Mika cantarolou',
  goto: 'Goto resmungou',
  ayane: 'Ayane provocou',
  soma: 'Soma sussurrou',
  natsu: 'Natsu avisou',
}

/**
 * Transforma uma linha do arco em PROSA.
 * Linha de ação → narração de cena, em tempo presente, sem aspas.
 * Linha de fala → verbo dicendi + a fala entre aspas.
 */
const proseFor = (line: { who: string; text: string }): string => {
  const who = line.who.trim()
  if (!who) return `${line.text}`
  const speaker = SPEAKING[who] ?? `${who} disse`
  return `${speaker}: — ${line.text}`
}

/** O parágrafo de cena que abre o capítulo (a novel abre com atmosfera). */
const chapterOpening = (title: string): string =>
  `${title}

` +
  (MATURE
    ? `A noite caía sobre o clube de arte como um pano. A luz da lâmpada só alcançava o tamborete no fundo da sala, e todo o resto do prédio já tinha ido embora. Rui não havia notado a hora. Rui raramente notava.`
    : `A tarde entrava pelas janelas altas do clube de arte e deitava a luz no chão em faixas compridas. Rui tinha parado de contar o tempo fazia muito tempo — desenhar sempre fazia isso por ele — e a sala, àquela hora, era só dele.`)

async function main() {
  const dirs: AppDirs = {
    root: GEN_ROOT,
    logs: join(GEN_ROOT, 'logs'),
    backups: join(GEN_ROOT, 'backups'),
    projectsDefaultDir: join(GEN_ROOT, 'projects'),
    appDb: join(GEN_ROOT, 'app.sqlite'),
  }
  mkdirSync(dirs.projectsDefaultDir, { recursive: true })
  mkdirSync(dirs.backups, { recursive: true })

  const logger = new LoggerService({ logDir: dirs.logs })
  const appDb = openDatabase(dirs.appDb)
  runMigrations(appDb, APP_DB_MIGRATIONS, systemClock)
  const projects = new ProjectService({
    appDb, dirs, clock: systemClock, appVersion: '2.1.1-alpha.2-novel', logger,
    onJobUpdated: () => undefined,
  })

  // ------------------------------------------------------------- 1. projeto
  const projectName = `${story.title} — ${QUALITY_LABEL}`
  const existing = projects.list().find((p) => p.name === projectName)
  let projectPath: string
  if (existing) {
    projectPath = existing.path
    log('projeto reaproveitado:', projectPath)
  } else {
    const projectDir = join(dirs.projectsDefaultDir, projectName.replace(/[^a-z0-9]+/gi, '-'))
    mkdirSync(projectDir, { recursive: true })
    const created = projects.create({
      name: projectName,
      description: story.description,
      dir: projectDir,
      config: {
        title: story.title,
        medium: MEDIUM,
        language: 'pt-BR',
        aspectRatio: '16:9',
        episodeCount: 4,
        contentRating: (MATURE ? '18+' : '13+') as '18+' | '13+',
        genres: story.genre.split(',').map((g) => g.trim()),
        resolution: { width: 1920, height: 1080 },
        fps: 24,
      } as never,
    })
    projectPath = created.path
    log('projeto criado:', projectName)
  }

  const opened = await projects.open(projectPath)
  const creative = opened.creative as CreativeService
  const lightNovel = opened.lightNovel as import('@mirai/core').LightNovelService
  log('projeto aberto:', opened.summary.path)

  // ------------------------------------------------------------- 2. bíblia
  const bible = creative.getBible()
  creative.updateBible({
    ...bible,
    premise: story.premise,
    themes: story.themes,
    tone: story.tone,
    message: MATURE
      ? 'O consentimento e o respeito são a linha: a provocação só continua enquanto os dois quiserem.'
      : 'A coragem de ser visto é o que transforma a provocação em afeto.',
    narrativeRules: [
      'A prosa carrega o que o balão não cabia: o gesto, a pausa, o que não foi dito.',
      'Todo capítulo abre com atmosfera e fecha com imagem.',
      MEDIUM === 'WEB_NOVEL'
        ? 'Capítulos curtos, parágrafos curtos, um gancho no fim — o leitor de web novel lê no celular.'
        : 'Capítulos longos, cena por cena, arco por volume — o leitor de light novel lê um volume inteiro.',
    ].join('\n'),
  })
  log('bíblia gravada')

  // ------------------------------------------------------------- 3. volume
  const volumes = lightNovel.listVolumes()
  let volumeId: string
  const volumeTitle = MATURE ? 'Vol. 1 — depois do clube' : 'Vol. 1 — a arte de provocar'
  const jaExiste = volumes.find((v) => v.title === volumeTitle)
  if (jaExiste) {
    volumeId = jaExiste.id
    log('volume reaproveitado:', volumeTitle)
  } else {
    const vol = lightNovel.createVolume({ number: 1, title: volumeTitle })
    volumeId = vol.id
    log('volume criado:', volumeTitle)
  }

  // ------------------------------------------------------------- 4. capítulos
  const arcs = (MANGA_ARCS[novelArg] ?? []).map((half, i) => [
    ...half,
    ...(MANGA_ARCS_EXT[novelArg]?.[i] ?? []),
  ])
  const capTitles = MATURE
    ? ['a Modelo e o Caderno', 'Pose Depois da Pose', 'a Antologia Não Publicada', 'o Nome no Rodapé']
    : ['O Caderno Secreto', 'a Provocação tem Método', 'o Festival', 'Assinar com o Nome']

  const chaptersExistentes = lightNovel.listChapters(volumeId)
  const escritos: Array<{ title: string; chapterId: string; words: number }> = []

  for (let c = 0; c < arcs.length; c++) {
    const arc = arcs[c]!
    const title = `Capítulo ${c + 1} — ${capTitles[c] ?? `arco ${c + 1}`}`
    const capExiste = chaptersExistentes.find((ch) => ch.title === title)

    // --------------------------------------------------------------- 4a. a prosa
    const paragraphs: string[] = [chapterOpening(title)]
    let lastWho = ''
    for (const line of arc) {
      // a narração muda de parágrafo quando o falador muda (ritmo de prosa)
      if (line.who && lastWho && line.who !== lastWho) paragraphs.push('')
      paragraphs.push(proseFor(line))
      lastWho = line.who
    }
    // o gancho de fim (a web novel vive disso)
    if (MEDIUM === 'WEB_NOVEL') {
      paragraphs.push('')
      paragraphs.push(c === arcs.length - 1 ? '— Continua.' : 'O capítulo seguinte vem amanhã.')
    }
    const body = paragraphs.join('\n\n')

    // --------------------------------------------------------------- 4b. grava
    if (capExiste) {
      lightNovel.updateChapter(capExiste.id, {
        synopsis: body.slice(0, 7900),
        // MEDIDO: `pov` é um OBJETO { povType, povCharacterId? }, não a string
      // do tipo — passar a string deixava o capítulo sem ponto de vista.
      pov: { povType: MEDIUM === 'WEB_NOVEL' ? 'THIRD_PERSON_LIMITED' : 'THIRD_PERSON_OMNISCIENT' },
      })
      escritos.push({ title, chapterId: capExiste.id, words: body.split(/\s+/).length })
      log(`capítulo ${c + 1}/${arcs.length}: ${title} (reaproveitado, ${body.split(/\s+/).length} palavras)`)
      continue
    }
    const cap = lightNovel.createChapter({
      volumeId,
      number: c + 1,
      title,
      synopsis: body.slice(0, 7900),
      pov: MEDIUM === 'WEB_NOVEL' ? 'THIRD_PERSON_LIMITED' : 'THIRD_PERSON_OMNISCIENT',
    })
    escritos.push({ title, chapterId: cap.id, words: body.split(/\s+/).length })
    log(`capítulo ${c + 1}/${arcs.length}: ${title} — ${body.split(/\s+/).length} palavras`)
  }

  // ------------------------------------------------------------- 5. entrega
  const outDir = join(DOWNLOADS, projectName.replace(/[^a-z0-9]+/gi, '-'))
  mkdirSync(outDir, { recursive: true })
  const slug = (s2: string) => s2.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')
  const full = [chapterOpening(volumeTitle)]
  for (const e of escritos) {
    const cap = lightNovel.getChapter(e.chapterId)
    full.push(`\n\n# ${cap.title}\n\n${cap.synopsis ?? ''}`)
  }
  writeFileSync(join(outDir, `${slug(volumeTitle)}.md`), full.join('\n'), 'utf8')
  writeFileSync(
    join(outDir, 'indice.json'),
    JSON.stringify(
      { volume: volumeTitle, medium: MEDIUM, chapters: escritos.map((e) => ({ title: e.title, words: e.words })) },
      null,
      1,
    ),
    'utf8',
  )
  log('ENTREGUE em:', outDir)
  for (const e of escritos) log(`  · ${e.title} — ${e.words} palavras`)
  const totalWords = escritos.reduce((n, e) => n + e.words, 0)
  log(`  TOTAL: ${totalWords} palavras (~${Math.round(totalWords / 250)} min de leitura)`)
}

void main().catch((err) => {
  console.error('FALHA:', err instanceof Error ? (err.stack ?? err.message) : String(err))
  process.exit(1)
})