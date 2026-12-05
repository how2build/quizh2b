"use strict";
/* Where data lives. On Windows the Go host owns the file and enforces the lock;
   on a phone it is the browser's own storage. */
const Platform = (() => {
  let token = "";
  const m = /[#&]t=([0-9a-f]{64})/.exec(location.hash);
  try {
    if (m) sessionStorage.setItem("t", m[1]);
    token = sessionStorage.getItem("t") || "";
  } catch { token = m ? m[1] : ""; }
  if (m) history.replaceState(null, "", location.pathname);
  const desktop = !!token;
  const KEY = "quizh2b";
  let unlockedUntil = 0;

  const api = (path, opt = {}) =>
    fetch("/api/" + path, { ...opt, headers: { "X-Q2B": token, "Content-Type": "application/json" } });

  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  async function webCheck(code) {
    const salt = Uint8Array.from(LOCK.salt.match(/../g), (h) => parseInt(h, 16));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: LOCK.iterations }, key, 256);
    return hex(bits) === LOCK.hash;
  }
  let fails = 0, blockedUntil = 0;
  let chain = Promise.resolve();

  return {
    desktop,
    unlocked: () => Date.now() < unlockedUntil,
    async unlock(code) {
      if (desktop) {
        const r = await api("unlock", { method: "POST", body: JSON.stringify({ code }) });
        if (r.ok) { unlockedUntil = Date.now() + 5 * 60000; return ""; }
        return (await r.text()).trim();
      }
      if (Date.now() < blockedUntil) return "Too many tries. Wait half a minute.";
      if (!window.crypto?.subtle) return "Unlocking needs the app to be opened over https.";
      if (await webCheck(code)) { fails = 0; unlockedUntil = Date.now() + 5 * 60000; return ""; }
      if (++fails >= 5) { fails = 0; blockedUntil = Date.now() + 30000; }
      return "Wrong passcode.";
    },
    async lock() { unlockedUntil = 0; if (desktop) await api("lock", { method: "POST" }); },
    async load() {
      if (desktop) {
        const r = await api("state");
        if (!r.ok) throw new Error("Could not read your data.");
        return await r.json(); // { data, notice }
      }
      let raw = null;
      try { raw = localStorage.getItem(KEY); }
      catch { return { data: null, notice: "This browser is blocking storage, so nothing will be saved." }; }
      if (!raw) return { data: null };
      try {
        const data = JSON.parse(raw);
        // One copy of the data as it was before this version first touched it.
        if (!data.game?.activity && !localStorage.getItem(KEY + ".v2")) {
          try { localStorage.setItem(KEY + ".v2", raw); } catch { /* full */ }
        }
        return { data };
      }
      catch {
        try { localStorage.setItem(KEY + ".broken", raw); } catch { /* full */ }
        return { data: null, notice: "Saved data was unreadable. A copy was kept." };
      }
    },
    // Resolves to "" on success. Saves run one at a time, in order.
    save(db) {
      const body = JSON.stringify(db);
      chain = chain.then(async () => {
        try {
          if (desktop) {
            const r = await api("state", { method: "PUT", body });
            return r.ok ? "" : (await r.text()).trim();
          }
          localStorage.setItem(KEY, body);
          return "";
        } catch { return "Could not save. Make a backup now."; }
      });
      return chain;
    },
    keepAlive() {
      if (!desktop) return;
      const hold = async () => {
        try {
          const r = await api("alive");
          const reader = r.body.getReader();
          while (!(await reader.read()).done);
        } catch { /* host gone */ }
        setTimeout(hold, 1000);
      };
      hold();
    },
  };
})();
