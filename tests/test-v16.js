// Popup behaviour for v1.6.0: Week tab ranges, synced events in Today/Week, settings + permissions.
// Run with: TZ=America/New_York NODE_PATH=<dir with jsdom> node tests/test-v16.js
const { JSDOM } = require("jsdom");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "popup.html"), "utf8");
let script = fs.readFileSync(path.join(root, "ics.js"), "utf8") + "\n" + fs.readFileSync(path.join(root, "popup.js"), "utf8");
script += `
globalThis.__ss = {
  get calendarFeeds() { return calendarFeeds; },
  get weekView() { return weekView; },
  get userTasks() { return userTasks; },
  syncedEvents,
};
`;

if (new Date(2026, 0, 1).getTimezoneOffset() !== 300) throw new Error("Run with TZ=America/New_York");

let failures = 0;
function check(cond, label, extra) {
  if (!cond) {
    failures++;
    console.error("FAIL " + label + (extra ? "\n  " + extra : ""));
  } else console.log("ok   " + label);
}

const FIXED = new Date(2026, 11, 5, 18, 30).getTime(); // Sat Dec 5 2026, 6:30pm ET
const L = (mo, d, h = 0, mi = 0) => new Date(2026, mo - 1, d, h, mi).getTime();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function boot(store) {
  const sent = [];
  const permCalls = [];
  const listeners = [];
  const chrome = {
    runtime: {
      sendMessage: (m) => { sent.push(m); return Promise.resolve({ ok: true }); },
    },
    permissions: { request: (o) => { permCalls.push(o); return Promise.resolve(true); } },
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
      onChanged: { addListener: (fn) => listeners.push(fn) },
    },
    tabs: { create: () => {} },
  };
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "https://example.test/" });
  const ctx = dom.getInternalVMContext();
  ctx.chrome = chrome;
  ctx.confirm = () => true;
  ctx.alert = () => {};
  vm.runInContext(
    `(() => { const R = Date; const FIXED = ${FIXED};
      class FD extends R { constructor(...a) { if (a.length === 0) super(FIXED); else super(...a); } static now() { return FIXED; } }
      globalThis.Date = FD; })();`,
    ctx
  );
  vm.runInContext(script, ctx);
  return { ctx, dom, doc: dom.window.document, sent, permCalls, listeners, store };
}

function ev(id, title, start, end, extra = {}) {
  return { id, uid: id, title, location: "", start, end, allDay: false, source: "apple", feedId: "f1", ...extra };
}

(async () => {
  const feeds = [
    { id: "f1", source: "apple", label: "Classes", url: "https://p12-caldav.icloud.com/published/2/SECRET" },
    { id: "f2", source: "google", label: "Personal", url: "https://calendar.google.com/calendar/ical/x/private-SECRET/basic.ics" },
  ];
  const store = {
    userTasks: [
      { id: "ta", uid: "studysync-ta@studysync.local", title: "Calc HW #9", course: "Calc III", due: "2026-12-09T23:59", studyStart: "", priority: "med", estMinutes: 50, sentTo: {}, sequence: 0 },
      { id: "tb", uid: "studysync-tb@studysync.local", title: "Physics lab report", course: "Physics Lab", due: "", studyStart: "2026-12-06T14:00", priority: "med", estMinutes: 60, sentTo: {}, sequence: 0 },
      { id: "tc", uid: "studysync-tc@studysync.local", title: "Far future essay", course: "FYS", due: "2026-12-20T10:00", studyStart: "", priority: "low", estMinutes: 50, sentTo: {}, sequence: 0 },
    ],
    hiddenDemoIds: [],
    calendarFeeds: feeds,
    feedEvents: {
      f1: [
        ev("today-1", "Physics lecture", L(12, 5, 20, 0), L(12, 5, 21, 0), { location: "Bloomberg 272" }),
        ev("mon-1", "Calc III class", L(12, 7, 12, 0), L(12, 7, 12, 50)),
        ev("copy-1", "Calc III · Calc HW #9", L(12, 9, 23, 9), L(12, 9, 23, 59)), // copy of StudySync's own task window
        ev("out-1", "Beyond two weeks", L(12, 14, 9, 0), L(12, 14, 10, 0)),
        ev("old-1", "Last month", L(11, 20, 9, 0), L(11, 20, 10, 0)),
        ev("allday-1", "Reading day", L(12, 8, 0, 0), L(12, 9, 0, 0), { allDay: true }),
      ],
      f2: [ev("g-1", "Dentist", L(12, 6, 9, 0), L(12, 6, 10, 0), { source: "google", feedId: "f2" })],
      gone: [ev("ghost-1", "From a removed calendar", L(12, 5, 21, 0), L(12, 5, 22, 0))],
    },
    feedStatus: { f1: { ok: true, lastSync: FIXED, lastOk: FIXED, count: 6, error: "" }, f2: { ok: false, lastSync: FIXED, lastOk: 0, count: 0, error: "HTTP 404" } },
  };
  const b = boot(store);
  await sleep(100);
  const { doc, ctx } = b;
  const weekText = () => doc.getElementById("weekList").textContent;
  const dayText = (key) => (doc.querySelector(`[data-day="${key}"]`) || { textContent: "" }).textContent;

  // --- This week ---
  check(doc.querySelectorAll("#weekList .day").length === 7, "this week shows exactly 7 day cards");
  const days = Array.from(doc.querySelectorAll("#weekList .day")).map((d) => d.dataset.day);
  check(days[0] === "2026-11-30" && days[6] === "2026-12-06", "this week is Mon Nov 30 – Sun Dec 6", days.join(","));
  check(doc.getElementById("weekRange").textContent.startsWith("This week"), "range label says This week");
  check(!/Sep 3|Build Night|Calc HW #1|Lofting/.test(weekText()), "hardcoded September demo items are gone");
  check(dayText("2026-12-05").includes("Physics lecture") && dayText("2026-12-05").includes("Bloomberg 272"), "today's synced event shows on Saturday with location");
  check(doc.querySelector('[data-day="2026-12-05"]').classList.contains("today"), "today's card is highlighted");
  check(dayText("2026-12-06").includes("Dentist") && dayText("2026-12-06").includes("Study: Physics lab report"), "Sunday has Google event and the study block");
  check(doc.querySelector('[data-day="2026-12-06"] .src-google'), "Google badge shown");
  check(doc.querySelector('[data-day="2026-12-05"] .src-apple'), "Apple badge shown");
  check(!/Calc III class|Calc HW #9|Beyond two weeks/.test(weekText()), "this week excludes next-week and later items");
  check(!/Last month/.test(weekText()), "this week excludes past events outside the week");
  check(!/removed calendar/.test(weekText()), "events from removed feeds are not shown");

  // --- Today list ---
  const todayText = doc.getElementById("todayEvents").textContent;
  check(!doc.getElementById("todayEventsWrap").classList.contains("hidden"), "Today shows the calendar events section");
  check(todayText.includes("Physics lecture") && todayText.includes("Apple"), "Today lists today's event with source badge");
  check(!/Dentist|Calc III class/.test(todayText), "Today lists only today's events");

  // --- Next week ---
  doc.getElementById("weekNextBtn").click();
  const nd = Array.from(doc.querySelectorAll("#weekList .day")).map((d) => d.dataset.day);
  check(nd[0] === "2026-12-07" && nd[6] === "2026-12-13", "next week is Mon Dec 7 – Sun Dec 13", nd.join(","));
  check(doc.getElementById("weekRange").textContent.startsWith("Next week"), "range label says Next week");
  check(dayText("2026-12-07").includes("Calc III class"), "next Monday shows the synced class");
  check(dayText("2026-12-08").includes("Reading day") && dayText("2026-12-08").includes("All day"), "all-day event shows as All day");
  check(dayText("2026-12-09").includes("Calc HW #9") && dayText("2026-12-09").includes("Due"), "task due next Wednesday shows on that day");
  check(!/Calc III · Calc HW #9/.test(weekText()), "synced copy of a StudySync task is de-duplicated");
  check(!/Beyond two weeks|Far future essay|Dentist/.test(weekText()), "next week excludes things outside it");
  doc.getElementById("weekThisBtn").click();
  check(doc.querySelectorAll('#weekList [data-day="2026-12-07"]').length === 0, "toggle back to this week");

  // --- Empty hint ---
  const b2 = boot({ userTasks: [], hiddenDemoIds: [] });
  await sleep(100);
  check(/Nothing scheduled this week/.test(b2.doc.getElementById("weekList").textContent), "empty week shows hint instead of demo items");
  check(b2.doc.getElementById("todayEventsWrap").classList.contains("hidden"), "Today events section hidden when none");

  // --- Live update from storage (sync finished while popup open) ---
  b.listeners.forEach((fn) => fn({ feedEvents: { newValue: { f1: [ev("n-1", "Brand new event", L(12, 5, 22, 0), L(12, 5, 23, 0))], f2: [] } } }, "local"));
  check(/Brand new event/.test(dayText("2026-12-05")) && !/Physics lecture/.test(dayText("2026-12-05")), "new events appear and deleted ones disappear after a sync");
  check(/Brand new event/.test(doc.getElementById("todayEvents").textContent), "Today list updates too");

  // --- Removing a feed hides its events ---
  b.listeners.forEach((fn) => fn({ calendarFeeds: { newValue: [feeds[1]] } }, "local"));
  check(!/Brand new event/.test(weekText()), "removing a feed hides its events");

  // --- Settings: validation, permission request, save ---
  doc.getElementById("settingsBtn").click();
  check(!doc.getElementById("settingsPanel").classList.contains("hidden"), "gear opens settings");
  const urlInputs = () => doc.querySelectorAll("#feedRows .feed-url");
  check(urlInputs().length >= 1 && urlInputs()[0].type === "password", "link fields are masked by default");
  const secretBad = "https://evil.example.com/SECRETTOKEN123";
  urlInputs()[0].value = secretBad;
  doc.getElementById("saveFeedsBtn").click();
  await sleep(20);
  const err = doc.getElementById("feedError");
  check(!err.classList.contains("hidden") && /Unsupported calendar host/.test(err.textContent), "unsupported host rejected with message");
  check(!err.textContent.includes("SECRETTOKEN123"), "error message does not echo the link");
  check(b.permCalls.length === 0, "no permission requested for rejected link");

  doc.querySelector("#feedRows .feed-label").value = "";
  urlInputs()[0].value = "webcal://p12-caldav.icloud.com/published/2/NEWSECRET";
  urlInputs()[0].dispatchEvent(new dom_window_Event(b, "input"));
  const row0 = doc.querySelector("#feedRows .feed-row");
  check(row0.querySelector(".feed-source").value === "apple" && row0.querySelector(".feed-label").value === "Apple", "source and label auto-detected from the link");
  doc.getElementById("addFeedBtn").click();
  const rows = doc.querySelectorAll("#feedRows .feed-row");
  rows[1].querySelector(".feed-url").value = "https://calendar.google.com/calendar/ical/me/private-ABC/basic.ics";
  doc.getElementById("saveFeedsBtn").click();
  await sleep(80);
  check(b.permCalls.length === 1, "one permission request on save");
  check(JSON.stringify(b.permCalls[0].origins.sort()) === JSON.stringify(["https://*.icloud.com/*", "https://calendar.google.com/*"]), "permission request limited to the two chosen hosts", JSON.stringify(b.permCalls[0]));
  const saved = b.store.calendarFeeds;
  check(saved.length === 2 && saved[0].url === "https://p12-caldav.icloud.com/published/2/NEWSECRET", "webcal:// saved as https:// in storage.local");
  check(b.sent.some((m) => m.type === "calendarFeedsChanged"), "background told to sync after save");
  doc.getElementById("syncNowBtn").click();
  await sleep(50);
  check(b.sent.some((m) => m.type === "syncNow"), "Sync now messages the background");

  // remove a row
  doc.querySelector("#feedRows .feed-remove").click();
  check(doc.querySelectorAll("#feedRows .feed-row").length === 1, "calendar row can be removed");

  if (failures) { console.error(failures + " FAILED"); process.exit(1); }
  console.log("\nv1.6.0 popup tests passed");
  process.exit(0);
})();

function dom_window_Event(b, type) {
  return new b.dom.window.Event(type, { bubbles: true });
}
