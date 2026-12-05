"use strict";
/* Sound, confetti, Ratatouille, XP, daily goals and trophies. */
const Fun = (() => {
  /* ---- sound: synthesised, so there are no audio files ---- */
  let ctx, on = true;
  function tone(freq, at, len, type = "triangle", vol = 0.12) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + len);
  }
  const TUNES = {
    tap: [[420, 0, .05]], flip: [[300, 0, .06], [450, .05, .08]],
    right: [[660, 0, .1], [880, .09, .18]], wrong: [[220, 0, .18, "sine"], [165, .12, .25, "sine"]],
    win: [[523, 0, .15], [659, .12, .15], [784, .24, .15], [1047, .36, .4]],
    hit: [[160, 0, .1, "square"], [90, .05, .14, "square"]], coin: [[988, 0, .06], [1319, .06, .2]],
    level: [[392, 0, .12], [523, .1, .12], [659, .2, .12], [784, .3, .12], [1047, .42, .12], [784, .54, .1], [1047, .64, .5]],
  };
  function play(name, lift = 0) {
    if (!on) return;
    try {
      ctx ||= new AudioContext();
      if (ctx.state === "suspended") ctx.resume();
      for (const [f, ...rest] of TUNES[name]) tone(f * Math.pow(2, lift / 12), ...rest);
    } catch { /* no audio device */ }
  }

  /* ---- confetti: little index cards ---- */
  let bits = [], running = false;
  function confetti(count = 140) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const c = document.getElementById("fx");
    c.width = innerWidth; c.height = innerHeight;
    const colors = ["#2D3BE0", "#FFC93C", "#E8452F", "#0F8A58", "#FFFFFF"];
    for (let i = 0; i < count; i++) {
      const left = i % 2 === 0;
      bits.push({ x: left ? 0 : c.width, y: c.height * .75, vx: (left ? 1 : -1) * (3 + Math.random() * 11),
        vy: -(7 + Math.random() * 13), a: Math.random() * 6, va: Math.random() * .4 - .2, col: colors[i % 5] });
    }
    if (running) return;
    running = true;
    const g = c.getContext("2d");
    const step = () => {
      g.clearRect(0, 0, c.width, c.height);
      bits = bits.filter((p) => p.y < c.height + 30);
      for (const p of bits) {
        p.vy += .38; p.vx *= .985; p.x += p.vx; p.y += p.vy; p.a += p.va;
        g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.scale(1, Math.cos(p.a * 2));
        g.fillStyle = p.col; g.strokeStyle = "#17182B"; g.lineWidth = 1;
        g.fillRect(-6, -4, 12, 8); g.strokeRect(-6, -4, 12, 8); g.restore();
      }
      if (bits.length) requestAnimationFrame(step); else running = false;
    };
    step();
  }

  /* ---- Ratatouille, a folded study card ---- */
  const MOUTHS = { idle: "M40 66q10 8 20 0", happy: "M36 62q14 22 28 0z", sad: "M40 72q10-9 20 0", wow: "M50 62a6 8 0 1 0 .1 0z" };
  const HATS = {
    cap: `<path d="M20 18q22-24 46 0z" fill="#E8452F"/><path d="M60 14h28v7H62z" fill="#E8452F"/>`,
    party: `<path d="M42-18l18 34H24z" fill="#2D3BE0"/><circle cx="42" cy="-18" r="6" fill="#E8452F"/>`,
    phones: `<path d="M12 50V30q0-30 38-30t38 30v20" fill="none"/><rect x="2" y="40" width="14" height="24" rx="6" fill="#E8452F"/><rect x="84" y="40" width="14" height="24" rx="6" fill="#E8452F"/>`,
    grad: `<path d="M46-10l42 16-42 16L4 6z" fill="#17182B"/><path d="M80 9v22" fill="none"/>`,
    crown: `<path d="M20 16V-10l14 14 12-18 12 18 14-14v26z" fill="#F2A900"/>`,
  };
  let hat = "";
  function pip(mood = "idle", wear = hat) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "pip"; b.setAttribute("aria-label", "Ratatouille, your study buddy");
    b.innerHTML = `<svg viewBox="0 0 100 100"><g class="body">
      <path d="M14 12h56l18 18v58a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6V14a2 2 0 0 1 2-2z" fill="#FFC93C" stroke="#17182B" stroke-width="4" stroke-linejoin="round"/>
      <path d="M70 12v18h18z" fill="#fff" stroke="#17182B" stroke-width="4" stroke-linejoin="round"/>
      <g fill="#17182B"><ellipse class="eye" cx="36" cy="48" rx="5" ry="7"/><ellipse class="eye" cx="64" cy="48" rx="5" ry="7"/></g>
      <path d="${MOUTHS[mood]}" fill="${mood === "happy" || mood === "wow" ? "#17182B" : "none"}" stroke="#17182B" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><g stroke="#17182B" stroke-width="3" stroke-linejoin="round">${HATS[wear] || ""}</g></g></svg>`;
    return b;
  }

  /* ---- progress rules (XP values and titles match the previous release) ---- */
  const xpAt = (level) => 50 * level * (level - 1);
  const levelFor = (xp) => { let l = 1; while (xpAt(l + 1) <= xp) l++; return l; };
  const title = (l) => l >= 20 ? "Legend" : l >= 12 ? "Champion" : l >= 8 ? "Hotshot" : l >= 5 ? "Ace" : l >= 3 ? "Challenger" : l >= 2 ? "Cadet" : "Rookie";
  const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return day(d); };
  const streakNow = (p) => (p.lastDay === day() || p.lastDay === yesterday() ? p.dayStreak : 0);
  function touch(p) {
    if (p.lastDay === day()) return false;
    p.dayStreak = p.lastDay === yesterday() ? p.dayStreak + 1 : 1;
    p.lastDay = day();
    p.bestDayStreak = Math.max(p.bestDayStreak, p.dayStreak);
    return true;
  }

  const QUESTS = [
    { id: "right", label: "Answer 15 questions correctly", goal: 15 },
    { id: "cards", label: "Rate 10 flashcards", goal: 10 },
    { id: "quiz", label: "Finish 2 games", goal: 2 },
  ];
  const QUEST_XP = 30, QUEST_COINS = 25;
  const friendLevel = (points) => 1 + Math.floor(points / 40);
  // [id, name, how, test(counts, player, mastered, game)]
  const BADGES = [
    ["first", "First steps", "Finish your first game", (c) => c.quizzes >= 1],
    ["perfect", "Clean sheet", "100% on 5+ questions", (c) => c.perfects >= 1],
    ["combo5", "On a roll", "5 correct in a row", (c) => c.bestCombo >= 5],
    ["combo15", "Unstoppable", "15 correct in a row", (c) => c.bestCombo >= 15],
    ["streak3", "Warming up", "Study 3 days in a row", (c, p) => p.bestDayStreak >= 3],
    ["streak7", "Full week", "Study 7 days in a row", (c, p) => p.bestDayStreak >= 7],
    ["cards100", "Card shark", "Rate 100 flashcards", (c) => c.cards >= 100],
    ["master25", "Locked in", "Master 25 questions", (c, p, m) => m >= 25],
    ["level5", "Ace", "Reach level 5", (c, p) => levelFor(p.xp) >= 5],
    ["goals", "Hat trick", "Clear all daily goals", (c) => c.fullDays >= 1],
    ["boss1", "Ink slayer", "Defeat a boss", (c) => c.bosses >= 1],
    ["boss10", "Blot hunter", "Defeat 10 bosses", (c) => c.bosses >= 10],
    ["survive", "Survivor", "20 right in Survival", (c) => c.bestSurvival >= 20],
    ["blitz", "Lightning", "15 right in one Blitz", (c) => c.bestBlitz >= 15],
    ["match", "Sharp eyes", "Clear a Match with no misses", (c) => c.cleanMatch >= 1],
    ["tower", "High rise", "Reach floor 15 in Tower", (c) => c.bestTower >= 15],
    ["treasure", "Gold digger", "Find a golden card", (c) => c.golden >= 1],
    ["spinner", "Spin doctor", "Spin the wheel 10 times", (c) => c.spins >= 10],
    ["bestie", "Best friends", "Friendship level 5 with Ratatouille", (c, p, m, g) => friendLevel(g.friend) >= 5],
    ["weekly", "Mission complete", "Claim 5 weekly missions", (c) => c.claims >= 5],
    ["fashion", "Dressed up", "Buy a hat for Ratatouille", (c, p, m, g) => g.owned.length > 0],
    ["librarian", "Librarian", "Add 3 reviewers with new questions", (c) => c.adds >= 3],
    ["appetite", "Big appetite", "Feed Ratatouille 100 new questions", (c) => c.imported >= 100],
    ["gourmet", "Gourmet", "Collect 8 stamps on Ratatouille's menu", (c, p, m, g) => g.stamps.length >= 8],
    ["feast", "Full menu", "Collect every stamp on Ratatouille's menu", (c, p, m, g) => g.stamps.length >= STAMPS.length],
  ];
  // Ratatouille's menu. Feeding Ratatouille a new kind of file collects its stamp. [id, name, what Ratatouille says, what counts]
  const STAMPS = [
    ["doc", "Documents", "A document! Nice and crunchy.", "Word, OpenDocument, RTF and old .doc files"],
    ["slides", "Slides", "Slides? I love a good bullet point.", "PowerPoint, Keynote and OpenDocument slides"],
    ["sheet", "Sheets", "Spreadsheet! So many cells, so much flavour.", "Excel, CSV and other sheets"],
    ["pdf", "PDF", "A PDF. Chewy, but delicious.", "Any PDF, even scanned ones"],
    ["ebook", "Ebooks", "A whole book? Ambitious. I like it.", "EPUB, Kindle and other ebooks"],
    ["web", "Web pages", "A web page, fresh from the oven.", "HTML pages saved from the web"],
    ["notes", "Notes", "Notes! My favourite.", "Plain text, Markdown and notebooks"],
    ["subs", "Subtitles", "Subtitles. Movie night snack.", ".srt and .vtt subtitle files"],
    ["mail", "Emails", "An email. I'll read between the lines.", ".eml and other saved emails"],
    ["picture", "Pictures", "A picture. I can't read it, but your AI can.", "Photos, screenshots and scans"],
    ["audio", "Audio", "Audio? I only have paper ears. Your AI can listen.", "Lectures, voice notes and music"],
    ["video", "Video", "A video! Share it with your AI, I'll write the order.", "Recordings and video lessons"],
    ["code", "Code & data", "Code. Nerdy and nutritious.", "Source code, JSON, XML and SVG"],
    ["other", "Mystery file", "Never tasted that before!", "Zips and any format Ratatouille has never seen"],
    ["paste", "Pasted text", "A quick bite. Thanks!", "Paste text into the box or use the clipboard"],
    ["ai", "AI reply", "Fresh from the AI kitchen.", "Import a reply that your AI wrote"],
  ];
  const int = (v) => (Number.isFinite(+v) ? Math.max(0, Math.trunc(+v)) : 0);
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const ints = (v) => Object.fromEntries(Object.entries(obj(v)).map(([k, n]) => [k, int(n)]));
  const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  const COUNTS = ["quizzes", "perfects", "bestCombo", "cards", "fullDays", "bosses", "bestSurvival", "bestBlitz", "cleanMatch", "bestTower", "golden", "spins", "claims", "adds", "imported"];
  // Repairs old data and keeps anything it does not recognise.
  function clean(raw) {
    const p = obj(raw?.player), g = obj(raw?.game), d = obj(g.day), w = obj(g.week);
    const counts = ints(g.counts);
    for (const k of COUNTS) counts[k] ||= 0;
    return {
      player: { ...p, xp: int(p.xp), dayStreak: int(p.dayStreak), bestDayStreak: int(p.bestDayStreak), lastDay: typeof p.lastDay === "string" ? p.lastDay : "" },
      sound: raw?.sound !== false,
      game: {
        ...g, counts, badges: strings(g.badges),
        day: { ...d, date: String(d.date || ""), right: int(d.right), cards: int(d.cards), quiz: int(d.quiz), paid: strings(d.paid) },
        coins: int(g.coins),
        power: g.power ? ints(g.power) : { fifty: 2, shield: 1, skip: 2 },
        owned: strings(g.owned), hat: typeof g.hat === "string" ? g.hat : "", boxDay: String(g.boxDay || ""),
        tickets: g.activity ? int(g.tickets) : Math.max(2, int(g.tickets)), // a welcome gift
        friend: int(g.friend), petDay: String(g.petDay || ""), pets: int(g.pets),
        week: { key: String(w.key || ""), done: ints(w.done), claimed: strings(w.claimed) },
        activity: ints(g.activity),
        stamps: strings(g.stamps).filter((id) => STAMPS.some((x) => x[0] === id)),
      },
    };
  }
  function today(game) {
    if (game.day.date !== day()) game.day = { date: day(), right: 0, cards: 0, quiz: 0, paid: [] };
    return game.day;
  }

  return { play, confetti, pip, xpAt, levelFor, title, day, streakNow, touch, clean, today, friendLevel, QUESTS, QUEST_XP, QUEST_COINS, BADGES, STAMPS,
    setHat: (h) => { hat = h; },
    setSound: (v) => { on = v; } };
})();
