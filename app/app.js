import { CONFIG } from "./config.js";
import { daysBetween, formatHuman, today } from "./dates.js";
import { extractTasks } from "./extract.js";
import { tasksToIcs } from "./ics.js";
import { checkServer, LlmError, streamChat } from "./llm.js";
import { planRequest } from "./prompt.js";

const $ = (id) => document.getElementById(id);
const TYPES = { lab: "лабораторна", homework: "домашнє", exam: "контроль", meeting: "зустріч", other: "інше" };
const EXAMPLE = `Староста: всім привіт, зібрала все в купу
лаба 4 зі штучного інтелекту — до пʼятниці 23:59, посилання на репозиторій у гугл-форму
Олег: а есе з філософії коли?
Староста: було на середу, але перенесли на 21 грудня
Олег: 🔥
Староста: і завтра о 12:00 консультація з матаналізу в зумі, а залік з нього 14 січня о 9:00`;

// Для перевірок адресу й модель можна змінити в адресному рядку: ?model=...&baseUrl=...
const query = new URLSearchParams(location.search);
const cfg = { ...CONFIG, model: query.get("model") ?? CONFIG.model, baseUrl: query.get("baseUrl") ?? CONFIG.baseUrl };

let tasks = [];
let refDate = today();
let running = null; // AbortController активного запиту

$("ref-date").value = today();
updateServerStatus();

async function updateServerStatus() {
  const status = await checkServer(cfg);
  $("server").textContent = status.message;
  $("server").className = status.ok ? "ok" : "bad";
}

/** Виконує запит до моделі: блокує кнопки, рахує секунди очікування, показує помилку зрозумілим текстом. */
async function run(waitingText, job) {
  running = new AbortController();
  const started = Date.now();
  const tick = () => {
    const seconds = Math.round((Date.now() - started) / 1000);
    const slow = seconds >= 15 ? " Перший запит довший: модель завантажується в памʼять." : "";
    $("progress-text").textContent = `${waitingText} ${seconds} с.${$("progress-list").childElementCount ? "" : slow}`;
  };
  $("progress-list").replaceChildren();
  tick();
  const timer = setInterval(tick, 1000);
  setBusy(true);
  $("error").hidden = true;
  try {
    await job(running.signal);
    updateServerStatus();
  } catch (error) {
    if (!(error instanceof LlmError)) console.error(error);
    $("error").textContent = error instanceof LlmError ? error.message : "Щось пішло не так у застосунку. Деталі — в консолі браузера.";
    $("error").hidden = false;
    if (error.kind === "offline") updateServerStatus();
  } finally {
    clearInterval(timer);
    setBusy(false);
    running = null;
  }
}

function setBusy(busy) {
  $("progress").hidden = !busy;
  $("cancel").hidden = !busy;
  for (const id of ["submit", "plan", "ics", "example"]) $(id).disabled = busy;
}

$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = $("source").value.trim();
  if (!text) {
    $("error").textContent = "Спочатку вставте текст повідомлень.";
    $("error").hidden = false;
    $("source").focus();
    return;
  }
  $("result").hidden = true;
  $("plan-box").hidden = true;
  refDate = $("ref-date").value;
  run("Читаю повідомлення…", async (signal) => {
    const result = await extractTasks(cfg, text, refDate, {
      signal,
      onProgress: (titles) => $("progress-list").replaceChildren(...titles.map((t) => el("li", "", t))),
    });
    tasks = result.tasks.map((t) => ({ ...t, selected: true }));
    tasks.sort((a, b) => `${a.date ?? "9999"}${a.time ?? "99"}`.localeCompare(`${b.date ?? "9999"}${b.time ?? "99"}`));
    const { tokens, seconds, tokensPerS } = result.stats;
    $("stats").textContent = `${seconds.toFixed(1)} с, ${tokens ?? "?"} токенів${tokensPerS ? `, ${tokensPerS.toFixed(0)} токенів/с` : ""}. Перевірте дати перед збереженням: модель може помилитися.`;
    render();
  });
});

$("cancel").addEventListener("click", () => running?.abort());
$("example").addEventListener("click", () => { $("source").value = EXAMPLE; $("source").focus(); });

$("file").addEventListener("change", async () => {
  const [file] = $("file").files;
  if (file) $("source").value = await file.text();
  $("file").value = "";
});

$("ics").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([tasksToIcs(chosen().filter((t) => t.date))], { type: "text/calendar" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: "deadlines.ics" });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$("plan").addEventListener("click", () => {
  run("Складаю план…", async (signal) => {
    $("plan-text").textContent = "";
    const reply = await streamChat(cfg, { ...planRequest(chosen(), refDate), ...cfg.plan }, {
      signal,
      onDelta: (text) => { $("plan-box").hidden = false; $("plan-text").textContent = text; },
    });
    if (reply.finish === "length") $("plan-text").textContent += "…\n\n(План обірвано: досягнуто ліміту довжини.)";
  });
});

const chosen = () => tasks.filter((t) => t.selected);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text; // лише textContent: відповідь моделі ніколи не стає HTML
  return node;
}

function render() {
  $("result").hidden = false;
  $("result-title").textContent = tasks.length ? `Знайдено завдань: ${tasks.length}` : "Завдань у цьому тексті немає";
  $("plan").hidden = $("ics").hidden = tasks.length === 0;
  $("tasks").replaceChildren(...tasks.map(taskCard));
  refreshButtons();
}

function refreshButtons() {
  $("plan").disabled = chosen().length === 0;
  $("ics").disabled = !chosen().some((t) => t.date);
}

function input(type, value, label, onChange) {
  const node = Object.assign(document.createElement("input"), { type, value: value ?? "" });
  node.setAttribute("aria-label", label);
  node.addEventListener("change", () => onChange(node.value));
  return node;
}

function taskCard(task) {
  const card = el("li", "task");
  const check = input("checkbox", "", "Додати до календаря", () => {
    task.selected = check.checked;
    card.classList.toggle("off", !task.selected);
    refreshButtons();
  });
  check.checked = task.selected;

  const title = input("text", task.title, "Назва завдання", (v) => { task.title = v.trim() || task.title; title.value = task.title; });
  title.className = "title";

  const when = el("div", "when");
  const due = el("p");
  const showDue = () => {
    const left = task.date ? daysBetween(today(), task.date) : null;
    due.className = left !== null && left < 0 ? "late" : "";
    due.textContent = task.date ? `${formatHuman(task.date)} · ${dueText(left)}` : "Дати в тексті немає — впишіть, коли дізнаєтесь";
  };
  when.append(
    input("date", task.date, "Дата", (v) => { task.date = v || null; showDue(); refreshButtons(); }),
    input("time", task.time, "Час", (v) => { task.time = v || null; }),
  );
  showDue();

  const body = el("div", "body");
  body.append(due, el("p", "meta", [task.subject, TYPES[task.type], task.details].filter(Boolean).join(" · ")));
  if (task.quote) body.append(el("p", "quote", `«${task.quote}»`));
  for (const warning of task.warnings) body.append(el("p", "warn", `Перевірте: ${warning}`));
  card.append(check, title, when, body);
  return card;
}

function dueText(days) {
  if (days < 0) return "дата вже минула";
  if (days === 0) return "сьогодні";
  if (days === 1) return "завтра";
  return `через ${days} дн.`;
}
