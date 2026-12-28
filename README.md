# Herdr

Devflow, sem frufrufru, só codar e resolver tarefas

Config do Herdr app (`~/.config/herdr-app`) e do herdr core (`~/.config/herdr`), mais os
extras do herdr-devflow (renderizador de mermaid e hook de plano do Claude). MIT.

**Este repo é a fonte de verdade** (no meu dia a dia ele vive como submodule `tools/herdr` do
repo `agents`). `install.sh` aplica na máquina; `export` só existe para trazer
para cá o que você mexeu no Herdr UI.

```sh
tools/herdr/install.sh          # repo → máquina (idempotente; o ./install.sh da raiz chama isto quando o app está instalado)
tools/herdr/install.sh export   # máquina → repo, depois de mexer em algo no Herdr; revise com git diff
tools/herdr/install.sh check    # só leitura: o que o install mudaria (rc 1 se algo difere); o doctor.sh avisa também
herdr-app do layout.switch --name dev
```

Pré-requisitos: Herdr app instalado e aberto uma vez (https://herdr.dev), `rsync`, `jq`,
`python3`, node ≥ 18 (nvm), Firefox (desenho dos diagramas), `ink` (ler as notas do Docs; crate `ink-md`, `cargo install ink-md`). Mods são **copiados**, nunca linkados: o Herdr não recarrega mod
com symlink. Só entram mods/layouts do usuário; os nativos (em `installed.json`) ficam de fora.

## Configuração da máquina (`.env`)

Caminhos e nomes que são de cada pessoa ou de cada empresa não ficam no código: ficam em
`tools/herdr/.env`, copiado de `.env.example` (gitignored, fica fora do pacote). Sem `.env`, o
instalador usa padrões neutros (nada de vault, ticket ou branch configurados).

| Chave | O que controla |
|---|---|
| `HERDR_WORKSPACE_DIR` | raiz dos seus repos (shell padrão do mod `terminals-list`; padrão `~/projects`) |
| `HERDR_VAULT_DIR` | knowledge vault da aba Docs e do Ctrl-clique em `.md` (vazio = desligado) |
| `HERDR_VAULT_DOC_DIRS` | pastas da vault listadas em Docs (padrão `wiki/tasks`) |
| `HERDR_TICKET_PREFIX` | prefixo da chave do ticket na branch (`PROJ` → `PROJ-123`) |
| `HERDR_STAGING_BRANCH` | branch de homologação onde a worktree nova nasce, se existir no remoto |
| `HERDR_REJECTED_BRANCH_PREFIXES` | prefixos que o CI do repo recusa (ex.: `feature/`) |

`install.sh` lê o `.env`, valida e grava um `config.js` em cada mod instalado (`projects`,
`terminals-list`); o `.env` inválido para o install antes de copiar qualquer coisa, com a linha
que errou. `HERDR_ENV_FILE=<arquivo>` usa outro `.env`. O `check` também acusa quando o `config.js`
da máquina não bate com o `.env`. Não há caminho de máquina, nome de pessoa ou de empresa nos
arquivos versionados: `tests/herdr-portable.test.mjs` garante isso.

## O que tem aqui

| Caminho | Destino |
|---|---|
| `herdr-app/mods/<mod>` | `~/.config/herdr-app/mods/<mod>` |
| `herdr-app/layouts/*.json` | `~/.config/herdr-app/layouts/` (`dev`) |
| `herdr-app/themes/`, `keys.json`, `settings.json` | `~/.config/herdr-app/` (keys/settings ganham `.bak-<ts>` se mudarem) |
| `herdr/config.toml` | `~/.config/herdr/config.toml` |
| `herdr-core/config.toml` | `~/.config/herdr-core/config.toml` (o `hc`; `notes = false`) |
| `bin/herdr-mermaid`, `bin/render.mjs` | `~/.local/bin/`, `~/.local/share/herdr-devflow/mermaid/` (+ `npm i @mermaid-js/mermaid-cli`) |
| `bin/herdr-account` | `~/.local/bin/` (contas dos agents; usado pelo mod `accounts`) |
| `claude/herdr-plan-open.sh` | `~/.claude/scripts/`, registrado em `~/.claude/settings.json` (`PreToolUse` / `ExitPlanMode`) |
| `claude/herdr-resume-label.sh` | `~/.claude/hooks/`, chamado pelo `SessionStart` já registrado em `~/.claude/settings.json` |

Não versionados de propósito (`tools/herdr/.gitignore`, estado da máquina): `.env` (valores desta
máquina) e `mods/<mod>/config.js` instalado (o `config.js` do repo é o padrão neutro).

## Layout `dev` (herdr-devflow + github-diff)

Origem: [dias-oblivion/herdr-devflow](https://github.com/dias-oblivion/herdr-devflow) e
[dias-oblivion/herdr-github-diff](https://github.com/dias-oblivion/herdr-github-diff).
Mudanças locais sobre o upstream (reaplicar se atualizar a partir deles):

- `layouts/dev.json`: o bloco `changes` usa o mod nativo `changes` (o upstream aponta para um mod
  privado de quem o escreveu, que não é distribuído).
- Um space do Herdr por projeto (nome = basename do repo; `spaceOf` em `projects/lib.js` e
  `terminals-list/lib.js`), então `tab.next/prev` não saem do projeto. O upstream joga tudo num
  space único `Terminais`; esse space antigo não é apagado, feche à mão se sobrou.
- `mods/projects`, aba "Docs": lista só a vault (`HERDR_VAULT_DIR`; pastas em `HERDR_VAULT_DOC_DIRS`,
  padrão `wiki/tasks/`), as 150 mais recentes. As notas seguem `<tipo>-<ticket>-<resumo>.md` com H1
  `Spec task 3019 - Resumo` (regra no `AGENTS.md` da vault), então o filtro acha por `spec 3019`.
  **Clicar numa nota abre o `ink`** (leitor de markdown em Rust, crate `ink-md`: `cargo install ink-md`) num **pane
  à direita do pane em foco**, um por vez — o doc novo **toma o lugar** do anterior (divide o
  pane antigo para baixo e fecha ele: quem fica herda o retângulo inteiro; dividir à direita e
  matar o velho, como era, encolhia o painel pela metade a cada clique, porque o foco já estava
  no ink antigo). `q` no ink também fecha o pane. Sem pane em foco (ou sem `ink` no disco), cai no comportamento antigo:
  tab do space do vault, nome `<tipo>-<número>` (`spec-3509`); no ink `j/k` rola, `/` busca, `t`
  índice, `n/N` headings, `q` sai. O argv do `pane.split` **não** passa pela shell interativa
  (a PATH dela não tem o `~/.cargo/bin`; a do `tab.new` tem — medido no app), então o mod
  resolve o binário uma vez com `sh -lc "command -v ink"` antes do split. O painel
  saiu do layout (era o leitor nativo de `ctrl-shift-m`): medido no app 0.1.18, um `TextView` com
  o documento inteiro é interrompido acima de ~60KB (0/4 de banner em 4KB, 1/4 em 72KB, 4/4 em
  117KB), e as spec notas passam de 100KB; no ink a mesma nota de 117KB pintou a primeira tela
  em ~450–700ms. Picar o markdown em pedaços (12×12KB) **não** resolveu: o paint continua
  sendo do documento inteiro; cortar o que é renderizado (teto de bytes) resolve. Planos do
  plan mode (`~/.claude/plans`) não entram na lista; abrem pelo hook (ver abaixo).
- **Ctrl/Cmd-clique num caminho `.md` de qualquer terminal** abre o arquivo no mesmo painel do ink
  (`mods/projects/link.js`, regra `link_handlers` no `mod.json` e `"link_handlers": ["projects"]`
  na raiz do `layouts/dev.json`; sem isso no layout o `install.sh` apaga o handler da máquina).
  Arquivo que não existe ou remoto devolve o clique ao opener padrão (o ink aborta com "cannot
  read"). Medido no clique real: um agente num repo imprimiu `wiki/tasks/spec-….md`, relativo
  à **vault**, e o Herdr entregou `path: null` (só resolve contra a cwd do terminal); o handler
  então procura o `raw` na cwd e depois na vault (`docCandidates`, `lib.js`), com `:linha` e `#L`
  removidos. **Pontuação colada** (`….md.` no fim de uma frase do Claude): o Herdr só tira a
  vírgula sozinho, o ponto pode ser parte do nome e fica no `raw`, então a regra antiga `\.md$` não
  casava e o handler nem era chamado; a regra do `mod.json` e o `docCandidates` aceitam `. , ; : !
  ? ) ] } ' " * \`` no fim (`tests/herdr-libs.test.mjs` amarra os dois). Todo doc abre com `ink --watch`: o agente reescreve a spec ou o plano e a tela acompanha.
  Qualquer pane com `ink <arquivo>` conta como painel de doc (`docPlacement`, `lib.js`), seja nota
  da vault, README clicado ou plano.
- **Planos do plan mode abrem no ink** (o caminho único desde a remoção do `plan-viewer`).
  Medido num plano com 1 diagrama mermaid: ink < 10ms e ~10MB; o caminho antigo do plan-viewer
  (mermaid-cli + Firefox) ~4,5s por diagrama frio e 600–700MB de pico. O custo é o diagrama
  virar texto (legível, não imagem).
- O botão **Docs** da barra (ao lado de "Files", no `tabs-dev`) e `ctrl-shift-m` fazem a mesma
  coisa (`projects.doc-ink`): o último doc aberto (nota da vault, plano ou .md clicado) vai para
  o ink no painel da direita; sem doc aberto nesta sessão, o mais recente da lista Docs.
- `mods/projects` ("Spaces" / "Docs"): clicar num **repo** (a linha do space) foca um shell dele no space
  do projeto (aba nova se não houver); clicar numa **worktree** mostra o `github-diff` dela no painel
  principal — a worktree é o diff, não um lugar para digitar. Shell de uma worktree: botão direito
  "Shell here" (foca o que já existe, senão abre aba). Diff também por `ctrl-shift-d` ou pelo menu.
  Botão direito numa worktree → **Delete worktree…** pede confirmação (Enter apaga, Esc cancela) e roda
  `git worktree remove` **sem** `--force`: git recusa se houver arquivo não commitado ou não rastreado, e
  a branch fica. Abas de shell já abertas nessa pasta não são fechadas.
- `mods/terminals-list` ("Shells"): botões Claude e Pi abrem um dropdown com os repos salvos e os
  spaces abertos (ponto = space aberto); escolher um abre o agente em aba nova daquele space. `>_`
  (antes `+`) abre um shell no space mostrado (`HERDR_WORKSPACE_DIR` só se não houver space).
  **Botão direito numa shell → Rename…** chama `pane.rename` (o app pede o nome); "Reset name"
  aparece quando o pane já tem nome e volta ao automático. O nome do pane vence o da aba, o
  título do agente e o programa (`rowLabel` em `lib.js`); sem isso o rename não mudava a lista.
  A paleta (`ctrl-shift-p`) ganhou "New shell in this space", "New Claude in this space" e
  "Rename shell" (`palette` no `mod.json`; os comandos do mod só respondem com ele no layout).
  Num sub-agente sem pane (worker), hover na linha do tree dá `✕` → dois cliques → `terminal.kill`.
  É o único close dele: no peek nativo o `✕` só fecha o overlay (o worker continua na lista), o
  `↗ keep` só dá uma aba a ele, e mod nativo é read-only — não dá para pôr botão na barra do peek.
- UI desses mods em inglês (upstream em PT).
- `keys.json`, seção `layout:dev`: `ctrl-alt-t` novo terminal, `ctrl-alt-a` novo Claude
  (upstream usa `ctrl-shift-t/a`, que tomava o `tab.new` global).

| Tecla | O que faz |
|---|---|
| `ctrl-shift-d` | global: abre o `github-diff`. **Dentro do layout `dev` não dispara**: `layout:dev` vence `global` e mapeia `ctrl-shift-d` para `projects.toggle-main` (alterna terminal/diff no painel principal) |
| `ctrl-shift-m` | No layout `dev`: `projects.doc-ink` (o último doc no ink, o mesmo que o botão Docs). Global: nenhum; o leitor de `.md` é o `ink` |
| `ctrl-alt-m` | global: `theme-cycle.next`, passa para o próximo tema (`themes()`, sem os temas de layout como o `win98`) |
| `ctrl-alt-t` | shell novo no space mostrado (só no layout `dev`) |
| `ctrl-alt-a` | Claude novo no space mostrado (só no layout `dev`) |
| `ctrl-alt-w` | New worktree da task no repo do terminal em foco (só no layout `dev`) |
| `alt-h/j/k/l`, `alt-left/right` | navega pane. Setas ↑/↓ são `agent.prev/next`, não navegação de pane |
| `alt-shift-j/k`, `alt-shift-up/down` | `agent.next/prev`: desce/sobe pela lista de agents (ordem da barra lateral, cruza spaces; antes era `pane.swap`) |
| `alt-shift-h/l`, `alt-shift-left/right` | `tab.prev/next`: cicla as tabs do space em foco (com wrap; antes era `pane.swap`) |
| `ctrl-shift-pagedown/pageup` | `projects.spaceNext/spacePrev`: cicla os spaces na ordem da barra lateral (a lista `Spaces` do `projects`, worktrees sob o repo; repos dobrados param na linha principal), não na ordem do modelo — o `space.next` nativo segue a ordem de criação e caía em outro space |
| `ctrl-shift-/` | ajuda (as grafias `ctrl-?` e `ctrl-shift-?` são a mesma tecla: `ctrl-?` é alias mantido, `ctrl-shift-?` saiu) |

## Worktree de task (política da vault)

`mods/projects` cria a worktree no padrão da vault (`wiki/concepts/rule-worktree-policy.md` +
`wiki/concepts/herdr-spaces-tabs-naming.md`): uma task, uma worktree **ao lado do repo**, fora de
qualquer outro working tree (`app/api` → `<HERDR_WORKSPACE_DIR>/api-PROJ-1385`, não dentro
do `app`), pasta `<repo>-<KEY>`, branch aberta de `origin/master` quando o default do repo é `master`,
`origin/<HERDR_STAGING_BRANCH>` se existir no remoto, e do default do repo nos outros
(`git symbolic-ref refs/remotes/origin/HEAD`), sem upstream — o `--no-track` é a regra 1 da vault
(`branch --unset-upstream`), para um `git push` sem argumento não cair na base. Abre como **tab no
space do projeto**, nome = número do ticket (`3019`), senão o slug da branch (3 palavras). Os prefixos
em `HERDR_REJECTED_BRANCH_PREFIXES` (ex.: `feature/`) são recusados antes de criar a worktree, para o
CI do repo não rejeitar o push depois. Chave de ticket: `HERDR_TICKET_PREFIX` (vazio = qualquer `CHAVE-123`).

Entradas: botão direito num repo/worktree ("New worktree…"), paleta "New worktree (task)" ou
`ctrl-alt-w` no layout `dev` (usa o terminal em foco). A caixa mostra pasta e base antes de `↵`.
A base é o ref **local** (`origin/<HERDR_STAGING_BRANCH>` etc.): rode `git fetch` antes se a base andou — o plugin
não fetcha para não matar um fetch no meio e deixar `.git/shallow.lock`.

O diálogo nativo `worktree` (menus "+" e do space) **não** segue isso: escreve em
`<worktrees.directory>/<repo>/<branch>` (padrão `~/.herdr/worktrees`) e abre um space por checkout.
Mod nativo é read-only: no start seguinte o Herdr move a edição para `worktree-edited` e restaura o
dele (aconteceu em 2026-11-16), por isso a política mora no nosso `projects` em vez de um fork.

## Barra de limites (canto inferior do `dev`)

O `dev` termina num único bloco `status-usage` em `props { providers: ["claude", "opencode"] }`, no
mesmo estilo do footer nativo: máquina, branch, agentes, depois (à direita) o que sobra de cota de
cada provedor com o ícone dele, e o atalho da paleta:

- `Claude 5h 94% · 7d 19%` — endpoint de uso do Claude Code, na conta escolhida no rodapé
  (`.credentials.json` da pasta dela).
- `GO 99% · 89% · 66%` — OpenCode Go. `GET https://opencode.ai/inference/go/v1/usage` (doc
  `console/go#usage`) com a chave da conta escolhida; se houver uma salva no OpenCode
  (`~/.local/share/opencode/opencode.db`), é a dela, como no próprio OpenCode. Não depende de login no
  Console. Janelas: `5h` (rolling), `wk`, `mo`;
  `percent` da API é a fatia **usada**, a barra mostra a que resta. Erro vira `—` com o motivo no
  tooltip (ex.: sem conta); clique para tentar de novo.
  (Antes usava `opencode api GET /api/experimental/usage/limits`, que responde `null` sem sessão no
  OpenCode Console — por isso o `—` permanente.)

Sem `providers` a barra mostra Claude, GO e Codex.

## Contas dos agents (rodapé da barra lateral)

O mod `accounts` escolhe a conta em que os **próximos** agents abrem. O rodapé mostra a do Claude; clicar
abre o seletor: uma aba por agent (Claude, Codex, OpenCode Go), as contas e "Adicionar conta". Sessão
aberta continua na conta em que nasceu. O Pi não tem aba: o provider dele é o OpenCode Go, então usa a
conta escolhida lá.

- **Onde vale:** botões Claude e Pi, `ctrl-alt-a`, "Open Claude here", o menu "+" (`new-menu-dev`) e a cota
  na barra de limites. Comando digitado no shell, workers do `hc` e spaces de outra máquina usam a
  conta principal de lá.
- **Como guarda:** a principal do Claude e do Codex é a pasta de sempre (`~/.claude`, `~/.codex`). As outras
  ficam em `~/.local/share/herdr-devflow/accounts/<agent>/<id>/` (0700). Login nunca é copiado de uma conta
  para outra. O Herdr guarda e-mail, nome e apelido das contas em `~/.config/herdr-app/shared.json`, que o
  `export` não traz para cá.
- **Conta que saiu da lista** (logout ou pasta apagada): se era a escolhida, o Herdr avisa e volta para a
  principal; depois de um novo login, escolha de novo.
- **Remover:** não há botão. Escolha outra conta e depois apague a pasta (os links somem, o que eles
  apontam fica).
- **Outro agent:** um item em `AGENTS` (`mods/accounts/lib.js`) e uma classe em `bin/herdr-account` (`list` em
  JSON, `add` interativo).

### Claude e Codex

"Adicionar conta" roda o login oficial numa aba. A conta é uma pasta usada como `CLAUDE_CONFIG_DIR` ou
`CODEX_HOME`, com login próprio; configuração, skills, instruções e conversas são links para a principal. O
que passar a existir na principal depois não ganha link sozinho.

- **Só do Claude:** o `.claude.json` é de cada conta. Servidores MCP (com os tokens que estiverem na
  configuração deles) e pastas confiáveis são copiados uma vez, ao adicionar.
- **Login vencido:** `/login` numa sessão da conta. "Adicionar conta" de novo também renova o de uma conta
  adicional, sem duplicar (no Claude, só no Linux).

### OpenCode Go (OpenCode e Pi)

A conta é uma chave de API com um apelido, que aparece no lugar do e-mail. Fica num arquivo 0600
(`accounts/opencode-go/<id>/key`) e a sessão recebe o caminho dele, nunca a chave. A primeira que você
adiciona é a principal (`main`). Para a principal valer, aponte os dois agents para o arquivo, uma vez:

- `~/.config/opencode/opencode.json`:
  `"providers": { "opencode-go": { "settings": { "apiKey": "{file:~/.local/share/herdr-devflow/accounts/opencode-go/main/key}" } } }`
- `~/.pi/agent/models.json`:
  `{ "providers": { "opencode-go": { "apiKey": "!cat \"$HOME/.local/share/herdr-devflow/accounts/opencode-go/main/key\"" } } }`

Depois tire a credencial que cada um guardava: `opencode auth logout opencode-go`, `opencode auth logout opencode`
(o Console, se estiver conectado) e, no Pi, `/logout`. Um Pi que já
estava aberto precisa de `/reload`. Para trocar a chave de uma conta, adicione de novo com o mesmo apelido.

### Problemas conhecidos

- **Credencial salva no próprio agent vence a escolha.** São três: a chave do Go salva por `/connect`, o login do
  Console do OpenCode (se a organização dele tem o Go) e a chave salva por `/login` no Pi. Com o Console conectado,
  as sessões do OpenCode usam a conta dele, e a barra de limites continua mostrando a da conta escolhida. Com uma
  chave salva por `/connect`, a barra mostra a cota dessa chave, mas o Pi segue na conta escolhida. O seletor
  avisa ("Vale o login do Console"); para a escolha valer, faça o logout.
- **OpenCode, conversa reaberta usa a conta de agora**, não a de quando foi criada: o histórico é um só.
- **OpenCode numa conta adicional roda com servidor próprio** (`--standalone`): o serviço em segundo plano é
  um só para todas as sessões e não aceita uma chave por sessão.
- **Depois de um reboot**, Claude e Pi voltam na conta em que estavam. Codex e OpenCode não voltam sozinhos (já
  era assim): abra de novo e retome a conversa.
- **macOS:** a cota de uma conta adicional do Claude aparece como `—`.

## Mods de terceiros versionados

- `github-diff`: fork do `snappy-diff` de Duarte Cardoso (MIT) via
  `github.com/dias-oblivion/herdr-github-diff` (MIT), com patches locais. Licença original em
  `herdr-app/mods/github-diff/LICENSE.upstream`.
- `status-usage` é clone de nativo feito na versão 0.1.11 (`cloned_from`); `new-menu-dev`, do `new-menu`
  0.1.21 (muda só a conta em que o agent abre); `tabs-dev` de `tabs-diff` 0.6.0 (mod que não temos). Clone não é atualizado
  pelo Herdr: são forks congelados. Para pegar correção de bug de um nativo, re-clone e refaça as
  edições. A licença dos mods nativos do Herdr não é publicada — os clones ficam aqui como cópia
  da minha instalação; se for problema para você, remova e use o nativo.
- `blueprint`, `markdown-viewer` e `mods-hub` saíram do repo (não eram usados pela config).
  Instale-os pelo hub do Herdr se quiser; depois de mexer neles, não há mais `export` a revisar
  para cá.

## herdr-core (`hc`): notas desligadas e restore de agents

**`herdr-core/config.toml` → `notes = false`.** Com `notes` ligado (o default do `hc`) cada
nota de child — `<hc>t7v kid exited. Read: hc read t7v</hc>` — é *digitada* no terminal. O
terminal é o slot, não a sessão: a nota pendente de um child morto (ex.: `stopped_by_restart`
do boot) cai no primeiro agent que abrir ali e vira turno dele — o agente acordava sozinho
quando a pessoa abria `claude`/`pi`. Evidência: primeira mensagem de usuário da sessão
`~/.claude/projects/<projeto-codificado>/<sessão>.jsonl`. Coleta de workers
não depende disso: `hc wait` + DONE.md (skill `dispatch`).

**`claude/herdr-resume-label.sh`.** Depois de um reboot ou queda, quem reabre o agent é o próprio
`herdr-core`: terminal `keep` volta com o comando que o programa reportou por OSC 7577, ou com um
shell se ninguém reportou (`hc --skill`). O pi reporta sozinho; o claude não, então este hook de
`SessionStart` reporta `claude --resume <id>` com o pid dele (e a pasta da conta, se não for a principal). Sair do claude à mão apaga o
registro: só volta o que estava aberto. Conferir: `resume.words` do terminal em
`~/.local/state/herdr-core/default/terminals.json`.

Substituiu um label + unit do systemd que esperava o core por 65s a partir do login; o core só
sobe quando a pessoa abre o herdr-app, e o claude voltava como shell.

## Gotchas

- `herdr-chat` não é mais versionado: os mods `chat`, `chat-agents`, `chat-menu` e `new-chat`
  saíram do repo (o layout `main-usage` agora usa o `agents` nativo e não monta mais o menu do
  terminal nem o palette flutuante). Teclas e layouts que apontavam para eles também saíram.
- `herdr-nvim` e `herdr-gitview` (github.com/ChmaraX) **não são versionados**: os mods vêm como
  bundle com binário Rust e arquivos gerados por máquina (`gen/<hash>/install.json`,
  `config.json` com caminhos absolutos), que violam `tests/herdr-portable.test.mjs`. Numa máquina
  nova, com o app aberto: `curl -fsSL https://raw.githubusercontent.com/ChmaraX/herdr-gitview/main/install.sh | sh -s -- --app`,
  e para o herdr-nvim o prebuilt (v1.4.0) exige glibc ≥ 2.43 — onde ele falhar, build local:
  `git clone --branch <tag> https://github.com/ChmaraX/herdr-nvim && cd herdr-nvim && bash herdr-app/install.sh --install-nvim`
  (cargo; o `--install-nvim` baixa o Neovim oficial para `~/.local/share/herdr-nvim/nvim`, que o
  da máquina era 0.9.5 < 0.10). Os dois fazem parte do padrão: **instale-os antes do
  `install.sh`**, porque o config versionado os usa. `keys.json` (global): `ctrl-alt-e` abre o
  herdr-nvim, `ctrl-alt-o` pick, `ctrl-alt-shift-e` reveal, `ctrl-alt-g` gitview-tab,
  `ctrl-alt-shift-g` gitview-sidebar. `layouts/dev.json`: `files`→`herdr-nvim`,
  `changes`→`gitview` (props `replaces`), header `herdr-nvim-header` e bloco flutuante
  `herdr-nvim-sync` (`role: sync`). Sem os mods, as teclas não fazem nada e o layout `dev` mostra
  o erro do mod; `mods.lock.json` → `externalRefs` declara os dois.
  Upgrade = re-rodar o instalador; se keys/layout mudaram, `install.sh export` e revisar o diff.
  Erro observado (2026-12-14): toast "herdr-nvim is not installed here" no canto inferior direito
  = launcher `mods/herdr-nvim/bin/herdr-nvim` ausente (bundle JS instalado, binário não — o prebuilt
  barrava no glibc 2.39 da máquina). Resolvido com o build local acima. Pendência fechada hoje
  (2026-12-14): a máquina está em **Pop!_OS 26** (glibc 2.43) e o prebuilt v1.4.0 roda direto —
  verificado baixando o
  `herdr-nvim-x86_64-unknown-linux-gnu` do release (símbolo máximo exigido: `GLIBC_2.43`) e
  executando-o. O build local acima fica só como fallback para máquinas com glibc < 2.43.
- Mermaid desenha com **Firefox** por padrão (`bin/herdr-mermaid` procura `firefox`, depois
  `google-chrome`, `chromium`, `chromium-browser`, `brave-browser`). Sem consumidor no repo desde
  a remoção do `plan-viewer` (o `install.sh` ainda o instala). No Firefox o Puppeteer usa
  WebDriver BiDi e não aceita screenshot transparente, então o job levava a cor de fundo
  do tema e o PNG era opaco com essa cor. Respeita `HERDR_MERMAID_CHROME` /
  `HERDR_MERMAID_NODE` / `HERDR_MERMAID_HOME`.
- Node: `install.sh` e `herdr-mermaid` pegam a **maior versão estável** do nvm (prerelease é
  ignorada), então `v27.0.0-alpha…` não é mais escolhida; `HERDR_NODE`/`HERDR_MERMAID_NODE`
  forçam outra.
- Leitura longa (planos, specs, docs): o `ink` é um TUI e **não escolhe fonte**, quem desenha é o
  terminal do Herdr, então o conforto vive em dois arquivos. `herdr-app/settings.json`: `JetBrains
  Mono` 15px com `terminal_line_height` 1.2 — a fonte embarca no Herdr, nada a instalar (era
  `Geist Mono`, que vinha de `scripts/pkg/fonts.sh`; o `pkg_fonts` ainda instala a Geist, só que
  o Herdr não depende mais dela). `ink/config.toml` (o `install.sh` copia para
  `~/.config/ink/config.toml`, `export` traz de volta): `width = 90` (o padrão do ink é 120
  colunas) e `spacing = "relaxed"`. A fonte e a altura de linha valem para **todos** os terminais
  do Herdr, não só o painel do ink: o Herdr não tem fonte por pane, só por nó de layout. Para
  voltar: `font`/`font_size`/`terminal_line_height` no `settings.json`.
- O ECC é dono de `~/.claude/settings.json`; reinstalar o ECC pode tirar o hook de plano.
  Rodar `install.sh` de novo o registra outra vez.
- `install.sh export` precisa de `jq`: sem ele tudo parece "não nativo" e os mods do Herdr
  entram no repo. O script já aborta nesse caso.
- `herdr-app check` (rodado pelo install em cada mod) executa o mod de verdade — ele spawna
  processos (`sh`, `python3`, …). É o teste mais próximo do uso real, mas não é inerte. **E não
  renderiza**: um `throw` dentro de um método de card de um mod passou no check (sem dados
  carregados, o caminho de render não é alcançado na carga). Gate de import/init, não de tela.
- Mods não importam uns dos outros: o runtime recusa (`resolves outside the application
  directory`). O que dois mods compartilham existe copiado — ver os blocos
  `shared:begin`/`shared:end` em `mods/projects/lib.js` e `mods/terminals-list/lib.js`, conferidos
  byte a byte por `tests/herdr-libs.test.mjs`.
- `mods.lock.json` declara a origem de cada mod (ours/upstream/clone); `tests/herdr-ownership.test.mjs`
  e o doctor exigem que todo mod no disco esteja classificado.
- Layouts são copiados com `cp` (sem `--delete`): um layout antigo no `~/.config/herdr-app`
  continua lá. Apague à mão se quiser a árvore idêntica ao repo.
- Não versionados (estado de runtime): `shared.json` (lista de repos da barra Projetos,
  larguras), `data/`, `view.json`, `window.json`, `layouts/.state/`.
