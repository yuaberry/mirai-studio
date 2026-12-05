/**
 * HentaiSection — a seção adulta do Hub.
 *
 * O QUE ELA RESOLVE (pedido do usuário)
 * -------------------------------------
 * "todos os animes que estão no site tem que ter na seção Hentai" — a seção
 * lista TUDO o que é adulto: as produções locais marcadas 18+ e os animes
 * publicados no servidor (o "site"). Nada fica de fora por estar no lugar
 * errado.
 *
 * "sem nenhuma print/screenshot" — os cards NÃO mostram imagem: só título,
 * tagline, autor, tags e sinais públicos (downloads). É a mesma linguagem
 * visual dos outros cards do Hub, então a seção é consistente com o resto
 * do app em vez de ser um grid de prints.
 *
 * A seção só existe com o Mature Content Mode ligado — a mesma regra dos
 * gêneros adultos, do Prompt Pack e dos presets de estilo.
 */
import type { ReactNode } from 'react'
import { Flame, Globe, Download, FolderOpen } from 'lucide-react'
import {
  isMatureGenre,
  isMatureRating,
  type ProjectSummary,
  type PublishManifest,
} from '@mirai/shared'
import { Badge, Card } from '../../system/ui'
import { EmptyState } from '../../system/EmptyState'
import { useServerCatalog } from '../../lib/queries'
import { formatBytes } from '../../lib/utils'

/** Um anime adulto publicado no site. Só metadados — nunca uma imagem. */
export function SiteAnimeCard({ anime, tr }: { anime: PublishManifest; tr: (key: string) => string }) {
  return (
    <Card className="flex flex-col gap-2 border-mirai-danger/25 bg-mirai-panel p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-display text-sm font-semibold text-mirai-text">{anime.title}</h3>
          <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-mirai-faint">
            <Globe className="h-3 w-3" />
            {anime.author.companyName || anime.author.socialName || anime.author.displayName}
          </p>
        </div>
        <Badge tone="danger">18+</Badge>
      </div>
      {anime.tagline && <p className="line-clamp-2 text-[11px] text-mirai-dim">{anime.tagline}</p>}
      <div className="flex flex-wrap gap-1">
        {anime.tags.slice(0, 5).map((tag) => (
          <span
            key={tag}
            className="rounded-full border border-mirai-line bg-mirai-bg px-2 py-0.5 text-[9px] text-mirai-dim"
          >
            {tag}
          </span>
        ))}
      </div>
      <div className="mt-auto flex items-center gap-3 pt-1 text-[10px] text-mirai-faint">
        <span className="flex items-center gap-1">
          <Download className="h-3 w-3" /> {anime.downloads}
        </span>
        {anime.totalBytes > 0 && <span>{formatBytes(anime.totalBytes)}</span>}
        <span className="ml-auto">{tr('on the site')}</span>
      </div>
    </Card>
  )
}

export function HentaiSection({
  projects,
  tr,
  renderProject,
}: {
  /** As produções locais ativas. */
  projects: ProjectSummary[]
  tr: (key: string) => string
  /** O ProjectCard do Hub, para a seção ficar idêntica ao resto do app. */
  renderProject: (project: ProjectSummary) => ReactNode
}) {
  const matureProjects = projects.filter(
    (p) => isMatureRating(p.contentRating) || (p.genres ?? []).some(isMatureGenre),
  )
  // O catálogo do site: TUDO o que foi publicado com gênero adulto.
  const catalog = useServerCatalog(true)
  const siteAnime = (catalog.data?.projects ?? []).filter((anime) =>
    anime.tags.some((tag) => isMatureGenre(tag)),
  )
  const total = matureProjects.length + siteAnime.length

  return (
    <section className="mt-8">
      <div className="mb-3 flex items-center gap-2">
        <Flame className="h-4 w-4 text-mirai-danger" />
        <h2 className="font-display text-[11px] font-bold tracking-[0.18em] text-mirai-faint uppercase">
          {tr('Hentai · adults only')}
        </h2>
        <span className="rounded-full bg-mirai-danger/15 px-2 py-0.5 text-[10px] font-bold text-mirai-danger">
          {total}
        </span>
        {catalog.isFetching && <span className="text-[10px] text-mirai-faint">{tr('syncing the site…')}</span>}
      </div>
      <p className="mb-3 text-[11px] text-mirai-faint">
        {tr('Every adult anime — your productions and everything published on the site. Cards carry metadata only, never screenshots.')}
      </p>

      {total === 0 ? (
        <Card className="border-dashed">
          <EmptyState
            icon={<Flame className="h-5 w-5" />}
            title={tr('No adult anime yet')}
            description={
              catalog.isError
                ? tr('No local production is rated 18+, and the publishing server is not reachable. Create an 18+ project to fill this section.')
                : tr('Create a project with an adult genre (Hentai, Erotica…) to see it here.')
            }
          />
        </Card>
      ) : (
        <>
          {matureProjects.length > 0 && (
            <div className="mb-4">
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-mirai-dim">
                <FolderOpen className="h-3.5 w-3.5" /> {tr('Your productions')}
              </h3>
              <div className="motion-stagger grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {matureProjects.map((project) => (
                  <div key={project.id}>{renderProject(project)}</div>
                ))}
              </div>
            </div>
          )}
          {siteAnime.length > 0 && (
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-mirai-dim">
                <Globe className="h-3.5 w-3.5" /> {tr('Published on the site')}
              </h3>
              <div className="motion-stagger grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {siteAnime.map((anime) => (
                  <SiteAnimeCard key={anime.id} anime={anime} tr={tr} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
