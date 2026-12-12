// Робота з датами без часових поясів: дата — це рядок "YYYY-MM-DD".

export const WEEKDAYS = ["неділя", "понеділок", "вівторок", "середа", "четвер", "пʼятниця", "субота"];

const toUtc = (iso) => new Date(`${iso}T00:00:00Z`);

export function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return false;
  const date = toUtc(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value; // відсікає 2026-02-31
}

export function addDays(iso, days) {
  const date = toUtc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function weekdayName(iso) {
  return WEEKDAYS[toUtc(iso).getUTCDay()];
}

export function daysBetween(from, to) {
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

export function formatHuman(iso) {
  return toUtc(iso).toLocaleDateString("uk-UA", { day: "numeric", month: "long", weekday: "long", timeZone: "UTC" });
}

/** Сьогоднішня дата за годинником користувача. */
export function today() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Основи слів, за якими впізнаємо день тижня у фразі: «до пʼятниці», «в середу», «next Friday».
const WEEKDAY_STEMS = [/(?<!по)неділ|sunday/i, /понеділ|monday/i, /вівтор|tuesday/i, /серед|wednesday/i, /четвер|thursday/i, /п.?ятниц|friday/i, /субот|saturday/i];
const NUMBERS = { один: 1, одну: 1, два: 2, дві: 2, двох: 2, три: 3, трьох: 3, чотири: 4, чотирьох: 4, "п'ять": 5, "п'яти": 5 };

/**
 * Обчислює дату з відносної фрази («завтра», «через 10 днів», «у середу»).
 * Повертає null, якщо фраза неоднозначна або містить точну дату, — тоді лишається відповідь моделі.
 */
export function resolvePhrase(phrase, refDate) {
  let text = (phrase ?? "").toLowerCase().replace(/[ʼ’`]/g, "'").replace(/\d{1,2}:\d{2}/g, "");
  const moved = text.match(/(?:^|\s)(?:з|із|зі) .+? на (.+)/); // «з вівторка на пʼятницю» → «пʼятницю»
  if (moved) text = moved[1];

  const offset = text.match(/(?:через|протягом|за|упродовж|in|within)\s+(?:(\d+|[а-яіїєґ']+)\s+)?(дн|день|тиж|day|week)/);
  if (offset) {
    if (/після|до /.test(text.slice(offset.index + offset[0].length))) return null; // «через тиждень після середи»
    const count = offset[1] === undefined ? 1 : Number(offset[1]) || NUMBERS[offset[1]];
    return count ? addDays(refDate, count * (/тиж|week/.test(offset[2]) ? 7 : 1)) : null;
  }
  if (/\d/.test(text)) return null;
  if (/післязавтра/.test(text)) return addDays(refDate, 2);
  if (/після|тижн|week/.test(text)) return null;
  if (/завтра|tomorrow/.test(text)) return addDays(refDate, 1);
  if (/сьогодні|today/.test(text)) return refDate;

  const named = WEEKDAY_STEMS.flatMap((stem, i) => (stem.test(text) ? [i] : []));
  if (named.length !== 1) return null;
  const ahead = (named[0] - toUtc(refDate).getUTCDay() + 7) % 7;
  return ahead ? addDays(refDate, ahead) : null; // у суботу «в суботу» — невідомо, сьогодні чи за тиждень
}
