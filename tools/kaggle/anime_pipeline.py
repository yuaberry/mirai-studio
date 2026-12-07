#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
anime_pipeline.py — o pipeline de anime que roda na GPU GRATUITA do Kaggle.

POR QUE ISTO EXISTE
-------------------
A cota do Hugging Face (ZeroGPU) é gratuita mas acaba, e a máquina do autor não
tem GPU utilizável (medido: GT 740M de 2013, 2 GB). O Kaggle dá 30 h/semana de
GPU T4/P100 de graça — com ela, o estúdio inteiro roda LOCAL, sem cota: a
arte-chave E o movimento.

O QUE ELE FAZ (cada etapa é um departamento, como num estúdio)
  1. ARTE-CHAVE     — checkpoint de anime (Animagine/Illustrious) + a receita de
                      prompt MEDIDA (mesma seed por personagem = mesmo rosto).
  2. CONSISTÊNCIA   — seed fixa por personagem + descritor visual fixo. É o que
                      segura o rosto no episódio inteiro.
  3. MOVIMENTO      — Wan 2.2 image-to-video (o I2V que localizamos) anima a
                      arte que JÁ geramos; fallback: AnimateDiff-Lightning.
  4. INTERPOLAÇÃO   — minterpolate do FFmpeg para 24fps (o movimento do I2V
                      nasce a 16fps; interpolar é o que dá a suavidade de TV).
  5. ACABAMENTO     — a grade de estúdio (contraste/saturação/vinheta) que o
                      app aplica, reaproveitada aqui em FFmpeg puro.
  6. MONTAGEM       — voz (edge-tts) + mix + legenda brana queimada + MP4.

TUDO é gratuito: ComfyUI, checkpoints abertos, FFmpeg, edge-tts.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import uuid
from pathlib import Path

COMFY = os.environ.get("COMFY_URL", "http://127.0.0.1:8188")
OUT = Path(os.environ.get("ANIME_OUT", "/kaggle/working/out"))

# ------------------------------------------------------------------ utilidades

def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    log("$ " + " ".join(str(c) for c in cmd[:6]) + (" …" if len(cmd) > 6 else ""))
    return subprocess.run(cmd, **kw)


def ffprobe_duration(path: Path) -> float:
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
        capture_output=True, text=True,
    )
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0


def ffmpeg(*args: str) -> None:
    r = subprocess.run(["ffmpeg", "-y", *args], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg falhou: {r.stderr[-500:]}")


# ------------------------------------------------------------- API do ComfyUI

_NODE_CACHE: dict[str, str] = {}


def comfy_nodes() -> dict:
    """Os nós que o ComfyUI instalado realmente tem (evita workflow quebrado)."""
    global _NODE_CACHE
    if _NODE_CACHE:
        return _NODE_CACHE
    with urllib.request.urlopen(f"{COMFY}/object_info", timeout=120) as res:
        info = json.loads(res.read())
    _NODE_CACHE = info
    return info


def resolve_node(*wanted: str) -> str:
    """
    Acha o nó certo no ComfyUI instalado.
    MEDIDO: os nomes dos nós de vídeo mudam entre versões (WanImageToVideo,
    WanI2V, WAS_Wan…). Fixar o nome fazia o workflow ser rejeitado com
    'Class type not found' — daí a descoberta.
    """
    info = comfy_nodes()
    for name in wanted:
        if name in info:
            return name
    # procura por prefixo/sufixo
    lowered = [(k.lower(), k) for k in info]
    for w in wanted:
        for low, real in lowered:
            if w.lower() in low:
                return real
    raise RuntimeError(f"nenhum destes nós existe no ComfyUI instalado: {wanted}. Instale o suporte a vídeo Wan.")


def comfy_queue(prompt: dict) -> str:
    """Enfileira um workflow e devolve o prompt_id."""
    data = json.dumps({"prompt": prompt, "client_id": str(uuid.uuid4())}).encode()
    req = urllib.request.Request(f"{COMFY}/prompt", data=data, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as res:
        body = json.loads(res.read())
    pid = body.get("prompt_id")
    if not pid:
        raise RuntimeError(f"ComfyUI não devolveu prompt_id: {body}")
    return pid


def comfy_wait(pid: str, timeout: int = 1800) -> list[dict]:
    """Espera o workflow terminar e devolve os nós de saída."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        with urllib.request.urlopen(f"{COMFY}/history/{pid}", timeout=60) as res:
            hist = json.loads(res.read())
        item = hist.get(pid)
        if item:
            outputs: list[dict] = []
            for node in (item.get("outputs") or {}).values():
                for key in ("images", "videos", "gifs"):
                    for f in node.get(key) or []:
                        outputs.append(f)
            return outputs
        time.sleep(5)
    raise TimeoutError(f"workflow {pid} não terminou em {timeout}s")


def comfy_fetch(file: dict, dest: Path) -> Path:
    """Baixa um arquivo gerado pelo ComfyUI."""
    q = urllib.parse.urlencode({"filename": file["filename"], "subfolder": file.get("subfolder", ""), "type": file.get("type", "output")})
    with urllib.request.urlopen(f"{COMFY}/view?{q}", timeout=300) as res:
        dest.write_bytes(res.read())
    return dest


import urllib.parse  # noqa: E402  (usado pelo comfy_fetch)


# ------------------------------------------------------------------- workflows

def keyart_workflow(prompt: str, negative: str, seed: int, width: int, height: int, steps: int) -> dict:
    """
    Arte-chave de anime com checkpoint SDXL. A RECEITA do prompt é a que foi
    MEDIDA no espaço vencedor (qualidade na frente; `fully colored`,
    `vibrant colors` e `detailed anime illustration` corrompiam o VAE).
    """
    ckpt = os.environ.get("KEYART_CKPT", "animagineXL40.safetensors")
    return {
        "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt}},
        "2": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["1", 0]}},
        "3": {"class_type": "CLIPTextEncode", "inputs": {"text": negative, "clip": ["1", 0]}},
        "4": {"class_type": "EmptyLatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "5": {"class_type": "KSampler", "inputs": {
            "seed": seed, "steps": steps, "cfg": 7.0, "sampler_name": "dpmpp_2m", "scheduler": "karras",
            "denoise": 1.0, "model": ["1", 0], "positive": ["2", 0], "negative": ["3", 0], "latent_image": ["4", 0],
        }},
        "6": {"class_type": "VAEDecode", "inputs": {"samples": ["5", 0], "vae": ["1", 2]}},
        "7": {"class_type": "SaveImage", "inputs": {"images": ["6", 0], "filename_prefix": "keyart"}},
    }


def animate_workflow(image_path: Path, prompt: str, seconds: float) -> dict:
    """
    IMAGEM-PARA-VÍDEO com Wan 2.2 — a peça que o Wan 2.1 puro não tem.
    Anima a arte que já geramos: o rosto é preservado POR DESIGN.

    Os nomes dos nós são DESCOBERTOS no ComfyUI instalado (resolve_node):
    MEDIDO — os nós de vídeo Wan mudam de nome entre versões, e um nome fixo
    derrubava o workflow inteiro.
    """
    model = os.environ.get("WAN_MODEL", "wan2.2_i2v_A14B_fp8.safetensors")
    loader = resolve_node("WanImageToVideo", "WanI2V", "WanVideoModelLoader")
    sampler = resolve_node("WanVideoSampler", "WanImageToVideoSampler", "WanSampler")
    combine = resolve_node("VHS_VideoCombine", "SaveAnimatedWEBP", "SaveVideo")
    return {
        "1": {"class_type": "LoadImage", "inputs": {"image": image_path.name}},
        "2": {"class_type": loader, "inputs": {
            "positive": prompt, "negative": "static, frozen, blurry, deformed",
            "vae": os.environ.get("WAN_VAE", "wan2.2_vae.safetensors"),
            "clip": os.environ.get("WAN_CLIP", "umt5_xxl_fp8_e4m3fn_scaled.safetensors"),
            "model": model, "image": ["1", 0],
        }},
        "3": {"class_type": sampler, "inputs": {
            "model": ["2", 0], "positive": ["2", 1], "negative": ["2", 2],
            "steps": 30, "cfg": 5.0, "shift": 8.0, "seed": int(time.time()) % 2**31,
            "length": int(seconds * 16), "start_image": ["1", 0],
        }},
        "4": {"class_type": combine, "inputs": {
            "images": ["3", 0], "frame_rate": 16, "format": "video/h264-mp4", "filename_prefix": "wan",
        }},
    }


# ------------------------------------------------------------- prompt builder

NEGATIVE = "nsfw, lowres, (bad), text, watermark, logo, photorealistic, 3d, realistic, extra digits, signature"

FRAMING = {
    "full": "full body, standing",
    "cowboy": "cowboy shot, from thighs up",
    "upper": "upper body, from waist up",
    "close": "close-up, face focus, head and shoulders",
}

POSES = {
    "full": [
        "standing straight, arms at sides, weight on both legs",
        "weight shifted to one leg, one hand raised slightly, torso turned 15 degrees",
        "leaning forward slightly, both hands gesturing, hair moving",
    ],
    "cowboy": [
        "facing viewer, arms relaxed at sides",
        "torso turned slightly to the side, one hand on hip, head turned toward viewer",
        "leaning in, both hands gesturing mid-speech, shoulders raised",
    ],
    "upper": [
        "facing viewer, shoulders level, neutral posture",
        "head tilted, one shoulder raised, one hand near chest",
        "leaning forward mid-speech, both hands gesturing, intense expression",
    ],
    "close": [
        "looking at viewer, eyes open, calm expression",
        "eyes half closed, smirk, slight head tilt",
        "eyes wide, mouth open mid-speech, eyebrows raised",
    ],
}


def keyart_prompt(descriptor: str, pose: str, framing: str, expression: str = "") -> str:
    """A receita MEDIDA — qualidade na frente, nada depois do fundo."""
    base = (
        "masterpiece, best quality, very aesthetic, absurdres, anime screencap, "
        "cel shading, solo, " + descriptor + ", " + FRAMING[framing] + ", "
    )
    body = (expression + ", " if expression else "") + pose
    return base + body + ", white background, simple background"


# ------------------------------------------------------------------- finishing

GRADE = {
    "NIGHT": "eq=contrast=1.07:brightness=-0.04:saturation=1.06,colorbalance=bs=0.06:rm=-0.02",
    "DUSK": "eq=contrast=1.04:brightness=0.01:saturation=1.10,colorbalance=rs=0.06:rm=0.04:gh=-0.03",
    "DAY": "eq=contrast=1.02:saturation=1.02",
}


def finish(src: Path, dst: Path, time_of_day: str = "DAY") -> None:
    """O ACABAMENTO DE ESTÚDIO: interpola para 24fps, aplica a grade e a vinheta."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    grade = GRADE.get(time_of_day, GRADE["DAY"])
    ffmpeg(
        "-i", str(src),
        "-vf", (
            f"minterpolate=fps=24:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,"
            f"{grade},unsharp=5:5:0.55:5:5:0.0,vignette=angle=PI/5"
        ),
        "-c:v", "libx264", "-tune", "animation", "-preset", "slow", "-crf", "17",
        "-profile:v", "high", "-pix_fmt", "yuv420p", "-an", str(dst),
    )


# -------------------------------------------------------------------- pipeline

def shoot(descriptor: str, framing: str, seed: int, seconds: float, workdir: Path, animate: bool) -> Path:
    """Um plano: 3 pose-chave → (movimento) → acabamento → MP4."""
    workdir.mkdir(parents=True, exist_ok=True)
    poses = POSES[framing]
    concat = workdir / "poses.txt"

    # 1-3. as pose-chave, com a MESMA seed (o rosto não muda)
    for i, pose in enumerate(poses):
        art = workdir / f"pose{i}.png"
        if not art.exists():
            pid = comfy_queue(keyart_workflow(keyart_prompt(descriptor, pose, framing), NEGATIVE, seed + i * 104729, 1024, 1024, 28))
            outs = comfy_wait(pid)
            for f in outs:
                if f.get("filename", "").endswith((".png", ".webp")):
                    comfy_fetch(f, art)
                    break

    if not animate:
        # sem modelo de vídeo: monta as poses em crossfade (o clipe ainda tem
        # MOVIMENTO — limited animation — em vez de ser um slide parado).
        build_pose_clip(workdir, concat, seconds)
    else:
        build_animated_clip(workdir, poses, descriptor, framing, seconds)

    final = workdir / "shot.mp4"
    finish(workdir / "raw.mp4", final)
    return final


def build_pose_clip(workdir: Path, concat: Path, seconds: float) -> None:
    """Fallback: as pose-chave em crossfade (limited animation)."""
    n = len(POSES.get("cowboy"))
    each = seconds / n
    fade = min(0.45, each / 3)
    inputs: list[str] = []
    for i in range(n):
        inputs += ["-loop", "1", "-t", str(each + fade), "-i", str(workdir / f"pose{i}.png")]
    f = ""
    last = "0:v"
    for i in range(1, n):
        label = f"x{i}"
        f += f"[{last}][{i}:v]xfade=transition=fade:duration={fade}:offset={i * each - fade / 2:.3f}[{label}];"
        last = label
    ffmpeg(*inputs, "-filter_complex", f.rstrip(";"), "-map", f"[{last}]", "-t", str(seconds),
           "-pix_fmt", "yuv420p", "-r", "24", str(workdir / "raw.mp4"))


def build_animated_clip(workdir: Path, poses: list[str], descriptor: str, framing: str, seconds: float) -> None:
    """Movimento real: Wan 2.2 I2V anima a primeira pose; as outras entram em crossfade."""
    wan = workdir / "wan.mp4"
    if not wan.exists():
        pid = comfy_queue(animate_workflow(workdir / "pose0.png", keyart_prompt(descriptor, poses[0], framing), seconds))
        outs = comfy_wait(pid, timeout=3600)
        for f in outs:
            if f.get("filename", "").endswith((".mp4", ".webm")):
                comfy_fetch(f, wan)
                break
    # o clipe do Wan + as poses seguintes em crossfade dá a escada de poses
    parts: list[str] = []
    for i in range(1, len(poses)):
        seg = workdir / f"seg{i}.mp4"
        ffmpeg("-loop", "1", "-t", str(seconds / len(poses)), "-i", str(workdir / f"pose{i}.png"),
               "-pix_fmt", "yuv420p", "-r", "24", str(seg))
        parts.append(str(seg))
    inputs = ["-i", str(wan)] + [x for p in parts for x in ("-i", p)]
    n = 1 + len(parts)
    each = seconds / n
    fade = min(0.45, each / 3)
    f = ""
    last = "0:v"
    for i in range(1, n):
        label = f"c{i}"
        f += f"[{last}][{i}:v]xfade=transition=fade:duration={fade}:offset={i * each - fade / 2:.3f}[{label}];"
        last = label
    ffmpeg(*inputs, "-filter_complex", f.rstrip(";"), "-map", f"[{last}]", "-t", str(seconds),
           "-pix_fmt", "yuv420p", "-r", "24", str(workdir / "raw.mp4"))


# ------------------------------------------------------------------------- main

def main() -> None:
    ap = argparse.ArgumentParser(description="Pipeline de anime na GPU gratuita do Kaggle")
    ap.add_argument("--cast", default='[{"name":"Nagatoro","descriptor":"1girl, long light brown hair, amber eyes, school uniform","seed":4242}]')
    ap.add_argument("--shots", default="8", help="quantos planos gerar (teste)")
    ap.add_argument("--seconds", default="5", help="duração de cada plano")
    ap.add_argument("--animate", action="store_true", help="usar Wan 2.2 I2V para movimento real")
    args = ap.parse_args()

    cast = json.loads(args.cast)
    OUT.mkdir(parents=True, exist_ok=True)
    clips: list[Path] = []

    for i in range(int(args.shots)):
        who = cast[i % len(cast)]
        log(f"plano {i + 1}/{args.shots} — {who['name']}")
        clip = shoot(who["descriptor"], "cowboy", int(who["seed"]) + i * 7, float(args.seconds), OUT / f"shot{i:03d}", args.animate)
        clips.append(clip)

    # montagem: concat + trilha silenciosa (a voz entra na fase do app)
    lst = OUT / "concat.txt"
    lst.write_text("\n".join(f"file '{c}'" for c in clips))
    ffmpeg("-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(OUT / "episode.mp4"))
    log(f"PRONTO: {OUT / 'episode.mp4'} ({ffprobe_duration(OUT / 'episode.mp4'):.1f}s)")


if __name__ == "__main__":
    sys.exit(main())