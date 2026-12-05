"use strict";
const E = Engine;
const $ = (id) => document.getElementById(id);
let db = { decks: [], options: E.defaultOptions(), theme: "", ...Fun.clean() };
const cleanAll = (raw) => ({ ...E.cleanDB(raw), ...Fun.clean(raw) });

/* ---------- DOM ---------- */
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    else if (k === "value") n.value = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...kids.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return n;
}
const ICON = {
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", target: "M12 3a9 9 0 1 0 9 9M12 8a4 4 0 1 0 4 4M12 12l8-8",
  cup: "M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1 4 3 4M17 6h3c0 3-1 4-3 4M12 14v4M8 20h8",
  spark: "M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z", gear: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3", play: "M7 5l12 7-12 7z", plus: "M12 5v14M5 12h14",
  heart: "M12 20L4 12a5 5 0 0 1 8-6 5 5 0 0 1 8 6z", bag: "M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2", stats: "M5 20v-6M12 20V4M19 20v-10",
  more: "M5 12h.01M12 12h.01M19 12h.01",
};
function icon(name, size = 22) {
  const t = document.createElement("template");
  t.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[name]}"/></svg>`;
  return t.content.firstChild;
}
const btn = (label, onclick, cls = "", props = {}) =>
  el("button", { type: "button", class: "btn " + cls, onclick, ...props }, label);
const card = (...k) => el("div", { class: "card stack" }, ...k);
const row = (...k) => el("div", { class: "row" }, ...k);
const tile = (v, label) => el("div", { class: "card tile" }, el("span", { class: "big" }, String(v)), el("span", { class: "mute small" }, label));
function bar(frac, label, cls = "") {
  const pct = Math.round(Math.max(0, Math.min(1, frac)) * 100);
  const fill = el("i");
  requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = pct + "%"; }));
  return el("div", { class: "bar " + cls, role: "progressbar", "aria-label": label, "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100 }, fill);
}
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

/* ---------- messages and dialogs ---------- */
let toastTimer;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), Math.max(2600, msg.length * 55));
}
const dialogs = [];
function dialog(build, cls = "") {
  const box = el("div", { class: "card stack dialog " + cls, role: "dialog", "aria-modal": "true", tabindex: -1 });
  const wrap = el("div", { class: "scrim", onclick: (e) => { if (e.target === wrap) close(); } }, box);
  const close = () => {
    const i = dialogs.indexOf(close);
    if (i < 0) return;
    dialogs.splice(i, 1);
    wrap.remove();
    $("shell").inert = dialogs.length > 0;
  };
  dialogs.push(close);
  box.append(...build(close).filter(Boolean));
  document.body.append(wrap);
  $("shell").inert = true;
  (box.querySelector("input,textarea") || box).focus();
  return close;
}
function confirmBox(title, message, ok, onOk, cls = "bad") {
  dialog((close) => [el("h2", {}, title), el("p", { class: "mute" }, message),
    row(btn(ok, () => { close(); onOk(); }, cls), btn("Cancel", close))]);
}
// Every change to existing content goes through here.
function guarded(then) {
  if (Platform.unlocked()) return then();
  dialog((close) => {
    const field = el("input", { type: "password", autocomplete: "off", "aria-label": "Passcode", onkeydown: (e) => { if (e.key === "Enter") go(); } });
    const err = el("div", { class: "error", role: "alert" });
    err.hidden = true;
    async function go() {
      const problem = await Platform.unlock(field.value);
      if (!problem) { close(); drawNav(); then(); return; }
      err.textContent = problem; err.hidden = false; field.select(); Fun.play("wrong");
    }
    return [el("h2", {}, "Passcode needed"), el("p", { class: "mute" }, "Changing or removing saved content is locked."),
      field, err, row(btn("Unlock", go, "primary"), btn("Cancel", close))];
  });
}
async function save() {
  const problem = await Platform.save(db);
  if (!problem) return true;
  toast(problem);
  // The host refused: show what is really stored.
  const stored = await Platform.load();
  if (stored.data) db = cleanAll(stored.data);
  render();
  return false;
}

/* ---------- rewards ---------- */
const deckBy = (key) => db.decks.find((d) => d.key === key);
const masteredTotal = () => db.decks.reduce((n, d) => n + E.masteredCount(d), 0);
const best = (k, v) => { db.game.counts[k] = Math.max(db.game.counts[k] || 0, v); };
const count = (k, n = 1) => { db.game.counts[k] = (db.game.counts[k] || 0) + n; };
function activity(n) { if (n > 0) db.game.activity[Fun.day()] = (db.game.activity[Fun.day()] || 0) + n; }
function week() {
  const t = new Date(), d = new Date(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); // ISO week, as on the PC
  const y = d.getUTCFullYear(), key = `${y}-${String(Math.ceil(((d - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7)).padStart(2, "0")}`;
  if (db.game.week.key !== key) db.game.week = { key, done: {}, claimed: [] };
  return db.game.week;
}
const weekly = (id, n) => { const w = week(); w.done[id] = (w.done[id] || 0) + n; };
function addXP(n) {
  const before = Fun.levelFor(db.player.xp);
  db.player.xp = Math.max(0, db.player.xp + n);
  const after = Fun.levelFor(db.player.xp);
  if (after > before) {
    db.game.coins += 50;
    setTimeout(() => {
      Fun.play("level"); Fun.confetti(220);
      dialog((close) => {
        const p = Fun.pip("happy"); p.classList.add("hop");
        return [p, el("h1", {}, "Level " + after), el("p", {}, `You are now a ${Fun.title(after)}. +50 coins`), btn("Keep going", close, "primary")];
      }, "party");
    }, 700);
  }
}
// Pays finished daily goals and hands out new trophies.
function settle() {
  const day = Fun.today(db.game), news = [];
  for (const q of Fun.QUESTS) {
    if (day[q.id] >= q.goal && !day.paid.includes(q.id)) {
      day.paid.push(q.id); addXP(Fun.QUEST_XP); db.game.coins += Fun.QUEST_COINS;
      news.push(`Goal done: +${Fun.QUEST_XP} XP, +${Fun.QUEST_COINS} coins`);
      if (day.paid.length === Fun.QUESTS.length) count("fullDays");
    }
  }
  const m = masteredTotal();
  for (const [id, name, , test] of Fun.BADGES) {
    if (!db.game.badges.includes(id) && test(db.game.counts, db.player, m, db.game)) { db.game.badges.push(id); news.push("Trophy: " + name); }
  }
  if (news.length) setTimeout(() => toast(news.join("  ·  ")), 400);
  drawNav();
}
function studied() { if (Fun.touch(db.player) && db.player.dayStreak > 1) toast(`${db.player.dayStreak}-day streak!`); }

/* ---------- feeding Pip ---------- */
// Every new kind of file or text Pip is fed adds a stamp to its menu. Returns what to tell the person.
function feed(kind) {
  const stamp = Fun.STAMPS.find((x) => x[0] === kind), g = db.game;
  if (!stamp) return "";
  Fun.play("coin");
  if (g.stamps.includes(kind)) return `Pip: "${stamp[2]}"`;
  g.stamps.push(kind);
  addXP(10);
  settle(); save();
  return `Pip: "${stamp[2]}"  ·  New stamp: ${stamp[1]} (${g.stamps.length}/${Fun.STAMPS.length}), +10 XP`;
}
// Bigger hauls of new questions are rarer. Questions Pip has already eaten never pay again.
const RARITY = [[200, "Legendary", 80, 2], [80, "Epic", 40, 1], [30, "Rare", 20, 0], [10, "Uncommon", 10, 0], [1, "Common", 5, 0]];
const freshCount = (items) => {
  const known = new Set(db.decks.flatMap((d) => d.items.map((x) => x.id)));
  return items.filter((x) => !known.has(x.id)).length;
};
const rarityOf = (n) => RARITY.find(([min]) => n >= min);
function payLoot(fresh) {
  const r = rarityOf(fresh);
  if (!r) return null;
  const [, name, coins, tickets] = r, xp = Math.min(60, fresh), g = db.game;
  g.coins += coins; g.tickets += tickets;
  addXP(xp);
  count("imported", fresh); count("adds");
  return { fresh, name, coins, tickets, xp };
}
function lootDialog(l) {
  Fun.play("level"); Fun.confetti(l.fresh >= 30 ? 160 : 70);
  dialog((close) => {
    const p = Fun.pip("happy"); p.classList.add("hop");
    return [p, el("h1", {}, l.name + " haul!"), el("p", {}, `${plural(l.fresh, "new question")} for Pip to chew on.`),
      row(el("span", { class: "pill" }, `+${l.coins} coins`), el("span", { class: "pill combo" }, `+${l.xp} XP`), l.tickets ? el("span", { class: "pill" }, `+${plural(l.tickets, "wheel ticket")}`) : null),
      btn("Yum", close, "primary")];
  }, "party");
}

/* ---------- navigation ---------- */
let route = { name: "home" };
const S = { quiz: null, flash: null, hunt: null, match: null, source: null, preview: null, last: null };
const SCREENS = {};
const running = () => route.name === "quiz" && S.quiz && !S.quiz.done;
function go(next) {
  const leave = () => {
    if (next.name !== "quiz" && next.name !== "results") stopQuiz();
    if (next.name !== "match") stopMatch();
    route = next; render(); scrollTo(0, 0);
  };
  if (running() && next.name !== "quiz" && next.name !== "results")
    return confirmBox("Leave this game?", "Your progress in it will be lost.", "Leave", leave);
  leave();
}
function render(animate = true) {
  if (["deck", "setup", "edit"].includes(route.name) && !deckBy(route.key)) route = { name: "home" };
  if ((route.name === "quiz" && !running()) || (route.name === "hunt" && !S.hunt) || (route.name === "match" && !S.match) ||
      (route.name === "preview" && !S.preview) || (route.name === "ai" && !S.source)) route = { name: "home" };
  document.body.classList.toggle("focus", ["quiz", "flash", "hunt", "match"].includes(route.name));
  if (route.name === "deck") S.last = route.key;
  Fun.setHat(db.game.hat);
  const screen = el("div", { class: "screen" });
  if (!animate) screen.style.animation = "none";
  SCREENS[route.name](screen, route);
  $("app").replaceChildren(screen);
  drawNav();
}
const refresh = () => { const y = scrollY; render(false); scrollTo(0, y); };
// [id, name, icon, short name for the bottom bar]
const TABS = [["home", "Library", "home"], ["arcade", "Arcade", "play"], ["add", "Add reviewer", "plus", "Add"], ["quests", "Quests & wheel", "spark", "Quests"],
  ["weak", "Weak spots", "target"], ["room", "bimbimbam room", "heart"], ["shop", "Shop", "bag"], ["trophies", "Trophies", "cup"], ["stats", "Stats", "stats"], ["settings", "Settings", "gear"]];
const MAIN_TABS = 4; // the rest sit behind "More" on a narrow screen
function drawNav() {
  const weak = db.decks.reduce((n, d) => n + E.weakItems(d).length, 0);
  const section = { deck: "home", setup: "home", quiz: "home", results: "home", flash: "home", edit: "home", match: "home", hunt: "arcade", preview: "add", ai: "add" }[route.name] || route.name;
  const at = TABS.findIndex((t) => t[0] === section);
  const tab = ([id, label, ic, short], extra = "") => el("button", { type: "button", class: "tab" + extra, "aria-current": section === id ? "page" : null, "aria-label": label,
    onclick: () => { Fun.play("tap"); go({ name: id }); } }, icon(ic), el("span", { class: "long" }, label), el("span", { class: "short" }, short || label),
    id === "weak" && weak ? el("span", { class: "count" }, String(weak)) : null);
  const more = el("button", { type: "button", class: "tab more", "aria-current": at >= MAIN_TABS ? "page" : null, "aria-label": "More tabs",
    onclick: () => dialog((close) => [el("h2", {}, "More"), el("div", { class: "moregrid" }, TABS.slice(MAIN_TABS).map(([id, label, ic]) =>
      btn([icon(ic), label], () => { close(); go({ name: id }); }, section === id ? "primary" : ""))), btn("Close", close, "flat")]) }, icon("more"), el("span", {}, "More"));
  $("nav").replaceChildren(...[
    el("div", { class: "brand" }, "quiz", el("span", {}, "h2b")),
    ...TABS.map((t, i) => tab(t, i >= MAIN_TABS ? " extra" : "")), more,
    el("div", { class: "purse foot" }, el("i", { class: "coin" }), `${db.game.coins} coins`),
    Platform.unlocked() ? el("button", { type: "button", class: "tab lockbtn", onclick: async () => { await Platform.lock(); drawNav(); toast("Locked"); } }, icon("lock"), "Lock now") : null,
  ].filter(Boolean));
}
function applyTheme() {
  const dark = db.theme ? db.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

/* ---------- import, backup ---------- */
function importText(source, fallback, intoKey) {
  if (running()) return toast("Finish the game before importing.");
  if (S.source && S.source.text !== source && !S.source.reply) S.source = null;
  const backup = parseBackup(source);
  if (backup) return offerRestore(backup);
  let parsed;
  try { parsed = E.parseReviewer(source, fallback); }
  catch { return toAI(S.source?.text === source ? S.source.files : [{ name: fallback, kind: "paste", text: source.trim() }], "There are no ready-made questions in it.", intoKey); }
  S.preview = { ...parsed, into: intoKey };
  go({ name: "preview" });
}
// For pasted or clipboard text, which has nothing to do with the last file.
function importPasted(text, title, intoKey, snack = true) {
  S.source = null;
  if (snack && text.trim() && !running()) toast(feed("paste"));
  importText(text, title, intoKey);
}
function parseBackup(source) {
  const s = String(source).replace(/^﻿/, "").trim();
  if (!s.startsWith("{")) return null;
  try { const d = JSON.parse(s); return Array.isArray(d.decks) ? cleanAll(d) : null; } catch { return null; }
}
function offerRestore(incoming) {
  if (!incoming.decks.length) return toast("That backup has no reviewers in it.");
  guarded(() => confirmBox("Restore backup?", `Adds ${plural(incoming.decks.length, "reviewer")} to what you already have. Nothing is removed.`, "Merge", async () => {
    db.decks = E.mergeDecks(db.decks, incoming.decks);
    if (incoming.player.xp > db.player.xp) db.player = incoming.player;
    if (await save()) { toast("Backup merged."); go({ name: "home" }); }
  }, "primary"));
}
function chooseFile(then, many = false) {
  const input = $("file");
  input.value = "";
  input.multiple = many;
  input.onchange = () => then(many ? [...input.files] : input.files[0]);
  input.click();
}
const baseName = (n) => n.replace(/\.[^.]+$/, "");
async function readFile(f) {
  if (!f) return null;
  if (f.size > Reader.MAX) throw new Error("That file is too big (the limit is 40 MB).");
  return Reader.readDocument(f.name, new Uint8Array(await f.arrayBuffer()));
}
/* Any file, whatever it is: what kind it is, the text if it can be read here, and why not if it can't.
   Pictures, audio and video are never loaded into memory. */
const NO_TEXT = {
  picture: "That is a picture, so there is no text to read here. Your AI can read it.",
  audio: "That is audio, so there is no text to read here. Your AI can listen to it.",
  video: "That is a video, so there is no text to read here. Your AI can watch it.",
};
async function examine(f) {
  const head = new Uint8Array(await f.slice(0, 16).arrayBuffer());
  let kind = Reader.kindOf(f.name, head), text = "", why = NO_TEXT[kind] || "";
  if (!why) {
    try { text = (await readFile(f)).trim(); if (!text) why = "There is no readable text in that file."; }
    catch (e) { why = e.message || "That file could not be read."; }
  }
  if (kind === "other" && text) kind = "notes";
  return { name: f.name, kind, text, why };
}
async function openFile(f, intoKey) {
  if (!f) return;
  if (running()) return toast("Finish the game before importing.");
  toast("Reading " + f.name + "…");
  const info = await examine(f);
  const treat = feed(info.kind);
  if (!info.text) { toast(treat); return toAI([info], info.why, intoKey); }
  S.source = { name: f.name, title: baseName(f.name), text: info.text, files: [info] };
  toast(treat);
  importText(info.text, baseName(f.name), intoKey);
}
// Several files at once always go to the AI as one prompt.
async function convertFiles(list, intoKey) {
  if (!list.length) return;
  if (running()) return toast("Finish the game before importing.");
  toast(list.length > 1 ? `Reading ${list.length} files…` : "Reading " + list[0].name + "…");
  const infos = [];
  for (const f of list) infos.push(await examine(f));
  const treats = [...new Set(infos.map((i) => i.kind))].map(feed);
  toast(treats[0]);
  toAI(infos, "Your AI will write the questions.", intoKey);
}
async function fromClipboard(key) {
  let t = "";
  try { t = await navigator.clipboard.readText(); } catch { /* denied */ }
  if (t.trim()) return importPasted(t, "My reviewer", key);
  go({ name: "add", key });
  toast("Paste into the box instead.");
}
async function saveFile(name, data) {
  const file = new File([JSON.stringify(data, null, 2)], name, { type: "application/json" });
  if (/iP(hone|ad|od)/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const url = URL.createObjectURL(file);
  const a = el("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast("Saved " + name);
}
const safeName = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().slice(0, 80) || "reviewer";

/* ---------- library ---------- */
function openBox() {
  const g = db.game;
  if (g.boxDay === Fun.day()) return toast("Come back tomorrow for the next box.");
  g.boxDay = Fun.day();
  let prize;
  switch (Math.floor(Math.random() * 5)) {
    case 0: g.power.fifty = (g.power.fifty || 0) + 2; prize = "Two 50/50 cards"; break;
    case 1: g.power.shield = (g.power.shield || 0) + 1; prize = "One Shield"; break;
    case 2: g.power.skip = (g.power.skip || 0) + 2; prize = "Two Skips"; break;
    case 3: g.coins += 120; prize = "Jackpot: 120 coins"; break;
    default: { const n = 30 + Math.floor(Math.random() * 40); g.coins += n; prize = n + " coins"; }
  }
  Fun.play("level"); Fun.confetti(150); save(); refresh();
  dialog((close) => { const p = Fun.pip("happy"); p.classList.add("hop"); return [p, el("h1", {}, "Mystery box"), el("p", {}, prize + "!"), btn("Nice", close, "primary")]; }, "party");
}

SCREENS.home = (root) => {
  const p = db.player, level = Fun.levelFor(p.xp), from = Fun.xpAt(level), to = Fun.xpAt(level + 1);
  const streak = Fun.streakNow(p), h = new Date().getHours();
  const buddy = Fun.pip(streak ? "happy" : "idle");
  const LINES = ["Poke me again and I'll quiz YOU.", "Five questions. That's all I ask.", "Missed ones are just not-yet ones.", "I folded my own corner. Impressed?", "The Blot has been talking. Go shut it up.", "Water first, then one more round."];
  buddy.onclick = () => { buddy.classList.remove("hop"); void buddy.offsetWidth; buddy.classList.add("hop"); Fun.play("flip", Math.random() * 7); toast(LINES[Math.floor(Math.random() * LINES.length)]); };
  root.append(el("h1", {}, h < 12 ? "Good morning." : h < 18 ? "Good afternoon." : "Good evening."),
    el("div", { class: "card hero" }, buddy,
      el("div", { class: "stack" }, el("h2", {}, `Level ${level} · ${Fun.title(level)}`), bar((p.xp - from) / (to - from), "Experience", "xp"),
        el("span", { class: "small" }, `${p.xp - from} / ${to - from} XP to level ${level + 1}`)),
      el("div", { class: "streak" }, el("span", { class: "big" }, String(streak)), el("span", { class: "small" }, "day streak"))),
    el("div", { class: "purse narrow" }, el("i", { class: "coin" }), `${db.game.coins} coins`));

  if (db.game.boxDay !== Fun.day())
    root.append(el("div", { class: "card box row spread" }, el("b", {}, "Your daily mystery box is waiting"), btn("Open it", openBox, "primary")));

  const day = Fun.today(db.game);
  if (db.decks.length) root.append(card(el("h2", {}, "Today's goals"), Fun.QUESTS.map((q) => {
    const n = Math.min(day[q.id], q.goal), done = n >= q.goal;
    return el("div", { class: "quest" + (done ? " done" : "") }, el("span", {}, q.label),
      el("b", {}, done ? "Done" : `${n}/${q.goal} · +${Fun.QUEST_XP} XP`), bar(n / q.goal, q.label));
  })));

  if (db.decks.length) root.append(el("div", { class: "grid2" }, db.decks.map((d) => {
    const m = E.masteredCount(d), top = E.best(d);
    return el("div", { class: "card deck" },
      el("h2", { tabindex: 0, role: "link", onclick: () => go({ name: "deck", key: d.key }), onkeydown: (e) => { if (e.key === "Enter") go({ name: "deck", key: d.key }); } }, d.title),
      el("span", { class: "mute small" }, `${plural(d.items.length, "item")} · ${m} mastered` + (top === null ? "" : ` · best ${top}%`)),
      bar(m / Math.max(1, d.items.length), "Mastery"),
      row(btn("Play", () => go({ name: "deck", key: d.key }), "primary"), btn("Cards", () => startFlash(d, d.items))));
  })));
  else root.append(card(el("h2", {}, "Your shelf is empty"), el("p", { class: "mute" }, "Add a document or notes, or try the five-question sample first."),
    row(btn("Try the sample", () => importPasted(SAMPLE, "Sample", undefined, false), "sun"), btn("Add a reviewer", () => go({ name: "add" }), "primary"))));
};

async function copyText(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch {
    dialog((close) => {
      const area = el("textarea", { readonly: true, rows: 10, value: text, "aria-label": "Text to copy" });
      setTimeout(() => area.select(), 50);
      return [el("h2", {}, "Copy this"), el("p", { class: "mute small" }, "Select all of it and copy."), area, btn("Close", close, "primary")];
    });
  }
}

const PIP_LINES = ["Feed me anything: documents, slides, pictures, audio…", "Long files are fine. I never cut them into pieces.", "Pictures and audio go to your AI. I write it the instructions.",
  "Every new kind of file earns a stamp. I'm collecting them all.", "Tap a stamp below to see what counts."];
SCREENS.add = (root, r) => {
  const into = r.key && deckBy(r.key);
  const area = el("textarea", { rows: 8, "aria-label": "Reviewer text", spellcheck: "false", value: r.draft || "",
    placeholder: "Q: What is the capital of Japan?\nA: Tokyo", oninput: () => { r.draft = area.value; } });
  const got = db.game.stamps, total = Fun.STAMPS.length, missing = Fun.STAMPS.find((x) => !got.includes(x[0]));
  const buddy = Fun.pip("idle"), say = el("div", { class: "say", role: "status" },
    missing ? `I have never tasted ${missing[1]}. Feed me some?` : "I'm full! You have filled my whole menu.");
  let at = 0;
  buddy.onclick = () => {
    buddy.classList.remove("hop"); void buddy.offsetWidth; buddy.classList.add("hop");
    Fun.play("flip", Math.random() * 7);
    say.textContent = PIP_LINES[at++ % PIP_LINES.length];
  };
  root.append(into ? row(btn("‹ Back", () => go({ name: "deck", key: r.key }), "flat")) : "",
    el("h1", {}, into ? `Add to ${into.title}` : "Add a reviewer"),
    el("p", { class: "mute" }, "Choose any file. Documents, slides, sheets, PDF, ebooks, web pages, notes, subtitles, emails and more are read on this phone. Pictures, audio, video, scans and anything else become a ready-made prompt for your AI chat. Nothing is ever split into parts."),
    el("div", { class: "card feed" }, buddy, say),
    row(btn("Choose a file", () => chooseFile((f) => openFile(f, r.key)), "primary"), btn("Use clipboard", () => fromClipboard(r.key), "sun")),
    row(btn("Convert files with AI", () => chooseFile((list) => convertFiles(list, r.key), true)), btn("Copy AI instructions", () => copyText(AI_PROMPT, "Instructions copied"))),
    card(el("h2", {}, "Or paste"), area, row(btn("Import", () => importPasted(area.value, "My reviewer", r.key), "primary"))),
    card(el("div", { class: "row spread" }, el("h2", {}, "Pip's menu"), el("span", { class: "pill" + (got.length === total ? " combo" : "") }, `${got.length}/${total}`)),
      el("p", { class: "mute small" }, "Feed Pip a new kind of file to collect its stamp. Each stamp is +10 XP, and a full menu is a trophy."),
      bar(got.length / total, "Stamps collected", "xp"),
      el("div", { class: "snacks" }, Fun.STAMPS.map(([id, name, , hint]) => {
        const have = got.includes(id);
        return el("button", { type: "button", class: "snack" + (have ? " got" : ""), "aria-label": `${name}, ${have ? "collected" : "not collected yet"}. ${hint}`,
          onclick: () => { Fun.play("tap"); toast(`${name}: ${hint}.`); } }, have ? "✓ " + name : name);
      }))));
};

SCREENS.preview = (root) => {
  const p = S.preview;
  const target = deckBy(p.into || S.last);
  const done = (d, l, msg = "Added. Have fun!") => {
    S.preview = null; S.last = d.key; S.source = null;
    go({ name: "deck", key: d.key });
    if (l) lootDialog(l); else { Fun.play("coin"); toast(msg); }
  };
  const asNew = btn("Add as new reviewer", () => {
    const l = payLoot(freshCount(p.items));
    const d = { title: p.title, items: p.items, key: E.newKey(), stats: {}, history: [] };
    db.decks.unshift(d); settle(); save(); done(d, l);
  }, p.into ? "" : "primary");
  const toOld = target ? btn("Add to " + target.title, () => guarded(() => {
    const have = new Set(target.items.map((x) => x.id));
    const fresh = p.items.filter((x) => !have.has(x.id));
    const l = payLoot(freshCount(fresh));
    target.items.push(...fresh); settle(); save();
    done(target, l, fresh.length ? `Added ${plural(fresh.length, "new question")}.` : "Nothing new to add.");
  }), p.into ? "primary" : "") : null;
  const s = S.source, fresh = freshCount(p.items), r = rarityOf(fresh);
  root.append(el("h1", {}, "Check before adding"),
    el("p", { class: "mute" }, `Found ${plural(p.items.length, "question")} in "${p.title}".` + (p.problems.length ? ` Skipped ${p.problems.length} duplicates or incomplete ones.` : "")),
    p.cut ? el("p", { class: "error" }, "The AI's reply was cut off, so only the questions that arrived whole are here. Add them, then ask your AI for the rest and use Add items.") : "",
    el("div", { class: "card loot" }, el("b", { class: "big rarity r" + (r ? RARITY.indexOf(r) : "x") }, r ? r[1] : "Already eaten"),
      el("span", { class: "small" }, r ? `${plural(fresh, "new question")}. Adding pays +${r[2]} coins, +${Math.min(60, fresh)} XP` + (r[3] ? `, +${plural(r[3], "wheel ticket")}` : "") + "."
        : "Pip has seen all of these already, so no loot this time.")),
    row(p.into ? [toOld, asNew] : [asNew, toOld], s ? btn("Looks wrong? Use AI", () => toAI(s.files, "Let your AI read it properly.", p.into), "sun") : null,
      btn("Cancel", () => go({ name: "home" }), "flat")),
    card(p.items.slice(0, 25).map((it) => el("div", { class: "qrow" }, el("i"), el("div", {}, it.question, el("div", { class: "mute" }, it.answer)), el("span"))),
      p.items.length > 25 ? el("p", { class: "mute small" }, `and ${p.items.length - 25} more`) : null));
};

/* ---------- one reviewer ---------- */
SCREENS.deck = (root, r) => {
  const d = deckBy(r.key), m = E.masteredCount(d), acc = E.accuracy(d), best = E.best(d), weak = E.weakItems(d);
  const pct = (v) => (v === null ? "–" : v + "%");
  root.append(row(btn("‹ Library", () => go({ name: "home" }), "flat")), el("h1", {}, d.title),
    el("div", { class: "tiles" }, tile(d.items.length, "Questions"), tile(pct(Math.round(100 * m / Math.max(1, d.items.length))), "Mastered"),
      tile(pct(acc), "Accuracy"), tile(pct(best), "Best score")),
    el("h2", {}, "Pick a game"), gameGrid([
      ["Classic quiz", "Your rules, your pace", "blue", () => go({ name: "setup", key: d.key })],
      ["Boss battle", "Right answers damage the Blot", "violet", () => quick(d, "boss")],
      ["Survival", "Three hearts. How far?", "red", () => quick(d, "survival")],
      ["60s Blitz", "As many as you can", "brown", () => quick(d, "blitz")],
      ["Match-up", "Pair questions and answers", "green", () => startMatch(d)],
      ["Flashcards", "Flip and rate yourself", "teal", () => startFlash(d, d.items)],
    ]),
    row(btn(`Study missed (${weak.length})`, () => startFlash(d, weak), "sun", { disabled: !weak.length }),
      btn("Export", () => saveFile(safeName(d.title) + ".json", { format: "quizh2b", version: 1, title: d.title, items: d.items.map(({ id, ...x }) => x) }))));
  const hist = d.history.slice(-16);
  root.append(card(el("h2", {}, "Recent scores"), hist.length
    ? el("div", { class: "chart", role: "img", "aria-label": hist.map((h) => h.percent + "%").join(", ") }, hist.map((h) => {
        const i = el("i", { class: h.percent >= 80 ? "hi" : h.percent < 50 ? "lo" : "", title: h.percent + "%" });
        i.style.height = Math.max(4, h.percent) + "%";
        return i;
      }))
    : el("p", { class: "mute small" }, "Take a quiz and your scores show up here.")));
  root.append(card(el("h2", {}, "Manage"), el("p", { class: "mute small" }, "These need the passcode."), row(
    btn("Edit questions", () => guarded(() => go({ name: "edit", key: d.key }))),
    btn("Add items", () => guarded(() => go({ name: "add", key: d.key }))),
    btn("Rename", () => guarded(() => dialog((close) => {
      const f = el("input", { type: "text", value: d.title, "aria-label": "New name" });
      return [el("h2", {}, "Rename reviewer"), f, row(btn("Save", () => { if (E.clean(f.value)) { d.title = E.clean(f.value); save(); close(); refresh(); } }, "primary"), btn("Cancel", close))];
    }))),
    btn("Reset progress", () => guarded(() => confirmBox("Reset progress?", "Mastery and scores for this reviewer are cleared. Questions stay.", "Reset",
      () => { d.stats = {}; d.history = []; save(); refresh(); }))),
    btn("Delete", () => guarded(() => confirmBox(`Delete "${d.title}"?`, "The reviewer and its progress are removed.", "Delete",
      () => { db.decks = db.decks.filter((x) => x !== d); save(); go({ name: "home" }); })), "bad"))));
  root.append(card(el("h2", {}, "Questions"), d.items.map((it) =>
    el("div", { class: "qrow " + E.itemState(d, it) }, el("i"), el("div", {}, it.question, el("div", { class: "mute" }, it.answer)), el("span")))));
};

SCREENS.edit = (root, r) => {
  const d = deckBy(r.key);
  const open = (it) => guarded(() => dialog((close) => {
    const field = (label, value, rows) => {
      const f = el("textarea", { rows, value, "aria-label": label });
      return [el("label", {}, label, f), f];
    };
    const [ql, q] = field("Question", it.question, 3), [al, a] = field("Answer", it.answer, 2);
    const [cl, c] = field("Also accept (one per line)", it.accept.join("\n"), 2), [wl, w] = field("Wrong choices (one per line)", it.wrong.join("\n"), 3);
    const [xl, x] = field("Explanation", it.explanation, 2);
    return [el("h2", {}, "Edit question"), ql, al, cl, wl, xl, row(btn("Save", () => {
      const lines = (f) => f.value.split("\n").map(E.clean).filter(Boolean);
      let next;
      try {
        next = E.parseReviewer(JSON.stringify({ items: [{ question: q.value, answer: a.value, accept: lines(c), wrong: lines(w), variants: it.variants, explanation: x.value }] })).items[0];
      } catch { return toast("A question and an answer are both needed."); }
      if (d.items.some((o) => o !== it && o.id === next.id)) return toast("That question already exists.");
      if (next.id !== it.id && d.stats[it.id]) { d.stats[next.id] = d.stats[it.id]; delete d.stats[it.id]; }
      d.items[d.items.indexOf(it)] = next;
      save(); close(); refresh();
    }, "primary"), btn("Cancel", close))];
  }));
  root.append(row(btn("‹ Back", () => go({ name: "deck", key: d.key }), "flat")), el("h1", {}, "Edit questions"),
    card(d.items.map((it) => el("div", { class: "qrow" }, el("i"), el("div", {}, it.question, el("div", { class: "mute" }, it.answer)),
      row(btn("Edit", () => open(it)), btn("Delete", () => guarded(() => confirmBox("Delete this question?", it.question, "Delete", () => {
        d.items = d.items.filter((o) => o !== it); delete d.stats[it.id]; save(); refresh();
      })), "bad", { disabled: d.items.length < 2 }))))));
};

/* ---------- quiz ---------- */
SCREENS.setup = (root, r) => {
  const d = deckBy(r.key);
  const o = (r.opt ||= E.cleanOptions(db.options));
  const choose = (label, on, fn) => btn(label, () => { fn(); Fun.play("tap"); refresh(); }, "", { "aria-pressed": String(on) });
  const num = (value, label, fn) => el("input", { type: "number", min: 0, max: 10000, value: String(value), "aria-label": label, oninput: (e) => fn(Math.max(0, Math.trunc(+e.target.value) || 0)) });
  root.append(row(btn("‹ Back", () => go({ name: "deck", key: d.key }), "flat")), el("h1", {}, d.title),
    card(el("h2", {}, "How many?"), row([10, 20, 50, 100, "all", "endless"].map((v) =>
      choose(v === "all" ? `All (${d.items.length})` : v === "endless" ? "Endless" : String(v), o.count === v, () => { o.count = v; }))),
      el("label", {}, "Custom number", num(typeof o.count === "number" ? o.count : "", "Custom number", (n) => { if (n) o.count = Math.min(n, 10000); }))),
    card(el("h2", {}, "Question types"), row([["choice", "Multiple choice"], ["typed", "Type the answer"], ["truefalse", "True or false"]].map(([id, label]) =>
      choose(label, o.types.includes(id), () => {
        if (!o.types.includes(id)) o.types = [...o.types, id];
        else if (o.types.length > 1) o.types = o.types.filter((t) => t !== id);
      })))),
    card(el("h2", {}, "Options"), row(
      choose("Missed ones first", o.weak, () => { o.weak = !o.weak; }),
      choose("Check as I go (builds combos)", o.feedback, () => { o.feedback = !o.feedback; }),
      choose("Skip mastered", o.weakOnly, () => { o.weakOnly = !o.weakOnly; })),
      el("label", {}, "Time limit in minutes (0 = none)", num(o.minutes, "Minutes", (n) => { o.minutes = Math.min(600, n); }))),
   
    row(btn("Start quiz", () => {
      const pool = o.weakOnly ? d.items.filter((it) => !E.mastered(d, it)) : d.items;
      if (!pool.length) return toast("You've mastered everything here. Turn off Skip mastered.");
      db.options = { ...o, types: [...o.types] };
      save(); startQuiz(d, pool, db.options);
    }, "primary")));
};
const NAMES = { classic: "Classic", boss: "Boss battle", survival: "Survival", blitz: "Blitz", tower: "Tower climb" };
const hasLives = (z) => z.mode === "boss" || z.mode === "survival" || z.mode === "tower";
const quick = (deck, mode) => startQuiz(deck, deck.items, { types: ["choice"], weak: true, count: 10, minutes: 0 }, mode);
function startQuiz(deck, pool, opt, mode = "classic") {
  if (!pool.length) return toast("There is nothing to play here yet.");
  stopQuiz();
  const classic = mode === "classic";
  const types = mode === "boss" ? ["choice", "truefalse"] : classic ? opt.types : ["choice", "truefalse"];
  const endless = !classic || opt.count === "endless";
  const pick = E.makePicker(pool, deck.stats, opt.weak);
  const z = { key: deck.key, mode, opt: { ...opt, types }, pool, endless, at: 0, combo: 0, done: false, paid: 0,
    feedback: classic ? !!opt.feedback : true,
    lives: hasLives({ mode }) ? 3 : 0, shield: 0, floor: 0, kills: 0, boss: 0, points: 0, coins: 0,
    total: endless ? 0 : opt.count === "all" ? pool.length : opt.count,
    make: () => E.makeQuestion(pick(), deck.items, types),
    began: Date.now(), ends: mode === "blitz" ? Date.now() + 60000 : classic && opt.minutes > 0 ? Date.now() + opt.minutes * 60000 : 0 };
  z.bossMax = z.bossHP = Math.min(8, Math.max(3, pool.length));
  z.qs = endless ? [z.make()] : Array.from({ length: z.total }, z.make);
  S.quiz = z;
  if (z.ends) z.timer = setInterval(() => {
    const left = z.ends - Date.now();
    if (left <= 0) { finishQuiz(); toast("Time is up."); return; }
    const t = $("timer");
    if (t) { t.textContent = mmss(left); t.classList.toggle("low", left < 15000); }
  }, 250);
  go({ name: "quiz" });
}
function stopQuiz() { if (S.quiz) { clearInterval(S.quiz.timer); clearTimeout(S.quiz.next); S.quiz = null; } }
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const last = (z) => !z.endless && z.at === z.total - 1;
function quizGo(to) {
  const z = S.quiz;
  if (to < 0 || (!z.endless && to >= z.total)) return;
  clearTimeout(z.next);
  while (z.qs.length <= to) z.qs.push(z.make());
  z.at = to; render(); scrollTo(0, 0);
  $("typed")?.focus();
}
// Moves a game on after the answer has been shown. Waits while a dialog is open.
function autoNext(wait) {
  const z = S.quiz;
  clearTimeout(z.next);
  z.next = setTimeout(() => {
    if (S.quiz !== z || z.done) return;
    if (dialogs.length) return autoNext(500);
    advance();
  }, wait);
}
function advance() {
  const z = S.quiz;
  if (hasLives(z) && z.lives <= 0) return finishQuiz();
  if (last(z)) return submitQuiz();
  quizGo(z.at + 1);
}
// Locks an answer and applies what the current mode does with it.
function lock(q) {
  const z = S.quiz;
  if (!z.feedback || q.checked || !E.answered(q)) return false;
  q.checked = true;
  const ok = E.isCorrect(q);
  if (ok) {
    z.combo++;
    best("bestCombo", z.combo);
    Fun.play("right", Math.min(z.combo - 1, 12));
    z.points += 100 + 20 * Math.min(z.combo - 1, 10);
    if (z.combo % 5 === 0) { Fun.confetti(60); toast(`${z.combo} in a row!`); }
    if (z.mode === "boss") {
      let hit = 1;
      if (z.combo >= 3) { hit = 2; toast("Critical hit!"); }
      z.bossHP -= hit; z.hurt = true;
      Fun.play("hit");
      if (z.bossHP <= 0) {
        z.kills++; z.boss++; z.bossMax += 2; z.bossHP = z.bossMax; z.coins += 30;
        count("bosses"); weekly("bosses", 1);
        z.lives = Math.min(3, z.lives + 1);
        Fun.confetti(140); Fun.play("win"); toast("Boss defeated! +30 coins, +1 heart");
      }
    }
    if (z.mode === "tower") {
      z.floor++;
      best("bestTower", z.floor);
      if (z.floor % 5 === 0) towerReward();
    }
  } else {
    z.combo = 0;
    Fun.play("wrong");
    if (hasLives(z)) {
      if (z.shield > 0) { z.shield--; toast("Your shield took the hit."); } else z.lives--;
    }
    if (z.mode === "blitz") { z.ends -= 3000; toast("-3 seconds"); }
  }
  refresh();
  if (z.mode !== "classic") autoNext(ok ? 800 : 1800);
  return true;
}
function towerReward() {
  const z = S.quiz;
  Fun.confetti(90); Fun.play("win");
  dialog((close) => [el("h2", {}, `Floor ${z.floor}!`), el("p", { class: "mute" }, "Pick one reward and keep climbing."),
    btn("One more heart", () => { z.lives = Math.min(5, z.lives + 1); close(); refresh(); }, "bad"),
    btn("A shield", () => { z.shield++; close(); refresh(); }, "primary"),
    btn("40 coins", () => { z.coins += 40; close(); }, "sun")]);
}
function power(kind) {
  const z = S.quiz, q = z.qs[z.at];
  if (!(db.game.power[kind] > 0) || q.checked) return toast("None left. Get more in the Shop.");
  if (kind === "fifty") {
    const wrong = q.options.map((o, i) => i).filter((i) => q.options[i] !== rightOf(q) && !q.hidden?.[i]);
    if (q.options.length < 3 || wrong.length < 2) return toast("50/50 needs three or more choices.");
    q.hidden ||= {};
    for (const i of E.shuffle(wrong).slice(0, Math.ceil(wrong.length / 2))) q.hidden[i] = true;
  } else if (kind === "shield") z.shield++;
  else z.qs[z.at] = z.make();
  db.game.power[kind]--;
  Fun.play("coin"); save(); refresh();
}
const rightOf = (q) => (q.type === "truefalse" ? q.correct : q.item.answer);
function pickOption(i) {
  const z = S.quiz, q = z.qs[z.at];
  if (q.type === "typed" || q.checked || i < 0 || i >= q.options.length || q.hidden?.[i]) return;
  q.given = q.options[i];
  if (!lock(q)) { Fun.play("tap"); refresh(); }
}
function enterKey() {
  const z = S.quiz;
  if (lock(z.qs[z.at])) return;
  if (z.mode !== "classic") { if (z.qs[z.at].checked) advance(); return; }
  if (last(z)) submitQuiz(); else quizGo(z.at + 1);
}
function submitQuiz() {
  const z = S.quiz;
  const blank = z.endless ? 0 : z.qs.filter((q) => !E.answered(q)).length;
  if (blank) confirmBox("Finish now?", `${plural(blank, "question")} without an answer will count as wrong.`, "Finish", finishQuiz, "primary");
  else finishQuiz();
}
function finishQuiz() {
  const z = S.quiz;
  if (!z || z.done) return;
  const deck = deckBy(z.key);
  if (!deck) return;
  while (dialogs.length) dialogs[0]();
  z.done = true;
  clearInterval(z.timer); clearTimeout(z.next);
  z.elapsed = Date.now() - z.began;
  if (z.endless) z.qs = z.qs.filter(E.answered);
  z.before = E.copyStats(deck.stats);
  if (z.qs.length && z.mode === "classic") { z.record = { when: Date.now(), percent: 0 }; deck.history.push(z.record); }
  score();
  const answered = z.qs.filter(E.answered).length;
  if (answered) {
    const day = Fun.today(db.game);
    day.quiz++; day.right += z.right;
    count("quizzes");
    if (z.percent === 100 && z.qs.length >= 5) count("perfects");
    studied();
    z.coins += 2 * z.right;
    activity(answered);
    weekly("right", z.right);
    weekly("games", 1);
    if (z.right >= 5) db.game.tickets++;
  }
  if (z.mode === "survival") best("bestSurvival", z.right);
  if (z.mode === "blitz") best("bestBlitz", z.right);
  db.game.coins += z.coins;
  settle(); save();
  z.fresh = true;
  go({ name: "results" });
}
// Safe to repeat after an override: always starts from the pre-quiz snapshot.
function score() {
  const z = S.quiz, deck = deckBy(z.key), res = E.recount(z.before, z.qs);
  deck.stats = res.stats;
  z.right = res.right; z.percent = res.percent;
  if (z.record) z.record.percent = res.percent;
  const ids = new Set(z.qs.map((q) => q.item.id));
  z.newly = [...ids].filter((id) => (z.before[id]?.streak ?? 0) < 2 && res.stats[id].streak >= 2).length;
  z.perfect = z.qs.length >= 5 && z.right === z.qs.length ? 25 : 0;
  const xp = 10 * z.right + 15 * z.newly + z.perfect;
  addXP(xp - z.paid);
  z.paid = xp;
}

SCREENS.quiz = (root) => {
  const z = S.quiz, q = z.qs[z.at];
  const classic = z.mode === "classic";
  root.append(el("div", { class: "row spread" },
    el("b", {}, `${NAMES[z.mode]} · question ${z.at + 1}` + (z.endless ? "" : ` of ${z.total}`)),
    row(hasLives(z) ? el("span", { class: "hearts", role: "img", "aria-label": `${z.lives} hearts left` }, "♥".repeat(Math.max(0, z.lives)) + "♡".repeat(Math.max(0, 3 - z.lives))) : null,
      z.shield ? el("span", { class: "pill" }, "Shield" + (z.shield > 1 ? " ×" + z.shield : "")) : null,
      z.mode === "tower" ? el("span", { class: "pill" }, "Floor " + z.floor) : null,
      !classic ? el("span", { class: "pill" }, z.points + " pts") : null,
      z.combo >= 2 ? el("span", { class: "pill combo" }, `Combo ×${z.combo}`) : null,
      z.ends ? el("span", { class: "pill", id: "timer" }, mmss(z.ends - Date.now())) : null,
      btn("Quit", () => go({ name: "deck", key: z.key }), "flat"))));
  if (z.mode === "boss") {
    const name = ["The Blot", "Mossy Smudge", "Red Pen Rex"][z.boss % 3] + (z.boss >= 3 ? " +" + Math.floor(z.boss / 3) : "");
    root.append(el("div", { class: "card boss" }, el("i", { class: `blot b${z.boss % 3}` + (z.hurt ? " hurt" : ""), "aria-hidden": "true" }),
      el("div", { class: "stack" }, el("h2", {}, name), bar(z.bossHP / z.bossMax, "Boss health", "foe"))));
    z.hurt = false;
  }
  if (!z.endless) root.append(bar(z.qs.filter(E.answered).length / z.total, "Answered"));
  const body = el("div", { class: "card" }, el("div", { class: "prompt" }, q.prompt));
  if (q.claim !== null) body.append(el("p", {}, "Is this the correct answer?  ", el("b", {}, q.claim)));
  if (q.type === "typed") {
    const f = el("input", { type: "text", id: "typed", value: q.given || "", readonly: q.checked, autocomplete: "off", spellcheck: "false", "aria-label": "Your answer",
      placeholder: "Type your answer", oninput: () => { q.given = f.value; },
      onkeydown: (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); enterKey(); } } });
    body.append(el("div", { class: "stack options" }, f, z.feedback && !q.checked ? btn("Check", () => { if (!lock(q)) toast("Type an answer first."); }, "sun") : null));
  } else {
    const right = q.type === "truefalse" ? q.correct : q.item.answer;
    body.append(el("div", { class: "options" }, q.options.map((o, i) => btn([el("kbd", {}, String(i + 1)), el("span", {}, o)], () => pickOption(i),
      "option" + (q.hidden?.[i] ? " gone" : "") + (!q.checked ? "" : o === right ? " right" : o === q.given ? " wrong" : ""), { "aria-pressed": String(q.given === o && !q.checked), disabled: q.checked }))));
  }
  root.append(body);
  if (!classic && !q.checked) root.append(row([["fifty", "50/50"], ["shield", "Shield"], ["skip", "Skip"]]
    .filter(([k]) => !(k === "shield" && z.mode === "blitz"))
    .map(([k, label]) => btn(`${label} (${db.game.power[k] || 0})`, () => power(k)))));
  if (q.checked) {
    const ok = E.isCorrect(q);
    root.append(el("div", { class: "card row" }, Fun.pip(ok ? "happy" : "sad"),
      el("div", {}, el("h2", {}, ok ? ["Nailed it!", "Yes!", "Correct!", "Spot on!"][z.at % 4] : "Not this time"),
        el("div", {}, "Answer: " + E.shownAnswer(q)), q.item.explanation ? el("div", { class: "mute small" }, q.item.explanation) : null)));
  }
  if (!classic) return void root.append(el("div", { class: "bottom" },
    q.checked ? btn("Next ›", advance, "primary") : null, btn("End game", finishQuiz, "sun")));
  root.append(el("div", { class: "bottom" },
    btn("‹ Prev", () => quizGo(z.at - 1), "", { disabled: z.at === 0 }),
    btn(q.flagged ? "Flagged" : "Flag", () => { q.flagged = !q.flagged; refresh(); }, "", { "aria-pressed": String(!!q.flagged) }),
    btn("All questions", () => dialog((close) => [el("h2", {}, "Jump to"), row(z.qs.map((x, i) =>
      btn((x.flagged ? "⚑ " : "") + (i + 1), () => { close(); quizGo(i); }, E.answered(x) ? "primary" : "")))])),
    last(z) ? null : btn("Next ›", () => quizGo(z.at + 1), "primary"),
    btn("Finish", submitQuiz, last(z) ? "sun" : "")));
};

SCREENS.results = (root) => {
  const z = S.quiz, deck = z && deckBy(z.key);
  if (!deck) return SCREENS.home(root);
  const p = z.percent;
  const game = { boss: [z.kills, "BOSSES DOWN"], tower: [z.floor, "FLOORS CLIMBED"], survival: [z.right, "CORRECT"], blitz: [z.right, "CORRECT"] }[z.mode];
  const num = el("div", { class: "big num" }, game ? String(game[0]) : p + "%");
  const verdict = game ? game[1] : p === 100 ? "PERFECT" : p >= 90 ? "EXCELLENT" : p >= 75 ? "STRONG" : p >= 50 ? "GETTING THERE" : "KEEP AT IT";
  const buddy = Fun.pip(p >= 75 ? "happy" : p >= 50 ? "idle" : "sad");
  if (z.fresh) {
    z.fresh = false;
    buddy.classList.add("hop");
    const start = performance.now();
    const tick = (now) => {
      const k = Math.min(1, (now - start) / 900);
      if (!game) num.textContent = Math.round(p * (1 - Math.pow(1 - k, 3))) + "%";
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    if (p >= 75) setTimeout(() => { Fun.play("win"); Fun.confetti(p === 100 ? 240 : 120); }, 850);
  }
  const missed = [...new Set(z.qs.filter((q) => !E.isCorrect(q)).map((q) => q.item))];
  root.append(el("div", { class: "card score" }, buddy, num, el("div", { class: "big stamp" }, verdict),
    el("h2", {}, `${z.right} of ${z.qs.length} correct`),
    row(el("span", { class: "pill combo" }, `+${z.paid} XP`), el("span", { class: "pill" }, `+${z.coins} coins`), z.newly ? el("span", { class: "pill" }, `${z.newly} newly mastered`) : null,
      z.perfect ? el("span", { class: "pill" }, "Perfect bonus") : null, el("span", { class: "pill" }, "Time " + mmss(z.elapsed)))),
    row(btn("Play again", () => startQuiz(deck, z.pool, z.opt, z.mode), "sun"),
      btn(`Retry missed (${missed.length})`, () => startQuiz(deck, missed, { count: "all", types: z.opt.types, feedback: true, minutes: 0 }), "primary", { disabled: !missed.length }),
      btn("Study missed", () => startFlash(deck, missed), "", { disabled: !missed.length }),
      btn("Done", () => go({ name: "deck", key: deck.key }), "flat")));
  z.qs.forEach((q, i) => {
    const ok = E.isCorrect(q);
    root.append(el("div", { class: "card stack review" + (ok ? " ok" : "") },
      el("b", {}, `${i + 1} · ${ok ? "Correct" : E.answered(q) ? "Wrong" : "No answer"}${q.flagged ? " · ⚑ flagged" : ""}`),
      el("div", { class: "prompt" }, q.prompt), q.claim !== null ? el("div", { class: "mute small" }, `Statement shown: ${q.claim}`) : null,
      el("div", {}, "Your answer: " + (E.answered(q) ? q.given : "–")), el("div", {}, "Correct answer: " + E.shownAnswer(q)),
      q.item.explanation ? el("div", { class: "mute small" }, q.item.explanation) : null,
      q.type === "typed" && E.answered(q) && z.mode === "classic" ? row(btn(ok ? "Mark as wrong" : "I was right", () => { q.override = !ok; score(); settle(); save(); refresh(); })) : null));
  });
};

/* ---------- flashcards ---------- */
function startFlash(deck, items) {
  if (!items.length) return toast("There is nothing to study yet.");
  S.flash = { key: deck.key, items: E.shuffle(items), at: 0, flipped: false, rated: new Map(), combo: 0 };
  go({ name: "flash" });
}
function flip() {
  const f = S.flash;
  if (f.at >= f.items.length) return;
  f.flipped = !f.flipped;
  Fun.play("flip");
  document.querySelector(".flip").classList.toggle("on", f.flipped);
}
function move(by) {
  const f = S.flash, to = f.at + by;
  if (to < 0 || to >= f.items.length) return;
  f.at = to; f.flipped = false; render(false);
}
function rate(got) {
  const f = S.flash, deck = deckBy(f.key);
  if (!deck || !f.flipped || f.at >= f.items.length) return;
  if (!f.rated.has(f.at)) {
    f.rated.set(f.at, got);
    E.rate(deck.stats, f.items[f.at].id, got);
    Fun.today(db.game).cards++;
    count("cards"); activity(1); weekly("cards", 1);
    if (got) { addXP(3); db.game.coins++; f.combo++; best("bestCombo", f.combo); Fun.play("right", Math.min(f.combo - 1, 12)); }
    else { f.combo = 0; Fun.play("wrong"); }
    studied(); settle(); save();
  }
  f.at++; f.flipped = false;
  if (f.at >= f.items.length) { Fun.confetti(); Fun.play("win"); }
  render(false);
}
SCREENS.flash = (root) => {
  const f = S.flash, deck = f && deckBy(f.key);
  if (!deck) return SCREENS.home(root);
  const done = f.at >= f.items.length;
  const exit = () => go({ name: "deck", key: f.key });
  root.append(el("div", { class: "row spread" }, btn("‹ Exit", exit, "flat"), f.combo >= 2 ? el("span", { class: "pill combo" }, `Combo ×${f.combo}`) : null,
    el("b", {}, done ? "Finished" : `Card ${f.at + 1} of ${f.items.length}`)), bar(f.rated.size / f.items.length, "Cards rated"));
  if (done) {
    const again = f.items.filter((_, i) => f.rated.get(i) === false);
    const buddy = Fun.pip("happy"); buddy.classList.add("hop");
    return void root.append(el("div", { class: "card score" }, buddy, el("h1", {}, "Deck complete"),
      el("p", {}, `Got it: ${f.rated.size - again.length}   Again: ${again.length}`),
      row(again.length ? btn("Review missed", () => startFlash(deck, again), "primary") : null, btn("Restart", () => startFlash(deck, f.items)), btn("Done", exit))));
  }
  const it = f.items[f.at];
  let x0 = null;
  root.append(el("div", { class: "flip" + (f.flipped ? " on" : ""), role: "button", tabindex: 0, "aria-label": "Flip card", onclick: flip,
    ontouchstart: (e) => { x0 = e.touches[0].clientX; },
    ontouchend: (e) => { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 70) { e.preventDefault(); move(dx < 0 ? 1 : -1); } } },
    el("div", { class: "flip-in" },
      el("div", { class: "card face" }, el("span", { class: "mute small" }, "QUESTION"), el("div", { class: "prompt" }, it.question), el("span", { class: "mute small" }, "Tap or press Space to flip")),
      el("div", { class: "card face back" }, el("span", { class: "mute small" }, "ANSWER"), el("div", { class: "prompt" }, it.answer), it.explanation ? el("p", { class: "mute" }, it.explanation) : null))),
    el("div", { class: "bottom" }, btn("‹", () => move(-1), "", { disabled: f.at === 0, "aria-label": "Previous card" }),
      btn("Again (1)", () => { if (!f.flipped) flip(); else rate(false); }, "bad"), btn("Flip", flip), btn("Got it (2)", () => { if (!f.flipped) flip(); else rate(true); }, "good"),
      btn("›", () => move(1), "", { disabled: f.at === f.items.length - 1, "aria-label": "Next card" })));
};

/* ---------- weak spots, trophies, settings ---------- */
SCREENS.weak = (root) => {
  root.append(el("h1", {}, "Weak spots"), el("p", { class: "mute" }, "Questions you missed and have not mastered yet. Answers stay hidden."));
  const list = db.decks.map((d) => [d, E.weakItems(d)]).filter(([, w]) => w.length);
  if (!list.length) return void root.append(el("div", { class: "card score" }, Fun.pip("happy"), el("h2", {}, "Nothing weak right now")));
  for (const [d, w] of list) root.append(card(el("h2", {}, d.title), w.map((it) => el("div", { class: "qrow weak" }, el("i"), el("div", {}, it.question), el("span"))),
    row(btn(`Quiz these ${w.length}`, () => startQuiz(d, w, { count: "all", types: ["choice"], feedback: true, weak: true, minutes: 0 }), "primary"), btn("Flashcards", () => startFlash(d, w)))));
};
SCREENS.trophies = (root) => {
  const have = db.game.badges;
  root.append(el("h1", {}, "Trophies"),
    el("div", { class: "tiles" }, tile(`${have.length}/${Fun.BADGES.length}`, "Unlocked"), tile(db.player.xp, "Total XP"), tile(db.player.bestDayStreak, "Best day streak"), tile(db.game.counts.bestCombo, "Best combo")),
    el("div", { class: "badges" }, Fun.BADGES.map(([id, name, how]) => el("div", { class: "card badge" + (have.includes(id) ? "" : " locked") },
      el("span", { class: "medal" }, icon(have.includes(id) ? "cup" : "lock")), el("div", {}, el("h3", {}, name), el("div", { class: "small" }, how))))));
};
SCREENS.settings = (root) => {
  const opt = (label, on, fn) => btn(label, () => { fn(); applyTheme(); Fun.setSound(db.sound); save(); Fun.play("tap"); refresh(); }, "", { "aria-pressed": String(on) });
  root.append(el("h1", {}, "Settings"),
    card(el("h2", {}, "Look"), row([["", "Match system"], ["light", "Light"], ["dark", "Dark"]].map(([v, l]) => opt(l, db.theme === v, () => { db.theme = v; })))),
    card(el("h2", {}, "Sound"), row(opt("On", db.sound, () => { db.sound = true; }), opt("Off", !db.sound, () => { db.sound = false; }))),
    card(el("h2", {}, "Backup"), el("p", { class: "mute small" }, "A backup file works on both the PC and phone versions. Restoring needs the passcode."),
      row(btn("Back up everything", () => saveFile("quizh2b-backup.json", db), "primary", { disabled: !db.decks.length }),
        btn("Restore a backup", () => chooseFile(async (f) => {
          if (!f) return;
          let d = null;
          try { d = parseBackup(await readFile(f)); } catch { /* not readable */ }
          if (d) offerRestore(d); else toast("That is not a quizh2b backup.");
        })))));
};

/* ---------- keyboard, drop, paste ---------- */
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && dialogs.length) return dialogs[dialogs.length - 1]();
  if (dialogs.length || e.ctrlKey || e.metaKey || e.altKey || e.target.matches("input,textarea")) return;
  const onButton = e.target.matches("button");
  if (route.name === "hunt" && S.hunt) { if (/^[1-9]$/.test(e.key)) huntAnswer(+e.key - 1); }
  else if (running()) {
    if (/^[1-9]$/.test(e.key)) pickOption(+e.key - 1);
    else if (S.quiz.mode !== "classic") { if (e.key === "Enter" && !onButton) enterKey(); }
    else if (e.key === "ArrowRight") quizGo(S.quiz.at + 1);
    else if (e.key === "ArrowLeft") quizGo(S.quiz.at - 1);
    else if (e.key.toLowerCase() === "f") { const q = S.quiz.qs[S.quiz.at]; q.flagged = !q.flagged; refresh(); }
    else if (e.key === "Enter" && !onButton) enterKey();
  } else if (route.name === "flash" && S.flash) {
    if (e.key === " " && !onButton) { e.preventDefault(); flip(); }
    else if (e.key === "ArrowRight") move(1);
    else if (e.key === "ArrowLeft") move(-1);
    else if (e.key === "1") rate(false);
    else if (e.key === "2") rate(true);
  }
});
addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("drag"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("drag"); });
addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("drag");
  const files = [...e.dataTransfer.files];
  if (running() || dialogs.length || !files.length) return;
  if (files.length > 1) convertFiles(files); else openFile(files[0]);
});
addEventListener("paste", (e) => {
  if (dialogs.length || e.target.matches("input,textarea") || !["home", "add"].includes(route.name)) return;
  const t = e.clipboardData.getData("text");
  if (t.trim()) importPasted(t, "My reviewer", route.key);
});

