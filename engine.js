"use strict";
// Quiz rules, unchanged from the previous release.
const Engine = (() => {
  const clean = (s) => String(s ?? "").trim();

  // Lenient comparison form: NFKC, lowercase, punctuation noise removed.
  const norm = (s) =>
    clean(s).normalize("NFKC").toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}+\-*/=<>%#.]+/gu, " ")
      .replace(/\.+(?=\s|$)/g, "")      // trailing dots go, "3.14" stays
      .replace(/\s+/g, " ")
      .trim();

  const shuffle = (a) => {
    const b = a.slice();
    for (let i = b.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [b[i], b[j]] = [b[j], b[i]];
    }
    return b;
  };

  // Objects and arrays are not text: the desktop app reads them as empty.
  const scalar = (v) => (v === null || typeof v === "object" ? "" : v);
  const text = (v) => clean(scalar(v));
  const list = (v) => (Array.isArray(v) ? v : [v]).map(text).filter(Boolean);

  const BROKEN = "This looks like JSON but it is broken or cut off. Ask the AI to send the whole file again.";
  const NONE = 'No questions found. Use lines like "Q: ..." and "A: ...", or "term - meaning".';

  // Same order of attempts as the desktop app: JSON, lettered choices, Q:/A: lines, pairs.
  function parseReviewer(input, fallbackTitle) {
    let body = clean(input).replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
    // A reply that was cut off may never close its code block.
    const fence = /```[a-z0-9]*\s*\n([\s\S]*?)```/i.exec(body) || /```[a-z0-9]*\s*\n([\s\S]*)$/i.exec(body);
    if (fence) body = clean(fence[1]);
    const meta = { title: fallbackTitle || "My reviewer", cut: false };
    let raw = [];
    if (body.startsWith("{") || body.startsWith("[")) {
      const start = body.search(/[[{]/), end = Math.max(body.lastIndexOf("}"), body.lastIndexOf("]"));
      let data;
      if (end < start) throw new Error(BROKEN);
      try { data = JSON.parse(body.slice(start, end + 1)); }
      catch (e) {
        // A very long reviewer can make the AI stop partway. Keep every question that arrived whole.
        const whole = salvage(body.slice(start));
        if (!whole) throw new Error(BROKEN + " (" + e.message + ")");
        let title = /"title"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(body)?.[1];
        try { title = JSON.parse(title); } catch { title = ""; }
        data = { items: whole, title };
        meta.cut = true;
      }
      if (Array.isArray(data)) data = { items: data };
      raw = [...(Array.isArray(data.items) ? data.items : []), ...(Array.isArray(data.questions) ? data.questions : [])];
      meta.title = text(data.title) || meta.title;
    } else {
      const lines = body.split("\n");
      for (const f of [Reader.parseChoices, Reader.parseQA, Reader.parsePairs]) {
        raw = f(lines, meta);
        if (raw.length) break;
      }
    }
    const { items, problems } = buildItems(raw);
    if (!items.length) throw new Error(NONE);
    return { title: text(meta.title) || "My reviewer", items, problems, cut: meta.cut };
  }

  // The complete { ... } objects inside the "items" (or "questions") list of JSON that may stop anywhere.
  function salvage(src) {
    const at = src.search(/"(?:items|questions)"\s*:\s*\[/);
    let i = at >= 0 ? src.indexOf("[", at) : src[0] === "[" ? 0 : -1;
    if (i < 0) return null;
    const out = [];
    let depth = 0, inStr = false, esc = false, from = -1;
    for (i++; i < src.length; i++) {
      const c = src[i];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{") { if (depth++ === 0) from = i; }
      else if (c === "}") {
        if (--depth === 0 && from >= 0) { try { out.push(JSON.parse(src.slice(from, i + 1))); } catch { /* skip it */ } from = -1; }
        if (depth < 0) break;
      } else if (c === "]" && depth === 0) break;
    }
    return out.length ? out : null;
  }

  function buildItems(raw, saved = false) {
    const items = [], problems = [], seen = new Set();
    raw.forEach((r, i) => {
      r = r && typeof r === "object" ? r : {};
      const question = text(r.question), answer = text(r.answer);
      if (!question || !answer) { problems.push(`Item ${i + 1} skipped: missing question or answer.`); return; }
      // Saved data keeps its own id, so progress made on the PC still matches.
      const id = (saved && typeof r.id === "string" && r.id) || norm(question) + "|" + norm(answer);
      if (seen.has(id) || items.length >= 5000) { problems.push(`Item ${i + 1} skipped: duplicate.`); return; }
      seen.add(id);
      const accept = list(r.accept);
      const right = new Set([answer, ...accept].map(norm));
      items.push({
        ...(saved ? r : {}), id, question, answer, accept,
        wrong: list(r.wrong).filter((w) => !right.has(norm(w))),
        variants: list(r.variants),
        explanation: text(r.explanation),
      });
    });
    return { items, problems };
  }

  const isTF = (s) => { const n = norm(s); return n === "true" || n === "false"; };
  const tfWord = (s) => (norm(s) === "true" ? "True" : "False");

  function distractors(item, all) {
    if (isTF(item.answer)) return [norm(item.answer) === "true" ? "False" : "True"];
    const used = new Set([item.answer, ...item.accept].map(norm));
    const out = [];
    const take = (pool) => {
      for (const w of shuffle(pool)) {
        if (out.length >= 3) return;
        const n = norm(w);
        if (!used.has(n)) { used.add(n); out.push(w); }
      }
    };
    take(item.wrong);                                         // the item's own wrong choices first
    if (out.length < 3) take(all.map((x) => x.answer).filter((a) => !isTF(a)));
    return out;
  }

  function makeQuestion(item, all, types) {
    const prompt = shuffle([item.question, ...item.variants])[0];
    let type = shuffle(types.length ? types : ["choice"])[0];
    const wrong = distractors(item, all);
    if (!wrong.length && type !== "typed") type = "typed";
    const q = { item, type, prompt, options: [], claim: null, correct: null,
      given: null, flagged: false, override: undefined, checked: false };
    if (type === "choice") q.options = shuffle([item.answer, ...wrong]);
    if (type === "truefalse") {
      q.options = ["True", "False"];
      if (isTF(item.answer)) q.correct = tfWord(item.answer);  // asked as written
      else if (Math.random() < 0.5) { q.claim = item.answer; q.correct = "True"; }
      else { q.claim = shuffle(wrong)[0]; q.correct = "False"; }
    }
    return q;
  }

  // Hands out items forever: every item once per round, weakest first on request.
  function makePicker(items, stats, weakFirst) {
    let queue = [], last = null;
    const need = (it) => {
      const s = stats[it.id];
      return s ? (s.wrong + 1) / (s.right + s.wrong + 2) : 0.75;
    };
    return () => {
      if (!queue.length) {
        queue = shuffle(items);
        if (weakFirst) queue.sort((a, b) => need(b) - need(a));
        if (queue.length > 1 && queue[0] === last) queue.push(queue.shift());
      }
      last = queue.shift();
      return last;
    };
  }

  const answered = (q) => q.given !== null && clean(q.given) !== "";

  function isCorrect(q) {
    if (q.override === true || q.override === false) return q.override;
    if (!answered(q)) return false;
    if (q.type === "truefalse") return q.given === q.correct;
    const g = norm(q.given);
    return [q.item.answer, ...q.item.accept].some((a) => norm(a) === g);
  }

  // The answer to show: for a plain true/false item it is the True/False word.
  const shownAnswer = (q) => (q.type === "truefalse" && q.claim === null ? q.correct : q.item.answer);

  const copyStats = (stats) =>
    Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, { ...v }]));

  function rate(stats, id, correct) {
    const s = stats[id] || (stats[id] = { right: 0, wrong: 0, streak: 0 });
    if (correct) { s.right++; s.streak++; }
    else { s.wrong++; s.streak = 0; }
  }

  // Always starts from the pre-quiz snapshot, so an override never counts twice.
  function recount(before, questions) {
    const stats = copyStats(before);
    let right = 0;
    for (const q of questions) {
      const ok = isCorrect(q);
      if (ok) right++;
      rate(stats, q.item.id, ok);
    }
    return { stats, right, percent: questions.length ? Math.round((100 * right) / questions.length) : 0 };
  }

  const mastered = (deck, it) => (deck.stats[it.id]?.streak ?? 0) >= 2;
  const masteredCount = (deck) => deck.items.filter((it) => mastered(deck, it)).length;
  const best = (deck) => (deck.history.length ? deck.history.reduce((m, h) => Math.max(m, h.percent), 0) : null);
  function accuracy(deck) {
    let r = 0, w = 0;
    for (const s of Object.values(deck.stats)) { r += s.right; w += s.wrong; }
    return r + w ? Math.round((100 * r) / (r + w)) : null;
  }
  // "mastered", "weak" (missed) or "new". Same buckets as the desktop app:
  // an item answered right once and never wrong still counts as new.
  function itemState(deck, it) {
    const s = deck.stats[it.id];
    if (!s || s.right + s.wrong === 0) return "new";
    if (s.streak >= 2) return "mastered";
    return s.wrong > 0 ? "weak" : "new";
  }
  const weakItems = (deck) => deck.items.filter((it) => itemState(deck, it) === "weak");

  /* ---------- saved data ---------- */
  const defaultOptions = () => ({ count: 10, types: ["choice"], weak: true, minutes: 0, feedback: true, weakOnly: false });
  const int = (v) => (Number.isFinite(+v) ? Math.max(0, Math.trunc(+v)) : 0);

  function cleanOptions(o) {
    const d = defaultOptions();
    if (!o || typeof o !== "object") return d;
    const types = (Array.isArray(o.types) ? o.types : []).filter((t) => ["choice", "typed", "truefalse"].includes(t));
    return {
      count: o.count === "all" || o.count === "endless" ? o.count : Math.min(10000, int(o.count)) || d.count,
      types: types.length ? [...new Set(types)] : d.types,
      weak: o.weak === undefined ? d.weak : !!o.weak,
      minutes: Math.min(600, int(o.minutes)),
      feedback: !!o.feedback,
      weakOnly: !!o.weakOnly,
    };
  }

  const newKey = () => Date.now() + "-" + Math.random();

  // Repairs anything an older, hand-edited or desktop file may leave out.
  function cleanDeck(d) {
    if (!d || typeof d !== "object" || !Array.isArray(d.items)) return null;
    const { items } = buildItems(d.items, true);
    const stats = {};
    for (const [id, s] of Object.entries(d.stats || {})) {
      if (s && typeof s === "object") stats[id] = { ...s, right: int(s.right), wrong: int(s.wrong), streak: int(s.streak) };
    }
    const history = (Array.isArray(d.history) ? d.history : [])
      .filter((h) => h && typeof h === "object")
      .map((h) => ({ ...h, when: int(h.when), percent: Math.min(100, int(h.percent)) }));
    return { ...d, title: text(d.title) || "My reviewer", key: text(d.key) || newKey(), items, stats, history };
  }

  function cleanDB(db) {
    if (!db || typeof db !== "object" || !Array.isArray(db.decks)) throw new Error("Not a quizh2b data file.");
    return {
      ...db, // fields this version does not know are kept
      decks: db.decks.map(cleanDeck).filter(Boolean),
      options: cleanOptions(db.options),
      theme: db.theme === "light" || db.theme === "dark" ? db.theme : "",
    };
  }

  // Merge a backup into what is already here without losing either side.
  function mergeDecks(current, incoming) {
    const out = current.slice();
    for (const d of incoming) {
      const i = out.findIndex((x) => x.key === d.key);
      if (i < 0) { out.push(d); continue; }
      const mine = out[i];
      const have = new Set(mine.items.map((x) => x.id));
      const stats = copyStats(mine.stats);
      for (const [id, s] of Object.entries(d.stats)) {
        const m = stats[id];
        if (!m || s.right + s.wrong > m.right + m.wrong) stats[id] = { ...s };
      }
      const byWhen = new Map([...d.history, ...mine.history].map((h) => [h.when, h]));
      out[i] = {
        ...mine, stats,
        items: [...mine.items, ...d.items.filter((x) => !have.has(x.id))],
        history: [...byWhen.values()].sort((a, b) => a.when - b.when),
      };
    }
    return out;
  }

  return { clean, norm, shuffle, list, parseReviewer, distractors, makeQuestion, makePicker, answered,
    isCorrect, shownAnswer, copyStats, rate, recount, mastered, masteredCount, best, accuracy, itemState,
    weakItems, defaultOptions, cleanOptions, cleanDB, mergeDecks, newKey };
})();

