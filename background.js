const TIMER_ALARM = "studysync";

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
  if (msg.type === "syncDueReminders") syncDueReminders();
  if (msg.type === "clearDue" && msg.id) chrome.alarms.clear("due:" + msg.id);
});

chrome.runtime.onInstalled.addListener(syncDueReminders);
chrome.runtime.onStartup.addListener(syncDueReminders);

async function syncDueReminders() {
  const all = await chrome.alarms.getAll();
  await Promise.all(
    all.filter((a) => a.name.startsWith("due:")).map((a) => chrome.alarms.clear(a.name))
  );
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
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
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
