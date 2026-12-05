/**
 * HuggingFaceSpaceProvider — o dialeto Gradio medido contra o espaço real
 * (Animagine XL 3.1), travado em testes sem rede.
 */
import { describe, expect, it } from 'vitest'
import { MiraiError } from '@mirai/shared'
import {
  ANIMAGINE_SPACE,
  ANIME_NEGATIVE_PROMPT,
  HuggingFaceSpaceProvider,
} from '../src/huggingFaceSpace'
import { FakeResponse, makeFetch, type RecordedCall } from './fakes'

const PNG = new Uint8Array(4_000).fill(7)

function completedEvent(path: string, prompt = 'masterpiece, 1girl'): string {
  return `event: complete\ndata: ${JSON.stringify([
    [{ image: { path, url: 'https://host-errado.hf.spa/file=' + path }, caption: null }],
    { prompt },
  ])}`
}

function providerWith(responder: (call: RecordedCall) => FakeResponse) {
  const transport = makeFetch(responder)
  const provider = new HuggingFaceSpaceProvider({
    fetchFn: transport.fetchFn,
    timeoutMs: 20_000,
    pollMs: 0,
    retryDelayMs: 0,
  })
  return { provider, calls: transport.calls }
}

describe('o payload na ordem do espaço', () => {
  it('monta os 15 campos na ordem medida no /config', () => {
    const { provider } = providerWith(() => new FakeResponse({ json: { event_id: 'e1' } }))
    const data = provider.buildPayload({ prompt: '1girl, classroom', seed: 777 })
    expect(data).toHaveLength(15)
    expect(data[0]).toBe('1girl, classroom')
    expect(data[1]).toBe(ANIME_NEGATIVE_PROMPT)
    expect(data[2]).toBe(777)
    expect(data[3]).toBe(896) // width vem do aspectRatio
    expect(data[4]).toBe(1152)
    expect(data[8]).toBe('896 x 1152')
    expect(data[14]).toBe(true) // addQualityTags
  })

  it('respeita o aspectRatio escolhido', () => {
    const { provider } = providerWith(() => new FakeResponse({ json: { event_id: 'e1' } }))
    const data = provider.buildPayload({ prompt: 'p', aspectRatio: '1344 x 768' })
    expect(data[3]).toBe(1344)
    expect(data[4]).toBe(768)
    expect(data[8]).toBe('1344 x 768')
  })

  it('o negative prompt trava foto, 3D e marca d’água', () => {
    expect(ANIME_NEGATIVE_PROMPT).toContain('photorealistic')
    expect(ANIME_NEGATIVE_PROMPT).toContain('watermark')
    expect(ANIME_NEGATIVE_PROMPT).toContain('3d')
  })
})

describe('o fluxo fila → resultado → download', () => {
  it('gera a imagem e monta a URL pelo path (o host do espaço vem errado)', async () => {
    const path = '/tmp/gradio/abc/img.png'
    const { provider, calls } = providerWith((call) => {
      if (call.init.method === 'POST') return new FakeResponse({ json: { event_id: 'e9' } })
      if (call.url.includes('/file=')) return new FakeResponse({ bytes: PNG })
      return new FakeResponse({ text: completedEvent(path) })
    })
    const result = await provider.generate({ prompt: '1girl, classroom', seed: 42 })
    expect(result.bytes.length).toBe(PNG.length)
    expect(result.url).toBe(`${ANIMAGINE_SPACE.baseUrl}/file=${path}`)
    expect(result.url).not.toContain('.hf.spa/')
    expect(result.seed).toBe(42)
    // a chamada vai para /call/run (o /gradio_api/call/run dá 404 no espaço)
    expect(calls[0]?.url).toBe(`${ANIMAGINE_SPACE.baseUrl}/call/run`)
    expect(calls[0]?.init.method).toBe('POST')
    // o download acontece de verdade
    expect(calls.some((c) => c.url.includes('/file='))).toBe(true)
  })

  it('falha alto quando o espaço recusa a chamada', async () => {
    const { provider } = providerWith(() => new FakeResponse({ status: 500, text: 'queue full' }))
    await expect(provider.generate({ prompt: 'p' })).rejects.toThrow(MiraiError)
  })

  it('falha alto quando o espaço devolve event: error', async () => {
    const { provider } = providerWith((call) => {
      if (call.init.method === 'POST') return new FakeResponse({ json: { event_id: 'e1' } })
      return new FakeResponse({ text: 'event: error\ndata: {"message":"CUDA out of memory"}' })
    })
    await expect(provider.generate({ prompt: 'p' })).rejects.toThrow(/CUDA out of memory/)
  })

  it('falha alto quando o download vem vazio', async () => {
    const path = '/tmp/gradio/abc/img.png'
    const { provider } = providerWith((call) => {
      if (call.init.method === 'POST') return new FakeResponse({ json: { event_id: 'e1' } })
      if (call.url.includes('/file=')) return new FakeResponse({ bytes: new Uint8Array(10) })
      return new FakeResponse({ text: completedEvent(path) })
    })
    await expect(provider.generate({ prompt: 'p' })).rejects.toThrow(/vazio/)
  })

  it('o token é opcional e viaja no Authorization quando existe', async () => {
    const transport = makeFetch((call) =>
      call.init.method === 'POST'
        ? new FakeResponse({ json: { event_id: 'e1' } })
        : new FakeResponse({ text: completedEvent('/tmp/gradio/a.png') }),
    )
    const provider = new HuggingFaceSpaceProvider({ fetchFn: transport.fetchFn, token: 'hf_teste', pollMs: 0, retryDelayMs: 0 })
    // a chamada falha no download (o fake não tem /file=), mas o header já foi medido
    await provider.generate({ prompt: 'p' }).catch(() => undefined)
    const headers = transport.calls[0]?.init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer hf_teste')
  })
})
