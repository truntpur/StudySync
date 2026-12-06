/* StudySync shared calendar helpers: ICS parser, feed URL checks, week ranges.
 * Loaded by popup.html (script tag) and background.js (importScripts).
 * Never logs anything: feed URLs are private. */
(function (root) {
  "use strict";

  const DAY = 86400000;
  const MAX_DAYS = 3700;

  const ALLOWED_HOSTS = [
    { pattern: "https://calendar.google.com/*", match: (h) => h === "calendar.google.com" },
    { pattern: "https://outlook.live.com/*", match: (h) => h === "outlook.live.com" },
    { pattern: "https://outlook.office365.com/*", match: (h) => h === "outlook.office365.com" },
    { pattern: "https://outlook.office.com/*", match: (h) => h === "outlook.office.com" },
    { pattern: "https://*.icloud.com/*", match: (h) => h === "icloud.com" || h.endsWith(".icloud.com") },
    { pattern: "https://jhu.instructure.com/*", match: (h) => h === "jhu.instructure.com" },
  ];

  const WINDOWS_TZ = {
    "Eastern Standard Time": "America/New_York",
    "Eastern Daylight Time": "America/New_York",
    "Central Standard Time": "America/Chicago",
    "Mountain Standard Time": "America/Denver",
    "US Mountain Standard Time": "America/Phoenix",
    "Pacific Standard Time": "America/Los_Angeles",
    "Alaskan Standard Time": "America/Anchorage",
    "Hawaiian Standard Time": "Pacific/Honolulu",
    "GMT Standard Time": "Europe/London",
    "W. Europe Standard Time": "Europe/Berlin",
    "Central Europe Standard Time": "Europe/Budapest",
    "Romance Standard Time": "Europe/Paris",
    "India Standard Time": "Asia/Kolkata",
    "China Standard Time": "Asia/Shanghai",
    "Tokyo Standard Time": "Asia/Tokyo",
  };

  const DOW = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

  /* ---------- feed URL checks ---------- */

  function normalizeFeedUrl(raw) {
    let s = String(raw || "").trim();
    if (!s) return { ok: false, error: "Paste the calendar link first." };
    if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, "https://");
    let u;
    try {
      u = new URL(s);
    } catch (e) {
      return { ok: false, error: "That doesn't look like a valid link." };
    }
    if (u.protocol !== "https:") {
      return { ok: false, error: "Only https:// (or webcal://) links are supported." };
    }
    const host = u.hostname.toLowerCase();
    const rule = ALLOWED_HOSTS.find((r) => r.match(host));
    if (!rule) {
      return {
        ok: false,
        error: `Unsupported calendar host (${host}). Supported: Google, Outlook, iCloud, and jhu.instructure.com.`,
      };
    }
    return { ok: true, url: s, host, pattern: rule.pattern };
  }

  function isStudySyncUid(uid) {
    return /^studysync-/i.test(String(uid || ""));
  }

  /* ---------- dates, weeks ---------- */

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function addDays(d, n) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  }
  function p2(n) {
    return String(n).padStart(2, "0");
  }
  function dayKey(d) {
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  }

  function weekRanges(now) {
    const today = startOfDay(now || new Date());
    const mondayOffset = (today.getDay() + 6) % 7;
    const thisStart = addDays(today, -mondayOffset);
    const nextStart = addDays(thisStart, 7);
    const afterNext = addDays(thisStart, 14);
    const mk = (start, nextBoundary) => ({
      start,
      end: new Date(nextBoundary.getTime() - 1),
      days: Array.from({ length: 7 }, (_, i) => addDays(start, i)),
    });
    return {
      today,
      thisWeek: mk(thisStart, nextStart),
      nextWeek: mk(nextStart, afterNext),
      window: { start: today, end: new Date(afterNext.getTime() - 1) },
    };
  }

  function eventDayKeys(ev) {
    const keys = [];
    let cur = startOfDay(new Date(ev.start));
    const lastMs = ev.end > ev.start ? ev.end - 1 : ev.start;
    const last = startOfDay(new Date(lastMs));
    for (let i = 0; cur.getTime() <= last.getTime() && i < 31; i++) {
      keys.push(dayKey(cur));
      cur = addDays(cur, 1);
    }
    return keys;
  }

  /* ---------- time zones ---------- */

  const dtfCache = new Map();
  const tzValidCache = new Map();

  function validTz(name) {
    if (tzValidCache.has(name)) return tzValidCache.get(name);
    let ok = false;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: name });
      ok = true;
    } catch (e) {
      ok = false;
    }
    tzValidCache.set(name, ok);
    return ok;
  }

  function resolveTz(raw) {
    let n = String(raw || "").trim().replace(/^"|"$/g, "");
    if (!n) return null;
    if (WINDOWS_TZ[n]) n = WINDOWS_TZ[n];
    if (/^(utc|gmt|z)$/i.test(n)) return "UTC";
    if (validTz(n)) return n;
    const segs = n.split("/");
    if (segs.length > 2) {
      const tail = segs.slice(-2).join("/");
      if (validTz(tail)) return tail;
    }
    return null;
  }

  function getDtf(tz) {
    let f = dtfCache.get(tz);
    if (!f) {
      f = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      dtfCache.set(tz, f);
    }
    return f;
  }

  function tzOffsetMs(tz, utcMs) {
    const parts = getDtf(tz).formatToParts(new Date(utcMs));
    const o = {};
    for (const p of parts) if (p.type !== "literal") o[p.type] = parseInt(p.value, 10);
    const asUtc = Date.UTC(o.year, o.month - 1, o.day, o.hour % 24, o.minute, o.second);
    return asUtc - Math.floor(utcMs / 1000) * 1000;
  }

  function zonedToUtc(y, mo, d, h, mi, s, tz) {
    const naive = Date.UTC(y, mo - 1, d, h, mi, s);
    let guess = naive - tzOffsetMs(tz, naive);
    guess = naive - tzOffsetMs(tz, guess);
    return guess;
  }

  /* "naive" = wall-clock fields packed as if they were UTC */
  function fieldsOf(naive) {
    const d = new Date(naive);
    return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()];
  }
  function naiveOf(dt) {
    return Date.UTC(dt.y, dt.mo - 1, dt.d, dt.h, dt.mi, dt.s);
  }
  function toMs(kind, tz, naive) {
    if (kind === "utc") return naive;
    const f = fieldsOf(naive);
    if (kind === "zoned") return zonedToUtc(f[0], f[1], f[2], f[3], f[4], f[5], tz);
    return new Date(f[0], f[1] - 1, f[2], f[3], f[4], f[5]).getTime();
  }
  function occKey(kind, tz, naive) {
    return kind === "date" ? "d" + naive : "t" + toMs(kind, tz, naive);
  }

  /* ---------- ICS text ---------- */

  function unfold(text) {
    return String(text)
      .replace(/^\uFEFF/, "")
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .replace(/\n[ \t]/g, "")
      .split("\n");
  }

  function splitOutsideQuotes(str, sep) {
    const out = [];
    let cur = "";
    let inQ = false;
    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (c === '"') inQ = !inQ;
      if (c === sep && !inQ) {
        out.push(cur);
        cur = "";
      } else cur += c;
    }
    out.push(cur);
    return out;
  }

  function parseLine(line) {
    let inQ = false;
    let idx = -1;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') inQ = !inQ;
      else if (c === ":" && !inQ) {
        idx = i;
        break;
      }
    }
    if (idx < 0) return null;
    const parts = splitOutsideQuotes(line.slice(0, idx), ";");
    const params = {};
    for (let i = 1; i < parts.length; i++) {
      const eq = parts[i].indexOf("=");
      if (eq > 0) params[parts[i].slice(0, eq).toUpperCase()] = parts[i].slice(eq + 1).replace(/^"|"$/g, "");
    }
    return { name: parts[0].trim().toUpperCase(), params, value: line.slice(idx + 1) };
  }

  function unescapeText(s) {
    return String(s).replace(/\\([\\;,nN])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c));
  }

  function parseDateValue(value, params, base) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i.exec(String(value).trim());
    if (!m) return null;
    const y = +m[1];
    const mo = +m[2];
    const d = +m[3];
    const dateOnly = String((params && params.VALUE) || "").toUpperCase() === "DATE" || m[4] === undefined;
    if (dateOnly) return { kind: "date", y, mo, d, h: 0, mi: 0, s: 0 };
    const h = +m[4];
    const mi = +m[5];
    const s = m[6] ? +m[6] : 0;
    if (m[7]) return { kind: "utc", y, mo, d, h, mi, s };
    if (params && params.TZID) {
      const tz = resolveTz(params.TZID);
      if (tz === "UTC") return { kind: "utc", y, mo, d, h, mi, s };
      if (tz) return { kind: "zoned", tz, y, mo, d, h, mi, s };
      return { kind: "floating", tzFallback: true, y, mo, d, h, mi, s };
    }
    if (base && base.kind === "zoned") return { kind: "zoned", tz: base.tz, y, mo, d, h, mi, s };
    if (base && base.kind === "utc") return { kind: "utc", y, mo, d, h, mi, s };
    return { kind: "floating", y, mo, d, h, mi, s };
  }

  function parseDuration(v) {
    const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(String(v).trim());
    if (!m) return null;
    const ms =
      ((+m[2] || 0) * 7 * 86400 + (+m[3] || 0) * 86400 + (+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + (+m[6] || 0)) * 1000;
    return m[1] === "-" ? -ms : ms;
  }

  function parseRRule(value) {
    const rule = {};
    for (const part of String(value).split(";")) {
      const eq = part.indexOf("=");
      if (eq > 0) rule[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
    }
    return rule;
  }

  function parseByDay(v) {
    const set = new Set();
    for (const tok of String(v).split(",")) {
      const m = /([A-Z]{2})$/i.exec(tok.trim());
      if (m && DOW[m[1].toUpperCase()] !== undefined) set.add(DOW[m[1].toUpperCase()]);
    }
    return set.size ? set : null;
  }

  function collectEvents(text) {
    const events = [];
    let cur = null;
    let depth = 0;
    for (const line of unfold(text)) {
      if (!line) continue;
      const up = line.toUpperCase();
      if (!cur) {
        if (up === "BEGIN:VEVENT") {
          cur = { props: {} };
          depth = 0;
        }
        continue;
      }
      if (up.startsWith("BEGIN:")) {
        depth++;
        continue;
      }
      if (up.startsWith("END:")) {
        if (depth > 0) {
          depth--;
          continue;
        }
        if (up === "END:VEVENT") {
          events.push(cur);
          cur = null;
        }
        continue;
      }
      if (depth > 0) continue;
      const p = parseLine(line);
      if (!p) continue;
      (cur.props[p.name] = cur.props[p.name] || []).push(p);
    }
    return events;
  }

  function normalizeEvent(raw) {
    const P = raw.props;
    const first = (n) => (P[n] && P[n][0]) || null;
    const ds = first("DTSTART");
    if (!ds) return null;
    const start = parseDateValue(ds.value, ds.params, null);
    if (!start) return null;
    const uidProp = first("UID");
    const de = first("DTEND");
    const end = de ? parseDateValue(de.value, de.params, start) : null;
    const durProp = first("DURATION");
    const dur = durProp ? parseDuration(durProp.value) : null;

    const ev = {
      uid: uidProp ? uidProp.value.trim() : "",
      title: first("SUMMARY") ? unescapeText(first("SUMMARY").value).trim() : "",
      location: first("LOCATION") ? unescapeText(first("LOCATION").value).trim() : "",
      status: first("STATUS") ? first("STATUS").value.trim().toUpperCase() : "",
      start,
      spanDays: 1,
      durMs: 0,
      rrule: first("RRULE") ? parseRRule(first("RRULE").value) : null,
      exKeys: new Set(),
      recurrenceId: null,
    };
    if (!ev.title) ev.title = "(No title)";

    if (start.kind === "date") {
      if (end) ev.spanDays = Math.max(1, Math.round((naiveOf(end) - naiveOf(start)) / DAY));
      else if (dur) ev.spanDays = Math.max(1, Math.ceil(dur / DAY));
    } else {
      const startMs = toMs(start.kind, start.tz, naiveOf(start));
      if (end) ev.durMs = Math.max(0, toMs(end.kind, end.tz, naiveOf(end)) - startMs);
      else if (dur != null) ev.durMs = Math.max(0, dur);
    }

    for (const prop of P.EXDATE || []) {
      for (const v of String(prop.value).split(",")) {
        const dt = parseDateValue(v, prop.params, start);
        if (dt) ev.exKeys.add(occKey(dt.kind, dt.tz, naiveOf(dt)));
      }
    }
    const rid = first("RECURRENCE-ID");
    if (rid) {
      const dt = parseDateValue(rid.value, rid.params, start);
      if (dt) ev.recurrenceId = occKey(dt.kind, dt.tz, naiveOf(dt));
    }
    return ev;
  }

  function untilToMs(v, ev) {
    const dt = parseDateValue(v, {}, ev.start);
    if (!dt) return Infinity;
    if (dt.kind === "date") return new Date(dt.y, dt.mo - 1, dt.d, 23, 59, 59, 999).getTime();
    return toMs(dt.kind, dt.tz, naiveOf(dt));
  }

  /* DAILY / WEEKLY (INTERVAL, BYDAY, UNTIL, COUNT). Other FREQ values only yield the first occurrence. */
  function expand(ev, winEnd, keep) {
    const base = naiveOf(ev.start);
    const rule = ev.rrule;
    const kind = ev.start.kind;
    const tz = ev.start.tz;
    if (!rule) return [base];
    if (rule.FREQ !== "DAILY" && rule.FREQ !== "WEEKLY") {
      ev.unsupportedRule = true;
      return [base];
    }
    const interval = Math.max(1, parseInt(rule.INTERVAL || "1", 10) || 1);
    const count = rule.COUNT ? parseInt(rule.COUNT, 10) || Infinity : Infinity;
    const untilMs = rule.UNTIL ? untilToMs(rule.UNTIL, ev) : Infinity;
    const byday = rule.BYDAY ? parseByDay(rule.BYDAY) : null;
    const wkst = DOW[String(rule.WKST || "MO").toUpperCase()] ?? 1;
    const startDay = Math.floor(base / DAY);
    const timeOfDay = base - startDay * DAY;
    const startDow = new Date(startDay * DAY).getUTCDay();
    const weekOffset = (startDow - wkst + 7) % 7;
    const out = [];
    let n = 0;
    for (let i = 0; i <= MAX_DAYS; i++) {
      const day = startDay + i;
      const dow = new Date(day * DAY).getUTCDay();
      let match;
      if (i === 0) match = true;
      else if (rule.FREQ === "DAILY") match = i % interval === 0 && (!byday || byday.has(dow));
      else {
        const weekIdx = Math.floor((i + weekOffset) / 7);
        match = weekIdx % interval === 0 && (byday ? byday.has(dow) : dow === startDow);
      }
      if (!match) continue;
      const naive = day * DAY + timeOfDay;
      const ms = toMs(kind, tz, naive);
      if (ms > untilMs || ms > winEnd) break;
      n++;
      if (n > count) break;
      if (keep(ms)) out.push(naive);
    }
    return out;
  }

  function instance(ev, naive) {
    const kind = ev.start.kind;
    if (kind === "date") {
      const f = fieldsOf(naive + ev.spanDays * DAY);
      return {
        start: toMs("date", null, naive),
        end: new Date(f[0], f[1] - 1, f[2]).getTime(),
        allDay: true,
      };
    }
    const start = toMs(kind, ev.start.tz, naive);
    return { start, end: start + ev.durMs, allDay: false };
  }

  function parseICS(text, opts) {
    const o = opts || {};
    const winStart = o.windowStart == null ? -Infinity : o.windowStart;
    const winEnd = o.windowEnd == null ? Infinity : o.windowEnd;
    const maxEvents = o.maxEvents || 2000;
    const evs = collectEvents(text).map(normalizeEvent).filter(Boolean);
    const stats = { total: evs.length, cancelled: 0, skippedStudySync: 0, unsupportedRules: 0 };

    const overridden = new Map();
    for (const ev of evs) {
      if (ev.recurrenceId) {
        if (!overridden.has(ev.uid)) overridden.set(ev.uid, new Set());
        overridden.get(ev.uid).add(ev.recurrenceId);
      }
    }

    const out = [];
    for (const ev of evs) {
      if (o.skipStudySync !== false && isStudySyncUid(ev.uid)) {
        stats.skippedStudySync++;
        continue;
      }
      if (ev.status === "CANCELLED") {
        stats.cancelled++;
        continue;
      }
      const isOverride = !!ev.recurrenceId;
      const keep = (ms) => ms < winEnd && ms + Math.max(ev.durMs, ev.spanDays * DAY) > winStart - 1;
      const naives = isOverride ? [naiveOf(ev.start)] : expand(ev, winEnd, keep);
      if (ev.unsupportedRule) stats.unsupportedRules++;
      for (const naive of naives) {
        const key = occKey(ev.start.kind, ev.start.tz, naive);
        if (!isOverride) {
          if (ev.exKeys.has(key)) continue;
          if (ev.start.kind !== "date" && ev.exKeys.has("d" + Math.floor(naive / DAY) * DAY)) continue;
          const ov = overridden.get(ev.uid);
          if (ov && ov.has(key)) continue;
        }
        const inst = instance(ev, naive);
        const overlaps = inst.start < winEnd && (inst.end > winStart || inst.start >= winStart);
        if (!overlaps) continue;
        out.push({
          id: `${ev.uid || "noid"}@${inst.start}`,
          uid: ev.uid,
          baseUid: ev.uid,
          title: ev.title,
          location: ev.location,
          start: inst.start,
          end: inst.end,
          allDay: inst.allDay,
          source: o.source || "",
          feedId: o.feedId || "",
          tzFallback: !!ev.start.tzFallback,
        });
        if (out.length >= maxEvents) break;
      }
      if (out.length >= maxEvents) break;
    }
    out.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
    return { events: out, stats };
  }

  const api = {
    ALLOWED_HOSTS,
    normalizeFeedUrl,
    isStudySyncUid,
    parseICS,
    resolveTz,
    zonedToUtc,
    weekRanges,
    eventDayKeys,
    dayKey,
    startOfDay,
    addDays,
  };
  root.StudySyncICS = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
