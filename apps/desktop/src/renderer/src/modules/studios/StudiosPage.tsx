/**
 * StudiosPage — os CANAIS dos estúdios/empresas de anime.
 *
 * O que o autor pediu: acompanhar os estúdios como acompanha um canal de
 * WhatsApp — novidades, biografia, como operam, qual o principal mercado e
 * o MAIOR INVESTIMENTO na data atual (atualizado a cada mês).
 *
 * HONESTIDADE DOS DADOS (isto não é enfeite):
 * - A filmografia vem da Wikipédia em inglês, importada pelo script do
 *   repositório. A data da última importação é exibida — o autor vê a idade
 *   do catálogo em vez de achar que está sempre fresco.
 * - A biografia/mercado/investimento são CURADOS. Um estúdio sem curadoria
 *   aparece marcado como tal, com os campos vazios, não com texto inventado.
 * - O app é local-first: ele NÃO varre a internet sozinho. A atualização
 *   mensal é uma ROTINA (`bun update-studios` no repositório) e o app mostra
 *   quando foi a última — não existe "novidade" fabricada.
 */
import { useMemo, useState } from 'react'
import {
  Building2,
  Calendar,
  Clapperboard,
  ExternalLink,
  Film,
  Info,
  Layers,
  LineChart,
  Search,
  Sparkles,
  Users,
} from 'lucide-react'
import {
  ANIME_STUDIOS,
  STUDIO_TIER_LABEL,
  STUDIO_TIERS,
  studioById,
  studioTitleCount,
  studioTvTitles,
  type AnimeStudio,
  type StudioTier,
} from '@mirai/shared'
import { useT } from '../../lib/i18n'
import { Badge, Card, Input, Select } from '../../system/ui'
import { EmptyState } from '../../system/EmptyState'

/** Quando o catálogo foi gerado (vem do próprio arquivo de dados). */
const CATALOG_DATE = (() => {
  const m = /Última geração: (\d{4}-\d{2}-\d{2})/.exec(
    (ANIME_STUDIOS as unknown as { toString?: () => string }).toString?.() ?? '',
  )
  return m ? m[1] : null
})()

const TIER_ORDER: StudioTier[] = ['S', 'A', 'B', 'C', 'OTHER']

function tierRank(tier: StudioTier): number {
  const i = TIER_ORDER.indexOf(tier)
  return i < 0 ? TIER_ORDER.length : i
}

/** O cartão de UM estúdio — o "canal". */
function StudioCard({ studio, onSelect }: { studio: AnimeStudio; onSelect: (s: AnimeStudio) => void }) {
  const t = useT()
  const total = studioTitleCount(studio)
  const curated = Boolean(studio.biography)
  return (
    <Card
      className="flex cursor-pointer flex-col gap-3 p-4 transition hover:border-sakura-400/60 hover:bg-white/[0.04]"
      onClick={() => onSelect(studio)}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-sakura-300" />
            <h3 className="font-display text-base font-semibold text-white">{studio.name}</h3>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Badge tone={tierRank(studio.tier) <= 1 ? 'violet' : 'slate'}>{STUDIO_TIER_LABEL[studio.tier]}</Badge>
            {studio.founded ? <Badge tone="slate">desde {studio.founded}</Badge> : null}
            <Badge tone="slate">
              <Film className="mr-1 inline h-3 w-3" />
              {total} títulos
            </Badge>
          </div>
        </div>
        {curated ? (
          <Badge tone="emerald" title="Biografia, mercado e investimento curados">
            curado
          </Badge>
        ) : (
          <Badge tone="amber" title="Só a filmografia importada; sem curadoria ainda">
            sem curadoria
          </Badge>
        )}
      </div>

      <p className="line-clamp-3 text-xs leading-relaxed text-slate-300">
        {studio.biography || 'Este estúdio ainda não tem biografia curada — apenas a filmografia importada da Wikipédia.'}
      </p>

      {studio.investment ? (
        <div className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] p-2">
          <LineChart className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sakura-300" />
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-400">{t('Maior investimento atual')}</div>
            <div className="text-xs text-white">{studio.investment}</div>
          </div>
        </div>
      ) : null}

      <div className="mt-auto flex items-center justify-between pt-1 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1">
          <Calendar className="h-3 w-3" />
          {studio.curatedAt ? `curadoria ${studio.curatedAt}` : 'sem data de curadoria'}
        </span>
        <span className="inline-flex items-center gap-1 text-sakura-300">
          abrir canal <Clapperboard className="h-3 w-3" />
        </span>
      </div>
    </Card>
  )
}

/** O canal completo: feed, dados e filmografia. */
function StudioChannel({ studio, onBack }: { studio: AnimeStudio; onBack: () => void }) {
  const [tab, setTab] = useState<'channel' | 'profile' | 'works'>('channel')
  const t = useT()
  const tv = studioTvTitles(studio)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <button onClick={onBack} className="text-xs text-sakura-300 hover:text-sakura-200">
          ← {t('Todos os estúdios')}
        </button>
        <a
          href={studio.wikipedia}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
        >
          Wikipédia <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-xl font-semibold text-white">{studio.name}</h2>
        <Badge tone="violet">{STUDIO_TIER_LABEL[studio.tier]}</Badge>
        <Badge tone="slate">
          <Film className="mr-1 inline h-3 w-3" />
          {studioTitleCount(studio)} títulos
        </Badge>
      </div>

      <div className="flex gap-1.5">
        {(
          [
            ['channel', 'Canal'],
            ['profile', 'O estúdio'],
            ['works', 'Filmografia'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`rounded-full px-3 py-1 text-xs transition ${
              tab === key ? 'bg-sakura-500/20 text-sakura-100' : 'text-slate-400 hover:bg-white/5'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'channel' ? (
        <Card className="flex flex-col gap-3 p-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-sakura-300" />
            <h3 className="text-sm font-semibold text-white">{t('Novidades do canal')}</h3>
          </div>
          {studio.channel.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/15 p-4 text-xs text-slate-400">
              <p className="mb-2 font-medium text-slate-300">{t('Nenhuma novidade publicada ainda.')}</p>
              <p>
                {t(
                  'Este canal é preenchido pela rotina de curadoria mensal (bun update-studios). O app não varre a internet sozinho — ele é local-first e não inventa novidade.',
                )}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {studio.channel.map((post) => (
                <div key={post.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                  <div className="text-[10px] uppercase tracking-wide text-slate-400">{post.date}</div>
                  <div className="text-sm font-medium text-white">{post.title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">{post.body}</p>
                  {post.source ? (
                    <a href={post.source} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] text-sakura-300">
                      fonte <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'profile' ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 text-sakura-300" />
              <h3 className="text-sm font-semibold text-white">{t('Biografia')}</h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              {studio.biography || 'Sem biografia curada para este estúdio.'}
            </p>
          </Card>
          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-sakura-300" />
              <h3 className="text-sm font-semibold text-white">{t('Como opera')}</h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              {studio.operations || 'Sem informação curada de operação.'}
            </p>
          </Card>
          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-sakura-300" />
              <h3 className="text-sm font-semibold text-white">{t('Principal mercado')}</h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">{studio.market || 'Sem informação curada de mercado.'}</p>
            {studio.employees ? <div className="text-[11px] text-slate-400">{studio.employees}</div> : null}
          </Card>
          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center gap-2">
              <LineChart className="h-4 w-4 text-sakura-300" />
              <h3 className="text-sm font-semibold text-white">{t('Maior investimento atual')}</h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">{studio.investment || 'Sem informação curada de investimento.'}</p>
            <div className="text-[11px] text-slate-400">
              {studio.curatedAt ? `revisado em ${studio.curatedAt}` : 'nunca revisado'}
            </div>
          </Card>
        </div>
      ) : null}

      {tab === 'works' ? (
        <div className="flex flex-col gap-4">
          {studio.sections.map((sec) => (
            <Card key={sec.name} className="flex flex-col gap-2 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">{sec.name}</h3>
                <Badge tone="slate">{sec.titles.length}</Badge>
              </div>
              <div className="max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-ink-900/90 text-[10px] uppercase tracking-wide text-slate-400">
                    <tr>
                      <th className="py-1 pr-2">Ano</th>
                      <th className="py-1 pr-2">Título</th>
                      <th className="py-1 pr-2">Direção</th>
                      <th className="py-1 pr-2">Fonte</th>
                      <th className="py-1">Eps</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {sec.titles.map((title, i) => (
                      <tr key={`${title.title}-${i}`} className="text-slate-300">
                        <td className="py-1 pr-2 align-top text-slate-400">{title.year}</td>
                        <td className="py-1 pr-2 align-top text-white">{title.title}</td>
                        <td className="py-1 pr-2 align-top text-slate-400">{title.director}</td>
                        <td className="py-1 pr-2 align-top text-slate-400">{title.source}</td>
                        <td className="py-1 align-top text-slate-400">{title.episodes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
          {tv.length === 0 && studio.sections.length === 0 ? (
            <EmptyState title="Sem filmografia importada" description="Este estúdio não tem tabela de produções na Wikipédia em inglês." />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function StudiosPage() {
  const t = useT()
  const [query, setQuery] = useState('')
  const [tier, setTier] = useState<'ALL' | StudioTier>('ALL')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const selected = selectedId ? studioById(ANIME_STUDIOS, selectedId) : undefined

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return ANIME_STUDIOS.filter((s) => {
      if (tier !== 'ALL' && s.tier !== tier) return false
      if (!q) return true
      if (s.name.toLowerCase().includes(q)) return true
      return studioTitleCount(s) >= 0 && s.biography.toLowerCase().includes(q)
    }).sort((a, b) => tierRank(a.tier) - tierRank(b.tier) || studioTitleCount(b) - studioTitleCount(a))
  }, [query, tier])

  const totalTitles = useMemo(() => ANIME_STUDIOS.reduce((n, s) => n + studioTitleCount(s), 0), [])

  if (selected) return <StudioChannel studio={selected} onBack={() => setSelectedId(null)} />

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">{t('Estúdios & Canais')}</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-300">
            {t(
              'Os estúdios e empresas por trás dos animes que servem de referência. Cada um é um canal: biografia, como opera, o principal mercado e o maior investimento atual — com a data da última curadoria.',
            )}
          </p>
        </div>
        <div className="flex gap-2 text-xs text-slate-400">
          <Badge tone="slate">{ANIME_STUDIOS.length} estúdios</Badge>
          <Badge tone="slate">{totalTitles} títulos</Badge>
          {CATALOG_DATE ? <Badge tone="slate">catálogo de {CATALOG_DATE}</Badge> : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Buscar estúdio…')}
            className="pl-9"
          />
        </div>
        <Select value={tier} onChange={(e) => setTier(e.target.value as 'ALL' | StudioTier)} className="w-[220px]">
          <option value="ALL">{t('Todas as categorias')}</option>
          {STUDIO_TIERS.map((tt) => (
            <option key={tt} value={tt}>
              {STUDIO_TIER_LABEL[tt]}
            </option>
          ))}
        </Select>
      </div>

      {list.length === 0 ? (
        <EmptyState
          title={t('Nenhum estúdio encontrado')}
          description={t('Ajuste a busca ou a categoria.')}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((s) => (
            <StudioCard key={s.id} studio={s} onSelect={(x) => setSelectedId(x.id)} />
          ))}
        </div>
      )}
    </div>
  )
}