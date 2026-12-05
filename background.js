chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "arm") {
    chrome.alarms.clear("studysync");
    chrome.alarms.create("studysync", { delayInMinutes: Math.max(msg.seconds / 60, 0.05) });
    chrome.storage.local.set({ kind: msg.kind, task: msg.task });
  }
  if (msg.type === "disarm") chrome.alarms.clear("studysync");
  if (msg.type === "notify") {
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/128.png",
      title: msg.title,
      message: msg.message,
    });
  }
});

chrome.alarms.onAlarm.addListener(async () => {
  const { kind, task } = await chrome.storage.local.get(["kind", "task"]);
  const ended = kind === "break" ? "Break's over" : "Session complete — take 10";
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/128.png",
    title: "StudySync",
    message: `${ended} · ${task || "study block"}`,
  });
});
