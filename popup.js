const SESSION = 50 * 60;
const BREAK = 10 * 60;
const TZ = "America/New_York";
const COURSES = ["Gateway JAVA", "Calc III", "Physics I", "Physics Lab", "FYS", "Alignment", "Other"];
const agenda = [
  { t: "6:15–8:00", name: "Grok Bot Build Night", tag: "life" },
  { t: "8:10–9:00", name: "Calc HW #1 session 1", tag: "study" },
  { t: "9:00–9:10", name: "Break", tag: "open" },
  { t: "9:10–10:00", name: "Calc HW #1 session 2", tag: "study" },
  { t: "10:10–11:00", name: "Wrap + submit", tag: "due" },
];
const week = [
  { d: "Thu Sep 3", items: ["Build Night until 8", "Calc HW #1 · 11:59pm"] },
  { d: "Fri Sep 4", items: ["Physics 8:00 Bloomberg 464", "JAVA 10:00 Shaffer 303", "Calc 12:00 Shaffer 3", "Start Physics HW 01"] },
  { d: "Sat Sep 5", items: ["Lofting the bed 9:15", "JAVA Pilot 12:00 (overlaps FLI 12–2)", "Boyi's ice cream 4:00", "Calc HW #2 evening"] },
  { d: "Sun Sep 6", items: ["Kept open · 3+ hour weekend block"] },
];
const queue = [
  { n: 1, name: "Calc HW #1", cls: "Calc III", due: "Tonight 11:59", score: "0.70" },
  { n: 2, name: "Calc HW #2 §1.2", cls: "Calc III", due: "Sat 11:59", score: "0.65" },
  { n: 3, name: "Physics HW 01", cls: "Physics I", due: "Sep 11 8am", score: "0.60" },
  { n: 4, name: "Alignment 101 quiz", cls: "Alignment", due: "Wed 11:59", score: "0.59" },
  { n: 5, name: "Building Safety quiz", cls: "Alignment", due: "Wed 11:59", score: "0.58" },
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
let lastSavedId = null;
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

function eventDescription(t) {
  const parts = [`StudySync task`, `Course: ${t.course || "Other"}`];
  if (t.due) parts.push(`Due: ${formatDueLabel(t.due)}`);
  parts.push(`Estimated: ${Number(t.estMinutes) || 50} minutes`);
  parts.push(`Priority: ${t.priority || "med"} (score ${scoreLabel(t)})`);
  return parts.join("\n");
}

function outlookUrl(t, host) {
  const win = eventWindow(t);
  if (!win) return null;
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: `${t.course ? t.course + " · " : ""}${t.title}`,
    startdt: toIsoLocal(win.start),
    enddt: toIsoLocal(win.end),
    body: eventDescription(t),
  });
  return `https://${host}/calendar/0/deeplink/compose?${params.toString()}`;
}

function vevent(t) {
  const win = eventWindow(t);
  if (!win) return "";
  const uid = `studysync-${t.id}@studysync.local`;
  const summary = `${t.course ? t.course + " · " : ""}${t.title}`;
  const lines = [
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${toUtcIcs(new Date())}`,
    `DTSTART:${toUtcIcs(win.start)}`,
    `DTEND:${toUtcIcs(win.end)}`,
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

function icsCalendar(events) {
  const body = events.filter(Boolean).join("\r\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//StudySync//StudySync 1.2//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    body,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

function icsFilename(title) {
  const base = String(title || "task").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `StudySync-${base || "task"}.ics`;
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
    return;
  }
  openCalendarTab(url);
}

function googleCalendarUrl(t) {
  const win = eventWindow(t);
  if (!win) return null;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `${t.course ? t.course + " · " : ""}${t.title}`,
    dates: `${toUtcIcs(win.start)}/${toUtcIcs(win.end)}`,
    details: eventDescription(t),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function openGoogle(t) {
  const url = googleCalendarUrl(t);
  if (!url) {
    showFormError("Add a due date or study start so there is a calendar time to use.");
    return;
  }
  openCalendarTab(url);
}

function addToApple(t) {
  const ev = vevent(t);
  if (!ev) {
    showFormError("Add a due date or study start so there is a calendar time to use.");
    return;
  }
  downloadIcs(icsFilename(t.title), icsCalendar([ev]));
}

function findTask(id) {
  return userTasks.find((t) => t.id === id);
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
  const demo = agenda.map((a) =>
    `<li><span class="t">${esc(a.t)}</span><span>${esc(a.name)}</span><span class="tag ${esc(a.tag)}">${esc(a.tag)}</span></li>`
  ).join("");
  const mine = userTasks.map((t) =>
    `<li class="user-task" data-id="${esc(t.id)}">
      <div class="user-task-main">
        <span class="t">${esc(agendaTimeLabel(t))}</span>
        <span><strong>${esc(t.title)}</strong><div class="fine">${esc(t.course)} · ${Number(t.estMinutes) || 50} min · ${esc(t.priority || "med")}</div></span>
        <button type="button" class="icon-btn delete-task" data-id="${esc(t.id)}" title="Delete task">×</button>
      </div>
      ${calendarButtons(t.id)}
    </li>`
  ).join("");
  const heading = userTasks.length ? `<p class="user-heading">Your tasks</p>` : "";
  $("agenda").innerHTML = demo + heading + mine;
}

function renderWeek() {
  $("weekList").innerHTML = week.map((d) =>
    `<div class="day"><h3>${esc(d.d)}</h3>${d.items.map((i) => `<p>${esc(i)}</p>`).join("")}</div>`
  ).join("");
}

function renderQueue() {
  const combined = [
    ...queue.map((q) => ({ ...q, user: false })),
    ...userTasks.map((t) => ({
      name: t.title,
      cls: t.course,
      due: formatDueLabel(t.due),
      score: scoreLabel(t),
      user: true,
      id: t.id,
      priority: t.priority,
      est: Number(t.estMinutes) || 50,
    })),
  ].sort((a, b) => parseFloat(b.score) - parseFloat(a.score));

  $("queueList").className = "q";
  $("queueList").innerHTML = combined.map((q, i) => {
    if (!q.user) {
      return `<div class="item"><div class="score">${esc(q.score)}</div><div><strong>${esc(q.name)}</strong><div class="fine">${esc(q.cls)} · ${esc(q.due)}</div></div><div>#${i + 1}</div></div>`;
    }
    return `<div class="item user" data-id="${esc(q.id)}">
      <div class="user-task-main">
        <div class="score">${esc(q.score)}</div>
        <div><strong>${esc(q.name)}</strong><div class="fine">${esc(q.cls)} · ${esc(q.due)} · ${esc(q.priority)} · ${q.est} min</div></div>
        <button type="button" class="icon-btn delete-task" data-id="${esc(q.id)}" title="Delete task">×</button>
      </div>
      ${calendarButtons(q.id)}
    </div>`;
  }).join("");
}

function updateDueChip() {
  if ($("dueChip").dataset.locked === "done") return;
  const upcoming = userTasks
    .map((t) => ({ t, d: parseLocal(t.due) }))
    .filter((x) => x.d && x.d.getTime() >= Date.now() - 60 * 1000)
    .sort((a, b) => a.d - b.d);
  if (upcoming[0]) {
    const { t, d } = upcoming[0];
    const when = isSameEtDay(d, new Date()) ? fmtTime(d) : fmtShort(d);
    $("dueChip").textContent = `${t.title} · ${when}`;
  } else {
    $("dueChip").textContent = DEFAULT_DUE_CHIP;
  }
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
  enter("work", SESSION, "Focus · Calc III");
  startBtn.textContent = "Running";
  startBtn.disabled = true;
  pauseBtn.disabled = false;
  hint.textContent = "50 on the clock. Pause anytime — the rest of tonight shifts.";
  notify("StudySync", "Calc HW #1 · 50 minutes");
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
    notify("StudySync", "10 minutes left on Calc HW #1");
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
  const data = await chrome.storage.local.get("userTasks");
  userTasks = Array.isArray(data.userTasks) ? data.userTasks : [];
}

async function persistTasks() {
  await chrome.storage.local.set({ userTasks });
  chrome.runtime.sendMessage({ type: "syncDueReminders" });
  renderAgenda();
  renderQueue();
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
  showFormError("");
  if (clearSaved) {
    lastSavedId = null;
    $("savedActions").classList.add("hidden");
  }
}

function openForm() {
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
  const saved = {
    id: newId(),
    title: fields.title,
    course: fields.course,
    due: fields.due || "",
    studyStart: fields.studyStart || "",
    priority: fields.priority,
    estMinutes: fields.estMinutes,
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

async function onDeleteTask(id) {
  const t = findTask(id);
  if (!t) return;
  if (!confirm(`Delete “${t.title}”?`)) return;
  userTasks = userTasks.filter((item) => item.id !== id);
  if (lastSavedId === id) {
    lastSavedId = null;
    $("savedActions").classList.add("hidden");
  }
  await persistTasks();
}

function onCalendarClick(cal, id) {
  const t = findTask(id);
  if (!t) return;
  if (cal === "outlook") openOutlook(t, "outlook.live.com");
  else if (cal === "outlook-work") openOutlook(t, "outlook.office.com");
  else if (cal === "google") openGoogle(t);
  else if (cal === "apple") addToApple(t);
}

function exportAll() {
  const events = userTasks.map(vevent).filter(Boolean);
  if (!events.length) {
    showFormError("Save a task with a due date or study start first, then export.");
    $("addTaskForm").classList.remove("hidden");
    return;
  }
  showFormError("");
  downloadIcs("StudySync-tasks.ics", icsCalendar(events));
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

doneBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "disarm" });
  mode = "idle";
  startBtn.disabled = false;
  startBtn.textContent = "Start 50 min";
  pauseBtn.disabled = true;
  const lines = [
    "Nice. Calc HW #1 is off the board.",
    "That's the hard one tonight. Well done.",
    "Logged. Two Saturday hours just got easier.",
  ];
  const msg = lines[Math.floor(Math.random() * lines.length)];
  const box = document.createElement("div");
  box.className = "celebrate";
  box.textContent = msg;
  $("today").prepend(box);
  hint.textContent = "Sunday is still open. No outing planned unless you want one.";
  $("dueChip").textContent = "Next · Calc HW #2 Sat";
  $("dueChip").dataset.locked = "done";
  $("taskName").textContent = "HW #2 · Section 1.2";
  task = "HW #2 · Section 1.2";
  enter("idle", SESSION, "Next up · Calc III");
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
$("cancelTaskBtn").addEventListener("click", closeForm);
$("addTaskForm").addEventListener("submit", onSaveTask);
$("exportAllBtn").addEventListener("click", exportAll);
$("addAnotherBtn").addEventListener("click", () => resetForm(true));
$("savedOutlookBtn").addEventListener("click", () => lastSavedId && onCalendarClick("outlook", lastSavedId));
$("savedGoogleBtn").addEventListener("click", () => lastSavedId && onCalendarClick("google", lastSavedId));
$("savedAppleBtn").addEventListener("click", () => lastSavedId && onCalendarClick("apple", lastSavedId));
$("savedOutlookWorkBtn").addEventListener("click", () => lastSavedId && onCalendarClick("outlook-work", lastSavedId));

document.addEventListener("click", (ev) => {
  const del = ev.target.closest(".delete-task");
  if (del) {
    ev.preventDefault();
    onDeleteTask(del.dataset.id);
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
paint();
setInterval(paint, 1000);
tick = setInterval(onTick, 1000);
loadTasks().then(() => {
  renderAgenda();
  renderQueue();
  updateDueChip();
});
