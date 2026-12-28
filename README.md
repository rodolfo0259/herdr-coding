# herdr-coding

Devflow, sem frufrufru, só codar e resolver tarefas.

Config pronta do [Herdr](https://herdr.dev) para trabalhar com agents de código: o layout `dev`,
os mods que ele usa, as teclas e um instalador. Clone, rode `./install.sh` e a máquina fica igual
à de quem já usa. MIT.

## Demo

[![Demo do herdr-coding: Claude Code e Pi na mesma janela, cada um na sua conta, com diff, spec e atalhos](assets/demo-v1.png)](assets/demo-v1.mp4)

[▶ Assistir a demo](assets/demo-v1.mp4) (48 s, com som): abrir Claude Code e Pi no space escolhido, trocar
de conta, ver o diff da worktree e a spec no ink, e andar entre panes, abas, agents e spaces pelo
teclado.

## Instalar

```sh
git clone https://github.com/rodolfo0259/herdr-coding && cd herdr-coding
cp .env.example .env     # opcional: seus caminhos (ver "Configuração")
./install.sh
herdr-app do layout.switch --name dev
```

Antes de rodar:

- Herdr app instalado e aberto uma vez, `rsync`, `jq`, `python3`.
- [`ink`](https://crates.io/crates/ink-md), o leitor de markdown do painel Docs: `cargo install ink-md`.
- Os dois [mods do hub](#mods-do-hub) que o layout usa.

O install é idempotente e pode ser repetido. Ele **substitui** `keys.json` e `settings.json` do
Herdr app (fonte JetBrains Mono 15px), os `config.toml` do herdr, do `hc` e do `ink`, e guarda o
que havia como `<arquivo>.bak-<data>`.

## O que você ganha

| Onde | O quê |
|---|---|
| Barra lateral, **Spaces** | Um space por projeto. Clicar num repo foca o shell dele; clicar numa worktree mostra o diff dela |
| Barra lateral, **Docs** | Notas da sua vault. Abrem no `ink`, num painel ao lado do terminal, e acompanham o arquivo enquanto o agent escreve |
| Barra lateral, **Shells** | Todos os terminais e agents. Botões Claude e Pi abrem o agent no space escolhido |
| Painel principal | Terminal ou diff estilo GitHub da worktree (`ctrl-shift-d` alterna) |
| `ctrl-alt-w` | Worktree da task: pasta `<repo>-<TICKET>` ao lado do repo, na base certa, sem upstream |
| Ctrl-clique num `.md` | Qualquer caminho `.md` impresso num terminal abre no painel do `ink` |
| Plan mode do Claude | O plano abre sozinho no `ink`, ao lado do terminal que o pediu |
| Rodapé da barra lateral | Conta em que os próximos agents abrem (Claude, Codex, OpenCode Go) |
| Rodapé da janela | Cota que resta em cada provedor: `Claude 5h 94% · wk 19%` |

Como cada peça funciona, e por quê: [docs/reference.md](docs/reference.md).

## Teclas

| Tecla | O que faz |
|---|---|
| `ctrl-shift-d` | No `dev`: alterna terminal e diff no painel principal. Fora dele: abre o `github-diff` |
| `ctrl-shift-m` | No `dev`: o último doc aberto vai para o `ink` (o mesmo que o botão Docs) |
| `ctrl-alt-t` / `ctrl-alt-a` | No `dev`: shell novo / Claude novo no space mostrado |
| `ctrl-alt-w` | No `dev`: worktree da task no repo do terminal em foco |
| `ctrl-alt-m` | Próximo tema |
| `ctrl-alt-e` / `ctrl-alt-o` / `ctrl-alt-shift-e` | herdr-nvim: abrir / pick / reveal |
| `ctrl-alt-g` / `ctrl-alt-shift-g` | gitview: aba / barra lateral |
| `alt-h/j/k/l`, `alt-left/right` | Navega entre panes |
| `alt-shift-j/k`, `alt-shift-up/down` | Próximo / anterior agent, na ordem da barra lateral (cruza spaces) |
| `alt-shift-h/l`, `alt-shift-left/right` | Aba anterior / próxima do space em foco |
| `ctrl-shift-pagedown/pageup` | Próximo / anterior space, na ordem da barra lateral |
| `ctrl-shift-p` | Paleta |
| `ctrl-shift-/` | Ajuda |

## Configuração

O que é de cada pessoa ou de cada empresa fica no `.env` (gitignored), nunca no código. Sem `.env`
valem padrões neutros: nada de vault, ticket ou branch configurados.

| Chave | O que controla |
|---|---|
| `HERDR_WORKSPACE_DIR` | Raiz dos seus repos (padrão `~/projects`) |
| `HERDR_VAULT_DIR` | Vault da aba Docs e do Ctrl-clique em `.md` (vazio = desligado) |
| `HERDR_VAULT_DOC_DIRS` | Pastas da vault listadas em Docs (padrão `wiki/tasks`) |
| `HERDR_TICKET_PREFIX` | Prefixo do ticket na branch (`PROJ` → `PROJ-123`; vazio = qualquer `CHAVE-123`) |
| `HERDR_STAGING_BRANCH` | Branch de homologação onde a worktree nova nasce, se existir no remoto |
| `HERDR_REJECTED_BRANCH_PREFIXES` | Prefixos de branch que o CI do repo recusa (ex.: `feature/`) |

Mudou o `.env`? Rode `./install.sh` de novo. Uma linha inválida para o install antes de copiar
qualquer coisa e diz qual foi. `HERDR_ENV_FILE=<arquivo>` usa outro `.env`.

## Mods do hub

O layout `dev` e as teclas usam dois mods de [ChmaraX](https://github.com/ChmaraX) (MIT) que vêm
como bundle com binário, por isso não são versionados aqui. Com o app aberto:

```sh
curl -fsSL https://raw.githubusercontent.com/ChmaraX/herdr-gitview/main/install.sh | sh -s -- --app
curl -fsSL https://raw.githubusercontent.com/ChmaraX/herdr-nvim/main/install.sh | sh -s -- --app
```

Sem eles as teclas não fazem nada e o `dev` mostra o erro do mod. O binário pronto do herdr-nvim
pede glibc ≥ 2.43; onde ele falhar, veja o build local em [docs/reference.md](docs/reference.md#gotchas).

## Dia a dia

```sh
./install.sh          # repo → máquina
./install.sh check    # só leitura: o que o install mudaria (rc 1 se algo difere)
./install.sh export   # máquina → repo, depois de mexer em algo pelo Herdr; revise com git diff
npm test              # node --test, sem dependência
```

Este repo é a fonte de verdade: mexeu numa tecla ou num layout pelo Herdr, rode `export` e mande
o diff.

## O que o install escreve

| Do repo | Para |
|---|---|
| `herdr-app/mods/<mod>` | `~/.config/herdr-app/mods/<mod>`, copiado: o Herdr não recarrega mod com symlink |
| `herdr-app/layouts/`, `themes/`, `keys.json`, `settings.json` | `~/.config/herdr-app/` |
| `herdr/config.toml` | `~/.config/herdr/config.toml` |
| `herdr-core/config.toml` | `~/.config/herdr-core/config.toml` (o `hc`) |
| `ink/config.toml` | `~/.config/ink/config.toml` |
| `bin/herdr-account`, `bin/herdr-chat-env` | `~/.local/bin/` |
| `claude/herdr-plan-open.sh` | `~/.claude/scripts/`, registrado em `~/.claude/settings.json` (`PreToolUse` / `ExitPlanMode`) |
| `claude/herdr-resume-label.sh` | `~/.claude/hooks/`, registrado em `~/.claude/settings.json` (`SessionStart`) |

Só entram mods e layouts seus; os nativos do Herdr (em `installed.json`) ficam de fora.
`mods.lock.json` diz a origem de cada mod: nosso, de terceiro ou clone congelado de um nativo.
