const TIMER_ALARM = "studysync";
const EXPIRY_ALARM = "studysync-expiry";

chrome.runtime.onMessage.addListener((msg) => {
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
});
chrome.runtime.onStartup.addListener(() => {
  sweepExpiredTasks().then(() => syncDueReminders());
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

chrome.alarms.onAlarm.addListener(async (alarm) => {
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
