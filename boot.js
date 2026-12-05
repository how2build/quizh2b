"use strict";
/* ---------- start ---------- */
(async function boot() {
  let notice = "";
  try {
    const stored = await Platform.load();
    notice = stored.notice || "";
    if (stored.data) { stored.data.decks ||= []; db = cleanAll(stored.data); }
  } catch (err) {
    // Never start empty over data that could not be read.
    $("app").replaceChildren(el("div", { class: "error" }, err.message + " Close the app and open it again."));
    return;
  }
  Fun.setSound(db.sound);
  applyTheme();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
  if (Platform.desktop) { Platform.keepAlive(); await Platform.save(db); }
  render();
  if (notice) toast(notice);
  const shared = new URLSearchParams(location.search).get("text");
  if (shared) { history.replaceState(null, "", location.pathname); go({ name: "add", draft: shared }); }
  if (!Platform.desktop && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
