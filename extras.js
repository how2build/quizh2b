"use strict";
/* Arcade, treasure hunt, match-up, quests and wheel, Ratatouille's room, shop, stats and the AI hand-off. */
const rand = (n) => Math.floor(Math.random() * n);

function gameGrid(games) {
  return el("div", { class: "games" }, games.map(([name, note, col, fn, record]) =>
    el("button", { type: "button", class: "game " + col, onclick: () => { Fun.play("tap"); fn(); } },
      el("b", { class: "big" }, name), el("span", {}, note), record ? el("em", {}, record) : null)));
}

SCREENS.arcade = (root, r) => {
  root.append(el("h1", {}, "Arcade"));
  if (!db.decks.length) return void root.append(el("p", { class: "mute" }, "Add a reviewer first, then every game here uses your own questions."),
    row(btn("Add a reviewer", () => go({ name: "add" }), "primary")));
  const d = deckBy(r.key) || db.decks[0];
  const rec = (k, unit) => `Best: ${db.game.counts[k] || 0} ${unit}`;
  root.append(el("b", { class: "mute" }, "Playing with"),
    row(db.decks.map((x) => btn(x.title, () => { r.key = x.key; Fun.play("tap"); refresh(); }, "", { "aria-pressed": String(x === d) }))),
    gameGrid([
      ["Tower climb", "A reward every 5 floors", "navy", () => quick(d, "tower"), rec("bestTower", "floors")],
      ["Treasure hunt", "Open chests, find the golden card", "gold", () => startHunt(d), rec("golden", "found")],
      ["Boss battle", "Beat the Blot", "violet", () => quick(d, "boss"), rec("bosses", "bosses")],
      ["Survival", "Three hearts", "red", () => quick(d, "survival"), rec("bestSurvival", "right")],
      ["60s Blitz", "Race the clock", "brown", () => quick(d, "blitz"), rec("bestBlitz", "right")],
      ["Match-up", "Find the pairs", "green", () => startMatch(d), rec("cleanMatch", "flawless")],
    ]));
};

/* ---------- treasure hunt ---------- */
function startHunt(d) {
  if (d.items.some((it) => !E.distractors(it, d.items).length)) return toast("Treasure hunt needs at least two different answers in this reviewer.");
  S.hunt = { key: d.key, state: Array(16).fill(0), loot: Array(16).fill(""), golden: rand(16), keys: 3, got: 0, chest: -1, q: null,
    over: false, found: false, pick: E.makePicker(d.items, d.stats, true) };
  go({ name: "hunt" });
}
function openChest(i) {
  const h = S.hunt, d = deckBy(h.key);
  if (h.over || h.q || h.state[i]) return;
  h.chest = i;
  h.q = E.makeQuestion(h.pick(), d.items, ["choice", "truefalse"]);
  Fun.play("tap"); render(false); scrollTo(0, 0);
}
function huntAnswer(n) {
  const h = S.hunt, q = h.q, g = db.game;
  if (!q || n < 0 || n >= q.options.length) return;
  const d = deckBy(h.key);
  q.given = q.options[n];
  const ok = E.isCorrect(q);
  E.rate(d.stats, q.item.id, ok);
  activity(1); studied();
  if (ok) {
    h.state[h.chest] = 1;
    Fun.today(g).right++;
    weekly("right", 1);
    addXP(10);
    Fun.play("coin");
    const luck = rand(10);
    if (h.chest === h.golden) {
      h.found = h.over = true;
      h.loot[h.chest] = "GOLD";
      g.coins += 100; h.got += 100; g.tickets++;
      count("golden");
      Fun.confetti(220); Fun.play("level"); toast("The golden card! +100 coins and a wheel ticket.");
    } else if (luck === 0) { g.tickets++; h.loot[h.chest] = "TICKET"; toast("A wheel ticket!"); }
    else { const won = 5 + rand(21); g.coins += won; h.got += won; h.loot[h.chest] = "+" + won; toast(`+${won} coins`); }
  } else {
    h.state[h.chest] = 2;
    h.keys--;
    Fun.play("wrong"); toast("The chest jammed. Answer: " + E.shownAnswer(q));
    if (!h.keys) h.over = true;
  }
  h.q = null;
  if (!h.state.includes(0)) h.over = true;
  if (h.over) { Fun.today(g).quiz++; count("quizzes"); weekly("games", 1); weekly("hunts", 1); }
  settle(); save(); render(false);
}
SCREENS.hunt = (root) => {
  const h = S.hunt, q = h.q;
  root.append(el("div", { class: "row spread" }, btn("‹ Exit", () => { S.hunt = null; go({ name: "arcade" }); }, "flat"),
    el("b", {}, `Keys: ${h.keys}  ·  Loot: ${h.got} coins`)));
  if (q) return void root.append(
    el("div", { class: "card" }, el("div", { class: "prompt" }, q.prompt), q.claim !== null ? el("p", {}, "Is this the answer?  ", el("b", {}, q.claim)) : null),
    el("div", { class: "options" }, q.options.map((o, i) => btn([el("kbd", {}, String(i + 1)), el("span", {}, o)], () => huntAnswer(i), "option"))));
  root.append(el("h2", {}, !h.over ? "Pick a chest. One hides the golden card." : h.found ? "You found the golden card!" : "Hunt over. The golden card is marked."),
    el("div", { class: "chests" }, h.state.map((s, i) => el("button", { type: "button",
      class: "chest" + (s === 1 ? " open" : s === 2 ? " jam" : "") + (h.over && i === h.golden ? " gold" : ""),
      "aria-label": `Chest ${i + 1}` + (s === 1 ? ", opened: " + h.loot[i] : s === 2 ? ", jammed" : ""),
      disabled: h.over || s !== 0, onclick: () => openChest(i) }, s === 1 ? h.loot[i] : ""))),
    h.over ? row(btn("Hunt again", () => startHunt(deckBy(h.key)), "primary")) : "");
};

/* ---------- match-up ---------- */
function stopMatch() { if (S.match) { clearInterval(S.match.timer); S.match = null; } }
function startMatch(d) {
  const items = [], seen = new Set();
  for (const it of E.shuffle(d.items)) {
    const k = E.norm(it.answer);
    if (!seen.has(k) && items.length < 6) { seen.add(k); items.push(it); }
  }
  if (items.length < 3) return toast("Match needs at least 3 different answers.");
  stopMatch();
  const tiles = E.shuffle(items.flatMap((it, i) => [{ text: it.question, pair: i }, { text: it.answer, pair: i }]));
  const m = (S.match = { key: d.key, tiles, sel: -1, misses: 0, began: Date.now(), took: 0 });
  go({ name: "match" });
  S.match = m;
  m.timer = setInterval(() => { const t = $("matchclock"); if (t && !m.took) t.textContent = matchLine(m); }, 100);
}
const matchLine = (m) => `${((m.took || Date.now() - m.began) / 1000).toFixed(1)} s  ·  ${m.misses} misses`;
function matchTap(i) {
  const m = S.match, t = m.tiles[i];
  if (t.gone || m.took) return;
  m.bad = null;
  if (m.sel < 0) { m.sel = i; Fun.play("tap"); }
  else if (m.sel === i) m.sel = -1;
  else if (m.tiles[m.sel].pair === t.pair) {
    t.gone = m.tiles[m.sel].gone = true;
    m.sel = -1;
    Fun.play("right", 2);
    if (m.tiles.every((x) => x.gone)) {
      m.took = Date.now() - m.began;
      clearInterval(m.timer);
      const n = m.tiles.length / 2;
      addXP(8 * n);
      db.game.coins += 3 * n;
      if (!m.misses) { count("cleanMatch"); db.game.coins += 15; }
      Fun.today(db.game).quiz++;
      count("quizzes"); activity(n); weekly("games", 1); weekly("match", 1);
      studied(); settle(); save();
      Fun.confetti(150); Fun.play("win");
    }
  } else { m.misses++; m.bad = [m.sel, i]; m.sel = -1; Fun.play("wrong"); }
  refresh();
}
SCREENS.match = (root) => {
  const m = S.match, d = deckBy(m.key);
  root.append(el("div", { class: "row spread" }, btn("‹ Exit", () => go({ name: "deck", key: m.key }), "flat"), el("b", { id: "matchclock" }, matchLine(m))));
  if (m.took) return void root.append(el("div", { class: "card score" }, Fun.pip("happy"), el("h2", {}, m.misses ? "All matched!" : "Flawless!"),
    el("p", { class: "mute" }, matchLine(m)), row(btn("Play again", () => startMatch(d), "primary"))));
  root.append(el("div", { class: "pairs" }, m.tiles.map((t, i) => el("button", { type: "button",
    class: "tilecard" + (t.gone ? " gone" : "") + (m.bad?.includes(i) ? " bad" : ""), "aria-pressed": String(m.sel === i), disabled: t.gone, onclick: () => matchTap(i) }, t.text))));
};

/* ---------- quests and the wheel ---------- */
const MISSIONS = [
  ["right", "Get 100 correct answers", 100, 100, 2], ["cards", "Rate 60 flashcards", 60, 80, 1], ["games", "Finish 12 games", 12, 90, 1],
  ["bosses", "Defeat 3 bosses", 3, 120, 2], ["match", "Clear 3 Match-ups", 3, 60, 1], ["hunts", "Finish 2 treasure hunts", 2, 70, 1],
];
const SLICES = [["20 coins", "#2D3BE0"], ["50/50", "#E8452F"], ["40 coins", "#0F8A58"], ["Shield", "#6B3FB5"],
  ["60 coins", "#C2571A"], ["Skip x2", "#1C6A86"], ["150 coins", "#9A7000"], ["+60 XP", "#B0306B"]];
const wheel = { angle: 0, busy: false };
function wheelSVG() {
  const at = (deg, r) => [100 + r * Math.cos((deg * Math.PI) / 180), 100 + r * Math.sin((deg * Math.PI) / 180)].map((n) => n.toFixed(1)).join(" ");
  const t = document.createElement("template"); // fixed strings only, no user text
  t.innerHTML = `<svg class="wheel" viewBox="0 0 200 200" role="img" aria-label="Lucky wheel"><circle cx="100" cy="100" r="96" fill="#17182B"/><g class="turn">` +
    SLICES.map(([label, col], i) => `<path d="M100 100L${at(i * 45, 90)}A90 90 0 0 1 ${at(i * 45 + 45, 90)}z" fill="${col}"/>` +
      `<text x="${100 + 58}" y="103" text-anchor="middle" fill="#fff" font-size="10" font-weight="700" transform="rotate(${i * 45 + 22.5} 100 100)">${label}</text>`).join("") +
    `</g><circle cx="100" cy="100" r="15" fill="#FFC93C"/><path d="M88 0h24L100 24z" fill="#17182B" stroke="#fff" stroke-width="2"/></svg>`;
  return t.content.firstChild;
}
function spin() {
  const g = db.game;
  if (wheel.busy) return;
  if (g.tickets < 1) return toast("No tickets. Get 5 right in a game to earn one.");
  g.tickets--;
  count("spins");
  const n = [0, 0, 0, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 7][rand(17)]; // same odds as the PC
  // The prize is saved now; the animation only reveals it.
  const add = (k, v) => { g.power[k] = (g.power[k] || 0) + v; };
  [() => { g.coins += 20; }, () => add("fifty", 1), () => { g.coins += 40; }, () => add("shield", 1),
    () => { g.coins += 60; }, () => add("skip", 2), () => { g.coins += 150; }, () => addXP(60)][n]();
  save();
  wheel.busy = true;
  Fun.play("flip");
  const want = -90 - (n * 45 + 22.5), from = wheel.angle;
  wheel.angle = from + 1800 + ((((want - from) % 360) + 360) % 360);
  const turn = document.querySelector(".wheel .turn");
  $("tickets").textContent = `Tickets: ${g.tickets}`;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  requestAnimationFrame(() => { turn.style.transform = `rotate(${wheel.angle}deg)`; });
  setTimeout(() => {
    wheel.busy = false;
    Fun.confetti(90); Fun.play("win"); toast(`You won ${SLICES[n][0]}!`);
    settle();
    if (route.name === "quests") refresh();
  }, still ? 300 : 3100);
}
SCREENS.quests = (root) => {
  const g = db.game, w = week(), svg = wheelSVG();
  const turn = svg.querySelector(".turn");
  turn.style.transition = "none";
  turn.style.transform = `rotate(${wheel.angle}deg)`;
  requestAnimationFrame(() => requestAnimationFrame(() => { turn.style.transition = ""; }));
  root.append(el("h1", {}, "Quests & wheel"),
    el("div", { class: "card wheelbox" }, svg, el("div", { class: "stack" }, el("h2", {}, "Lucky wheel"),
      el("p", { class: "mute small" }, "Tickets are earned by playing, never bought. Get 5 right in a game to earn one."),
      el("b", { id: "tickets" }, `Tickets: ${g.tickets}`), btn("Spin", spin, "primary"))),
    el("h2", {}, "This week's missions"),
    ...MISSIONS.map(([id, label, goal, coins, tickets]) => {
      const n = Math.min(goal, w.done[id] || 0), claimed = w.claimed.includes(id);
      return el("div", { class: "card stack" }, el("b", {}, label), bar(n / goal, label),
        el("div", { class: "row spread" }, el("span", { class: "mute small" }, `${n}/${goal}  ·  ${coins} coins, ${plural(tickets, "ticket")}`),
          btn(claimed ? "Claimed" : "Claim", () => {
            w.claimed.push(id); g.coins += coins; g.tickets += tickets; count("claims");
            Fun.play("coin"); Fun.confetti(80); settle(); save(); refresh();
          }, "primary", { disabled: claimed || n < goal })));
    }));
};

/* ---------- Ratatouille's room, shop ---------- */
const SHOP = [
  ["fifty", "50/50 card", "Removes wrong choices", 25], ["shield", "Shield", "Blocks one lost heart", 40], ["skip", "Skip", "Swap the question", 15],
  ["cap", "Red cap", "Casual Ratatouille", 80, true], ["party", "Party hat", "Every day is a party", 120, true], ["phones", "Headphones", "Lo-fi study mode", 180, true],
  ["grad", "Graduation cap", "Scholarly Ratatouille", 300, true], ["crown", "Crown", "For legends", 600, true],
];
function befriend(points) {
  const g = db.game, before = Fun.friendLevel(g.friend);
  g.friend += points;
  const now = Fun.friendLevel(g.friend);
  if (now > before) { g.tickets += 2; Fun.confetti(100); Fun.play("level"); toast(`Friendship level ${now}! Ratatouille gives you 2 wheel tickets.`); }
}
function hearts(over) {
  const h = el("span", { class: "floatheart", "aria-hidden": "true" }, "♥");
  over.append(h);
  setTimeout(() => h.remove(), 900);
}
SCREENS.room = (root) => {
  const g = db.game, buddy = Fun.pip("happy");
  const stage = el("div", { class: "room" }, el("i", { class: "window" }), el("i", { class: "books" }), buddy);
  const pet = () => {
    if (g.petDay !== Fun.day()) { g.petDay = Fun.day(); g.pets = 0; }
    Fun.play("flip", rand(9));
    hearts(stage);
    buddy.classList.remove("hop"); void buddy.offsetWidth; buddy.classList.add("hop");
    if (g.pets >= 5) return toast("Ratatouille is all petted out for today, and very happy.");
    g.pets++; befriend(2); save(); update();
  };
  buddy.onclick = pet;
  const level = el("h2"), meter = el("div");
  const update = () => { level.textContent = `Friendship level ${Fun.friendLevel(g.friend)}`; meter.replaceChildren(bar((g.friend % 40) / 40, "Friendship", "love")); drawNav(); };
  update();
  const treat = (name, price, points) => btn(`${name} (${price} coins)`, () => {
    if (g.coins < price) return toast("Not enough coins yet.");
    g.coins -= price; Fun.play("coin"); hearts(stage); befriend(points); settle(); save(); update();
  });
  const wear = (id, name) => btn(name, () => { g.hat = id; save(); refresh(); }, "", { "aria-pressed": String(g.hat === id) });
  root.append(el("h1", {}, "Ratatouille's room"), stage, level, meter,
    el("p", { class: "mute small" }, "Tap Ratatouille to pet (counts 5 times a day) or share a treat. Each new level gives 2 wheel tickets."),
    row(btn("Pet Ratatouille", pet, "sun"), treat("Cookie", 10, 4), treat("Bubble tea", 25, 12), treat("Cake", 60, 32)),
    g.owned.length ? card(el("h2", {}, "Wardrobe"), row(wear("", "No hat"), SHOP.filter((s) => s[4] && g.owned.includes(s[0])).map((s) => wear(s[0], s[1])))) : "");
};
SCREENS.shop = (root) => {
  const g = db.game;
  root.append(el("h1", {}, "Shop"), el("p", { class: "mute" }, "Coins come from playing. Nothing here costs real money."),
    el("div", { class: "purse" }, el("i", { class: "coin" }), `${g.coins} coins`),
    el("div", { class: "shop" }, SHOP.map(([id, name, note, price, hat]) => {
      const owned = hat && g.owned.includes(id);
      return el("div", { class: "card item" }, hat ? Fun.pip("happy", id) : el("span", { class: "big have" }, "x" + (g.power[id] || 0)),
        el("b", {}, name), el("span", { class: "mute small" }, note),
        btn(owned ? (g.hat === id ? "Take off" : "Wear") : `${price} coins`, () => {
          if (owned) g.hat = g.hat === id ? "" : id;
          else if (g.coins < price) return toast(`You need ${price - g.coins} more coins.`);
          else {
            g.coins -= price;
            if (hat) { g.owned.push(id); g.hat = id; Fun.confetti(80); } else g.power[id] = (g.power[id] || 0) + 1;
            Fun.play("coin"); settle();
          }
          save(); refresh();
        }, owned ? (g.hat === id ? "sun" : "") : "primary"));
    })));
};

/* ---------- stats ---------- */
SCREENS.stats = (root) => {
  const act = db.game.activity, total = Object.values(act).reduce((a, b) => a + b, 0);
  const items = db.decks.reduce((n, d) => n + d.items.length, 0);
  const today = new Date(), cells = [];
  const info = el("b", { class: "small", role: "status" }, "Tap a day to see it.");
  const first = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay() - 19 * 7);
  for (let i = 0; i < 140; i++) {
    const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
    if (d > today) break;
    const n = act[Fun.day(d)] || 0, label = `${d.getDate()} ${d.toLocaleString("en", { month: "short" })}: ${n} answers`;
    const c = el("i", { title: label, onclick: () => { info.textContent = label; } });
    if (n) { c.className = "on"; c.style.opacity = String(Math.min(1, 0.35 + n / 60)); }
    cells.push(c);
  }
  root.append(el("h1", {}, "Stats"),
    el("div", { class: "tiles" }, tile(total, "Answers logged"), tile(Object.keys(act).length, "Days studied"), tile(masteredTotal(), "Mastered"), tile(items, "Questions")),
    card(el("h2", {}, "Last 20 weeks"), el("div", { class: "heat", role: "img", "aria-label": `${total} answers logged over ${Object.keys(act).length} days` }, cells), info),
    card(el("h2", {}, "Mastery by reviewer"), db.decks.length ? db.decks.map((d) => {
      const m = E.masteredCount(d);
      return el("div", { class: "stack" }, el("div", { class: "row spread" }, el("b", {}, d.title), el("span", { class: "mute small" }, `${m}/${d.items.length}`)), bar(m / Math.max(1, d.items.length), d.title));
    }) : el("p", { class: "mute small" }, "No reviewers yet.")));
};

/* ---------- hand-off to AI ---------- */
// files: [{ name, kind, text, why }]. `text` is empty when the file has to be attached in the AI chat.
// The prompt is always ONE piece, however long the text is.
function toAI(files, why, into) {
  files = files.map((f) => ({ ...f, text: String(f.text || "").trim() }));
  S.source = { name: files.length > 1 ? `${files[0].name} and ${files.length - 1} more` : files[0].name, title: baseName(files[0].name),
    text: files.map((f) => f.text).join("\n\n"), files, why, into, reply: false };
  go({ name: "ai" });
}
const LONG_PASTE = 150000; // characters; beyond this, mention the attach-instead option
SCREENS.ai = (root) => {
  const s = S.source, files = s.files;
  const read = files.filter((f) => f.text), left = files.filter((f) => !f.text);
  const prompt = aiPrompt(files), chars = read.reduce((n, f) => n + f.text.length, 0);
  const take = (reply) => {
    try { E.parseReviewer(reply, "x"); } catch { return toast("That doesn't look like the AI's reply yet."); }
    toast(feed("ai"));
    s.reply = true;
    importText(reply, s.title, s.into);
  };
  const area = el("textarea", { rows: 6, "aria-label": "The AI's reply", spellcheck: "false", placeholder: "Paste the AI's reply here" });
  const where = !left.length ? "Paste it all into your AI chat in one go and send."
    : !read.length ? `Open your AI chat, paste it, and attach ${left.length === 1 ? "the file" : "the " + left.length + " files"} listed below.`
    : "Paste into your AI chat, attach the files marked Attach, and send.";
  const steps = [!left.length || read.length ? "Copy. This puts the instructions and the text that was read on the clipboard." : "Copy the instructions.",
    where, "Copy the AI's whole reply.", "Come back and import the reply."];
  root.append(el("h1", {}, "Convert with AI"), el("b", {}, s.name), el("p", { class: "mute" }, s.why),
    card(el("ol", {}, steps.map((t) => el("li", {}, t))),
      left.length ? el("p", { class: "mute small" }, "Whether a picture, recording or scan can be opened depends on the AI you use.") : null,
      chars > LONG_PASTE ? el("p", { class: "mute small" }, `That is ${chars.toLocaleString()} characters, all in one paste. If your AI chat won't take that much, use Instructions only and attach the original file there instead.`) : null),
    card(el("h2", {}, plural(files.length, "file")), files.map((f) => el("div", { class: "filerow" }, el("div", {}, el("b", {}, f.name),
      f.text ? null : el("div", { class: "mute small" }, f.why || "It has to be attached in your chat.")),
      el("span", { class: "pill" + (f.text ? "" : " low") }, f.text ? `Read · ${f.text.length.toLocaleString()} characters` : "Attach")))),
    row(btn("Copy for AI", () => copyText(prompt, left.length ? "Copied. Paste it, then attach the files." : "Copied. Paste it into your AI chat."), "primary"),
      btn("Instructions only", () => copyText(AI_PROMPT, "Instructions copied")),
      btn("Import from clipboard", async () => {
        let t = "";
        try { t = await navigator.clipboard.readText(); } catch { /* denied */ }
        if (t.trim()) take(t); else { area.focus(); toast("Paste the reply into the box."); }
      }, "sun")),
    area, row(btn("Import pasted reply", () => take(area.value)), btn("Back", () => go({ name: "add" }), "flat")));
};
