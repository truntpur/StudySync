importScripts("ics.js");

const TIMER_ALARM = "studysync";
const EXPIRY_ALARM = "studysync-expiry";
const SYNC_ALARM = "studysync-sync";
const SYNC_PERIOD_MIN = 30;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "syncNow") {
    syncAllFeeds()
      .then((status) => sendResponse({ ok: true, status }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (msg.type === "calendarFeedsChanged") {
    ensureSyncAlarm()
      .then(() => syncAllFeeds())
      .then((status) => sendResponse({ ok: true, status }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (msg.type === "arm") {
    chrome.alarms.clear(TIMER_ALARM);
    chrome.alarms.create(TIMER_ALARM, { delayInMinutes: Math.max(msg.seconds / 60, 0.05) });
    chrome.storage.local.set({ kind: msg.kind, task: msg.task });
  }
  if (msg.type === "disarm") chrome.alarms.clear(TIMER_ALARM);
  if (msg.type === "notify") {
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/128.png",
      title: msg.title,
      message: msg.message,
    });
  }
  if (msg.type === "syncDueReminders") {
    sweepExpiredTasks().then(() => syncDueReminders());
  }
  if (msg.type === "clearDue" && msg.id) chrome.alarms.clear("due:" + msg.id);
  if (msg.type === "clearAllDue") clearAllDueAlarms();
});

chrome.runtime.onInstalled.addListener(() => {
  sweepExpiredTasks().then(() => syncDueReminders());
  ensureSyncAlarm();
});
chrome.runtime.onStartup.addListener(() => {
  sweepExpiredTasks().then(() => syncDueReminders());
  ensureSyncAlarm().then(() => syncAllFeeds());
});

function taskExpiryMs(task) {
  if (!task) return null;
  if (task.due) {
    const due = Date.parse(task.due);
    return Number.isNaN(due) ? null : due;
  }
  if (task.studyStart) {
    const start = Date.parse(task.studyStart);
    if (Number.isNaN(start)) return null;
    const mins = Number(task.estMinutes) || 50;
    return start + mins * 60 * 1000;
  }
  return null;
}

async function clearAllDueAlarms() {
  const all = await chrome.alarms.getAll();
  await Promise.all(
    all.filter((a) => a.name.startsWith("due:")).map((a) => chrome.alarms.clear(a.name))
  );
}

async function scheduleNextExpiry(tasks) {
  await chrome.alarms.clear(EXPIRY_ALARM);
  const now = Date.now();
  const next = (tasks || [])
    .map(taskExpiryMs)
    .filter((ms) => ms != null && ms > now)
    .sort((a, b) => a - b)[0];
  if (next) chrome.alarms.create(EXPIRY_ALARM, { when: next });
}

async function sweepExpiredTasks() {
  const { userTasks = [] } = await chrome.storage.local.get("userTasks");
  const list = Array.isArray(userTasks) ? userTasks : [];
  const now = Date.now();
  const kept = [];
  const removed = [];
  for (const task of list) {
    const exp = taskExpiryMs(task);
    if (exp != null && exp <= now) removed.push(task);
    else kept.push(task);
  }
  if (removed.length) {
    await chrome.storage.local.set({ userTasks: kept });
    await Promise.all(removed.map((t) => t.id && chrome.alarms.clear("due:" + t.id)));
    const names = removed.map((t) => t.title || "task").slice(0, 3).join(", ");
    const extra = removed.length > 3 ? ` and ${removed.length - 3} more` : "";
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/128.png",
      title: "StudySync",
      message: `Removed expired ${removed.length === 1 ? "task" : "tasks"} (${names}${extra}). Calendar copies were left in place.`,
    });
  }
  await scheduleNextExpiry(kept);
  return removed.length;
}

async function syncDueReminders() {
  await clearAllDueAlarms();
  const { userTasks = [] } = await chrome.storage.local.get("userTasks");
  const now = Date.now();
  for (const task of userTasks) {
    if (!task || !task.due || !task.id) continue;
    const due = Date.parse(task.due);
    if (Number.isNaN(due)) continue;
    let when = due - 10 * 60 * 1000;
    if (when <= now) when = due;
    if (when <= now) continue;
    chrome.alarms.create("due:" + task.id, { when });
  }
  await scheduleNextExpiry(Array.isArray(userTasks) ? userTasks : []);
}

/* ---------- read-only calendar feed sync ----------
 * Feed URLs are private. They are never logged, and error text stored for the
 * popup never contains a URL. */

function userError(message) {
  const e = new Error("sync");
  e.userMessage = message;
  return e;
}

async function ensureSyncAlarm() {
  const { calendarFeeds = [] } = await chrome.storage.local.get("calendarFeeds");
  const any = Array.isArray(calendarFeeds) && calendarFeeds.some((f) => f && f.url);
  if (!any) {
    await chrome.alarms.clear(SYNC_ALARM);
    return;
  }
  const existing = await chrome.alarms.get(SYNC_ALARM);
  if (!existing || existing.periodInMinutes !== SYNC_PERIOD_MIN) {
    chrome.alarms.create(SYNC_ALARM, { delayInMinutes: SYNC_PERIOD_MIN, periodInMinutes: SYNC_PERIOD_MIN });
  }
}

async function fetchFeed(feed, win) {
  const norm = StudySyncICS.normalizeFeedUrl(feed.url);
  if (!norm.ok) throw userError(norm.error);
  if (chrome.permissions && chrome.permissions.contains) {
    const granted = await chrome.permissions.contains({ origins: [norm.pattern] });
    if (!granted) throw userError("Host permission not granted. Open Settings and click Save feeds again.");
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  let res;
  try {
    res = await fetch(norm.url, { credentials: "omit", cache: "no-store", redirect: "follow", signal: ctl.signal });
  } catch (e) {
    throw userError(e && e.name === "AbortError" ? "Timed out." : "Network error.");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw userError("HTTP " + res.status);
  const text = await res.text();
  if (text.length > 8000000) throw userError("Calendar file is too large.");
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    throw userError("That link didn't return an iCalendar (.ics) file. Check that you copied the ICS / secret link.");
  }
  const parsed = StudySyncICS.parseICS(text, {
    windowStart: win.start.getTime(),
    windowEnd: win.end.getTime(),
    source: feed.source,
    feedId: feed.id,
  });
  return parsed.events;
}

let syncing = null;

function syncAllFeeds() {
  if (!syncing) {
    syncing = doSyncAllFeeds().finally(() => {
      syncing = null;
    });
  }
  return syncing;
}

async function doSyncAllFeeds() {
  const stored = await chrome.storage.local.get(["calendarFeeds", "feedEvents", "feedStatus"]);
  const feeds = (Array.isArray(stored.calendarFeeds) ? stored.calendarFeeds : []).filter((f) => f && f.id && f.url);
  const oldEvents = stored.feedEvents && typeof stored.feedEvents === "object" ? stored.feedEvents : {};
  const oldStatus = stored.feedStatus && typeof stored.feedStatus === "object" ? stored.feedStatus : {};
  const win = StudySyncICS.weekRanges(new Date()).window;
  const nextEvents = {};
  const nextStatus = {};
  for (const feed of feeds) {
    const status = {
      lastSync: Date.now(),
      ok: false,
      error: "",
      count: 0,
      lastOk: (oldStatus[feed.id] && oldStatus[feed.id].lastOk) || 0,
    };
    try {
      const events = await fetchFeed(feed, win);
      nextEvents[feed.id] = events;
      status.ok = true;
      status.count = events.length;
      status.lastOk = status.lastSync;
    } catch (e) {
      status.error = e && e.userMessage ? e.userMessage : "Sync failed.";
      if (oldEvents[feed.id]) {
        nextEvents[feed.id] = oldEvents[feed.id];
        status.count = oldEvents[feed.id].length;
      }
    }
    nextStatus[feed.id] = status;
  }
  await chrome.storage.local.set({ feedEvents: nextEvents, feedStatus: nextStatus });
  return nextStatus;
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === SYNC_ALARM) {
    await syncAllFeeds();
    return;
  }
  if (alarm.name === EXPIRY_ALARM) {
    await sweepExpiredTasks();
    await syncDueReminders();
    return;
  }
  if (alarm.name.startsWith("due:")) {
    const id = alarm.name.slice(4);
    const { userTasks = [] } = await chrome.storage.local.get("userTasks");
    const task = userTasks.find((t) => t.id === id);
    const title = task && task.title ? task.title : "Task due";
    const course = task && task.course ? ` · ${task.course}` : "";
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/128.png",
      title: "StudySync",
      message: `Due soon${course}: ${title}`,
    });
    const exp = taskExpiryMs(task);
    if (task && exp != null && exp <= Date.now()) {
      await sweepExpiredTasks();
    }
    return;
  }
  if (alarm.name !== TIMER_ALARM) return;
  const { kind, task } = await chrome.storage.local.get(["kind", "task"]);
  const ended = kind === "break" ? "Break's over" : "Session complete — take 10";
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/128.png",
    title: "StudySync",
    message: `${ended} · ${task || "study block"}`,
  });
});
