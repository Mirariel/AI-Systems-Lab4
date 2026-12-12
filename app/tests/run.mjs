// Прогін тестових сценаріїв через ту саму логіку, що й у застосунку.
//   node tests/run.mjs [--model deadliner] [--base-url http://127.0.0.1:11434/v1] [--prompt v1] [--holdout] [--out файл.json]
import { writeFileSync } from "node:fs";
import { CONFIG } from "../config.js";
import { extractTasks } from "../extract.js";
import { PROMPT_VERSION } from "../prompt.js";
const set = process.argv.includes("--holdout") ? "./holdout.mjs" : "./scenarios.mjs";
const { REF_DATE, SCENARIOS } = await import(set);

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const cfg = { ...CONFIG, model: arg("model", CONFIG.model), baseUrl: arg("base-url", CONFIG.baseUrl) };
const version = arg("prompt", PROMPT_VERSION);

function check(expect, tasks) {
  const left = [...tasks];
  const problems = [];
  // точні збіги забираємо першими, щоб завдання не «вкрало» чужу пару
  const pending = [];
  for (const e of expect) {
    const hay = (t) => [t.title, t.subject, t.details, t.quote].join(" ");
    const i = left.findIndex((t) => e.match.test(hay(t)) && t.date === e.date && t.time === e.time);
    if (i >= 0) left.splice(i, 1); else pending.push({ e, hay });
  }
  for (const { e, hay } of pending) {
    const i = left.findIndex((t) => e.match.test(hay(t)));
    if (i < 0) { problems.push(`не знайдено ${e.match}`); continue; }
    const [t] = left.splice(i, 1);
    if (t.date !== e.date) problems.push(`«${t.title}»: дата ${t.date}, а має бути ${e.date}`);
    if (t.time !== e.time) problems.push(`«${t.title}»: час ${t.time}, а має бути ${e.time}`);
  }
  for (const t of left) problems.push(`зайве завдання «${t.title}» (${t.date})`);
  return problems;
}

const rows = [];
for (const s of SCENARIOS) {
  let tasks = [], problems, seconds = null;
  try {
    const result = await extractTasks(cfg, s.text, REF_DATE, { version });
    ({ tasks } = result);
    seconds = Number(result.stats.seconds.toFixed(1));
    problems = check(s.expect, tasks);
  } catch (error) {
    problems = [error.message];
  }
  rows.push({ id: s.id, name: s.name, right: s.right, passed: problems.length === 0, problems, seconds, tasks });
  console.log(`${problems.length ? "✗" : "✓"} ${s.id}. ${s.name} (${seconds ?? "—"} с)${problems.map((p) => `\n    ${p}`).join("")}`);
}
const passed = rows.filter((r) => r.passed).length;
console.log(`\nМодель ${cfg.model}, промпт ${version}: ${passed} з ${rows.length}`);
const out = arg("out");
if (out) writeFileSync(out, JSON.stringify({ model: cfg.model, prompt: version, passed, total: rows.length, rows }, null, 2));
