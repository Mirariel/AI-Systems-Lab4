// Тести обчислення дат, без моделі:  node --test tests/dates.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { isIsoDate, resolvePhrase } from "../dates.js";

const REF = "2026-12-12"; // субота
const CASES = {
  "завтра": "2026-12-13", "на завтра": "2026-12-13", "післязавтра до обіду": "2026-12-14", "завтра до 20:00": "2026-12-13",
  "через 10 днів": "2026-12-22", "протягом двох тижнів": "2026-12-26", "через тиждень": "2026-12-19", "за три дні": "2026-12-15",
  "within 5 days": "2026-12-17", "до пʼятниці 23:59": "2026-12-18", "в понеділок": "2026-12-14", "до неділі": "2026-12-13",
  "в наступну середу": "2026-12-16", "next Friday at 6 pm": null, "next Friday": "2026-12-18", "з вівторка на пʼятницю": "2026-12-18",
  // неоднозначне або точне — вирішує модель
  "18 грудня": null, "23.12, 18:00": null, "через тиждень після цього": null, "через тиждень після середи": null,
  "до неділі наступного тижня": null, "в суботу": null, "до кінця місяця": null, "перенесли з 15 на 22 грудня": null,
};
for (const [phrase, expected] of Object.entries(CASES)) {
  test(`«${phrase}» → ${expected}`, () => assert.equal(resolvePhrase(phrase, REF), expected));
}
test("неіснуючі дати відхиляються", () => {
  assert.equal(isIsoDate("2026-02-31"), false);
  assert.equal(isIsoDate("завтра"), false);
  assert.equal(isIsoDate("2028-02-29"), true);
});
