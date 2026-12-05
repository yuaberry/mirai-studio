/**
 * AnimeSpacePool — o rodízio entre espaços, a autodetecção do prefixo da API
 * e o portão de conteúdo adulto, travados em testes sem rede.
 */
import { describe, expect, it } from 'vitest'
import { MiraiError } from '@mirai/shared'
import {
  AnimeSpacePool,
  MATURE_NEGATIVE_PROMPT,
  animagineRunAdapter,
  findImagePath,
  waiGenerateAdapter,
  type SpaceAdapter,
} from '../src/huggingFaceSpace'
import { FakeResponse, makeFetch, type RecordedCall } from './fakes'

const PNG = new Uint8Array(4_000).fill(9)

function okSequence(path: string): (call: RecordedCall) => FakeResponse {
  return (call) => {
    if (call.init.method === 'POST') return new FakeResponse({ json: { event_id: 'e1' } })
    if (call.url.includes('/file=')) return new FakeResponse({ bytes: PNG })
    return new FakeResponse({
      text: `event: complete\ndata: ${JSON.stringify([[{ image: { path } }], { prompt: 'p' }])}`,
    })
  }
}

function poolWith(adapters: SpaceAdapter[], responder: (call: RecordedCall) => FakeResponse) {
  const transport = makeFetch(responder)
  const pool = new AnimeSpacePool({
    fetchFn: transport.fetchFn,
    adapters,
    pollMs: 0,
    retryDelayMs: 0,
    timeoutMs: 20_000,
  })
  return { pool, calls: transport.calls }
}

describe('a busca do caminho da imagem', () => {
  it('acha o path numa galeria (formato do Animagine)', () => {
    const payload = [[{ image: { path: '/tmp/gradio/a.png', url: 'https://x/file=' } }], { prompt: 'p' }]
    expect(findImagePath(payload)).toBe('/tmp/gradio/a.png')
  })

  it('acha o path numa imagem única (formato do genie)', () => {
    expect(findImagePath([{ path: '/tmp/gradio/b.webp' }])).toBe('/tmp/gradio/b.webp')
  })

  it('não aceita texto solto nem URL sem extensão', () => {
    expect(findImagePath(['um texto qualquer'])).toBeNull()
    expect(findImagePath([{ path: 'sem-extensao' }])).toBeNull()
  })
})

describe('o rodízio entre espaços', () => {
  it('entrega pelo segundo espaço quando o primeiro recusa', async () => {
    const a = animagineRunAdapter('a', 'https://a.hf.space')
    const b = animagineRunAdapter('b', 'https://b.hf.space')
    const ok = okSequence('/tmp/gradio/ok.png')
    const { pool, calls } = poolWith([a, b], (call) => {
      if (call.url.startsWith('https://a.hf.space') && call.init.method === 'GET') {
        return new FakeResponse({ text: 'event: error\ndata: null' })
      }
      return ok(call)
    })
    const result = await pool.generate({ prompt: 'p', seed: 5 })
    expect(result.bytes.length).toBe(PNG.length)
    expect(calls.some((c) => c.url.startsWith('https://b.hf.space'))).toBe(true)
  })

  it('quando ninguém entrega, o erro lista TODOS os motivos', async () => {
    const a = animagineRunAdapter('a', 'https://a.hf.space')
    const b = animagineRunAdapter('b', 'https://b.hf.space')
    const { pool } = poolWith([a, b], () => new FakeResponse({ text: 'event: error\ndata: null' }))
    await expect(pool.generate({ prompt: 'p' })).rejects.toThrow(/Nenhum espaço de anime/)
  })

  it('detecta o prefixo: /call dá 404 e o /gradio_api/call funciona', async () => {
    const a = animagineRunAdapter('a', 'https://a.hf.space')
    const ok = okSequence('/tmp/gradio/ok.png')
    const { pool, calls } = poolWith([a], (call) => {
      if (call.url.includes('/call/run') && !call.url.includes('/gradio_api/')) {
        return new FakeResponse({ status: 404, text: 'Not Found' })
      }
      return ok(call)
    })
    const result = await pool.generate({ prompt: 'p' })
    expect(result.bytes.length).toBe(PNG.length)
    expect(calls.some((c) => c.url.includes('/gradio_api/call/run'))).toBe(true)
  })
})

describe('o portão de conteúdo adulto', () => {
  it('uma cena +18 NUNCA vai para um espaço que censura NSFW', async () => {
    const safe = animagineRunAdapter('seguro', 'https://seguro.hf.space')
    const { pool } = poolWith([safe], okSequence('/tmp/gradio/ok.png'))
    await expect(pool.generate({ prompt: 'p', mature: true })).rejects.toThrow(MiraiError)
  })

  it('a cena +18 usa o espaço NSFW com o negative que proíbe menores', async () => {
    const mature = waiGenerateAdapter('nsfw', 'https://nsfw.hf.space')
    const { pool, calls } = poolWith([mature], okSequence('/tmp/gradio/ok.png'))
    const result = await pool.generate({ prompt: 'p', mature: true, seed: 11 })
    expect(result.bytes.length).toBe(PNG.length)
    const post = calls.find((c) => c.init.method === 'POST')
    const data = JSON.parse(String(post?.init.body)).data as unknown[]
    expect(data[1]).toBe(MATURE_NEGATIVE_PROMPT)
    expect(MATURE_NEGATIVE_PROMPT).toContain('underage')
    expect(MATURE_NEGATIVE_PROMPT).toContain('loli')
  })
})
