# COMO RODAR — 4 cliques e arrastar 1 arquivo

Você não precisa saber Kaggle. São 4 cliques. Leva 2 minutos.

---

## Antes de começar

O arquivo que você vai arrastar já está pronto na sua máquina:

```
/home/llinux/mirai-studio/tools/kaggle/anime_gpu.ipynb
```

Guarde esse caminho. É o único arquivo que você vai usar.

---

## Passo 1 — Abrir a página do Kaggle

Abra o navegador neste endereço:

**https://www.kaggle.com/code/new**

Se pedir para entrar, use **"Sign in with Google"** (é o mais rápido) ou crie
a conta com e-mail. A conta é grátis e não pede cartão.

---

## Passo 2 — Ligar a GPU (este passo é o que faz funcionar)

No canto direito da tela, procure o painel **"Settings"** (ou o ícone de
engrenagem ⚙️). Dentro dele:

- **Accelerator**: escolha **GPU T4 x2**
- **Language**: Python
- Clique em **Save**

> Sem este passo o notebook roda, mas o movimento fica no modo simples
> (crossfade). Com GPU ligada, ele usa o modelo de vídeo de verdade.

---

## Passo 3 — Arrastar o arquivo

Na tela do notebook, no lado esquerdo, tem uma lista de arquivos. Arraste o
arquivo

```
/home/llinux/mirai-studio/tools/kaggle/anime_gpu.ipynb
```

para dentro dessa área e solte.

Outro jeito: clique em **File → Import Notebook** e escolha o arquivo.

---

## Passo 4 — Clicar em Run All

No topo da tela, clique em **Run All** (▶▶).

Pronto. Agora é só esperar. O que vai acontecer, na ordem:

| Tempo | O que está fazendo |
|---|---|
| ~2 min | Instalando o ComfyUI e o FFmpeg |
| ~10 min | Baixando os modelos (25 GB na primeira vez; nas seguintes é rápido) |
| ~1 min/plano | Gerando as pose-chave do personagem |
| ~3 min/plano | Animando o plano com o modelo de vídeo |
| ~1 min/plano | Acabamento: interpolação 24fps + grade de cor |

Quando terminar, aparece um **vídeo na tela** e o arquivo fica em:

```
/kaggle/working/out/episode.mp4
```

Para baixar: clique nos **três pontinhos ⋮** ao lado do arquivo, em
**Download**. Ou use o painel da direita em **Output**.

---

## Se der erro

| Mensagem | O que é | O que fazer |
|---|---|---|
| `no GPU` / `CUDA` | A GPU não foi ligada | Volte ao Passo 2 |
| `nenhum destes nós existe` | Falta o suporte a vídeo do ComfyUI | Rode a célula 2 de novo (ela instala) |
| `class not found` | Os modelos não baixaram | Rode a célula 3 de novo |
| acabou a sessão | O Kaggle desconectou | Clique em **Run All** outra vez — nada é perdido |

---

## O que o notebook NÃO faz (e quem faz)

O notebook entrega o **vídeo** (arte-chave, movimento, acabamento). A **voz e
a legenda** entram depois, no app — lá o episódio sai dublado em PT-BR com a
legenda branca queimada.

---

## Os 6 planos que ele gera hoje

O notebook vem com 6 planos de teste para você ver o resultado rápido. Para
gerar o episódio inteiro, aumente na célula 5:

```python
'--shots', '6',      # → coloque o número de planos do episódio
```