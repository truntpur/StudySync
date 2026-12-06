const SESSION = 50 * 60;
const BREAK = 10 * 60;
const TZ = "America/New_York";
const COURSES = ["Gateway JAVA", "Calc III", "Physics I", "Physics Lab", "FYS", "Alignment", "Other"];
const SENT_LABELS = {
  outlook: "Outlook",
  outlookWork: "Outlook (JHU)",
  google: "Google",
  apple: "Apple",
};
const agenda = [
  { id: "demo-agenda-build-night", t: "6:15–8:00", name: "Grok Bot Build Night", tag: "life" },
  { id: "demo-agenda-calc-1", t: "8:10–9:00", name: "Calc HW #1 session 1", tag: "study" },
  { id: "demo-agenda-break", t: "9:00–9:10", name: "Break", tag: "open" },
  { id: "demo-agenda-calc-2", t: "9:10–10:00", name: "Calc HW #1 session 2", tag: "study" },
  { id: "demo-agenda-wrap", t: "10:10–11:00", name: "Wrap + submit", tag: "due" },
];
const queue = [
  { id: "demo-queue-1", n: 1, name: "Calc HW #1", cls: "Calc III", due: "Tonight 11:59", score: "0.70" },
  { id: "demo-queue-2", n: 2, name: "Calc HW #2 §1.2", cls: "Calc III", due: "Sat 11:59", score: "0.65" },
  { id: "demo-queue-3", n: 3, name: "Physics HW 01", cls: "Physics I", due: "Sep 11 8am", score: "0.60" },
  { id: "demo-queue-4", n: 4, name: "Alignment 101 quiz", cls: "Alignment", due: "Wed 11:59", score: "0.59" },
  { id: "demo-queue-5", n: 5, name: "Building Safety quiz", cls: "Alignment", due: "Wed 11:59", score: "0.58" },
];

const $ = (id) => document.getElementById(id);
const clock = $("clock");
const bar = $("bar");
const hint = $("hint");
const startBtn = $("startBtn");
const pauseBtn = $("pauseBtn");
const doneBtn = $("doneBtn");
const timerLabel = $("timerLabel");

let mode = "idle"; // idle | work | break | paused
let left = SESSION;
let total = SESSION;
let tick = null;
let task = "HW #1 · Review + §1.1";
let userTasks = [];
let hiddenDemoIds = [];
let doneDemoIds = [];
let lastSavedId = null;
let pendingDeleteId = null;
let pendingBulk = null;
let writingStorage = false;
let activeTaskId = "demo-queue-1";
let celebratedTaskId = null;
const DEFAULT_DUE_CHIP = "Calc HW #1 · 11:59pm";

function pad(n) { return String(n).padStart(2, "0"); }
function fmt(s) { return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; }
function nowEt() {
  return new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function parseLocal(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmtTime(d) {
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
}

function fmtShort(d) {
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: TZ });
  return `${date} ${fmtTime(d)}`;
}

function formatDueLabel(value) {
  const d = parseLocal(value);
  if (!d) return "No due date";
  return fmtShort(d);
}

function isSameEtDay(a, b) {
  const opts = { year: "numeric", month: "2-digit", day: "2-digit", timeZone: TZ };
  return a.toLocaleDateString("en-US", opts) === b.toLocaleDateString("en-US", opts);
}

function urgencyFromDue(value) {
  const d = parseLocal(value);
  if (!d) return 0.3;
  const hours = (d.getTime() - Date.now()) / 36e5;
  if (hours <= 0) return 1;
  if (hours <= 24) return 0.95;
  if (hours <= 72) return 0.75;
  if (hours <= 168) return 0.5;
  return 0.25;
}

function taskScore(t) {
  const classWeight = 0.5;
  const gradeImpact = { low: 0.3, med: 0.6, high: 0.9 }[t.priority] || 0.6;
  const urgency = urgencyFromDue(t.due);
  const effort = Math.min(1, Math.max(0.15, (Number(t.estMinutes) || 50) / 180));
  return classWeight * 0.35 + gradeImpact * 0.30 + urgency * 0.25 + effort * 0.10;
}

function scoreLabel(t) {
  return taskScore(t).toFixed(2);
}

function eventWindow(t) {
  const mins = Number(t.estMinutes) || 50;
  if (t.studyStart) {
    const start = parseLocal(t.studyStart);
    if (!start) return null;
    return { start, end: new Date(start.getTime() + mins * 60 * 1000) };
  }
  if (t.due) {
    const end = parseLocal(t.due);
    if (!end) return null;
    return { start: new Date(end.getTime() - mins * 60 * 1000), end };
  }
  return null;
}

function taskExpiryMs(t) {
  if (!t) return null;
  if (t.due) {
    const due = parseLocal(t.due);
    return due ? due.getTime() : null;
  }
  const win = eventWindow(t);
  return win ? win.end.getTime() : null;
}

function isExpiredTask(t, now) {
  const exp = taskExpiryMs(t);
  return exp != null && exp <= (now || Date.now());
}

function toLocalInputValue(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function refreshDateMins() {
  const min = toLocalInputValue(new Date());
  if ($("taskDue")) $("taskDue").min = min;
  if ($("taskStart")) $("taskStart").min = min;
}

function agendaTimeLabel(t) {
  const win = eventWindow(t);
  if (t.studyStart && win) return `${fmtTime(win.start)}–${fmtTime(win.end)}`;
  if (t.due) {
    const d = parseLocal(t.due);
    if (!d) return "Due";
    if (isSameEtDay(d, new Date())) return `Due ${fmtTime(d)}`;
    return fmtShort(d);
  }
  return "Added";
}

function toIsoLocal(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function toUtcIcs(d) {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

function icsEscape(s) {
  return String(s)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n/g, "\n")
    .replace(/\n/g, "\\n");
}

function foldIcsLine(line) {
  const bytes = [];
  for (const ch of line) {
    const encoded = unescape(encodeURIComponent(ch));
    bytes.push([ch, encoded.length]);
  }
  const lines = [];
  let current = "";
  let len = 0;
  const limit = 75;
  for (const [ch, n] of bytes) {
    if (len + n > limit && current) {
      lines.push(current);
      current = " " + ch;
      len = 1 + n;
    } else {
      current += ch;
      len += n;
    }
  }
  if (current) lines.push(current);
  return lines.join("\r\n");
}

function eventTitle(t) {
  return `${t.course ? t.course + " · " : ""}${t.title}`;
}

function eventDescription(t) {
  const parts = [`StudySync task`, `Course: ${t.course || "Other"}`];
  if (t.due) parts.push(`Due: ${formatDueLabel(t.due)}`);
  parts.push(`Estimated: ${Number(t.estMinutes) || 50} minutes`);
  parts.push(`Priority: ${t.priority || "med"} (score ${scoreLabel(t)})`);
  return parts.join("\n");
}

function taskUid(t) {
  return t.uid || `studysync-${t.id}@studysync.local`;
}

function taskSequence(t) {
  const n = Number(t.sequence);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function sentKeys(t) {
  return Object.keys(SENT_LABELS).filter((k) => t.sentTo && t.sentTo[k]);
}

function sentBadges(t) {
  const keys = sentKeys(t);
  if (!keys.length) return "";
  return `<div class="cal-badges">${keys.map((k) => `<span class="badge">${esc(SENT_LABELS[k])}</span>`).join("")}</div>`;
}

function outlookUrl(t, host) {
  const win = eventWindow(t);
  if (!win) return null;
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: eventTitle(t),
    startdt: toIsoLocal(win.start),
    enddt: toIsoLocal(win.end),
    body: eventDescription(t),
  });
  return `https://${host}/calendar/0/deeplink/compose?${params.toString()}`;
}

function googleCalendarUrl(t) {
  const win = eventWindow(t);
  if (!win) return null;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: eventTitle(t),
    dates: `${toUtcIcs(win.start)}/${toUtcIcs(win.end)}`,
    details: eventDescription(t),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function googleSearchUrl(t) {
  const params = new URLSearchParams({ q: eventTitle(t) });
  return `https://calendar.google.com/calendar/r/search?${params.toString()}`;
}

function outlookCalendarViewUrl(host) {
  return `https://${host}/calendar/0/`;
}

function vevent(t) {
  const win = eventWindow(t);
  if (!win) return "";
  const summary = eventTitle(t);
  const lines = [
    "BEGIN:VEVENT",
    `UID:${taskUid(t)}`,
    `DTSTAMP:${toUtcIcs(new Date())}`,
    `DTSTART:${toUtcIcs(win.start)}`,
    `DTEND:${toUtcIcs(win.end)}`,
    `SEQUENCE:${taskSequence(t)}`,
    "STATUS:CONFIRMED",
    foldIcsLine(`SUMMARY:${icsEscape(summary)}`),
    foldIcsLine(`DESCRIPTION:${icsEscape(eventDescription(t))}`),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:StudySync reminder",
    "TRIGGER:-PT10M",
    "END:VALARM",
    "END:VEVENT",
  ];
  return lines.join("\r\n");
}

function cancelVevent(t) {
  const win = eventWindow(t);
  if (!win) return "";
  const lines = [
    "BEGIN:VEVENT",
    `UID:${taskUid(t)}`,
    `DTSTAMP:${toUtcIcs(new Date())}`,
    `DTSTART:${toUtcIcs(win.start)}`,
    `DTEND:${toUtcIcs(win.end)}`,
    `SEQUENCE:${taskSequence(t) + 1}`,
    "STATUS:CANCELLED",
    foldIcsLine(`SUMMARY:${icsEscape(eventTitle(t))}`),
    "END:VEVENT",
  ];
  return lines.join("\r\n");
}

function icsCalendar(events, method) {
  const body = events.filter(Boolean).join("\r\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//StudySync//StudySync 1.3//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${method || "PUBLISH"}`,
    body,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

function icsFilename(title, prefix) {
  const base = String(title || "task").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${prefix || "StudySync"}-${base || "task"}.ics`;
}

function downloadIcs(filename, text) {
  const blob = new Blob([text], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function openCalendarTab(url) {
  if (chrome.tabs && chrome.tabs.create) chrome.tabs.create({ url });
  else window.open(url, "_blank");
}

function openOutlook(t, host) {
  const url = outlookUrl(t, host);
  if (!url) {
    showFormError("Add a due date or study start so there is a calendar time to use.");
    return false;
  }
  openCalendarTab(url);
  return true;
}

function openGoogle(t) {
  const url = googleCalendarUrl(t);
  if (!url) {
    showFormError("Add a due date or study start so there is a calendar time to use.");
    return false;
  }
  openCalendarTab(url);
  return true;
}

function addToApple(t) {
  const ev = vevent(t);
  if (!ev) {
    showFormError("Add a due date or study start so there is a calendar time to use.");
    return false;
  }
  downloadIcs(icsFilename(t.title, "StudySync"), icsCalendar([ev], "PUBLISH"));
  return true;
}

function findTask(id) {
  return userTasks.find((t) => t.id === id);
}

function isTaskDone(id) {
  const user = findTask(id);
  if (user) return !!user.done;
  return doneDemoIds.includes(id);
}

function taskStillOnPlan(id) {
  if (findTask(id)) return true;
  if (hiddenDemoIds.includes(id)) return false;
  return queue.some((q) => q.id === id) || agenda.some((a) => a.id === id);
}

function pickNextIncomplete(exceptId) {
  const user = userTasks.find((t) => !t.done && t.id !== exceptId);
  if (user) return user.id;
  const demoQ = queue.find((q) => !hiddenDemoIds.includes(q.id) && !doneDemoIds.includes(q.id) && q.id !== exceptId);
  if (demoQ) return demoQ.id;
  const demoA = agenda.find((a) => !hiddenDemoIds.includes(a.id) && !doneDemoIds.includes(a.id) && a.id !== exceptId);
  if (demoA) return demoA.id;
  return null;
}

function displayFor(id) {
  if (id === "demo-queue-1") return { name: "HW #1 · Review + §1.1", label: "Next up · Calc III" };
  if (id === "demo-queue-2") return { name: "HW #2 · Section 1.2", label: "Next up · Calc III" };
  const user = findTask(id);
  if (user) return { name: user.title, label: `Next up · ${user.course || "study"}` };
  const q = queue.find((item) => item.id === id);
  if (q) return { name: q.name, label: `Next up · ${q.cls}` };
  const a = agenda.find((item) => item.id === id);
  if (a) return { name: a.name, label: "Next up" };
  return { name: "No upcoming tasks", label: "All clear" };
}

function clearCelebrations() {
  document.querySelectorAll(".celebrate").forEach((el) => el.remove());
  celebratedTaskId = null;
  const chip = $("dueChip");
  if (chip) delete chip.dataset.locked;
}

function setTimerToTask(id, { disarm = true, resetClock = true } = {}) {
  if (disarm) chrome.runtime.sendMessage({ type: "disarm" });
  mode = "idle";
  startBtn.disabled = !id;
  pauseBtn.disabled = true;
  pauseBtn.textContent = "Pause";
  doneBtn.disabled = !id;
  startBtn.textContent = "Start 50 min";
  if (resetClock) {
    left = SESSION;
    total = SESSION;
  }
  const empty = $("todayEmpty");
  if (!id) {
    activeTaskId = null;
    task = "";
    $("taskName").textContent = "No upcoming tasks";
    timerLabel.textContent = "All clear";
    hint.textContent = "Add a task, or restore the demo tasks, when you're ready.";
    if (empty) empty.classList.remove("hidden");
    paint();
    return;
  }
  activeTaskId = id;
  const disp = displayFor(id);
  task = disp.name;
  $("taskName").textContent = disp.name;
  timerLabel.textContent = disp.label;
  if (empty) empty.classList.add("hidden");
  paint();
}

function afterPlanChanged(removedId) {
  const removed = [].concat(removedId || []).filter(Boolean);
  const hit = removed.some((id) => id === activeTaskId || id === celebratedTaskId);
  if (hit || (activeTaskId && !taskStillOnPlan(activeTaskId))) {
    clearCelebrations();
    setTimerToTask(pickNextIncomplete(removed[0]), { disarm: true, resetClock: true });
  }
}

function deleteButton(id, kind) {
  return `<button type="button" class="icon-btn delete-task" data-id="${esc(id)}" data-kind="${esc(kind)}" title="Delete task">×</button>`;
}

function calendarButtons(id) {
  return `<div class="cal-row">
    <button type="button" class="ghost cal-btn" data-cal="outlook" data-id="${esc(id)}">Add to Outlook</button>
    <button type="button" class="ghost cal-btn" data-cal="google" data-id="${esc(id)}">Add to Google Calendar</button>
    <button type="button" class="ghost cal-btn" data-cal="apple" data-id="${esc(id)}">Add to Apple Calendar</button>
  </div>
  <button type="button" class="linkish" data-cal="outlook-work" data-id="${esc(id)}">or Outlook for work (JHU)</button>`;
}

function renderAgenda() {
  const demo = agenda.filter((a) => !hiddenDemoIds.includes(a.id)).map((a) => {
    const done = isTaskDone(a.id);
    const tag = done ? "done" : a.tag;
    const label = done ? "done" : a.tag;
    return `<li><span class="t">${esc(a.t)}</span><span>${esc(a.name)}</span><span class="row-end"><span class="tag ${esc(tag)}">${esc(label)}</span>${deleteButton(a.id, "demo")}</span></li>`;
  }).join("");
  const mine = userTasks.map((t) =>
    `<li class="user-task" data-id="${esc(t.id)}">
      <div class="user-task-main">
        <span class="t">${esc(agendaTimeLabel(t))}</span>
        <span><strong>${esc(t.title)}</strong><div class="fine">${esc(t.course)} · ${Number(t.estMinutes) || 50} min · ${esc(t.priority || "med")}${t.done ? " · done" : ""}</div>${sentBadges(t)}</span>
        ${deleteButton(t.id, "user")}
      </div>
      ${calendarButtons(t.id)}
    </li>`
  ).join("");
  const heading = userTasks.length ? `<p class="user-heading">Your tasks</p>` : "";
  $("agenda").innerHTML = demo + heading + mine;
  const empty = $("todayEmpty");
  if (empty) {
    const none = !demo && !userTasks.length;
    empty.classList.toggle("hidden", !none);
  }
}

/* ---------- read-only calendar sync: state, Today events, Week view ---------- */

const ICSX = globalThis.StudySyncICS;
const SOURCE_LABELS_CAL = { google: "Google", outlook: "Outlook", apple: "Apple", canvas: "Canvas" };
let calendarFeeds = [];
let feedEvents = {};
let feedStatus = {};
let feedDraft = [];
let weekView = "this"; // this | next

function newFeedId() {
  return "feed-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

async function loadFeeds() {
  const data = await chrome.storage.local.get(["calendarFeeds", "feedEvents", "feedStatus"]);
  applyFeedData(data);
}

function applyFeedData(data) {
  calendarFeeds = Array.isArray(data.calendarFeeds) ? data.calendarFeeds.filter((f) => f && f.id) : [];
  feedEvents = data.feedEvents && typeof data.feedEvents === "object" ? data.feedEvents : {};
  feedStatus = data.feedStatus && typeof data.feedStatus === "object" ? data.feedStatus : {};
}

function fmtLocalTime(ms) {
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function fmtLocalDay(d) {
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

function fmtLocalClock(ms) {
  return new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/* Synced events from feeds that still exist, minus copies of StudySync's own tasks. */
function syncedEvents() {
  const srcById = {};
  calendarFeeds.forEach((f) => { srcById[f.id] = f.source; });
  const mine = [];
  for (const t of userTasks) {
    const win = eventWindow(t);
    if (win) mine.push({ titles: [eventTitle(t), t.title], start: win.start.getTime() });
  }
  const out = [];
  for (const id of Object.keys(feedEvents)) {
    if (!srcById[id] || !Array.isArray(feedEvents[id])) continue;
    for (const ev of feedEvents[id]) {
      if (!ev || !Number.isFinite(ev.start)) continue;
      if (ICSX.isStudySyncUid(ev.uid)) continue;
      if (mine.some((m) => m.titles.includes(ev.title) && Math.abs(m.start - ev.start) <= 60000)) continue;
      out.push({ ...ev, source: srcById[id] });
    }
  }
  out.sort((a, b) => a.start - b.start || String(a.title).localeCompare(String(b.title)));
  return out;
}

function srcBadge(source) {
  const key = SOURCE_LABELS_CAL[source] ? source : "other";
  return `<span class="src src-${esc(key)}">${esc(SOURCE_LABELS_CAL[source] || "Calendar")}</span>`;
}

function renderTodayEvents() {
  const wrap = $("todayEventsWrap");
  if (!wrap) return;
  const now = Date.now();
  const todayKey = ICSX.dayKey(new Date());
  const list = syncedEvents().filter((ev) => ICSX.eventDayKeys(ev).includes(todayKey));
  list.sort((a, b) => (b.allDay ? 1 : 0) - (a.allDay ? 1 : 0) || a.start - b.start);
  wrap.classList.toggle("hidden", !list.length);
  $("todayEvents").innerHTML = list.map((ev) => {
    const startsToday = ICSX.dayKey(new Date(ev.start)) === todayKey;
    const when = ev.allDay ? "All day" : startsToday ? fmtLocalTime(ev.start) : "Continues";
    const past = !ev.allDay && ev.end <= now ? " past" : "";
    const loc = ev.location ? `<span class="loc">${esc(ev.location)}</span>` : "";
    return `<li class="cal-event${past}"><span class="t">${esc(when)}</span><span>${esc(ev.title)}${loc}</span><span class="row-end">${srcBadge(ev.source)}</span></li>`;
  }).join("");
}

function weekEntries(range) {
  const keys = new Set(range.days.map((d) => ICSX.dayKey(d)));
  const byDay = {};
  keys.forEach((k) => { byDay[k] = []; });
  const push = (key, entry) => { if (byDay[key]) byDay[key].push(entry); };
  for (const ev of syncedEvents()) {
    const startKey = ICSX.dayKey(new Date(ev.start));
    for (const key of ICSX.eventDayKeys(ev)) {
      if (!byDay[key]) continue;
      const first = key === startKey;
      push(key, {
        order: ev.allDay || !first ? -1 : ev.start,
        when: ev.allDay ? "All day" : first ? fmtLocalTime(ev.start) : "Continues",
        what: ev.title + (ev.location && first ? ` · ${ev.location}` : ""),
        source: ev.source,
        task: false,
      });
    }
  }
  for (const t of userTasks) {
    if (t.done) continue;
    if (t.studyStart) {
      const win = eventWindow(t);
      if (win) {
        push(ICSX.dayKey(win.start), {
          order: win.start.getTime(),
          when: `${fmtLocalTime(win.start.getTime())}–${fmtLocalTime(win.end.getTime())}`,
          what: `Study: ${t.title}`,
          task: true,
        });
      }
    }
    if (t.due) {
      const due = parseLocal(t.due);
      if (due) {
        push(ICSX.dayKey(due), {
          order: due.getTime(),
          when: `Due ${fmtLocalTime(due.getTime())}`,
          what: t.title,
          task: true,
        });
      }
    }
  }
  Object.keys(byDay).forEach((k) => byDay[k].sort((a, b) => a.order - b.order));
  return byDay;
}

function renderWeek() {
  const R = ICSX.weekRanges(new Date());
  const range = weekView === "next" ? R.nextWeek : R.thisWeek;
  const byDay = weekEntries(range);
  const todayKey = ICSX.dayKey(R.today);
  $("weekRange").textContent = `${weekView === "next" ? "Next week" : "This week"} · ${fmtLocalDay(range.days[0])} – ${fmtLocalDay(range.days[6])}`;
  $("weekThisBtn").classList.toggle("on", weekView !== "next");
  $("weekNextBtn").classList.toggle("on", weekView === "next");
  const total = range.days.reduce((n, d) => n + byDay[ICSX.dayKey(d)].length, 0);
  const emptyHint = total
    ? ""
    : `<p class="empty-state">Nothing scheduled${weekView === "next" ? " next week" : " this week"}. Add a task, or connect a calendar with the gear icon.</p>`;
  $("weekList").innerHTML = emptyHint + range.days.map((d) => {
    const key = ICSX.dayKey(d);
    const isToday = key === todayKey;
    const past = key < todayKey;
    const rows = byDay[key].map((e) =>
      `<div class="ev-row${e.task ? " task" : ""}"><span class="when">${esc(e.when)}</span><span class="what">${esc(e.what)}</span>${e.source ? srcBadge(e.source) : ""}</div>`
    ).join("") || `<p class="ev-empty">Nothing scheduled</p>`;
    return `<div class="day${isToday ? " today" : ""}${past ? " past" : ""}" data-day="${esc(key)}"><h3>${esc(fmtLocalDay(d))}${isToday ? '<span class="today-pill">Today</span>' : ""}</h3>${rows}</div>`;
  }).join("");
}

function renderCalendarViews() {
  renderWeek();
  renderTodayEvents();
}

/* ---------- Calendar sync settings ---------- */

function guessSource(host) {
  if (host === "calendar.google.com") return "google";
  if (host.startsWith("outlook.")) return "outlook";
  if (host === "icloud.com" || host.endsWith(".icloud.com")) return "apple";
  if (host.endsWith("instructure.com")) return "canvas";
  return null;
}

function readDraftFromDom() {
  const rows = document.querySelectorAll("#feedRows .feed-row");
  if (!rows.length && !feedDraft.length) return;
  feedDraft = Array.from(rows).map((row) => ({
    id: row.dataset.id,
    source: row.querySelector(".feed-source").value,
    label: row.querySelector(".feed-label").value,
    url: row.querySelector(".feed-url").value,
  }));
}

function feedStatusText(id) {
  const st = feedStatus[id];
  if (!st) return { text: "Not synced yet.", err: false };
  if (st.ok) return { text: `Synced ${fmtLocalClock(st.lastSync)} · ${st.count} event${st.count === 1 ? "" : "s"} in the next 2 weeks`, err: false };
  const good = st.lastOk ? ` Showing events from ${fmtLocalClock(st.lastOk)}.` : "";
  return { text: `Error: ${st.error || "sync failed"}.${good}`, err: true };
}

function renderFeedRows() {
  const box = $("feedRows");
  const show = $("showLinks").checked;
  box.innerHTML = feedDraft.map((f) => `
    <div class="feed-row" data-id="${esc(f.id)}">
      <div class="feed-line">
        <select class="feed-source" aria-label="Calendar type">${Object.keys(SOURCE_LABELS_CAL).map((k) => `<option value="${k}">${SOURCE_LABELS_CAL[k]}</option>`).join("")}</select>
        <input type="text" class="feed-label" maxlength="40" placeholder="Label" aria-label="Label" />
        <button type="button" class="ghost feed-remove" title="Remove this calendar" aria-label="Remove this calendar">×</button>
      </div>
      <input type="${show ? "text" : "password"}" class="feed-url" placeholder="https://… or webcal://…" aria-label="Private calendar link" autocomplete="off" spellcheck="false" />
      <div class="feed-status"></div>
    </div>`).join("");
  box.querySelectorAll(".feed-row").forEach((row, i) => {
    const f = feedDraft[i];
    row.querySelector(".feed-source").value = f.source;
    row.querySelector(".feed-label").value = f.label || "";
    row.querySelector(".feed-url").value = f.url || "";
  });
  updateFeedStatusLines();
}

function updateFeedStatusLines() {
  document.querySelectorAll("#feedRows .feed-row").forEach((row) => {
    const s = feedStatusText(row.dataset.id);
    const el = row.querySelector(".feed-status");
    el.textContent = s.text;
    el.classList.toggle("err", s.err);
  });
  renderSyncSummary();
}

function renderSyncSummary() {
  const el = $("syncSummary");
  if (!el) return;
  if (!calendarFeeds.length) {
    el.textContent = "No calendars connected yet.";
    return;
  }
  const sts = calendarFeeds.map((f) => feedStatus[f.id]).filter(Boolean);
  if (!sts.length) {
    el.textContent = "Not synced yet.";
    return;
  }
  const last = Math.max(...sts.map((s) => s.lastSync || 0));
  const bad = sts.filter((s) => !s.ok).length;
  el.textContent = `Last sync ${fmtLocalClock(last)} · ${sts.length - bad} OK${bad ? `, ${bad} with errors` : ""}. Auto-sync about every 30 minutes.`;
}

function showFeedError(msg) {
  const el = $("feedError");
  el.textContent = msg || "";
  el.classList.toggle("hidden", !msg);
}

function toggleSettings(open) {
  const panel = $("settingsPanel");
  if (!panel) return;
  const show = open == null ? panel.classList.contains("hidden") : open;
  panel.classList.toggle("hidden", !show);
  if (show) {
    feedDraft = calendarFeeds.length
      ? calendarFeeds.map((f) => ({ id: f.id, source: f.source, label: f.label || "", url: f.url || "" }))
      : [{ id: newFeedId(), source: "google", label: "", url: "" }];
    showFeedError("");
    renderFeedRows();
  }
}

function onSaveFeeds() {
  readDraftFromDom();
  const rows = feedDraft.filter((r) => String(r.url || "").trim());
  const patterns = new Set();
  const clean = [];
  for (let i = 0; i < rows.length; i++) {
    const n = ICSX.normalizeFeedUrl(rows[i].url);
    if (!n.ok) {
      showFeedError(`Calendar ${i + 1}: ${n.error}`);
      return;
    }
    patterns.add(n.pattern);
    clean.push({
      id: rows[i].id || newFeedId(),
      source: SOURCE_LABELS_CAL[rows[i].source] ? rows[i].source : (guessSource(n.host) || "google"),
      label: (String(rows[i].label || "").trim() || SOURCE_LABELS_CAL[rows[i].source] || "Calendar").slice(0, 40),
      url: n.url,
    });
  }
  showFeedError("");
  // Must be requested straight from the click so the browser accepts it as a user gesture.
  let permission = Promise.resolve(true);
  if (patterns.size && chrome.permissions && chrome.permissions.request) {
    permission = Promise.resolve(chrome.permissions.request({ origins: [...patterns] })).catch(() => false);
  }
  return permission.then((granted) => finishSaveFeeds(clean, granted));
}

async function finishSaveFeeds(clean, granted) {
  $("saveFeedsBtn").disabled = true;
  try {
    await chrome.storage.local.set({ calendarFeeds: clean });
    calendarFeeds = clean;
    feedDraft = clean.map((f) => ({ id: f.id, source: f.source, label: f.label, url: f.url }));
    $("syncSummary").textContent = clean.length ? "Syncing…" : "No calendars connected yet.";
    try {
      await chrome.runtime.sendMessage({ type: "calendarFeedsChanged" });
    } catch (e) { /* background will retry on its next alarm */ }
    await loadFeeds();
    renderFeedRows();
    renderCalendarViews();
    if (!granted) {
      showFeedError("Browser permission was not granted, so syncing is blocked. Click Save & sync again and choose Allow.");
    }
  } finally {
    $("saveFeedsBtn").disabled = false;
  }
}

async function onSyncNow() {
  const btn = $("syncNowBtn");
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = "Syncing…";
  try {
    if (!calendarFeeds.length) {
      $("syncSummary").textContent = "Add and save a calendar link first.";
      return;
    }
    try {
      await chrome.runtime.sendMessage({ type: "syncNow" });
    } catch (e) {
      $("syncSummary").textContent = "Could not reach the background sync. Reload the extension and try again.";
      return;
    }
    await loadFeeds();
    updateFeedStatusLines();
    renderCalendarViews();
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

function setWeekView(v) {
  weekView = v === "next" ? "next" : "this";
  renderWeek();
}

function renderQueue() {
  const combined = [
    ...queue.filter((q) => !hiddenDemoIds.includes(q.id)).map((q) => ({ ...q, user: false })),
    ...userTasks.map((t) => ({
      name: t.title,
      cls: t.course,
      due: formatDueLabel(t.due),
      score: scoreLabel(t),
      user: true,
      id: t.id,
      priority: t.priority,
      est: Number(t.estMinutes) || 50,
      sentTo: t.sentTo,
      done: !!t.done,
    })),
  ].sort((a, b) => parseFloat(b.score) - parseFloat(a.score));

  $("queueList").className = "q";
  $("queueList").innerHTML = combined.map((q, i) => {
    const doneMark = (q.user ? q.done : isTaskDone(q.id)) ? " · done" : "";
    if (!q.user) {
      return `<div class="item"><div class="score">${esc(q.score)}</div><div><strong>${esc(q.name)}</strong><div class="fine">${esc(q.cls)} · ${esc(q.due)}${doneMark}</div></div><span class="row-end"><span>#${i + 1}</span>${deleteButton(q.id, "demo")}</span></div>`;
    }
    return `<div class="item user" data-id="${esc(q.id)}">
      <div class="user-task-main">
        <div class="score">${esc(q.score)}</div>
        <div><strong>${esc(q.name)}</strong><div class="fine">${esc(q.cls)} · ${esc(q.due)} · ${esc(q.priority)} · ${q.est} min${doneMark}</div>${sentBadges(q)}</div>
        ${deleteButton(q.id, "user")}
      </div>
      ${calendarButtons(q.id)}
    </div>`;
  }).join("");
  const qEmpty = $("queueEmpty");
  if (qEmpty) qEmpty.classList.toggle("hidden", combined.length > 0);
}

function updateRestoreLink() {
  const btn = $("restoreDemoBtn");
  if (hiddenDemoIds.length) btn.classList.remove("hidden");
  else btn.classList.add("hidden");
}

function updateDueChip() {
  if ($("dueChip").dataset.locked === "done") {
    if (celebratedTaskId && taskStillOnPlan(celebratedTaskId)) return;
    delete $("dueChip").dataset.locked;
  }
  const upcoming = userTasks
    .filter((t) => !t.done)
    .map((t) => ({ t, d: parseLocal(t.due) }))
    .filter((x) => x.d && x.d.getTime() >= Date.now() - 60 * 1000)
    .sort((a, b) => a.d - b.d);
  if (upcoming[0]) {
    const { t, d } = upcoming[0];
    const when = isSameEtDay(d, new Date()) ? fmtTime(d) : fmtShort(d);
    $("dueChip").textContent = `${t.title} · ${when}`;
    return;
  }
  const demo = queue.find((q) => !hiddenDemoIds.includes(q.id) && !doneDemoIds.includes(q.id));
  $("dueChip").textContent = demo ? `${demo.name} · ${demo.due}` : "No upcoming due dates";
}

function paint() {
  clock.textContent = fmt(left);
  bar.style.width = `${Math.max(0, (left / total) * 100)}%`;
  $("clockNow").textContent = nowEt() + " ET";
}

function notify(title, message) {
  chrome.runtime.sendMessage({ type: "notify", title, message });
}

function enter(next, seconds, label) {
  mode = next;
  left = seconds;
  total = seconds;
  timerLabel.textContent = label;
  paint();
}

function startWork() {
  const focus = activeTaskId ? displayFor(activeTaskId).label.replace("Next up", "Focus") : "Focus";
  enter("work", SESSION, focus);
  startBtn.textContent = "Running";
  startBtn.disabled = true;
  pauseBtn.disabled = false;
  hint.textContent = "50 on the clock. Pause anytime — the rest of tonight shifts.";
  notify("StudySync", `${task || "Study block"} · 50 minutes`);
  chrome.runtime.sendMessage({ type: "arm", seconds: SESSION, kind: "work", task });
}

function startBreak() {
  enter("break", BREAK, "Break");
  startBtn.textContent = "On break";
  startBtn.disabled = true;
  pauseBtn.disabled = false;
  hint.textContent = "10 minutes. Then back to Calc.";
  notify("StudySync", "Break · 10 minutes");
  chrome.runtime.sendMessage({ type: "arm", seconds: BREAK, kind: "break", task });
}

function onTick() {
  if (mode === "paused" || mode === "idle") return;
  left -= 1;
  if (left === 10 * 60 && mode === "work") {
    hint.textContent = "10 minutes left — wrap up your current point.";
    notify("StudySync", `10 minutes left on ${task || "this session"}`);
  }
  if (left <= 0) {
    if (mode === "work") startBreak();
    else {
      enter("idle", SESSION, "Next up · Calc III");
      startBtn.textContent = "Start 50 min";
      startBtn.disabled = false;
      pauseBtn.disabled = true;
      hint.textContent = "Break's over. Ready when you are.";
      notify("StudySync", "Break over · next 50 min whenever you are");
    }
  }
  paint();
}

async function loadTasks() {
  const data = await chrome.storage.local.get(["userTasks", "hiddenDemoIds", "doneDemoIds"]);
  userTasks = Array.isArray(data.userTasks) ? data.userTasks : [];
  hiddenDemoIds = Array.isArray(data.hiddenDemoIds) ? data.hiddenDemoIds : [];
  doneDemoIds = Array.isArray(data.doneDemoIds) ? data.doneDemoIds : [];
  let migrated = false;
  for (const t of userTasks) {
    if (!t.uid) {
      t.uid = `studysync-${t.id}@studysync.local`;
      migrated = true;
    }
    if (t.sequence == null) {
      t.sequence = 0;
      migrated = true;
    }
    if (!t.sentTo) t.sentTo = {};
  }
  if (migrated) await chrome.storage.local.set({ userTasks });
}

async function persistTasks() {
  writingStorage = true;
  try {
    await chrome.storage.local.set({ userTasks, hiddenDemoIds, doneDemoIds });
  } finally {
    writingStorage = false;
  }
  chrome.runtime.sendMessage({ type: "syncDueReminders" });
  renderAgenda();
  renderCalendarViews();
  renderQueue();
  updateRestoreLink();
  if (mode === "idle") {
    const preferred = pickNextIncomplete();
    const activeMissing = !activeTaskId || !taskStillOnPlan(activeTaskId) || isTaskDone(activeTaskId);
    const userReady = preferred && findTask(preferred) && !findTask(activeTaskId);
    if (activeMissing || userReady) {
      setTimerToTask(preferred, { disarm: false, resetClock: true });
    }
  }
  updateDueChip();
}

function showFormError(msg) {
  const el = $("formError");
  if (!msg) {
    el.classList.add("hidden");
    el.textContent = "";
    return;
  }
  el.textContent = msg;
  el.classList.remove("hidden");
}

function resetForm(clearSaved) {
  $("addTaskForm").reset();
  $("taskEst").value = "50";
  $("taskPriority").value = "med";
  refreshDateMins();
  showFormError("");
  if (clearSaved) {
    lastSavedId = null;
    $("savedActions").classList.add("hidden");
  }
}

function openForm() {
  closeRemovePanel(false);
  refreshDateMins();
  $("addTaskForm").classList.remove("hidden");
  $("taskTitle").focus();
}

function closeForm() {
  $("addTaskForm").classList.add("hidden");
  resetForm(true);
}

function readForm() {
  const title = $("taskTitle").value.trim();
  const course = $("taskCourse").value;
  const due = $("taskDue").value;
  const start = $("taskStart").value;
  const priority = $("taskPriority").value;
  const estRaw = $("taskEst").value;
  const estMinutes = Number(estRaw);
  return { title, course, due, studyStart: start, priority, estMinutes };
}

function validate(fields) {
  if (!fields.title) return "Add a title for the task.";
  if (fields.title.length > 120) return "Keep the title under 120 characters.";
  if (!COURSES.includes(fields.course)) return "Pick a course from the list.";
  if (!["low", "med", "high"].includes(fields.priority)) return "Pick a priority of low, med, or high.";
  if (!Number.isFinite(fields.estMinutes) || fields.estMinutes < 5 || fields.estMinutes > 480) {
    return "Estimated minutes should be between 5 and 480.";
  }
  if (fields.due && !parseLocal(fields.due)) return "The due date and time is not valid.";
  if (fields.studyStart && !parseLocal(fields.studyStart)) return "The study start date and time is not valid.";
  const now = Date.now();
  if (fields.due) {
    const due = parseLocal(fields.due);
    if (due && due.getTime() <= now) return "Due date and time must be in the future.";
  }
  if (fields.studyStart) {
    const start = parseLocal(fields.studyStart);
    if (start && start.getTime() <= now) return "Study start must be in the future.";
  }
  if (fields.due && fields.studyStart) {
    const due = parseLocal(fields.due);
    const start = parseLocal(fields.studyStart);
    if (start && due && start.getTime() >= due.getTime()) {
      return "Study start should be before the due date.";
    }
  }
  return "";
}

function newId() {
  return "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function onSaveTask(ev) {
  ev.preventDefault();
  const fields = readForm();
  const err = validate(fields);
  if (err) {
    showFormError(err);
    return;
  }
  showFormError("");
  const id = newId();
  const saved = {
    id,
    uid: `studysync-${id}@studysync.local`,
    title: fields.title,
    course: fields.course,
    due: fields.due || "",
    studyStart: fields.studyStart || "",
    priority: fields.priority,
    estMinutes: fields.estMinutes,
    sequence: 0,
    sentTo: {},
    createdAt: new Date().toISOString(),
  };
  userTasks.push(saved);
  lastSavedId = saved.id;
  await persistTasks();
  $("savedMsg").textContent = `Saved “${saved.title}”. Add it to a calendar:`;
  $("savedActions").classList.remove("hidden");
  const canCal = Boolean(eventWindow(saved));
  $("savedOutlookBtn").disabled = !canCal;
  $("savedGoogleBtn").disabled = !canCal;
  $("savedAppleBtn").disabled = !canCal;
  $("savedOutlookWorkBtn").disabled = !canCal;
  if (!canCal) {
    $("savedMsg").textContent = `Saved “${saved.title}”. Add a due date or study start if you want a calendar block.`;
  }
}

function closeRemovePanel(clearPending) {
  $("removePanel").classList.add("hidden");
  if (clearPending) {
    pendingDeleteId = null;
    pendingBulk = null;
  }
}

async function finishLocalDelete(id) {
  const t = findTask(id);
  if (!t) return;
  userTasks = userTasks.filter((item) => item.id !== id);
  if (lastSavedId === id) {
    lastSavedId = null;
    $("savedActions").classList.add("hidden");
  }
  chrome.runtime.sendMessage({ type: "clearDue", id });
  closeRemovePanel(true);
  await persistTasks();
  afterPlanChanged(id);
}

function openRemovePanel(t) {
  pendingDeleteId = t.id;
  closeForm();
  $("removeTitle").textContent = `“${t.title}” was added to one or more calendars.`;
  $("removeSearchHint").textContent = `Search for: ${eventTitle(t)}`;
  const keys = sentKeys(t);
  $("removeButtons").innerHTML = keys.map((k) => {
    const label = k === "apple"
      ? "Download Apple cancellation (.ics)"
      : k === "google"
        ? "Find in Google Calendar"
        : k === "outlookWork"
          ? "Open Outlook for work (JHU)"
          : "Open Outlook Calendar";
    return `<button type="button" class="ghost cal-btn" data-remove-cal="${esc(k)}" data-id="${esc(t.id)}">${esc(label)}</button>`;
  }).join("");
  $("removePanel").classList.remove("hidden");
  if ($("removePanel").scrollIntoView) $("removePanel").scrollIntoView({ block: "nearest" });
}

async function onDeleteTask(id, kind) {
  if (kind === "demo") {
    const demo = agenda.find((a) => a.id === id) || queue.find((q) => q.id === id);
    const name = demo && (demo.name || demo.title) ? (demo.name || demo.title) : "this demo task";
    if (!confirm(`Hide “${name}” from the plan? You can restore demo tasks later.`)) return;
    if (!hiddenDemoIds.includes(id)) hiddenDemoIds.push(id);
    await persistTasks();
    afterPlanChanged(id);
    return;
  }
  const t = findTask(id);
  if (!t) return;
  if (!confirm(`Delete “${t.title}”?`)) return;
  if (sentKeys(t).length) {
    openRemovePanel(t);
    return;
  }
  await finishLocalDelete(id);
}

function tasksForCalendarRemove(cal, id) {
  const key = cal === "outlook-work" ? "outlookWork" : cal;
  if (pendingBulk && pendingBulk.length) {
    return pendingBulk.filter((t) => t.sentTo && t.sentTo[key]);
  }
  const t = findTask(id) || (pendingDeleteId && findTask(pendingDeleteId));
  return t ? [t] : [];
}

function onRemoveFromCalendar(cal, id) {
  const list = tasksForCalendarRemove(cal, id);
  if (!list.length) return;
  if (cal === "apple") {
    const events = list.map(cancelVevent).filter(Boolean);
    if (!events.length) {
      showFormError("These tasks have no calendar time, so a cancellation file can’t be built.");
      return;
    }
    const name = list.length === 1 ? list[0].title : "tasks";
    downloadIcs(icsFilename(name, "StudySync-cancel"), icsCalendar(events, "CANCEL"));
    return;
  }
  if (cal === "google") {
    if (list.length === 1) openCalendarTab(googleSearchUrl(list[0]));
    else openCalendarTab("https://calendar.google.com/calendar/r/search");
    return;
  }
  if (cal === "outlook") {
    openCalendarTab(outlookCalendarViewUrl("outlook.live.com"));
    return;
  }
  if (cal === "outlookWork") {
    openCalendarTab(outlookCalendarViewUrl("outlook.office.com"));
    return;
  }
}

function visibleDemoCount() {
  const ids = [...agenda, ...queue].map((item) => item.id);
  return new Set(ids.filter((id) => !hiddenDemoIds.includes(id))).size;
}

function hideAllDemos() {
  hiddenDemoIds = [...new Set([...agenda.map((a) => a.id), ...queue.map((q) => q.id)])];
  doneDemoIds = [];
}

async function deleteAllLocal() {
  const ids = userTasks.map((t) => t.id);
  chrome.runtime.sendMessage({ type: "clearAllDue" });
  userTasks = [];
  hideAllDemos();
  lastSavedId = null;
  $("savedActions").classList.add("hidden");
  closeRemovePanel(true);
  clearCelebrations();
  await persistTasks();
  afterPlanChanged(ids);
}

function openBulkRemovePanel(tasks) {
  pendingBulk = tasks;
  pendingDeleteId = null;
  closeForm();
  const n = tasks.length;
  $("removeTitle").textContent = `${n} of these tasks were added to calendars.`;
  $("removeSearchHint").textContent = "Titles: " + tasks.map((t) => eventTitle(t)).join("; ");
  const keys = [];
  for (const key of Object.keys(SENT_LABELS)) {
    if (tasks.some((t) => t.sentTo && t.sentTo[key])) keys.push(key);
  }
  $("removeButtons").innerHTML = keys.map((k) => {
    const label = k === "apple"
      ? "Download Apple cancellation (.ics)"
      : k === "google"
        ? "Find in Google Calendar"
        : k === "outlookWork"
          ? "Open Outlook for work (JHU)"
          : "Open Outlook Calendar";
    return `<button type="button" class="ghost cal-btn" data-remove-cal="${esc(k)}">${esc(label)}</button>`;
  }).join("");
  $("removePanel").classList.remove("hidden");
  if ($("removePanel").scrollIntoView) $("removePanel").scrollIntoView({ block: "nearest" });
}

async function onDeleteAll() {
  const n = userTasks.length;
  const demos = visibleDemoCount();
  if (!n && !demos) {
    showFormError("There are no tasks to delete.");
    return;
  }
  const msg = n
    ? `Delete all ${n} saved task${n === 1 ? "" : "s"}${demos ? " and hide the demo plan" : ""}?`
    : "Hide all demo tasks?";
  if (!confirm(msg)) return;
  const sent = userTasks.filter((t) => sentKeys(t).length);
  if (sent.length) {
    openBulkRemovePanel(sent.slice());
    return;
  }
  await deleteAllLocal();
}

async function finishPendingDelete() {
  if (pendingBulk) {
    await deleteAllLocal();
    return;
  }
  if (pendingDeleteId) await finishLocalDelete(pendingDeleteId);
}

async function sweepExpiredTasks() {
  const expired = userTasks.filter((t) => isExpiredTask(t));
  if (!expired.length) return 0;
  const ids = expired.map((t) => t.id);
  userTasks = userTasks.filter((t) => !isExpiredTask(t));
  for (const id of ids) chrome.runtime.sendMessage({ type: "clearDue", id });
  if (ids.includes(lastSavedId)) {
    lastSavedId = null;
    $("savedActions").classList.add("hidden");
  }
  await persistTasks();
  afterPlanChanged(ids);
  return ids.length;
}

function toggleHelp(open) {
  const panel = $("helpPanel");
  if (!panel) return;
  const show = open == null ? panel.classList.contains("hidden") : open;
  panel.classList.toggle("hidden", !show);
}

async function markSentTo(t, key) {
  t.uid = taskUid(t);
  t.sentTo = t.sentTo || {};
  t.sentTo[key] = true;
  if (t.sequence == null) t.sequence = 0;
  await persistTasks();
}

async function onCalendarClick(cal, id) {
  const t = findTask(id);
  if (!t) return;
  let ok = false;
  let key = null;
  if (cal === "outlook") {
    ok = openOutlook(t, "outlook.live.com");
    key = "outlook";
  } else if (cal === "outlook-work") {
    ok = openOutlook(t, "outlook.office.com");
    key = "outlookWork";
  } else if (cal === "google") {
    ok = openGoogle(t);
    key = "google";
  } else if (cal === "apple") {
    ok = addToApple(t);
    key = "apple";
  }
  if (ok && key) await markSentTo(t, key);
}

function datedUserTasks() {
  return userTasks.filter((t) => eventWindow(t));
}

function showExportHint(html) {
  const box = $("exportHint");
  box.innerHTML = html;
  box.classList.remove("hidden");
}

function exportHintHtml(target) {
  if (target === "apple") {
    return `<strong>Export to Apple Calendar</strong>
      <ol>
        <li>A <code>StudySync-Apple.ics</code> file was downloaded.</li>
        <li>Open it, or double-click it, on your Mac.</li>
        <li>Apple Calendar will offer to add the events to a calendar.</li>
      </ol>`;
  }
  if (target === "google") {
    return `<strong>Export to Google Calendar</strong>
      <ol>
        <li>A <code>StudySync-Google.ics</code> file was downloaded.</li>
        <li>Google Calendar’s Import/Export page is opening.</li>
        <li>Under Import, choose the downloaded file, pick a calendar, and click Import.</li>
      </ol>`;
  }
  const work = target === "outlookWork";
  return `<strong>Export to Outlook${work ? " (JHU/work)" : ""}</strong>
      <ol>
        <li>A <code>StudySync-Outlook.ics</code> file was downloaded.</li>
        <li>Outlook Calendar is opening. A direct “Upload from file” link could not be verified, so this is the calendar home.</li>
        <li>Click Add calendar, then Upload from file, and choose the downloaded .ics.</li>
        <li>Pick a calendar and click Import.</li>
      </ol>
      ${work ? "" : '<button type="button" id="exportOutlookWorkBtn" class="linkish">or export for Outlook (JHU/work)</button>'}`;
}

async function exportTo(target) {
  const dated = datedUserTasks();
  const events = dated.map(vevent).filter(Boolean);
  if (!events.length) {
    showFormError("Save a task with a due date or study start first, then export.");
    $("addTaskForm").classList.remove("hidden");
    return;
  }
  showFormError("");
  const file = target === "apple" ? "StudySync-Apple.ics" : target === "google" ? "StudySync-Google.ics" : "StudySync-Outlook.ics";
  downloadIcs(file, icsCalendar(events, "PUBLISH"));
  const sentKey = target === "outlook-work" || target === "outlookWork" ? "outlookWork" : target;
  for (const t of dated) {
    t.uid = taskUid(t);
    t.sentTo = t.sentTo || {};
    t.sentTo[sentKey] = true;
  }
  await persistTasks();
  showExportHint(exportHintHtml(sentKey));
  const workBtn = $("exportOutlookWorkBtn");
  if (workBtn) workBtn.addEventListener("click", () => exportTo("outlookWork"));
  if (sentKey === "google") openCalendarTab("https://calendar.google.com/calendar/r/settings/export");
  if (sentKey === "outlook") openCalendarTab("https://outlook.live.com/calendar/0/");
  if (sentKey === "outlookWork") openCalendarTab("https://outlook.office.com/calendar/0/");
}

function unfoldIcs(text) {
  return String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "");
}

function icsUnescape(s) {
  return String(s).replace(/\\n/g, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
}

function fromUtcIcs(value) {
  const raw = String(value || "").split(";").pop();
  const m = raw.replace(/[^0-9TZ]/g, "");
  if (m.length < 8) return "";
  const y = m.slice(0, 4);
  const mo = m.slice(4, 6);
  const d = m.slice(6, 8);
  const h = m.slice(9, 11) || "00";
  const mi = m.slice(11, 13) || "00";
  const iso = m.includes("Z") || /T/.test(m) && raw.endsWith("Z")
    ? `${y}-${mo}-${d}T${h}:${mi}:00Z`
    : `${y}-${mo}-${d}T${h}:${mi}:00`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parseIcsTasks(text) {
  const body = unfoldIcs(text);
  if (/^METHOD:CANCEL$/m.test(body) && !/^METHOD:PUBLISH$/m.test(body)) return [];
  const chunks = body.split(/BEGIN:VEVENT/);
  const tasks = [];
  for (const chunk of chunks.slice(1)) {
    const ev = chunk.split(/END:VEVENT/)[0];
    const get = (key) => {
      const re = new RegExp(`^${key}(?:;[^:]*)?:([^\n]*)`, "mi");
      const match = ev.match(re);
      return match ? match[1].trim() : "";
    };
    const status = get("STATUS").toUpperCase();
    if (status === "CANCELLED") continue;
    const uid = get("UID");
    if (!uid) continue;
    const summary = icsUnescape(get("SUMMARY"));
    const description = icsUnescape(get("DESCRIPTION"));
    const start = fromUtcIcs(get("DTSTART"));
    const end = fromUtcIcs(get("DTEND"));
    let course = "Other";
    let title = summary;
    if (summary.includes(" · ")) {
      const parts = summary.split(" · ");
      course = parts[0].trim();
      title = parts.slice(1).join(" · ").trim() || summary;
    }
    const courseLine = description.match(/Course:\s*(.+)/i);
    if (courseLine) course = courseLine[1].trim();
    if (!COURSES.includes(course)) course = "Other";
    let priority = "med";
    const pri = description.match(/Priority:\s*(low|med|high)/i);
    if (pri) priority = pri[1].toLowerCase();
    let estMinutes = 50;
    const est = description.match(/Estimated:\s*(\d+)/i);
    if (est) estMinutes = Number(est[1]);
    else if (start && end) {
      const mins = Math.round((new Date(end) - new Date(start)) / 60000);
      if (mins >= 5 && mins <= 480) estMinutes = mins;
    }
    const due = "";
    tasks.push({
      uid,
      title: title || "Imported task",
      course,
      studyStart: start,
      due,
      priority,
      estMinutes,
      sequence: Number(get("SEQUENCE")) || 0,
    });
  }
  return tasks;
}

async function importIcsFile(file) {
  const msg = $("importMsg");
  if (!file) return;
  const text = await file.text();
  const incoming = parseIcsTasks(text);
  if (!incoming.length) {
    msg.textContent = "No events found in that file.";
    return;
  }
  const existing = new Set(userTasks.map((t) => taskUid(t)));
  let added = 0;
  let skippedDup = 0;
  let skippedPast = 0;
  const now = Date.now();
  for (const item of incoming) {
    if (existing.has(item.uid)) {
      skippedDup += 1;
      continue;
    }
    if (isExpiredTask(item, now)) {
      skippedPast += 1;
      continue;
    }
    existing.add(item.uid);
    const id = newId();
    userTasks.push({
      id,
      uid: item.uid,
      title: item.title,
      course: item.course,
      due: item.due || "",
      studyStart: item.studyStart || "",
      priority: item.priority,
      estMinutes: item.estMinutes,
      sequence: item.sequence || 0,
      sentTo: {},
      createdAt: new Date().toISOString(),
    });
    added += 1;
  }
  await persistTasks();
  const bits = [];
  if (added) bits.push(`Imported ${added} task${added === 1 ? "" : "s"}`);
  else bits.push("No new tasks");
  if (skippedPast) bits.push(`skipped ${skippedPast} in the past`);
  if (skippedDup) bits.push(`skipped ${skippedDup} duplicate${skippedDup === 1 ? "" : "s"}`);
  msg.textContent = bits.join(", ") + ".";
}

async function restoreDemoTasks() {
  hiddenDemoIds = [];
  doneDemoIds = [];
  await persistTasks();
  if (!activeTaskId || !taskStillOnPlan(activeTaskId)) {
    setTimerToTask(pickNextIncomplete(), { disarm: mode !== "work" && mode !== "paused", resetClock: mode === "idle" });
  }
  updateDueChip();
}

startBtn.addEventListener("click", startWork);
pauseBtn.addEventListener("click", () => {
  if (mode === "paused") {
    mode = pauseBtn.dataset.resume || "work";
    pauseBtn.textContent = "Pause";
    hint.textContent = "Resumed from where you left off.";
    chrome.runtime.sendMessage({ type: "arm", seconds: left, kind: mode, task });
    return;
  }
  pauseBtn.dataset.resume = mode;
  mode = "paused";
  pauseBtn.textContent = "Resume";
  hint.textContent = "Paused. Tonight's remaining blocks shift by this gap.";
  chrome.runtime.sendMessage({ type: "disarm" });
});

doneBtn.addEventListener("click", async () => {
  const id = activeTaskId;
  if (!id) return;
  chrome.runtime.sendMessage({ type: "disarm" });
  const user = findTask(id);
  if (user) user.done = true;
  else if (!doneDemoIds.includes(id)) doneDemoIds.push(id);
  celebratedTaskId = id;
  await persistTasks();
  document.querySelectorAll(".celebrate").forEach((el) => el.remove());
  const lines = id === "demo-queue-1" || (user && /Calc HW #1/i.test(user.title))
    ? [
      "Nice. Calc HW #1 is off the board.",
      "That's the hard one tonight. Well done.",
      "Logged. Two Saturday hours just got easier.",
    ]
    : [
      `Nice. “${displayFor(id).name}” is off the board.`,
      "That's done. Well done.",
      "Logged. Onto the next thing whenever you're ready.",
    ];
  const box = document.createElement("div");
  box.className = "celebrate";
  box.dataset.taskId = id;
  box.textContent = lines[Math.floor(Math.random() * lines.length)];
  $("today").prepend(box);
  const next = pickNextIncomplete(id);
  if (next === "demo-queue-2") {
    hint.textContent = "Sunday is still open. No outing planned unless you want one.";
    $("dueChip").textContent = "Next · Calc HW #2 Sat";
  } else if (next) {
    hint.textContent = "On to the next one whenever you are.";
    $("dueChip").textContent = `Next · ${displayFor(next).name}`;
  } else {
    hint.textContent = "That's everything on the plan. Add a new task when you're ready.";
    $("dueChip").textContent = "All caught up";
  }
  $("dueChip").dataset.locked = "done";
  celebratedTaskId = id;
  setTimerToTask(next, { disarm: false, resetClock: true });
});

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("on"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("on"));
    btn.classList.add("on");
    $(btn.dataset.tab).classList.add("on");
  });
});

$("addTaskBtn").addEventListener("click", () => {
  if ($("addTaskForm").classList.contains("hidden")) openForm();
  else closeForm();
});
$("deleteAllBtn").addEventListener("click", onDeleteAll);
$("helpBtn").addEventListener("click", () => toggleHelp());
$("closeHelpBtn").addEventListener("click", () => toggleHelp(false));
$("settingsBtn").addEventListener("click", () => toggleSettings());
$("closeSettingsBtn").addEventListener("click", () => toggleSettings(false));
$("addFeedBtn").addEventListener("click", () => {
  readDraftFromDom();
  feedDraft.push({ id: newFeedId(), source: "google", label: "", url: "" });
  renderFeedRows();
});
$("saveFeedsBtn").addEventListener("click", onSaveFeeds);
$("syncNowBtn").addEventListener("click", onSyncNow);
$("showLinks").addEventListener("change", () => {
  document.querySelectorAll("#feedRows .feed-url").forEach((i) => { i.type = $("showLinks").checked ? "text" : "password"; });
});
$("feedRows").addEventListener("click", (ev) => {
  const rm = ev.target.closest(".feed-remove");
  if (!rm) return;
  readDraftFromDom();
  const id = rm.closest(".feed-row").dataset.id;
  feedDraft = feedDraft.filter((r) => r.id !== id);
  if (!feedDraft.length) feedDraft.push({ id: newFeedId(), source: "google", label: "", url: "" });
  renderFeedRows();
});
$("feedRows").addEventListener("input", (ev) => {
  if (!ev.target.classList.contains("feed-url")) return;
  const n = ICSX.normalizeFeedUrl(ev.target.value);
  if (!n.ok || !guessSource(n.host)) return;
  const row = ev.target.closest(".feed-row");
  row.querySelector(".feed-source").value = guessSource(n.host);
  const label = row.querySelector(".feed-label");
  if (!label.value.trim()) label.value = SOURCE_LABELS_CAL[guessSource(n.host)];
});
document.querySelectorAll(".week-toggle button").forEach((b) => {
  b.addEventListener("click", () => setWeekView(b.dataset.week));
});
$("cancelTaskBtn").addEventListener("click", closeForm);
$("addTaskForm").addEventListener("submit", onSaveTask);
$("exportAppleBtn").addEventListener("click", () => exportTo("apple"));
$("exportOutlookBtn").addEventListener("click", () => exportTo("outlook"));
$("exportGoogleBtn").addEventListener("click", () => exportTo("google"));
$("importIcs").addEventListener("change", (ev) => {
  const file = ev.target.files && ev.target.files[0];
  importIcsFile(file).finally(() => { ev.target.value = ""; });
});
$("addAnotherBtn").addEventListener("click", () => resetForm(true));
$("restoreDemoBtn").addEventListener("click", restoreDemoTasks);
$("finishDeleteBtn").addEventListener("click", () => finishPendingDelete());
$("cancelDeleteBtn").addEventListener("click", () => closeRemovePanel(true));
$("savedOutlookBtn").addEventListener("click", () => lastSavedId && onCalendarClick("outlook", lastSavedId));
$("savedGoogleBtn").addEventListener("click", () => lastSavedId && onCalendarClick("google", lastSavedId));
$("savedAppleBtn").addEventListener("click", () => lastSavedId && onCalendarClick("apple", lastSavedId));
$("savedOutlookWorkBtn").addEventListener("click", () => lastSavedId && onCalendarClick("outlook-work", lastSavedId));

document.addEventListener("click", (ev) => {
  const del = ev.target.closest(".delete-task");
  if (del) {
    ev.preventDefault();
    onDeleteTask(del.dataset.id, del.dataset.kind || "user");
    return;
  }
  const removeCal = ev.target.closest("[data-remove-cal]");
  if (removeCal) {
    ev.preventDefault();
    onRemoveFromCalendar(removeCal.dataset.removeCal, removeCal.dataset.id);
    return;
  }
  const cal = ev.target.closest("[data-cal]");
  if (cal && cal.dataset.id) {
    ev.preventDefault();
    onCalendarClick(cal.dataset.cal, cal.dataset.id);
  }
});

renderAgenda();
renderWeek();
renderQueue();
updateRestoreLink();
paint();
setInterval(paint, 1000);
tick = setInterval(onTick, 1000);
function applyLoadedPlan() {
  renderAgenda();
  renderCalendarViews();
  renderQueue();
  updateRestoreLink();
  if (!activeTaskId || !taskStillOnPlan(activeTaskId) || isTaskDone(activeTaskId)) {
    setTimerToTask(pickNextIncomplete(), { disarm: false, resetClock: true });
  } else {
    setTimerToTask(activeTaskId, { disarm: false, resetClock: false });
  }
  updateDueChip();
  refreshDateMins();
}

Promise.all([loadTasks(), loadFeeds()]).then(async () => {
  await sweepExpiredTasks();
  applyLoadedPlan();
  renderSyncSummary();
});

setInterval(() => {
  sweepExpiredTasks();
  refreshDateMins();
  renderCalendarViews();
}, 15000);

if (chrome.storage && chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.calendarFeeds || changes.feedEvents || changes.feedStatus)) {
      const cur = { calendarFeeds, feedEvents, feedStatus };
      for (const k of ["calendarFeeds", "feedEvents", "feedStatus"]) if (changes[k]) cur[k] = changes[k].newValue;
      applyFeedData(cur);
      renderCalendarViews();
      updateFeedStatusLines();
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || writingStorage || !changes.userTasks) return;
    const next = changes.userTasks.newValue;
    if (!Array.isArray(next)) return;
    const prevIds = userTasks.map((t) => t.id).sort().join(",");
    const nextIds = next.map((t) => t.id).sort().join(",");
    userTasks = next;
    if (prevIds !== nextIds) {
      applyLoadedPlan();
      afterPlanChanged();
    }
  });
}
