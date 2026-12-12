// Клієнт до OpenAI-сумісного API: один стрімінговий запит без сторонніх бібліотек.
// Працює і в браузері, і в Node.js 18+ (його ж використовують тести).

/** Помилка, текст якої можна показати користувачу як є. */
export class LlmError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind; // offline | timeout | http | empty | truncated | aborted
  }
}

/**
 * Надсилає запит і повертає повну відповідь; onDelta отримує весь накопичений текст після кожного фрагмента.
 * Два таймаути: до першого фрагмента (сюди входить завантаження моделі в памʼять) і між фрагментами.
 */
export async function streamChat(cfg, request, { onDelta = () => {}, signal } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  let timer;
  const arm = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(() => { timedOut = true; controller.abort(); }, ms);
  };
  const onUserAbort = () => controller.abort();
  signal?.addEventListener("abort", onUserAbort);

  const started = performance.now();
  let first = null, text = "", finish = null, usage = null;
  try {
    arm(cfg.firstTokenTimeoutMs);
    const response = await fetch(`${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: cfg.model,
        stream: true,
        stream_options: { include_usage: true },
        reasoning_effort: "none", // без міркувань: інакше вони зʼїдають ліміт токенів і час
        ...request,
      }),
    });
    if (!response.ok) throw httpError(response.status, await response.text(), cfg);

    for await (const data of serverSentEvents(response)) {
      const chunk = JSON.parse(data);
      if (chunk.error) throw new LlmError("http", `Сервер повідомив про помилку: ${chunk.error.message ?? chunk.error}`);
      if (chunk.usage) usage = chunk.usage;
      const choice = chunk.choices?.[0];
      if (choice?.finish_reason) finish = choice.finish_reason;
      if (choice?.delta?.content) {
        first ??= performance.now();
        text += choice.delta.content;
        onDelta(text);
      }
      arm(first === null ? cfg.firstTokenTimeoutMs : cfg.idleTimeoutMs);
    }
  } catch (error) {
    if (error instanceof LlmError) throw error;
    if (timedOut) {
      throw new LlmError("timeout", first === null
        ? `Модель не почала відповідати за ${cfg.firstTokenTimeoutMs / 1000} с. Можливо, вона ще завантажується в памʼять або компʼютер перевантажений — спробуйте ще раз.`
        : `Модель замовкла посеред відповіді (понад ${cfg.idleTimeoutMs / 1000} с без нових токенів). Спробуйте ще раз.`);
    }
    if (controller.signal.aborted) throw new LlmError("aborted", "Запит скасовано.");
    if (error instanceof SyntaxError) throw new LlmError("http", "Сервер надіслав відповідь, яку не вдалося прочитати.");
    throw new LlmError("offline",
      `Не вдалося звʼязатися із сервером ${cfg.baseUrl}. Перевірте, що Ollama запущена (команда «ollama serve»), і повторіть спробу.`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onUserAbort);
  }

  if (!text.trim()) throw new LlmError("empty", "Модель повернула порожню відповідь. Спробуйте ще раз.");
  const ended = performance.now();
  const tokens = usage?.completion_tokens ?? null;
  return {
    text, finish, tokens,
    promptTokens: usage?.prompt_tokens ?? null,
    ttft: (first - started) / 1000,
    seconds: (ended - started) / 1000,
    tokensPerS: tokens > 1 && ended > first ? (tokens - 1) / ((ended - first) / 1000) : null,
  };
}

/** Перевіряє, чи відповідає сервер і чи є на ньому потрібна модель. */
export async function checkServer(cfg) {
  let data;
  try {
    const response = await fetch(`${cfg.baseUrl.replace(/\/+$/, "")}/models`, { signal: AbortSignal.timeout(5000) });
    data = await response.json();
  } catch {
    return { ok: false, message: "Сервер моделі не відповідає. Запустіть Ollama («ollama serve»)." };
  }
  const names = (data.data ?? []).map((m) => m.id);
  const found = names.some((n) => n === cfg.model || n === `${cfg.model}:latest`);
  return found
    ? { ok: true, message: `Модель ${cfg.model} готова до роботи` }
    : { ok: false, message: `Сервер працює, але моделі «${cfg.model}» на ньому немає. Створіть її: ollama create deadliner -f Modelfile` };
}

function httpError(status, body, cfg) {
  if (status === 404) return new LlmError("http", `Моделі «${cfg.model}» немає на сервері. Створіть її за інструкцією в README.md.`);
  return new LlmError("http", `Сервер відповів помилкою ${status}: ${body.slice(0, 200)}`);
}

async function* serverSentEvents(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop(); // неповний рядок чекає на продовження
    for (const line of lines) {
      const data = line.trim();
      if (data.startsWith("data:") && data !== "data: [DONE]") yield data.slice(5).trim();
    }
  }
}
