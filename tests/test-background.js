// Background worker: feed sync, alarms, per-feed errors, permissions. No network.
// Run with: TZ=America/New_York node tests/test-background.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
if (new Date(2026, 0, 1).getTimezoneOffset() !== 300) throw new Error("Run with TZ=America/New_York");

let failures = 0;
function check(cond, label, extra) {
  if (!cond) { failures++; console.error("FAIL " + label + (extra ? "\n  " + extra : "")); }
  else console.log("ok   " + label);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const FIXED = new Date(2026, 11, 5, 18, 30).getTime();
const SECRET_A = "https://p12-caldav.icloud.com/published/2/SECRETAAA";
const SECRET_B = "https://calendar.google.com/calendar/ical/me/private-SECRETBBB/basic.ics";

const ICS_A = [
  "BEGIN:VCALENDAR", "VERSION:2.0",
  "BEGIN:VEVENT", "UID:class-1", "SUMMARY:Calc III", "DTSTART;TZID=America/New_York:20261207T120000", "DTEND;TZID=America/New_York:20261207T125000", "RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR", "END:VEVENT",
  "BEGIN:VEVENT", "UID:studysync-t9@studysync.local", "SUMMARY:Mine", "DTSTART:20261208T150000Z", "DTEND:20261208T160000Z", "END:VEVENT",
  "BEGIN:VEVENT", "UID:cancelled-1", "SUMMARY:Gone", "STATUS:CANCELLED", "DTSTART:20261208T150000Z", "DTEND:20261208T160000Z", "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

function boot(store, opts = {}) {
  const logs = [];
  const alarms = {};
  const fetched = [];
  const listeners = { alarm: [], message: [] };
  const granted = opts.granted !== false;
  const fetchImpl = opts.fetch || (async (url) => {
    fetched.push(url);
    if (url === SECRET_A) return { ok: true, status: 200, text: async () => ICS_A };
    if (url === SECRET_B) return { ok: false, status: 404, text: async () => "" };
    throw new Error("unexpected " + url);
  });
  const chrome = {
    alarms: {
      create: (n, i) => { alarms[n] = i; },
      clear: async (n) => { delete alarms[n]; return true; },
      get: async (n) => (alarms[n] ? { name: n, ...alarms[n] } : undefined),
      getAll: async () => Object.keys(alarms).map((n) => ({ name: n, ...alarms[n] })),
      onAlarm: { addListener: (f) => listeners.alarm.push(f) },
    },
    notifications: { create: () => {} },
    permissions: { contains: async () => granted },
    runtime: {
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: { addListener: (f) => listeners.message.push(f) },
    },
    storage: {
      local: {
        async get(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const k of list) if (k in store) out[k] = JSON.parse(JSON.stringify(store[k]));
          return out;
        },
        async set(o) { Object.assign(store, JSON.parse(JSON.stringify(o))); },
      },
    },
  };
  const ctx = vm.createContext({
    chrome, fetch: fetchImpl, AbortController, setTimeout, clearTimeout, Intl, URL, Promise, JSON, Math, Set, Map, Object, Array, String, Number, Error, RegExp,
    console: { log: (...a) => logs.push(a.join(" ")), error: (...a) => logs.push(a.join(" ")), warn: (...a) => logs.push(a.join(" ")), info: (...a) => logs.push(a.join(" ")) },
  });
  ctx.globalThis = ctx;
  ctx.self = ctx;
  ctx.importScripts = (f) => vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx);
  const RealDate = Date;
  ctx.Date = class FD extends RealDate {
    constructor(...a) { if (a.length === 0) super(FIXED); else super(...a); }
    static now() { return FIXED; }
  };
  vm.runInContext(fs.readFileSync(path.join(root, "background.js"), "utf8"), ctx);
  const send = (msg) => new Promise((resolve) => {
    const r = listeners.message[0](msg, {}, resolve);
    if (r !== true) resolve(undefined);
  });
  return { ctx, store, alarms, fetched, logs, send, listeners };
}

(async () => {
  // --- syncNow ---
  const store = {
    calendarFeeds: [
      { id: "f1", source: "apple", label: "Classes", url: SECRET_A },
      { id: "f2", source: "google", label: "Personal", url: SECRET_B },
    ],
    feedEvents: { f2: [{ id: "old-g", uid: "old-g", title: "Old Google event", start: FIXED + 1000, end: FIXED + 2000, allDay: false, source: "google", feedId: "f2" }], dropped: [{ id: "x" }] },
  };
  const b = boot(store);
  const res = await b.send({ type: "syncNow" });
  check(res && res.ok === true, "syncNow responds ok");
  const f1 = store.feedEvents.f1;
  check(Array.isArray(f1) && f1.length > 0, "feed 1 events stored");
  check(f1.every((e) => e.source === "apple" && e.feedId === "f1"), "events tagged with feed source");
  check(f1.every((e) => e.title === "Calc III"), "StudySync's own UID and cancelled events skipped");
  const days = f1.map((e) => new Date(e.start).getDay());
  check(days.every((d) => [1, 3, 5].includes(d)), "weekly recurring class expanded on Mon/Wed/Fri only", days.join(","));
  const first = new Date(f1[0].start);
  check(first.getFullYear() === 2026 && first.getMonth() === 11 && first.getDate() === 7, "first occurrence Mon Dec 7");
  check(f1[f1.length - 1].start < new Date(2026, 11, 14).getTime(), "nothing beyond end of next week");
  check(store.feedStatus.f1.ok === true && store.feedStatus.f1.count === f1.length && store.feedStatus.f1.lastSync === FIXED, "status ok with count and last-sync time");
  check(store.feedStatus.f2.ok === false && store.feedStatus.f2.error === "HTTP 404", "failing feed gets its own error");
  check(store.feedEvents.f2 && store.feedEvents.f2[0].title === "Old Google event", "failed feed keeps its previous events");
  check(!("dropped" in store.feedEvents), "events of feeds that were removed are dropped");
  check(!JSON.stringify(store.feedStatus).includes("SECRET"), "stored status never contains a link");
  check(!b.logs.join("\n").includes("SECRET"), "links are never logged");

  // --- deleted event disappears on next sync ---
  const ICS_B = ICS_A.replace("RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR", "RRULE:FREQ=WEEKLY;BYDAY=MO");
  const b2 = boot({ calendarFeeds: [{ id: "f1", source: "apple", label: "Classes", url: SECRET_A }], feedEvents: { f1: f1 } }, {
    fetch: async () => ({ ok: true, status: 200, text: async () => ICS_B }),
  });
  await b2.send({ type: "syncNow" });
  check(b2.store.feedEvents.f1.length === 1 && b2.store.feedEvents.f1.every((e) => new Date(e.start).getDay() === 1), "removed occurrences disappear after the next sync");

  // --- alarm ---
  const b3 = boot({ calendarFeeds: [{ id: "f1", source: "apple", label: "Classes", url: SECRET_A }] });
  const r3 = await b3.send({ type: "calendarFeedsChanged" });
  check(r3 && r3.ok, "calendarFeedsChanged responds ok");
  check(b3.alarms["studysync-sync"] && b3.alarms["studysync-sync"].periodInMinutes === 30, "30-minute sync alarm created");
  check(b3.store.feedEvents && b3.store.feedEvents.f1.length > 0, "sync ran after feeds changed");
  b3.store.feedEvents = {};
  await b3.listeners.alarm[0]({ name: "studysync-sync" });
  check(b3.store.feedEvents.f1 && b3.store.feedEvents.f1.length > 0, "alarm triggers a sync");

  const b4 = boot({ calendarFeeds: [] });
  b4.alarms["studysync-sync"] = { periodInMinutes: 30 };
  await b4.send({ type: "calendarFeedsChanged" });
  check(!b4.alarms["studysync-sync"], "no feeds: sync alarm removed");

  // --- permission missing / network / bad content ---
  const b5 = boot({ calendarFeeds: [{ id: "f1", source: "apple", label: "A", url: SECRET_A }] }, { granted: false });
  await b5.send({ type: "syncNow" });
  check(/permission/i.test(b5.store.feedStatus.f1.error) && b5.fetched.length === 0, "missing host permission: no fetch and a clear error");
  const b6 = boot({ calendarFeeds: [{ id: "f1", source: "apple", label: "A", url: SECRET_A }] }, { fetch: async () => { throw new Error("boom " + SECRET_A); } });
  await b6.send({ type: "syncNow" });
  check(b6.store.feedStatus.f1.error === "Network error." && !JSON.stringify(b6.store.feedStatus).includes("SECRET"), "network error is generic and link-free");
  const b7 = boot({ calendarFeeds: [{ id: "f1", source: "apple", label: "A", url: SECRET_A }] }, { fetch: async () => ({ ok: true, status: 200, text: async () => "<html>login</html>" }) });
  await b7.send({ type: "syncNow" });
  check(/iCalendar/.test(b7.store.feedStatus.f1.error), "HTML response reported as not an ICS");
  const b8 = boot({ calendarFeeds: [{ id: "f1", source: "x", label: "A", url: "https://evil.example.com/a.ics" }] });
  await b8.send({ type: "syncNow" });
  check(/Unsupported calendar host/.test(b8.store.feedStatus.f1.error) && b8.fetched.length === 0, "non-allowlisted host is never fetched");

  if (failures) { console.error(failures + " FAILED"); process.exit(1); }
  console.log("\nbackground tests passed");
  process.exit(0);
})();
