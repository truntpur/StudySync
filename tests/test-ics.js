// Run with: TZ=America/New_York node tests/test-ics.js
const path = require("path");
const ICS = require(path.join(__dirname, "..", "ics.js"));

if (new Date(2026, 0, 1).getTimezoneOffset() !== 300) {
  throw new Error("Run these tests with TZ=America/New_York");
}

let failures = 0;
function eq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.error(`FAIL ${label}\n  expected ${e}\n  actual   ${a}`);
  } else console.log(`ok   ${label}`);
}
const U = (y, mo, d, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h, mi);
const cal = (...events) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...events, "END:VCALENDAR"].join("\r\n");
const ev = (...lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join("\r\n");

// "now" is Saturday Dec 5 2026
const NOW = new Date(2026, 11, 5, 18, 30);
const R = ICS.weekRanges(NOW);
const WIN = { windowStart: R.window.start.getTime(), windowEnd: R.window.end.getTime() };
const BIG = { windowStart: U(2026, 1, 1), windowEnd: U(2027, 6, 1) };

/* ---------- week ranges ---------- */
eq(ICS.dayKey(R.thisWeek.start), "2026-11-30", "Saturday: this week starts Mon Nov 30");
eq(ICS.dayKey(R.thisWeek.days[6]), "2026-12-06", "Saturday: this week ends Sun Dec 6");
eq(ICS.dayKey(R.nextWeek.start), "2026-12-07", "next week starts Mon Dec 7");
eq(ICS.dayKey(R.nextWeek.days[6]), "2026-12-13", "next week ends Sun Dec 13");
eq(R.thisWeek.days.length + R.nextWeek.days.length, 14, "14 days total");
eq(R.window.start.getTime(), new Date(2026, 11, 5).getTime(), "window starts today midnight");
eq(R.window.end.getTime(), new Date(2026, 11, 14).getTime() - 1, "window ends end of Sun Dec 13");
const mon = ICS.weekRanges(new Date(2026, 11, 7, 0, 0));
eq(ICS.dayKey(mon.thisWeek.start), "2026-12-07", "Monday 00:00: this week starts that Monday");
eq(ICS.dayKey(mon.nextWeek.start), "2026-12-14", "Monday: next week starts Dec 14");
const sun = ICS.weekRanges(new Date(2026, 11, 13, 23, 59));
eq(ICS.dayKey(sun.thisWeek.start), "2026-12-07", "Sunday 23:59: still the Dec 7 week");
eq(ICS.dayKey(sun.nextWeek.days[6]), "2026-12-20", "Sunday: next week ends Dec 20");
const dst = ICS.weekRanges(new Date(2026, 9, 28, 12, 0));
eq(ICS.dayKey(dst.thisWeek.days[6]), "2026-11-01", "DST-change week still has 7 distinct days ending Nov 1");
eq(dst.thisWeek.days.map(ICS.dayKey).length, 7, "DST week day count");
eq(dst.thisWeek.end.getTime(), new Date(2026, 10, 2).getTime() - 1, "DST week end is local end of Sunday");

/* ---------- weekly class: TZID, BYDAY, UNTIL, EXDATE, VALARM, VTIMEZONE ---------- */
const weekly = cal(
  "BEGIN:VTIMEZONE\r\nTZID:America/New_York\r\nBEGIN:STANDARD\r\nDTSTART:19701101T020000\r\nTZOFFSETFROM:-0400\r\nTZOFFSETTO:-0500\r\nEND:STANDARD\r\nEND:VTIMEZONE",
  ev(
    "UID:class-1@jhu",
    "SUMMARY:Calc III",
    "LOCATION:Shaffer 3",
    "DTSTART;TZID=America/New_York:20260831T120000",
    "DTEND;TZID=America/New_York:20260831T125000",
    "RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261211T170000Z",
    "EXDATE;TZID=America/New_York:20261209T120000",
    "BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:alarm text\r\nTRIGGER:-PT10M\r\nEND:VALARM"
  )
);
const w = ICS.parseICS(weekly, { ...WIN, source: "apple", feedId: "f1" });
eq(w.events.map((e) => e.start), [U(2026, 12, 7, 17), U(2026, 12, 11, 17)], "weekly MWF: Mon + Fri in window, EXDATE Wed removed");
eq(w.events.map((e) => e.end - e.start), [3000000, 3000000], "weekly class keeps 50-minute duration");
eq([w.events[0].title, w.events[0].location, w.events[0].source, w.events[0].feedId], ["Calc III", "Shaffer 3", "apple", "f1"], "weekly fields");
const wBig = ICS.parseICS(weekly, BIG);
eq(wBig.events.some((e) => e.start === U(2026, 12, 14, 17)), false, "UNTIL (inclusive at Dec 11 12:00 ET) stops later weeks");
eq(wBig.events.some((e) => e.start === U(2026, 12, 11, 17)), true, "UNTIL boundary occurrence kept");

const countRule = cal(ev("UID:c1", "SUMMARY:Count", "DTSTART;TZID=America/New_York:20261130T100000", "DTEND;TZID=America/New_York:20261130T110000", "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3"));
eq(ICS.parseICS(countRule, BIG).events.map((e) => e.start), [U(2026, 11, 30, 15), U(2026, 12, 7, 15), U(2026, 12, 14, 15)], "COUNT=3 weekly");
eq(ICS.parseICS(countRule, WIN).events.map((e) => e.start), [U(2026, 12, 7, 15)], "COUNT rule limited to window");
const interval2 = cal(ev("UID:i2", "SUMMARY:Biweekly", "DTSTART;TZID=America/New_York:20261130T100000", "DTEND;TZID=America/New_York:20261130T110000", "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;COUNT=3"));
eq(ICS.parseICS(interval2, BIG).events.map((e) => e.start), [U(2026, 11, 30, 15), U(2026, 12, 14, 15), U(2026, 12, 28, 15)], "INTERVAL=2 weekly");
const daily = cal(ev("UID:d1", "SUMMARY:Daily", "DTSTART:20261206T120000Z", "DTEND:20261206T130000Z", "RRULE:FREQ=DAILY;INTERVAL=2;COUNT=3"));
eq(ICS.parseICS(daily, BIG).events.map((e) => e.start), [U(2026, 12, 6, 12), U(2026, 12, 8, 12), U(2026, 12, 10, 12)], "DAILY INTERVAL=2 COUNT=3 (UTC)");
const dstWeekly = cal(ev("UID:dst", "SUMMARY:Across DST", "DTSTART;TZID=America/New_York:20261026T100000", "DTEND;TZID=America/New_York:20261026T110000", "RRULE:FREQ=WEEKLY;COUNT=3"));
eq(ICS.parseICS(dstWeekly, BIG).events.map((e) => e.start), [U(2026, 10, 26, 14), U(2026, 11, 2, 15), U(2026, 11, 9, 15)], "weekly keeps 10:00 ET wall-clock across DST end");
const monthly = cal(ev("UID:m1", "SUMMARY:Monthly", "DTSTART:20261206T120000Z", "DTEND:20261206T130000Z", "RRULE:FREQ=MONTHLY;COUNT=5"));
const mres = ICS.parseICS(monthly, BIG);
eq([mres.events.length, mres.stats.unsupportedRules], [1, 1], "unsupported FREQ yields first occurrence only and is counted");

/* ---------- all-day ---------- */
const allDay = cal(
  ev("UID:ad1", "SUMMARY:Midterm break", "DTSTART;VALUE=DATE:20261208", "DTEND;VALUE=DATE:20261210"),
  ev("UID:ad2", "SUMMARY:One day", "DTSTART;VALUE=DATE:20261211")
);
const ad = ICS.parseICS(allDay, WIN).events;
eq(ad[0].allDay, true, "all-day flag");
eq([ad[0].start, ad[0].end], [new Date(2026, 11, 8).getTime(), new Date(2026, 11, 10).getTime()], "all-day start/end are local midnights (end exclusive)");
eq(ICS.eventDayKeys(ad[0]), ["2026-12-08", "2026-12-09"], "2-day all-day covers exactly two days");
eq(ICS.eventDayKeys(ad[1]), ["2026-12-11"], "all-day without DTEND is one day");

/* ---------- cancelled ---------- */
const cancelled = cal(
  ev("UID:x1", "SUMMARY:Cancelled thing", "STATUS:CANCELLED", "DTSTART:20261208T150000Z", "DTEND:20261208T160000Z"),
  ev("UID:x2", "SUMMARY:Kept thing", "STATUS:CONFIRMED", "DTSTART:20261208T170000Z", "DTEND:20261208T180000Z")
);
const cres = ICS.parseICS(cancelled, WIN);
eq(cres.events.map((e) => e.title), ["Kept thing"], "STATUS:CANCELLED event dropped");
eq(cres.stats.cancelled, 1, "cancelled counted");
const overrides = cal(
  ev("UID:r1", "SUMMARY:Lab", "DTSTART;TZID=America/New_York:20261207T100000", "DTEND;TZID=America/New_York:20261207T110000", "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3"),
  ev("UID:r1", "SUMMARY:Lab", "STATUS:CANCELLED", "RECURRENCE-ID;TZID=America/New_York:20261214T100000", "DTSTART;TZID=America/New_York:20261214T100000", "DTEND;TZID=America/New_York:20261214T110000"),
  ev("UID:r1", "SUMMARY:Lab (moved)", "RECURRENCE-ID;TZID=America/New_York:20261221T100000", "DTSTART;TZID=America/New_York:20261222T110000", "DTEND;TZID=America/New_York:20261222T120000")
);
const ores = ICS.parseICS(overrides, BIG).events;
eq(ores.map((e) => [e.title, e.start]), [["Lab", U(2026, 12, 7, 15)], ["Lab (moved)", U(2026, 12, 22, 16)]], "cancelled occurrence removed, moved occurrence replaces original");

/* ---------- TZID handling ---------- */
const tz = cal(
  ev("UID:t1", "SUMMARY:ET winter", "DTSTART;TZID=America/New_York:20261208T100000", "DTEND;TZID=America/New_York:20261208T110000"),
  ev("UID:t2", "SUMMARY:ET summer", "DTSTART;TZID=America/New_York:20260708T100000", "DTEND;TZID=America/New_York:20260708T110000"),
  ev("UID:t3", "SUMMARY:LA", "DTSTART;TZID=America/Los_Angeles:20261208T090000", "DTEND;TZID=America/Los_Angeles:20261208T100000"),
  ev("UID:t4", "SUMMARY:Windows name", "DTSTART;TZID=Eastern Standard Time:20261208T100000", "DTEND;TZID=Eastern Standard Time:20261208T110000"),
  ev("UID:t5", "SUMMARY:London winter", "DTSTART;TZID=Europe/London:20261208T090000", "DTEND;TZID=Europe/London:20261208T100000"),
  ev("UID:t6", "SUMMARY:London summer", "DTSTART;TZID=Europe/London:20260708T090000", "DTEND;TZID=Europe/London:20260708T100000"),
  ev("UID:t7", "SUMMARY:UTC", "DTSTART:20261208T150000Z", "DTEND:20261208T160000Z"),
  ev("UID:t8", "SUMMARY:Floating", "DTSTART:20261208T090000", "DTEND:20261208T100000"),
  ev("UID:t9", "SUMMARY:Unknown zone", "DTSTART;TZID=Mars/Olympus:20261208T090000", "DTEND;TZID=Mars/Olympus:20261208T100000")
);
const t = Object.fromEntries(ICS.parseICS(tz, BIG).events.map((e) => [e.uid, e]));
eq(t.t1.start, U(2026, 12, 8, 15), "America/New_York winter 10:00 = 15:00Z");
eq(t.t2.start, U(2026, 7, 8, 14), "America/New_York summer 10:00 = 14:00Z");
eq(t.t3.start, U(2026, 12, 8, 17), "America/Los_Angeles 09:00 = 17:00Z (Intl best effort)");
eq(t.t4.start, U(2026, 12, 8, 15), "Windows TZID 'Eastern Standard Time' maps to New York");
eq(t.t5.start, U(2026, 12, 8, 9), "Europe/London winter 09:00 = 09:00Z");
eq(t.t6.start, U(2026, 7, 8, 8), "Europe/London summer 09:00 = 08:00Z");
eq(t.t7.start, U(2026, 12, 8, 15), "UTC Z time");
eq(t.t8.start, new Date(2026, 11, 8, 9, 0).getTime(), "floating time uses local zone");
eq([t.t9.start, t.t9.tzFallback], [new Date(2026, 11, 8, 9, 0).getTime(), true], "unknown TZID falls back to local and is flagged");

/* ---------- text details ---------- */
const folded = cal(
  ev(
    "UID:f1",
    "SUMMARY:Office hours\\, Krieger\r\n  211",
    "LOCATION:Room 1\\; Floor 2",
    "DTSTART:20261208T150000Z",
    "DURATION:PT1H30M"
  )
);
const fres = ICS.parseICS(folded, WIN).events[0];
eq([fres.title, fres.location], ["Office hours, Krieger 211", "Room 1; Floor 2"], "folded lines + escaped commas/semicolons");
eq(fres.end - fres.start, 5400000, "DURATION used when DTEND is missing");

/* ---------- StudySync's own events ---------- */
const own = cal(
  ev("UID:studysync-tabc123@studysync.local", "SUMMARY:Calc III · HW", "DTSTART:20261208T150000Z", "DTEND:20261208T160000Z"),
  ev("UID:real-1", "SUMMARY:Real", "DTSTART:20261208T170000Z", "DTEND:20261208T180000Z")
);
const ores2 = ICS.parseICS(own, WIN);
eq(ores2.events.map((e) => e.title), ["Real"], "events with the studysync- UID prefix are skipped");
eq(ores2.stats.skippedStudySync, 1, "skip counted");

/* ---------- window ---------- */
const farOut = cal(ev("UID:far", "SUMMARY:Far away", "DTSTART:20270601T150000Z", "DTEND:20270601T160000Z"));
eq(ICS.parseICS(farOut, WIN).events.length, 0, "events outside the window are left out");

/* ---------- feed URL checks ---------- */
eq(ICS.normalizeFeedUrl("webcal://p12-caldav.icloud.com/published/2/abc").url, "https://p12-caldav.icloud.com/published/2/abc", "webcal:// converted to https://");
eq(ICS.normalizeFeedUrl("https://p12-caldav.icloud.com/x").pattern, "https://*.icloud.com/*", "iCloud wildcard permission pattern");
eq(ICS.normalizeFeedUrl("https://calendar.google.com/calendar/ical/x/private-1/basic.ics").ok, true, "Google link accepted");
eq(ICS.normalizeFeedUrl("https://outlook.office365.com/owa/calendar/x/y/calendar.ics").ok, true, "Outlook 365 link accepted");
eq(ICS.normalizeFeedUrl("https://outlook.live.com/owa/calendar/x/y/calendar.ics").ok, true, "Outlook.com link accepted");
eq(ICS.normalizeFeedUrl("https://jhu.instructure.com/feeds/calendars/user_x.ics").ok, true, "Canvas link accepted");
eq(ICS.normalizeFeedUrl("http://calendar.google.com/x.ics").ok, false, "plain http rejected");
eq(ICS.normalizeFeedUrl("https://evil.example.com/x.ics").ok, false, "unsupported host rejected");
eq(ICS.normalizeFeedUrl("").ok, false, "empty rejected");
eq(ICS.normalizeFeedUrl("https://evil.example.com/secret-token-123").error.includes("secret-token-123"), false, "errors never echo the path/token");

if (failures) {
  console.error(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nics tests passed");
