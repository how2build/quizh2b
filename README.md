A quiz/flashcard app that turns whatever you paste in — notes, a reviewer, an AI-generated study guide, whatever — into something you can actually drill yourself on. No sign-up, no backend, no ads. It's just a page that runs in your browser.

Live here: https://how2build.github.io/quizh2b

Why

Most "paste your notes, get a quiz" tools either want an account, need internet every time, or quietly ship your notes to a server somewhere. This one doesn't. Everything happens on your device, and once it's loaded once, it keeps working with the wifi off.

What's actually in it
Paste in text — Q&A format, term/definition pairs, or just raw notes — and it'll figure out a deck from it
Runs offline once installed, so it's fine on a plane, in a dead zone, whatever
Saves everything locally, nothing leaves your device
Beyond plain flashcards there's a small arcade (treasure hunt, match-up, a daily wheel), quests, a shop, and stats so you can actually see what you're bad at
XP, streaks, daily goals — enough of a game layer to make reviewing less of a slog, not so much that it gets in the way
Using it

Open the link above, paste something in, start quizzing. Your deck saves itself. If you want it to behave like a real app instead of a tab, use your browser's "Add to Home Screen" / "Install" option — after that it works completely offline.

Stack

Plain HTML/CSS/JS, no frameworks, no build tools. A service worker handles the offline caching. You can just open index.html or point any static file server at the folder.

Fonts

Licenses for the bundled fonts are in FONT-LICENSES.txt.
