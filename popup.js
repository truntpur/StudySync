const SESSION = 50 * 60;
const BREAK = 10 * 60;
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

function pad(n) { return String(n).padStart(2, "0"); }
function fmt(s) { return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; }
function nowEt() {
  return new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
}

function renderAgenda() {
  $("agenda").innerHTML = agenda.map(a =>
    `<li><span class="t">${a.t}</span><span>${a.name}</span><span class="tag ${a.tag}">${a.tag}</span></li>`
  ).join("");
}
function renderWeek() {
  $("weekList").innerHTML = week.map(d =>
    `<div class="day"><h3>${d.d}</h3>${d.items.map(i => `<p>${i}</p>`).join("")}</div>`
  ).join("");
}
function renderQueue() {
  $("queueList").className = "q";
  $("queueList").innerHTML = queue.map(q =>
    `<div class="item"><div class="score">${q.score}</div><div><strong>${q.name}</strong><div class="fine">${q.cls} · ${q.due}</div></div><div>#${q.n}</div></div>`
  ).join("");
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
  $("taskName").textContent = "HW #2 · Section 1.2";
  task = "HW #2 · Section 1.2";
  enter("idle", SESSION, "Next up · Calc III");
});

document.querySelectorAll(".tab").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(b => b.classList.remove("on"));
    document.querySelectorAll(".panel").forEach(p => p.classList.remove("on"));
    btn.classList.add("on");
    $(btn.dataset.tab).classList.add("on");
  });
});

renderAgenda();
renderWeek();
renderQueue();
paint();
setInterval(paint, 1000);
tick = setInterval(onTick, 1000);
