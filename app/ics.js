// Експорт завдань у формат iCalendar (RFC 5545) — його читають Google Calendar, Outlook і Apple Calendar.
import { addDays } from "./dates.js";

const escape = (s) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Рядки у .ics мають бути не довшими за 75 байтів; продовження починається з пробілу. */
function fold(line) {
  const encoder = new TextEncoder();
  const parts = [];
  let current = "", size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 74) { parts.push(current); current = ""; size = 0; }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function tasksToIcs(tasks, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Deadliner//UK", "CALSCALE:GREGORIAN"];
  tasks.filter((t) => t.date).forEach((t, i) => {
    const day = t.date.replace(/-/g, "");
    lines.push("BEGIN:VEVENT", `UID:${stamp}-${i}@deadliner.local`, `DTSTAMP:${stamp}`);
    if (t.time) {
      lines.push(`DTSTART:${day}T${t.time.replace(":", "")}00`, "DURATION:PT30M");
    } else {
      lines.push(`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${addDays(t.date, 1).replace(/-/g, "")}`);
    }
    lines.push(`SUMMARY:${escape(t.subject ? `${t.subject}: ${t.title}` : t.title)}`);
    lines.push(`DESCRIPTION:${escape([t.details, t.quote && `Джерело: «${t.quote}»`].filter(Boolean).join("\n"))}`);
    lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Дедлайн завтра", "TRIGGER:-P1D", "END:VALARM", "END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
