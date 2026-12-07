# Mirai Studio — geração de anime na GPU gratuita do Kaggle

**Um clique para ter GPU de verdade.** Este notebook instala o estúdio inteiro
e gera o episódio sem cota, sem cartão de crédito e sem marca d'água.

## Por que existe

A cota gratuita do Hugging Face (ZeroGPU) acaba — foi medido: ~34 imagens por
janela, depois `event: error` em todos os espaços. A máquina do autor não tem
GPU utilizável (medido: GT 740M de 2013, 2 GB — não roda SDXL, nem AnimateDiff,
nem Wan). O **Kaggle dá 30 h/semana de GPU T4/P100 de graça**: com ela, a
arte-chave *e* o movimento rodam local, sem cota nenhuma.

## Como usar (3 passos)

1. **Abra o Kaggle** → *Create → New Notebook*.
2. **Ative a GPU:** *Settings → Accelerator → GPU T4 x2* (ou P100). Sem GPU o
   notebook ainda roda, mas o movimento cai no fallback de crossfade.
3. **Cole o conteúdo de [`anime_gpu.ipynb`](./anime_gpu.ipynb)** e clique em
   *Run All* — ou suba o notebook pelo menu do Kaggle.

O resultado fica em `/kaggle/working/out/episode.mp4`.

## O que roda dentro

| Etapa | O quê | Modelo |
|---|---|---|
| Arte-chave | a receita de prompt **medida** (qualidade na frente; os tokens que corrompiam o VAE foram removidos) | Animagine XL 4.0 (ou Illustrious) |
| Consistência | **seed fixa por personagem** + descritor visual fixo | o próprio SDXL |
| Movimento | **imagem-para-vídeo**: anima a arte que já geramos, o rosto é preservado por design | Wan 2.2 I2V (A14B fp8) |
| Interpolação | 16 → 24 fps com `minterpolate` (suavidade de TV) | FFmpeg |
| Acabamento | a grade de estúdio (contraste/saturação/vinheta) que o app aplica | FFmpeg |
| Montagem | concat → MP4 | FFmpeg |

A **voz e a legenda** entram na fase do app (Edge TTS + `.ass` queimado) — o
notebook entrega o vídeo, o app entrega o episódio dublado.

## O elenco (onde a consistência é decidida)

Na célula 5 do notebook:

```python
CAST = [
  {'name': 'Malfoid', 'descriptor': '1girl, long white blonde hair, yellow eyes, sly smile, slender, cute face', 'seed': 4242},
]
```

- `descriptor` — tags visuais em inglês (cabelo, olhos, roupa). É o que define o personagem.
- `seed` — **o que segura o rosto no episódio inteiro**. Meu mesmo seed + cena
  diferente = mesmo rosto (medido). Cada personagem tem a sua; se você quiser
  um rosto diferente, troque a seed.

## Notas honestas

- O notebook **descobre os nomes dos nós** do ComfyUI instalado (`resolve_node`)
  em vez de fixá-los: os nós de vídeo Wan mudam de nome entre versões, e um
  nome fixo derrubava o workflow com *"Class type not found"*.
- A 1ª execução baixa ~25 GB de modelos. As seguintes usam o cache do Kaggle.
- **Testado localmente** (contra um ComfyUI simulado): fila → histórico →
  download → 3 pose-chave → crossfade → acabamento → MP4 24fps. A parte que
  só existe com GPU real (a inferência do SDXL e do Wan) não pôde ser testada
  aqui — a máquina não tem GPU.