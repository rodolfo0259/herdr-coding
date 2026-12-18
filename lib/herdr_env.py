#!/usr/bin/env python3
"""Lê o .env do herdr (modelo: .env.example) e imprime o config.js que os mods importam.

Uso: python3 -I herdr_env.py [arquivo.env]
Arquivo ausente ou vazio = padrões neutros (é o que o repo versiona em cada mod/config.js).
Sem eval: só linhas KEY=VALUE, comentário só em linha inteira. Erro vai para stderr, rc 2.
"""
import json
import os
import re
import sys

DEFAULTS = {
    "workspaceDir": "",
    "vaultDir": "",
    "vaultDocDirs": [],
    "ticketPrefix": "",
    "stagingBranch": "",
    "rejectedBranchPrefixes": [],
}
HEADER = (
    "// Gerado por tools/herdr/install.sh a partir de tools/herdr/.env (modelo: .env.example).\n"
    "// Esta cópia do repo tem os padrões neutros; o install grava os valores da máquina no mod\n"
    "// instalado. Não editar à mão.\n"
)
KEY = re.compile(r"HERDR_[A-Z_]+")
TICKET = re.compile(r"[A-Z][A-Z0-9]*")
BRANCH = re.compile(r"[A-Za-z0-9._/-]+")


class EnvError(ValueError):
    pass


def parse(text):
    values = {}
    for number, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        key, sep, value = line.partition("=")
        key = key.strip()
        if not sep or not KEY.fullmatch(key):
            raise EnvError(f"linha {number}: esperado HERDR_NOME=valor")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        values[key] = value
    return values


def split_list(value):
    return [item.strip() for item in value.split(",") if item.strip()]


def home_path(value):
    """Caminho absoluto; relativo vira relativo ao HOME; vazio continua vazio."""
    if not value:
        return ""
    path = os.path.expandvars(os.path.expanduser(value))
    return path if os.path.isabs(path) else os.path.join(os.path.expanduser("~"), path)


def build(values):
    cfg = json.loads(json.dumps(DEFAULTS))
    cfg["workspaceDir"] = home_path(values.get("HERDR_WORKSPACE_DIR", ""))
    cfg["vaultDir"] = home_path(values.get("HERDR_VAULT_DIR", ""))
    if cfg["vaultDir"]:
        docs = split_list(values.get("HERDR_VAULT_DOC_DIRS", "wiki/tasks"))
        for doc in docs:
            if doc.startswith("/") or ".." in doc.split("/"):
                raise EnvError(f"HERDR_VAULT_DOC_DIRS: '{doc}' tem de ser relativo à vault")
        cfg["vaultDocDirs"] = docs
    ticket = values.get("HERDR_TICKET_PREFIX", "").strip()
    if ticket and not TICKET.fullmatch(ticket):
        raise EnvError("HERDR_TICKET_PREFIX: só letras maiúsculas e números (ex.: PROJ)")
    cfg["ticketPrefix"] = ticket
    staging = values.get("HERDR_STAGING_BRANCH", "").strip()
    if staging and not BRANCH.fullmatch(staging):
        raise EnvError("HERDR_STAGING_BRANCH: nome de branch inválido")
    cfg["stagingBranch"] = staging
    cfg["rejectedBranchPrefixes"] = split_list(values.get("HERDR_REJECTED_BRANCH_PREFIXES", ""))
    return cfg


def render(cfg):
    return HEADER + "export const ENV = " + json.dumps(cfg, indent=2, ensure_ascii=False) + ";\n"


def main(argv):
    path = argv[1] if len(argv) > 1 else ""
    try:
        values = {}
        if path and os.path.isfile(path):
            with open(path, encoding="utf-8") as handle:
                values = parse(handle.read())
        sys.stdout.write(render(build(values)))
    except (EnvError, OSError) as error:
        print(f"herdr: {path or '.env'}: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
