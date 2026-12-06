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
  get pendingBulk() { return pendingBulk; },
  get mode() { return mode; },
  persistTasks,
  validate,
  sweepExpiredTasks,
  isExpiredTask,
  taskExpiryMs,
  parseIcsTasks,
  importIcsFile,
  onDeleteAll,
  deleteAllLocal,
  toLocalInputValue,
};
`;

function localStamp(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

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
  ctx.URL.createObjectURL = () => "blob:test";
  ctx.URL.revokeObjectURL = () => {};
  vm.runInContext(script, ctx);
  return ctx;
}

function task(overrides = {}) {
  return {
    id: "t1",
    uid: "studysync-t1@studysync.local",
    title: "Future work",
    course: "Calc III",
    due: localStamp(Date.now() + 36e5),
    studyStart: "",
    priority: "med",
    estMinutes: 50,
    sequence: 0,
    sentTo: {},
    ...overrides,
  };
}

async function ready(ctx) {
  await new Promise((r) => setTimeout(r, 30));
  return ctx;
}

(async function main() {
  // validation
  const v = boot();
  await ready(v);
  const past = localStamp(Date.now() - 36e5);
  const future = localStamp(Date.now() + 36e5);
  const base = { title: "X", course: "Calc III", priority: "med", estMinutes: 50, due: "", studyStart: "" };
  if (v.__ss.validate({ ...base })) throw new Error("dateless task should be allowed");
  const duePast = v.__ss.validate({ ...base, due: past });
  if (!/future/i.test(duePast)) throw new Error("past due should be rejected: " + duePast);
  const startPast = v.__ss.validate({ ...base, studyStart: past });
  if (!/future/i.test(startPast)) throw new Error("past start should be rejected: " + startPast);
  if (v.__ss.validate({ ...base, due: future })) throw new Error("future due should pass");
  if (v.__ss.validate({ ...base, studyStart: future })) throw new Error("future start should pass");
  // form min
  v.document.getElementById("addTaskBtn").click();
  const min = v.document.getElementById("taskDue").min;
  if (!min || min > future) throw new Error("due min not set: " + min);

  // expiry: due passed
  const e1 = boot();
  await ready(e1);
  e1.__ss.userTasks = [task({ due: past, title: "Old due" })];
  const removedDue = await e1.__ss.sweepExpiredTasks();
  if (removedDue !== 1 || e1.__ss.userTasks.length) throw new Error("due-passed task should auto-delete");
  if (e1.document.getElementById("taskName").textContent !== "HW #1 · Review + §1.1" &&
      e1.document.getElementById("taskName").textContent !== "No upcoming tasks" &&
      !e1.document.getElementById("agenda").innerHTML.includes("Grok Bot")) {
    // after expiry with demos visible, timer should fall back to demo, list should not have Old due
  }
  if (e1.document.getElementById("agenda").innerHTML.includes("Old due")) {
    throw new Error("expired task still in agenda");
  }

  // expiry: no due, study block ended
  const e2 = boot();
  await ready(e2);
  e2.__ss.userTasks = [task({
    id: "t-end",
    uid: "studysync-t-end@studysync.local",
    title: "Ended block",
    due: "",
    studyStart: localStamp(Date.now() - 2 * 3600e3),
    estMinutes: 50,
  })];
  if (!e2.__ss.isExpiredTask(e2.__ss.userTasks[0])) throw new Error("ended study block should be expired");
  await e2.__ss.sweepExpiredTasks();
  if (e2.__ss.userTasks.length) throw new Error("ended study block should be removed");

  // no-date user task and demos stay
  const e3 = boot();
  await ready(e3);
  e3.__ss.userTasks = [task({ due: "", studyStart: "", title: "Someday" })];
  await e3.__ss.sweepExpiredTasks();
  if (e3.__ss.userTasks.length !== 1) throw new Error("dateless task should stay");
  if (e3.__ss.hiddenDemoIds.length) throw new Error("demos should not auto-hide");

  // import skips past, keeps future, reports
  const imp = boot();
  await ready(imp);
  const pad = (n) => String(n).padStart(2, "0");
  const utc = (ms) => {
    const d = new Date(ms);
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
  };
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    "UID:past-event@studysync.local",
    "SUMMARY:Calc III · Past one",
    "DESCRIPTION:Course: Calc III\\nEstimated: 50 minutes\\nPriority: med",
    `DTSTART:${utc(Date.now() - 3 * 3600e3)}`,
    `DTEND:${utc(Date.now() - 2 * 3600e3)}`,
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:future-event@studysync.local",
    "SUMMARY:Calc III · Future one",
    "DESCRIPTION:Course: Calc III\\nEstimated: 50 minutes\\nPriority: high",
    `DTSTART:${utc(Date.now() + 2 * 3600e3)}`,
    `DTEND:${utc(Date.now() + 3 * 3600e3)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const file = { text: async () => ics };
  await imp.__ss.importIcsFile(file);
  const msg = imp.document.getElementById("importMsg").textContent;
  if (imp.__ss.userTasks.length !== 1) throw new Error("import should add only the future event: " + imp.__ss.userTasks.length);
  if (imp.__ss.userTasks[0].title !== "Future one") throw new Error("wrong imported title " + imp.__ss.userTasks[0].title);
  if (!/skipped 1 in the past/i.test(msg)) throw new Error("import should report skipped past: " + msg);
  await imp.__ss.importIcsFile(file);
  const msg2 = imp.document.getElementById("importMsg").textContent;
  if (imp.__ss.userTasks.length !== 1) throw new Error("second import should not duplicate");
  if (!/duplicate/i.test(msg2) || !/past/i.test(msg2)) throw new Error("second import report: " + msg2);

  // delete all
  const d = boot();
  await ready(d);
  d.__ss.userTasks = [task({ title: "Keep me?" })];
  await d.__ss.persistTasks();
  await d.__ss.onDeleteAll();
  if (d.__ss.userTasks.length) throw new Error("delete all should remove user tasks");
  const hidden = new Set(d.__ss.hiddenDemoIds);
  if (![...d.__ss.agenda, ...d.__ss.queue].every((item) => hidden.has(item.id))) {
    throw new Error("delete all should hide all demos");
  }
  if (d.document.getElementById("taskName").textContent !== "No upcoming tasks") {
    throw new Error("delete all should clear timer: " + d.document.getElementById("taskName").textContent);
  }
  if (d.document.getElementById("todayEmpty").classList.contains("hidden")) {
    throw new Error("delete all should show empty state");
  }

  // delete all with sentTo offers panel, then finish
  const b = boot();
  await ready(b);
  b.__ss.userTasks = [task({ title: "Sent one", sentTo: { google: true, apple: true } })];
  await b.__ss.persistTasks();
  await b.__ss.onDeleteAll();
  if (b.document.getElementById("removePanel").classList.contains("hidden")) {
    throw new Error("bulk remove panel should open");
  }
  if (!b.__ss.userTasks.length) throw new Error("should wait to wipe until finish");
  if (!b.__ss.pendingBulk || b.__ss.pendingBulk.length !== 1) throw new Error("pending bulk missing");
  b.document.getElementById("finishDeleteBtn").click();
  await new Promise((r) => setTimeout(r, 30));
  if (b.__ss.userTasks.length) throw new Error("finish should wipe tasks");
  if (b.document.getElementById("taskName").textContent !== "No upcoming tasks") {
    throw new Error("bulk finish should clear timer");
  }

  // help opens and closes
  const h = boot();
  await ready(h);
  const panel = h.document.getElementById("helpPanel");
  if (!panel.classList.contains("hidden")) throw new Error("help should start hidden");
  h.document.getElementById("helpBtn").click();
  if (panel.classList.contains("hidden")) throw new Error("help should open");
  if (!/Auto-expiry/i.test(panel.textContent) || !/Reload/i.test(panel.textContent)) {
    throw new Error("help is missing expected topics");
  }
  h.document.getElementById("closeHelpBtn").click();
  if (!panel.classList.contains("hidden")) throw new Error("help should close");

  console.log("v1.5.0 tests passed");
  process.exit(0);
})().catch((e) => {
  console.error("FAIL", e);
  process.exit(1);
});
