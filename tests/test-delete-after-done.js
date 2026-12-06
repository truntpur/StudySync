const { JSDOM } = require("jsdom");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "popup.html"), "utf8");
let script = fs.readFileSync(path.join(root, "ics.js"), "utf8") + "\n" + fs.readFileSync(path.join(root, "popup.js"), "utf8");
script += `
globalThis.__ss = {
  get userTasks() { return userTasks; },
  set userTasks(v) { userTasks = v; },
  get hiddenDemoIds() { return hiddenDemoIds; },
  set hiddenDemoIds(v) { hiddenDemoIds = v; },
  get doneDemoIds() { return doneDemoIds; },
  get agenda() { return agenda; },
  get queue() { return queue; },
  get activeTaskId() { return activeTaskId; },
  get celebratedTaskId() { return celebratedTaskId; },
  get mode() { return mode; },
  persistTasks,
  startWork,
};
`;

function makeChrome(store) {
  return {
    runtime: { sendMessage: () => {} },
    storage: {
      local: {
        async get(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const k of list) if (k in store) out[k] = store[k];
          return out;
        },
        async set(obj) { Object.assign(store, obj); },
      },
    },
    tabs: { create: () => {} },
  };
}

function boot(store = { userTasks: [], hiddenDemoIds: [] }) {
  const chrome = makeChrome(store);
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "https://example.test/" });
  const ctx = dom.getInternalVMContext();
  ctx.chrome = chrome;
  ctx.confirm = () => true;
  ctx.alert = () => {};
  vm.runInContext(script, ctx);
  return ctx;
}

function snap(ctx) {
  const d = ctx.document;
  return {
    agendaHas: d.getElementById("agenda").innerHTML.includes("My only task"),
    queueHas: d.getElementById("queueList").innerHTML.includes("My only task"),
    userTasks: ctx.__ss.userTasks.map((t) => t.title),
    taskName: d.getElementById("taskName").textContent,
    dueChip: d.getElementById("dueChip").textContent,
    celebrate: d.querySelectorAll(".celebrate").length,
    dueLocked: d.getElementById("dueChip").dataset.locked || "",
    timerLabel: d.getElementById("timerLabel").textContent,
    todayEmpty: !d.getElementById("todayEmpty").classList.contains("hidden"),
    activeTaskId: ctx.__ss.activeTaskId,
    mode: ctx.__ss.mode,
    startDisabled: !!d.getElementById("startBtn").disabled,
  };
}

function onlyTask(extra = {}) {
  return {
    id: "t-only",
    uid: "studysync-t-only@studysync.local",
    title: "My only task",
    course: "Calc III",
    due: "2026-12-06T23:59",
    studyStart: "",
    priority: "high",
    estMinutes: 50,
    sequence: 0,
    sentTo: {},
    createdAt: new Date().toISOString(),
    ...extra,
  };
}

async function hideDemosAndAdd(ctx, task) {
  await new Promise((r) => setTimeout(r, 20));
  ctx.__ss.userTasks = [task];
  ctx.__ss.hiddenDemoIds = [
    ...ctx.__ss.agenda.map((a) => a.id),
    ...ctx.__ss.queue.map((q) => q.id),
  ];
  await ctx.__ss.persistTasks();
}

async function testOnlyUserTaskDoneThenDelete() {
  const ctx = boot();
  await hideDemosAndAdd(ctx, onlyTask());
  if (ctx.document.getElementById("taskName").textContent !== "My only task") {
    throw new Error("timer should bind to the only user task, got " + ctx.document.getElementById("taskName").textContent);
  }
  ctx.document.getElementById("doneBtn").click();
  await new Promise((r) => setTimeout(r, 30));
  const afterDone = snap(ctx);
  if (!afterDone.agendaHas) throw new Error("done task should remain in the list until deleted");
  if (!ctx.__ss.userTasks[0].done) throw new Error("user task should be marked done");
  if (afterDone.taskName !== "No upcoming tasks") throw new Error("timer should be empty after only task is done: " + afterDone.taskName);
  ctx.document.querySelector('.delete-task[data-id="t-only"]').click();
  await new Promise((r) => setTimeout(r, 30));
  const after = snap(ctx);
  if (after.agendaHas || after.queueHas || after.userTasks.length) throw new Error("task still in list/storage");
  if (after.celebrate) throw new Error("celebration still visible");
  if (after.dueLocked) throw new Error("due chip still locked");
  if (after.taskName !== "No upcoming tasks") throw new Error("timer still shows a task: " + after.taskName);
  if (!after.todayEmpty) throw new Error("empty state not shown");
  if (after.dueChip !== "No upcoming due dates") throw new Error("due chip stale: " + after.dueChip);
  return after;
}

async function testDeleteRunningTimerTask() {
  const ctx = boot();
  await hideDemosAndAdd(ctx, onlyTask());
  ctx.__ss.startWork();
  if (ctx.__ss.mode !== "work") throw new Error("expected work mode");
  ctx.document.querySelector('.delete-task[data-id="t-only"]').click();
  await new Promise((r) => setTimeout(r, 30));
  const after = snap(ctx);
  if (after.agendaHas || after.userTasks.length) throw new Error("running task not removed");
  if (after.mode !== "idle") throw new Error("timer still running: " + after.mode);
  if (after.taskName !== "No upcoming tasks") throw new Error("timer not cleared: " + after.taskName);
  return after;
}

async function testDeleteDoneSentTaskViaPanel() {
  const ctx = boot();
  await hideDemosAndAdd(ctx, onlyTask({ sentTo: { google: true } }));
  ctx.document.getElementById("doneBtn").click();
  await new Promise((r) => setTimeout(r, 30));
  ctx.document.querySelector('.delete-task[data-id="t-only"]').click();
  await new Promise((r) => setTimeout(r, 20));
  const panel = ctx.document.getElementById("removePanel");
  if (panel.classList.contains("hidden")) throw new Error("remove panel should open for sent task");
  if (!ctx.__ss.userTasks.length) throw new Error("should not delete until finish");
  ctx.document.getElementById("finishDeleteBtn").click();
  await new Promise((r) => setTimeout(r, 30));
  const after = snap(ctx);
  if (after.agendaHas || after.userTasks.length) throw new Error("sent done task not removed after finish");
  if (after.celebrate || after.taskName !== "No upcoming tasks") throw new Error("done state not cleared after panel finish");
  return after;
}

(async function main() {
  const a = await testOnlyUserTaskDoneThenDelete();
  const b = await testDeleteRunningTimerTask();
  const c = await testDeleteDoneSentTaskViaPanel();
  console.log("all tests passed");
  console.log(JSON.stringify({ onlyTask: a, running: b, sentPanel: c }, null, 2));
  process.exit(0);
})().catch((e) => {
  console.error("FAIL", e);
  process.exit(1);
});
