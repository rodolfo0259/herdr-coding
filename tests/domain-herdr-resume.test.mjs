// Domínio do restore de agents do herdr-core: `herdr-resume-agents` restaura, no terminal de
// cada um, a sessão que aquele terminal tinha — uma vez só. O bug que isto segura: o label
// `herdr.resume` nunca era consumido, então toda reabertura do herdr (o socket reaparece → a
// path unit dispara) redigitava num terminal parado no bash a sessão de um claude que saiu
// dali há dias. Consumo antes do send + só terminal com shell em foreground.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(repo, "bin/herdr-resume-agents");

const TERMS = [
  { address: "t1", state: "live", keep: true, foreground: { name: "bash" }, labels: { "herdr.resume": "claude --resume AAA" } },
  { address: "t2", state: "live", keep: true, foreground: { name: "claude" }, labels: { "herdr.resume": "pi --session /x.jsonl" } },
  { address: "t3", state: "live", keep: true, foreground: { name: "bash" }, labels: {} },
  { address: "t4", state: "finished", keep: true, foreground: null, labels: { "herdr.resume": "claude --resume DDD" } },
  { address: "t5", state: "live", keep: false, foreground: { name: "bash" }, labels: { "herdr.resume": "claude --resume EEE" } },
];

// `hc` de mentira: atende ls/get pelo fixture e grava cada invocação em ordem num log.
function fakeMachine() {
  const root = mkdtempSync(join(tmpdir(), "herdr-resume-"));
  const bin = join(root, "bin");
  const log = join(root, "calls.log");
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(root, "term"), { recursive: true });
  writeFileSync(join(root, "term", "ls.json"), JSON.stringify({ terminals: TERMS.map((t) => ({ address: t.address, state: t.state })) }));
  for (const t of TERMS) writeFileSync(join(root, "term", `${t.address}.json`), JSON.stringify(t));
  const hc = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> ${JSON.stringify(log)}
case "$1" in
  ls) cat ${JSON.stringify(join(root, "term", "ls.json"))} ;;
  get) cat ${JSON.stringify(join(root, "term"))}/"$2".json 2>/dev/null || exit 1 ;;
esac
exit 0
`;
  writeFileSync(join(bin, "hc"), hc);
  chmodSync(join(bin, "hc"), 0o755);
  writeFileSync(join(bin, "sleep"), "#!/usr/bin/env bash\nexit 0\n");
  chmodSync(join(bin, "sleep"), 0o755);
  return {
    root,
    log,
    run: () => spawnSync("bash", [script], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, HERDR_RESUME_LOCK: join(root, "lock"), HERDR_RESUME_LS: join(root, "ls.json") },
    }),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

test("restaura no terminal com shell e consome o label antes do send", () => {
  const m = fakeMachine();
  try {
    const r = m.run();
    assert.equal(r.status, 0, r.stderr);
    const calls = readFileSync(m.log, "utf8").trim().split("\n");
    assert.ok(calls.includes("label t1 herdr.resume="), `label não foi consumido:\n${calls.join(" | ")}`);
    assert.ok(calls.includes("send t1 claude --resume AAA"), `send não foi para t1:\n${calls.join(" | ")}`);
    assert.ok(calls.indexOf("label t1 herdr.resume=") < calls.indexOf("send t1 claude --resume AAA"),
      "enviou antes de consumir: reabertura seguinte digita a mesma sessão de novo");
  } finally { m.done(); }
});

test("não digita nada em terminal que já tem agent, sem label, finished ou sem keep", () => {
  const m = fakeMachine();
  try {
    m.run();
    const calls = readFileSync(m.log, "utf8");
    for (const t of ["t2", "t3", "t4", "t5"]) {
      assert.ok(!calls.includes(`send ${t}`), `injetou em ${t}:\n${calls}`);
      assert.ok(!calls.includes(`label ${t} `), `consumiu label de ${t} sem enviar`);
    }
  } finally { m.done(); }
});

test("sem hc que responde (core fora do ar) não envia nada", () => {
  const m = fakeMachine();
  try {
    writeFileSync(join(m.root, "bin", "sleep"), "#!/usr/bin/env bash\nexit 0\n");
    writeFileSync(join(m.root, "bin", "hc"), "#!/usr/bin/env bash\nexit 1\n");
    chmodSync(join(m.root, "bin", "hc"), 0o755);
    const r = m.run();
    assert.equal(r.status, 0, r.stderr);
    const calls = existsSync(m.log) ? readFileSync(m.log, "utf8") : "";
    assert.ok(!calls.includes("send t1"));
  } finally { m.done(); }
});
