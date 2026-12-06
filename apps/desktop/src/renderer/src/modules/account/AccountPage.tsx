/**
 * AccountPage — a CONTA do autor e a vitrine de projetos PÚBLICOS.
 *
 * O que o autor pediu: quem se cadastrar (ou entrar com a conta Google) pode
 * ver os projetos que OS OUTROS publicaram — mas só os que foram publicados
 * como PÚBLICOS. Produção privada continua invisível para os demais.
 *
 * HONESTIDADE:
 * - O botão "Entrar com o Google" é REAL: usa o Google Identity Services e o
 *   servidor verifica a assinatura do token. Sem um Client ID configurado em
 *   Settings → Conta, o botão explica o que falta em vez de fingir.
 * - Nada de "usuários online" inventado: a lista vem do servidor que o autor
 *   configurou (Settings → Collaboration).
 */
import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, KeyRound, LogIn, LogOut, ShieldCheck, UserPlus, Users } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { invoke } from '../../lib/ipc'
import { Badge, Button, Card, Input, Label } from '../../system/ui'
import { toast } from '../../store/appStore'
import { EmptyState } from '../../system/EmptyState'

interface AccountSession {
  token: string
  handle: string
  google: boolean
  email?: string
  displayName?: string
}

interface AccountProfile {
  handle: string
  createdAt: string
  sessions: number
  projects: number
}

interface PublicProject {
  id: string
  title: string
  tagline?: string
  tags?: string[]
  author?: { handle?: string; displayName?: string }
  downloads?: number
  createdAt?: string
}

/** O Client ID do Google vem de Settings (é público, mas é do dono do app). */
async function googleClientId(): Promise<string> {
  try {
    const s = (await invoke('settings:get', {})) as { ai?: { googleClientId?: string } }
    return s?.ai?.googleClientId?.trim() ?? ''
  } catch {
    return ''
  }
}

/**
 * Pede o ID token ao Google. Carrega o GIS (Google Identity Services) e abre
 * o seletor de conta. Sem Client ID, devolve null e a UI explica.
 */
async function requestGoogleIdToken(clientId: string): Promise<string | null> {
  if (!clientId) return null
  await new Promise<void>((resolve, reject) => {
    if (document.getElementById('gis-script')) return resolve()
    const script = document.createElement('script')
    script.id = 'gis-script'
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Não foi possível carregar o script do Google.'))
    document.head.appendChild(script)
  })
  const google = (window as unknown as { google?: { accounts?: { id?: { initialize: (c: unknown) => void; prompt: () => void } } } }).google
  if (!google?.accounts?.id) throw new Error('O Google Identity Services não carregou.')
  return new Promise<string | null>((resolve) => {
    google.accounts.id.initialize({
      client_id: clientId,
      callback: (response: { credential?: string }) => resolve(response.credential ?? null),
      cancel: () => resolve(null),
    })
    google.accounts.id.prompt()
  })
}

export function AccountPage() {
  const t = useT()
  const [session, setSession] = useState<AccountSession | null>(null)
  const [profile, setProfile] = useState<AccountProfile | null>(null)
  const [handle, setHandle] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [googleId, setGoogleId] = useState('')
  const [publics, setPublics] = useState<PublicProject[] | null>(null)

  const refresh = useCallback(async () => {
    const me = (await invoke('account:me', {})) as AccountProfile | null
    setProfile(me)
  }, [])

  useEffect(() => {
    void refresh()
    void googleClientId().then(setGoogleId)
  }, [refresh])

  const doRegister = async () => {
    setBusy(true)
    try {
      const s = (await invoke('account:register', { handle, password })) as AccountSession
      setSession(s)
      toast({ kind: 'success', title: `Conta criada: ${s.handle}` })
      await refresh()
    } catch (err) {
      toast({ kind: 'error', title: 'Não foi possível criar a conta', description: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const doLogin = async () => {
    setBusy(true)
    try {
      const s = (await invoke('account:login', { handle, password })) as AccountSession
      setSession(s)
      toast({ kind: 'success', title: `Bem-vindo, ${s.handle}` })
      await refresh()
    } catch (err) {
      toast({ kind: 'error', title: 'Não foi possível entrar', description: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const doGoogle = async () => {
    setBusy(true)
    try {
      const idToken = await requestGoogleIdToken(googleId)
      if (!idToken) {
        toast({
          kind: 'error',
          title: 'Login do Google cancelado',
          description: googleId ? undefined : 'Configure o Client ID em Settings → Conta.',
        })
        return
      }
      const s = (await invoke('account:google', { idToken, clientId: googleId })) as AccountSession
      setSession(s)
      toast({ kind: 'success', title: `Entrou com a conta Google: ${s.email ?? s.handle}` })
      await refresh()
    } catch (err) {
      toast({ kind: 'error', title: 'Falha no login do Google', description: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const doLogout = async () => {
    await invoke('account:logout', {})
    setSession(null)
    setProfile(null)
    toast({ kind: 'info', title: 'Sessão encerrada' })
  }

  const loadPublics = async () => {
    const catalog = (await invoke('server:browse', {})) as { projects?: PublicProject[] }
    setPublics(catalog.projects ?? [])
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-display text-2xl font-semibold text-white">{t('Conta & Comunidade')}</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-300">
          {t(
            'Entre com sua conta (ou com a conta Google) para ver os projetos que os outros autores publicaram como PÚBLICOS. Produção privada nunca aparece aqui.',
          )}
        </p>
      </div>

      {/* ---- quem está logado ---- */}
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-sakura-300" />
          <h2 className="text-sm font-semibold text-white">{t('Sua conta')}</h2>
        </div>
        {profile ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="emerald">{profile.handle}</Badge>
            <Badge tone="slate">
              {profile.projects} {t('produções')}
            </Badge>
            <Badge tone="slate">{profile.sessions} sessões</Badge>
            {session?.google ? <Badge tone="violet">{session.email ?? 'Google'}</Badge> : null}
            <Button variant="ghost" onClick={doLogout} className="ml-auto">
              <LogOut className="mr-1 h-4 w-4" /> {t('Sair')}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-slate-400">{t('Nenhuma conta conectada.')}</p>
        )}
      </Card>

      {/* ---- entrar / cadastrar ---- */}
      {!profile ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-sakura-300" />
              <h2 className="text-sm font-semibold text-white">{t('Conta local')}</h2>
            </div>
            <div>
              <Label htmlFor="acc-handle">{t('Usuário')}</Label>
              <Input id="acc-handle" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="meu-usuario" />
            </div>
            <div>
              <Label htmlFor="acc-pass">{t('Senha')}</Label>
              <Input id="acc-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="flex gap-2">
              <Button variant="primary" onClick={doLogin} loading={busy}>
                <LogIn className="mr-1 h-4 w-4" /> {t('Entrar')}
              </Button>
              <Button variant="ghost" onClick={doRegister} loading={busy}>
                <UserPlus className="mr-1 h-4 w-4" /> {t('Criar conta')}
              </Button>
            </div>
          </Card>

          <Card className="flex flex-col gap-3 p-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-sakura-300" />
              <h2 className="text-sm font-semibold text-white">{t('Conta Google')}</h2>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              {t(
                'Entra com a sua conta Google. O app usa o Google Identity Services e o servidor VERIFICA a assinatura do token — não existe login falso aqui.',
              )}
            </p>
            {googleId ? (
              <Button variant="primary" onClick={doGoogle} loading={busy}>
                <LogIn className="mr-1 h-4 w-4" /> {t('Entrar com o Google')}
              </Button>
            ) : (
              <div className="rounded-lg border border-dashed border-white/15 p-3 text-xs text-slate-400">
                {t('Sem Client ID do Google configurado.')}{' '}
                {t('Crie um em Google Cloud Console (OAuth 2.0 Client ID, tipo Web) e cole em Settings → Conta.')}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* ---- projetos públicos ---- */}
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-sakura-300" />
            <h2 className="text-sm font-semibold text-white">{t('Projetos públicos')}</h2>
          </div>
          <Button variant="ghost" onClick={loadPublics}>
            <ExternalLink className="mr-1 h-4 w-4" /> {t('Atualizar lista')}
          </Button>
        </div>
        {publics === null ? (
          <p className="text-xs text-slate-400">
            {t('A lista vem do servidor configurado em Settings → Collaboration. Clique em "Atualizar lista".')}
          </p>
        ) : publics.length === 0 ? (
          <EmptyState
            title={t('Nenhum projeto público ainda')}
            description={t('Quando alguém publicar uma produção como PÚBLICA, ela aparece aqui.')}
          />
        ) : (
          <div className="grid gap-2 md:grid-cols-2">
            {publics.map((p) => (
              <div key={p.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                <div className="text-sm font-medium text-white">{p.title}</div>
                {p.tagline ? <div className="text-xs text-slate-400">{p.tagline}</div> : null}
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <Badge tone="slate">{p.author?.handle ?? p.author?.displayName ?? 'autor'}</Badge>
                  {(p.tags ?? []).slice(0, 4).map((tag) => (
                    <Badge key={tag} tone="slate">
                      {tag}
                    </Badge>
                  ))}
                  <Badge tone="slate">{(p.downloads ?? 0).toLocaleString('pt-BR')} downloads</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}