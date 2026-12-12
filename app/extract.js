// Витяг завдань: запит до моделі, розбір JSON і перевірки, які не можна довіряти моделі.
import { isIsoDate, resolvePhrase } from "./dates.js";
import { LlmError, streamChat } from "./llm.js";
import { extractRequest, PROMPT_VERSION } from "./prompt.js";

/** Груба оцінка: українською в сучасних токенізаторах ~2,5 символа на токен (з запасом). */
export const estimateTokens = (text) => Math.ceil(text.length / 2.5);

/** Системний промпт займає ~385 токенів (виміряно за usage.prompt_tokens); беремо із запасом. */
const PROMPT_TOKENS = 500;

/** Скільки токенів лишається на повідомлення після системного промпту й відповіді. */
export const inputBudget = (cfg) => cfg.contextTokens - cfg.extract.max_tokens - PROMPT_TOKENS;

export async function extractTasks(cfg, text, refDate, { onProgress, signal, version = PROMPT_VERSION } = {}) {
  if (estimateTokens(text) > inputBudget(cfg)) {
    throw new LlmError("too-long",
      `Текст завеликий: приблизно ${estimateTokens(text)} токенів, а вміщується ${inputBudget(cfg)}. Розбийте його на частини.`);
  }
  const reply = await streamChat(cfg, { ...extractRequest(text, refDate, version), ...cfg.extract }, {
    signal,
    onDelta: (partial) => onProgress?.(partialTitles(partial)),
  });
  if (reply.finish === "length") {
    throw new LlmError("truncated", "Відповідь моделі обірвалася на ліміті токенів. Спробуйте коротший текст.");
  }
  return { tasks: parseTasks(reply.text, text, refDate), stats: reply };
}

/** Назви завдань, які вже видно в недописаному JSON, — щоб показувати прогрес під час генерації. */
export function partialTitles(partial) {
  return [...partial.matchAll(/"title"\s*:\s*("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]));
}

export function parseTasks(json, source, refDate) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    throw new LlmError("bad-json", "Модель повернула некоректну відповідь (не JSON). Спробуйте ще раз.");
  }
  if (!Array.isArray(data?.tasks)) {
    throw new LlmError("bad-json", "У відповіді моделі немає списку завдань. Спробуйте ще раз.");
  }
  return data.tasks.filter((t) => t?.title?.trim()).map((t) => toTask(t, source, refDate));
}

function toTask(raw, source, refDate) {
  const warnings = [];
  let date = isIsoDate(raw.date) ? raw.date : null;
  if (raw.date && !date) warnings.push(`модель повернула неіснуючу дату «${raw.date}»`);
  // Модель добре знаходить фразу про дату, але гірше рахує — тому за зрозумілої фрази рахує код
  const resolved = raw.date_text ? resolvePhrase(raw.date_text, refDate) : null;
  if (resolved && resolved !== date) {
    warnings.push(`дату виправлено за словами «${raw.date_text}» (модель порахувала ${date ?? "без дати"})`);
    date = resolved;
  }
  if (!quoteIsReal(raw.quote, source)) warnings.push("цитати немає в тексті — можливо, модель вигадала завдання");
  return {
    title: raw.title.trim(),
    subject: clean(raw.subject),
    type: raw.type,
    date,
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.time ?? "") ? raw.time : null,
    details: clean(raw.details),
    quote: clean(raw.quote) ?? "",
    warnings,
  };
}

const clean = (value) => (value && !/^(null|none|немає)$/i.test(value.trim()) ? value.trim() : null);

const normalize = (s) => (s ?? "").toLowerCase().replace(/[ʼ’'`"«»“”]/g, "").replace(/[\s.,;:!?…—–-]+/g, " ").trim();

/**
 * Захист від вигадок: цитата має дослівно (з точністю до пунктуації) бути в тексті.
 * Модель іноді склеює шматки з різних повідомлень через «...», тому кожен шматок звіряємо окремо.
 */
export function quoteIsReal(quote, source) {
  const text = normalize(source);
  const parts = (quote ?? "").split(/\.{3}|…|\n/).map(normalize).filter(Boolean);
  return parts.length > 0 && parts.every((part) => text.includes(part));
}
