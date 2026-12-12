// Тести помилок на фальшивому сервері, без моделі:  node --test tests/errors.test.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { CONFIG } from "../config.js";
import { extractTasks, quoteIsReal } from "../extract.js";
import { checkServer } from "../llm.js";

let server, base;
const event = (content, finish = null) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })}\n\n`;
const ONE = JSON.stringify({ tasks: [{ quote: "здати реферат завтра", title: "Реферат", subject: null, type: "other", date_text: "завтра", date: "2026-12-20", time: "25:99", details: "null" }] });
const ROUTES = {
  "/ok": (res) => res.end(event(ONE.slice(0, 40)) + event(ONE.slice(40), "stop") + "data: [DONE]\n\n"),
  "/notjson": (res) => res.end(event("Ось ваші завдання:", "stop")),
  "/nolist": (res) => res.end(event('{"items":[]}', "stop")),
  "/truncated": (res) => res.end(event('{"tasks":[{"title":"Реф', "length")),
  "/empty": (res) => res.end(event("", "stop")),
  "/silent": () => {},
  "/stalls": (res) => res.write(event('{"tasks":')),
  "/404": (res) => { res.statusCode = 404; res.end("not found"); },
  "/500": (res) => { res.statusCode = 500; res.end("out of memory"); },
};

before(async () => {
  server = createServer((req, res) => {
    const route = req.url.replace("/chat/completions", "");
    if (req.url.endsWith("/models")) return res.end(JSON.stringify({ data: [{ id: "other:latest" }] }));
    ROUTES[route](res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

const run = (route, text = "здати реферат завтра", options) =>
  extractTasks({ ...CONFIG, baseUrl: base + route, firstTokenTimeoutMs: 300, idleTimeoutMs: 300 }, text, "2026-12-12", options);

test("нормальна відповідь: дату рахує код, хибний час відкинуто", async () => {
  const { tasks: [task] } = await run("/ok");
  assert.deepEqual([task.date, task.time, task.details], ["2026-12-13", null, null]);
  assert.match(task.warnings[0], /дату виправлено/);
});

for (const [route, kind] of Object.entries({
  "/notjson": "bad-json", "/nolist": "bad-json", "/truncated": "truncated", "/empty": "empty",
  "/silent": "timeout", "/stalls": "timeout", "/404": "http", "/500": "http",
})) {
  test(`${route} → помилка ${kind}`, () => assert.rejects(run(route), { kind }));
}

test("сервер вимкнено → offline", () =>
  assert.rejects(extractTasks({ ...CONFIG, baseUrl: "http://127.0.0.1:1/v1" }, "текст", "2026-12-12"), { kind: "offline" }));
test("завеликий текст відхиляється до запиту", () => assert.rejects(run("/ok", "а".repeat(20_000)), { kind: "too-long" }));
test("скасування користувачем", () => assert.rejects(run("/silent", "текст", { signal: AbortSignal.timeout(50) }), { kind: "aborted" }));
test("моделі немає на сервері", async () => assert.equal((await checkServer({ ...CONFIG, baseUrl: base })).ok, false));

test("цитати", () => {
  const source = "Олег: а есе з філософії коли?\nСтароста: було на середу, але перенесли на 21 грудня";
  assert.ok(quoteIsReal("есе з філософії коли? ... перенесли на 21 грудня", source));
  assert.ok(!quoteIsReal("здати курсову до пʼятниці", source));
  assert.ok(!quoteIsReal("", source));
});
