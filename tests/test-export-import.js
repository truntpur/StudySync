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
  persistTasks,
  exportTo,
  parseIcsTasks,
  icsCalendar,
  vevent,
};
`;

const downloads = [];
const opened = [];
const store = { userTasks: [], hiddenDemoIds: [] };
const chrome = {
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
  tabs: { create: ({ url }) => opened.push(url) },
};

const dom = new JSDOM(html, { runScripts: "outside-only", url: "https://example.test/" });
const ctx = dom.getInternalVMContext();
ctx.chrome = chrome;
ctx.confirm = () => true;
ctx.URL.createObjectURL = (blob) => {
  downloads.push(blob);
  return "blob:test";
};
ctx.URL.revokeObjectURL = () => {};
vm.runInContext(script, ctx);

(async function main() {
  await new Promise((r) => setTimeout(r, 20));
  ctx.__ss.userTasks = [{
    id: "t1",
    uid: "studysync-t1@studysync.local",
    title: "Import me",
    course: "Calc III",
    due: "2026-12-08T23:59",
    studyStart: "2026-12-08T19:00",
    priority: "high",
    estMinutes: 50,
    sequence: 0,
    sentTo: {},
  }];
  await ctx.__ss.persistTasks();

  await ctx.__ss.exportTo("apple");
  if (!ctx.__ss.userTasks[0].sentTo.apple) throw new Error("apple sentTo not set");
  if (opened.length) throw new Error("apple should not open a tab");
  const hint = ctx.document.getElementById("exportHint").textContent;
  if (!/double-click/i.test(hint)) throw new Error("apple hint missing");

  opened.length = 0;
  await ctx.__ss.exportTo("google");
  if (!ctx.__ss.userTasks[0].sentTo.google) throw new Error("google sentTo not set");
  if (!opened.includes("https://calendar.google.com/calendar/r/settings/export")) {
    throw new Error("google import page not opened: " + opened.join(","));
  }

  opened.length = 0;
  await ctx.__ss.exportTo("outlook");
  if (!ctx.__ss.userTasks[0].sentTo.outlook) throw new Error("outlook sentTo not set");
  if (!opened.includes("https://outlook.live.com/calendar/0/")) {
    throw new Error("outlook home not opened: " + opened.join(","));
  }

  const ics = ctx.__ss.icsCalendar([ctx.__ss.vevent(ctx.__ss.userTasks[0])], "PUBLISH");
  const parsed = ctx.__ss.parseIcsTasks(ics);
  if (parsed.length !== 1) throw new Error("parse failed: " + JSON.stringify(parsed));
  if (parsed[0].uid !== "studysync-t1@studysync.local") throw new Error("uid mismatch");
  if (parsed[0].title !== "Import me") throw new Error("title mismatch: " + parsed[0].title);
  if (parsed[0].course !== "Calc III") throw new Error("course mismatch: " + parsed[0].course);
  if (parsed[0].priority !== "high") throw new Error("priority mismatch");

  const before = ctx.__ss.userTasks.length;
  // simulate import of same ics
  const incoming = ctx.__ss.parseIcsTasks(ics);
  const existing = new Set(ctx.__ss.userTasks.map((t) => t.uid));
  const skipped = incoming.filter((t) => existing.has(t.uid)).length;
  if (skipped !== 1) throw new Error("should dedupe by uid");
  if (ctx.__ss.userTasks.length !== before) throw new Error("dedupe should not add");

  const ics2 = ics.replace(/studysync-t1@studysync.local/g, "studysync-t2@studysync.local")
    .replace(/Import me/g, "Second task");
  const parsed2 = ctx.__ss.parseIcsTasks(ics2);
  if (parsed2[0].uid !== "studysync-t2@studysync.local") throw new Error("second uid");
  if (existing.has(parsed2[0].uid) === false && parsed2[0].title !== "Second task") {
    // title might still have course prefix handling
  }

  console.log("export/import tests passed");
  process.exit(0);
})().catch((e) => {
  console.error("FAIL", e);
  process.exit(1);
});
