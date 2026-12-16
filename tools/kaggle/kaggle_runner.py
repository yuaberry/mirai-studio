#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
kaggle_runner.py — executa o notebook na GPU do Kaggle AUTOMATICAMENTE.

POR QUE ISTO EXISTE
-------------------
O caminho manual exigia que o autor fizesse 4 cliques (entrar, ligar GPU,
arrastar o notebook, Run All) e depois baixasse os planos. Isso não escala
para todos os usuários do Mirai Studio.

A API do Kaggle faz as mesmas coisas sem clique nenhum:
  · `kernels push`     → sobe o notebook E já dispara a execução na GPU
  · `kernels status`   → consulta o estado ( Queued → Running → Complete )
  · `kernels output`   → baixa os arquivos gerados

O que o usuário faz, UMA vez: colar as credenciais em Settings → GPU
(kaggle.json, que o próprio Kaggle gera). Depois disso é tudo automático.

USO
---
  python3 kaggle_runner.py run \
      --notebook /caminho/anime_gpu.ipynb \
      --cast '[{"name":"Malfoid","descriptor":"...","seed":4242}]' \
      --shots 6 --seconds 6 --animate \
      --username SEU_USER \
      --key SUA_KEY \
      --out /tmp/planos

  python3 kaggle_runner.py status --username U --key K --slug usuario/mirai-anime
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

NOTEBOOK_NAME = "anime_gpu.ipynb"
KERNEL_SLUG_SUFFIX = "mirai-studio-anime"


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def kaggle(args: list[str], env: dict) -> subprocess.CompletedProcess:
    """Roda o CLI do Kaggle com as credenciais no ambiente."""
    full = [sys.executable, "-m", "kaggle", *args]
    return subprocess.run(full, capture_output=True, text=True, env=env)


def credentials(username: str, key: str, workdir: Path) -> dict:
    """
    Aponta o CLI do Kaggle para as credenciais.
    Sem usuário/chave, usa o `~/.kaggle/kaggle.json` que o app gravou — é o
    setup único do autor. Nada de pedir credencial a cada execução.
    """
    if not username or not key:
        home = Path.home() / ".kaggle"
        if not (home / "kaggle.json").exists():
            raise SystemExit(
                "Kaggle não configurado. Abra Settings → GPU no Mirai Studio e cole o "
                "kaggle.json (baixe em kaggle.com/settings → API → Create New Token)."
            )
        return dict(os.environ)
    cfg = workdir / ".kaggle"
    cfg.mkdir(parents=True, exist_ok=True)
    (cfg / "kaggle.json").write_text(json.dumps({"username": username, "key": key}))
    os.chmod(cfg / "kaggle.json", 0o600)
    return dict(os.environ, KAGGLE_CONFIG_DIR=str(cfg))


def kernel_metadata(username: str, slug: str, internet: bool = True) -> dict:
    return {
        "id": f"{username}/{slug}",
        # MEDIDO: o Kagaglea deriva o SLUG do TÍTULO. "Mirai Studio — Geração
        # de Anime" virava "mirai-studio-gera-o-de-anime" e o id consultado
        # não batia → "Permission denied / wrong kernel slug". Este título
        # slugifica para exatamente "mirai-studio-anime" (o id declarado).
        "title": "Mirai Studio Anime",
        "code_file": NOTEBOOK_NAME,
        "language": "python",
        "kernel_type": "notebook",
        "is_private": True,
        "enable_gpu": True,
        "enable_tpu": False,
        "enable_internet": internet,
        "dataset_sources": [],
        "competition_sources": [],
        "kernel_sources": [],
    }


def prepare_notebook(source: Path, cast: list[dict], shots: int, seconds: float, animate: bool, workdir: Path) -> Path:
    """
    Copia o notebook e reescreve a célula do pipeline com os parâmetros deste
    episódio (elenco, número de planos, duração, animar ou não). Assim o mesmo
    notebook serve a qualquer produção — o app só troca a célula.
    """
    dest = workdir / NOTEBOOK_NAME
    nb = json.loads(source.read_text(encoding="utf-8"))
    for cell in nb.get("cells", []):
        src = "".join(cell.get("source", []))
        if "CAST = [" in src and "cmd = [sys.executable" in src:
            lines = [
                "# CÉLULA 5 — gerada pelo Mirai Studio (não edite à mão)\n",
                "CAST = " + json.dumps(cast, ensure_ascii=False) + "\n",
                "\n",
                "cmd = [sys.executable, '/kaggle/working/mirai/anime_pipeline.py',\n",
                "       '--cast', json.dumps(CAST),\n",
                f"       '--shots', '{shots}',\n",
                f"       '--seconds', '{seconds}',\n",
                "       ]\n",
                ("cmd += ['--animate']\n" if animate else "# fallback sem movimento: crossfade\n"),
                "subprocess.run(cmd, cwd='/kaggle/working')\n",
            ]
            cell["source"] = lines
    dest.write_text(json.dumps(nb), encoding="utf-8")
    return dest


def push_and_run(notebook: Path, workdir: Path, username: str, slug: str, env: dict) -> str:
    """Sobe o notebook (isso já DISPARA a execução) e devolve o slug do kernel."""
    meta = kernel_metadata(username, slug)
    (workdir / "kernel-metadata.json").write_text(json.dumps(meta, indent=2))
    r = kaggle(["kernels", "push", "-p", str(workdir)], env)
    if r.returncode != 0:
        raise RuntimeError(f"kaggle kernels push falhou: {r.stderr.strip()[:400]}")
    # O próprio push devolve a URL do kernel criado — o slug REAL (o título
    # pode derivar slug diferente). Preferir ele ao slug declarado.
    url = re.search(r"kaggle\.com/code/([^/\s]+/[^/\s]+)", r.stdout or "")
    real = url.group(1) if url else f"{username}/{slug}"
    log(f"kernel enviado e em execução: {real}")
    return real


def wait_complete(slug: str, env: dict, timeout_s: int = 6 * 3600, poll_s: int = 60) -> str:
    """Espera o kernel terminar. Devolve 'complete', 'error' ou 'cancel'."""
    started = time.time()
    last = ""
    while time.time() - started < timeout_s:
        r = kaggle(["kernels", "status", slug], env)
        out = (r.stdout or "") + (r.stderr or "")
        m = re.search(r"has status ['\"](\w+)['\"]", out)
        state = m.group(1) if m else ("KernelWorkerStatus.ERROR" if "ERROR" in out.upper() else "")
        if state != last:
            log(f"estado: {state or out.strip()[:60]}")
            last = state
        low = (state or out).lower()
        if "complete" in low:
            return "complete"
        if "error" in low or "cancel" in low:
            return "error"
        time.sleep(poll_s)
    return "timeout"


def download_output(slug: str, dest: Path, env: dict) -> list[Path]:
    """Baixa a saída do kernel e devolve os shot*.mp4 encontrados."""
    dest.mkdir(parents=True, exist_ok=True)
    r = kaggle(["kernels", "output", slug, "-p", str(dest), "--force"], env)
    if r.returncode != 0:
        raise RuntimeError(f"kaggle kernels output falhou: {r.stderr.strip()[:300]}")
    found = sorted(dest.rglob("shot*.mp4"))
    log(f"{len(found)} planos baixados para {dest}")
    return found


def cmd_run(a: argparse.Namespace) -> int:
    cast = json.loads(a.cast)
    with tempfile.TemporaryDirectory(prefix="mirai-kaggle-") as tmp:
        workdir = Path(tmp)
        env = credentials(a.username, a.key, workdir)
        nb = prepare_notebook(Path(a.notebook), cast, a.shots, a.seconds, a.animate, workdir)
        slug = push_and_run(nb, workdir, a.username, KERNEL_SLUG_SUFFIX, env)
        # o pipeline roda dentro de /kaggle/working/mirai/ — sobe o script junto
        pipeline_src = Path(a.pipeline)
        (workdir / "kernel-metadata.json")
        state = wait_complete(slug, env, timeout_s=a.timeout)
        if state != "complete":
            log(f"o kernel terminou com estado '{state}': veja o log em kaggle.com/code/{slug}")
            return 1
        shots = download_output(slug, Path(a.out), env)
        if not shots:
            log("nenhum shot*.mp4 na saída do kernel")
            return 1
        (Path(a.out) / "manifest.json").write_text(
            json.dumps({"kernel": slug, "shots": [s.name for s in shots], "cast": cast}, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
        log(f"PRONTO: {len(shots)} planos em {a.out}")
    return 0


def cmd_status(a: argparse.Namespace) -> int:
    with tempfile.TemporaryDirectory(prefix="mirai-kaggle-") as tmp:
        env = credentials(a.username, a.key, Path(tmp))
        r = kaggle(["kernels", "status", a.slug], env)
        print(r.stdout.strip() or r.stderr.strip()[:300])
        return r.returncode


def main() -> int:
    ap = argparse.ArgumentParser(description="Executa o notebook de anime na GPU do Kaggle, automaticamente")
    sub = ap.add_subparsers(dest="cmd", required=True)

    run = sub.add_parser("run", help="sobe, executa, espera e baixa os planos")
    run.add_argument("--notebook", required=True)
    run.add_argument("--pipeline", required=True)
    run.add_argument("--cast", required=True)
    run.add_argument("--username", default="")
    run.add_argument("--key", default="")
    run.add_argument("--shots", type=int, default=6)
    run.add_argument("--seconds", type=float, default=6)
    run.add_argument("--animate", action="store_true")
    run.add_argument("--timeout", type=int, default=6 * 3600)
    run.add_argument("--out", default="/tmp/planos")
    run.set_defaults(func=cmd_run)

    st = sub.add_parser("status", help="estado de um kernel")
    st.add_argument("--slug", required=True)
    st.add_argument("--username", required=True)
    st.add_argument("--key", required=True)
    st.set_defaults(func=cmd_status)

    a = ap.parse_args()
    return a.func(a)


if __name__ == "__main__":
    sys.exit(main())