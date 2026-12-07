/**
 * KaggleGpuCard — o setup único da GPU gratuita do Kaggle.
 *
 * O autor não precisa saber o que é um kaggle.json. Este cartão:
 *   1. diz ONDE conseguir (o link que abre a página certa),
 *   2. recebe o conteúdo colado (o arquivo tem duas linhas),
 *   3. grava em ~/.kaggle/kaggle.json com permissão 600,
 *   4. testa de verdade — se a credencial funcionar, aparece "conectado".
 *
 * Nada de credencial no repositório: ela vive na máquina do usuário, e o
 * gerador a lê quando dispara a geração com `--gpu kaggle`.
 */
import { useCallback, useEffect, useState } from 'react'
import { Check, CloudUpload, ExternalLink, KeyRound, Loader2, TriangleAlert } from 'lucide-react'
import { invoke } from '../../lib/ipc'
import { toast } from '../../store/appStore'
import { useT } from '../../lib/i18n'
import { Badge, Button, Input, Label } from '../../system/ui'

interface Status {
  configured: boolean
  valid: boolean
  username: string
  error: string
}

const STEPS = [
  {
    title: 'Abra a página do Kaggle',
    detail: 'kaggle.com/settings — precisa estar logado (com o Google, de graça).',
    link: 'https://www.kaggle.com/settings',
  },
  {
    title: 'Role até "API" e clique em "Create New Token"',
    detail: 'O Kaggle gera e baixa um arquivo chamado kaggle.json automaticamente.',
  },
  {
    title: 'Cole o conteúdo dele aqui',
    detail: 'São duas linhas: {"username":"seu_usuario","key":"uma_chave_longa"}.',
  },
]

export function KaggleGpuCard() {
  const t = useT()
  const [status, setStatus] = useState<Status | null>(null)
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const r = (await invoke('gpu:kaggleStatus', {})) as Status
      setStatus(r)
    } catch {
      setStatus({ configured: false, valid: false, username: '', error: 'não foi possível ler a credencial' })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const save = async () => {
    setBusy(true)
    try {
      const r = (await invoke('gpu:kaggleSave', { payload: pasted.trim() })) as Status
      setStatus(r)
      if (r.valid) {
        toast({ kind: 'success', title: `Kaggle conectado — ${r.username}` })
        setPasted('')
      } else {
        toast({ kind: 'error', title: 'A credencial não funcionou', description: r.error })
      }
    } catch (err) {
      toast({ kind: 'error', title: 'Não foi possível gravar', description: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-white">{t('GPU gratuita (Kaggle)')}</h3>
          <p className="mt-1 max-w-xl text-xs text-slate-400">
            {t(
              '30 horas por semana de GPU de verdade, sem cartão de crédito. É ela que roda o movimento do anime. A configuração é uma vez só.',
            )}
          </p>
        </div>
        {status?.valid ? (
          <Badge tone="emerald">
            <Check className="mr-1 inline h-3 w-3" />
            {status.username}
          </Badge>
        ) : (
          <Badge tone="amber">
            <TriangleAlert className="mr-1 inline h-3 w-3" />
            {t('não configurado')}
          </Badge>
        )}
      </div>

      {/* ---- onde conseguir ---- */}
      <ol className="flex flex-col gap-2">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3 rounded-lg border border-white/10 bg-white/[0.03] p-3">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sakura-500/20 text-[11px] font-semibold text-sakura-200">
              {i + 1}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-medium text-white">
                {s.title}
                {s.link ? (
                  <a
                    href={s.link}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-2 inline-flex items-center gap-1 text-[11px] text-sakura-300 hover:text-sakura-200"
                  >
                    abrir <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
              <div className="text-[11px] text-slate-400">{s.detail}</div>
            </div>
          </li>
        ))}
      </ol>

      {/* ---- colar a credencial ---- */}
      <div className="flex flex-col gap-2">
        <Label htmlFor="kaggle-json">{t('Conteúdo do kaggle.json')}</Label>
        <textarea
          id="kaggle-json"
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          placeholder={'{"username":"seu_usuario","key":"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"}'}
          rows={3}
          className="w-full rounded-md border border-white/15 bg-black/30 p-2 font-mono text-[11px] text-white placeholder:text-slate-600"
        />
        <div className="flex items-center gap-2">
          <Button variant="primary" onClick={save} loading={busy} disabled={!pasted.trim()}>
            <CloudUpload className="mr-1 h-4 w-4" /> {t('Gravar e testar')}
          </Button>
          <Button variant="ghost" onClick={refresh}>
            {t('Verificar de novo')}
          </Button>
          {status?.configured && !status.valid ? (
            <span className="text-[11px] text-amber-300">{status.error}</span>
          ) : null}
        </div>
        <p className="text-[10px] text-slate-500">
          {t('A credencial fica em ~/.kaggle/kaggle.json na SUA máquina, com permissão 600. Ela nunca vai para o repositório.')}
        </p>
      </div>

      {/* ---- para onde isso leva ---- */}
      <div className="rounded-lg border border-dashed border-white/15 p-3 text-[11px] text-slate-400">
        <KeyRound className="mr-1 inline h-3 w-3" />
        {t(
          'Com isso gravado, gere o episódio com --gpu kaggle: o app sobe o notebook, executa na GPU, baixa os planos e monta o MP4 dublado sozinho.',
        )}
      </div>
    </div>
  )
}