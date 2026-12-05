"use strict";
/* Turns any supported file into plain text, then text into questions.
   Port of the desktop importer.go and formats.go. Nothing leaves the phone. */
const Reader = (() => {
  const MAX = 40 * 1024 * 1024;
  const latin1 = (b) => { let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return s; };
  const starts = (b, s) => s.split("").every((c, i) => b[i] === c.charCodeAt(0));

  function decodeText(b) {
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); }
    catch { return latin1(b); }
  }

  // Decompresses up to `cap` bytes. Keeps what it got if there is junk after the end.
  async function inflate(bytes, format, cap = MAX) {
    if (typeof DecompressionStream === "undefined") throw new Error("This phone's browser is too old to open compressed files. Update it, or use Convert with AI.");
    const ds = new DecompressionStream(format);
    const w = ds.writable.getWriter();
    w.write(bytes).catch(() => {});
    w.close().catch(() => {});
    const r = ds.readable.getReader(), parts = [];
    let total = 0, failed = null;
    try {
      while (total < cap) {
        const { value, done } = await r.read();
        if (done) break;
        parts.push(value); total += value.length;
      }
      r.cancel().catch(() => {});
    } catch (e) { failed = e; }
    if (!total && failed) throw new Error("That file is damaged.");
    const out = new Uint8Array(Math.min(total, cap));
    let at = 0;
    for (const p of parts) { const cut = p.subarray(0, out.length - at); out.set(cut, at); at += cut.length; }
    return out;
  }

  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", deg: "°", times: "×", divide: "÷" };
  const unescape = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== "#") return ENT[e.toLowerCase()] ?? m;
    const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1);
    return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });
  const stripHTML = (s) => unescape(s
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/(script|style)>/gi, "")
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d)[^>]*>/gi, "\n")
    .replace(/<[^<>]*>/g, ""));

  const readRTF = (s) => s.replace(
    /\\u(-?\d+)\??|\\'([0-9a-fA-F]{2})|\\(par|line|tab)\b ?|\{\\\*?\\?(?:fonttbl|colortbl|stylesheet|info)(?:[^{}]|\{[^{}]*\})*\}|\\[a-z]+-?\d* ?|[{}]|\r|\n/g,
    (m, u, h, w) => u ? String.fromCharCode(+u & 0xffff) : h ? String.fromCharCode(parseInt(h, 16)) : w === "tab" ? "\t" : w ? "\n" : "");

  // Visible text of Office and OpenDocument XML.
  function xmlText(src, shared) {
    let out = "", inText = 0, inCell = 0, cellShared = false, inV = false;
    const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)(?:([\w-]+):)?([\w-]+)([^<>]*?)(\/?)>|<[^<>]*>|([^<]+)/g;
    const isODF = (p) => p === "text" || p === "table";
    for (let m; (m = re.exec(src)) && out.length < 4 << 20;) {
      const [, cdata, closing, prefix, name, attrs, selfClosing, chars] = m;
      const text = cdata ?? chars;
      if (text !== undefined) {
        const t = cdata ?? unescape(text);
        if (inV) out += cellShared ? shared[+t] ?? "" : t;
        else if (inText > 0) out += t;
        continue;
      }
      if (!name) continue;
      const open = () => {
        if (["t", "p", "h", "span"].includes(name) && (name === "t" || isODF(prefix))) inText++;
        else if (name === "tab") out += "\t";
        else if (name === "br" || name === "line-break") out += "\n";
        else if (name === "tc" || name === "table-cell") inCell++;
        else if (name === "c") cellShared = /\bt="s"/.test(attrs);
        else if (name === "v") inV = true;
      };
      const close = () => {
        if ((name === "t" || name === "span" || name === "h") && (name === "t" || isODF(prefix))) inText--;
        if (name === "p") { if (isODF(prefix)) inText--; if (!inCell) out += "\n"; }
        else if (name === "h" && isODF(prefix)) out += "\n";
        else if (name === "tc" || name === "table-cell") { inCell--; out += "\t"; }
        else if (name === "c") out += "\t";
        else if (name === "tr" || name === "row" || name === "table-row") out += "\n";
        else if (name === "v") inV = false;
      };
      if (closing) close(); else { open(); if (selfClosing) close(); }
    }
    return out;
  }

  async function readZip(b) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let end = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65558); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error("That file is damaged.");
    const files = new Map();
    let p = v.getUint32(end + 16, true);
    for (let n = v.getUint16(end + 10, true); n > 0 && p + 46 <= b.length; n--) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const nameLen = v.getUint16(p + 28, true);
      files.set(decodeText(b.subarray(p + 46, p + 46 + nameLen)), { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
      p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    const entry = async (f) => {
      const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
      const raw = b.subarray(from, from + f.size);
      if (f.method === 0) return raw;
      if (f.method === 8) return inflate(raw, "deflate-raw");
      throw new Error("That file uses a compression this app can't open.");
    };
    const shared = [];
    if (files.has("xl/sharedStrings.xml")) {
      const x = decodeText(await entry(files.get("xl/sharedStrings.xml")));
      for (const si of x.match(/<si[\s>][\s\S]*?<\/si>/g) || [])
        shared.push([...si.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => unescape(m[1])).join(""));
    }
    let out = "";
    for (const n of [...files.keys()].sort((a, c) => a.length - c.length || (a < c ? -1 : 1))) {
      const doc = n === "word/document.xml" || n === "content.xml" || /^(ppt\/slides\/slide|xl\/worksheets\/sheet).*\.xml$/.test(n);
      const page = /\.x?html$/.test(n), plain = /\.(txt|csv|json|md)$/.test(n);
      if (!doc && !page && !plain) continue;
      const s = decodeText(await entry(files.get(n)));
      out += (doc ? xmlText(s, shared) : page ? stripHTML(s) : s) + "\n";
      if (out.length > 8 << 20) break;
    }
    if (!out.trim()) throw new Error("There is no readable text inside that file.");
    return out;
  }

  const hexRunes = (s) => { let o = ""; for (let i = 0; i + 4 <= s.length; i += 4) o += String.fromCharCode(parseInt(s.slice(i, i + 4), 16)); return o; };
  function pdfLiteral(s) {
    let o = "";
    for (let i = 0; i < s.length; i++) {
      let c = s[i];
      if (c === "\\" && i + 1 < s.length) {
        c = s[++i];
        if (c === "n" || c === "r" || c === "t") c = " ";
        else if (c >= "0" && c <= "7") {
          let n = 0, v = 0;
          for (; n < 3 && s[i] >= "0" && s[i] <= "7"; n++, i++) v = v * 8 + +s[i];
          i--; c = String.fromCharCode(v & 255);
        }
      }
      o += c;
    }
    return o;
  }
  async function readPDF(b) {
    const all = latin1(b);
    if (all.includes("/Encrypt")) throw new Error("That PDF is password protected.");
    const contents = [], cmap = new Map();
    let total = 0, prev = 0;
    for (const m of all.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
      const head = all.slice(prev, m.index);
      prev = m.index + m[0].length;
      const dict = head.slice(Math.max(0, head.lastIndexOf(" obj")));
      const from = m.index + m[0].indexOf("\n") + 1;
      let body = b.subarray(from, from + m[1].length);
      if (dict.includes("FlateDecode")) {
        while (body.length && (body[body.length - 1] === 10 || body[body.length - 1] === 13)) body = body.subarray(0, -1);
        try { body = await inflate(body, "deflate", 8 << 20); }
        catch (e) { if (typeof DecompressionStream === "undefined") throw e; continue; }
      } else if (dict.includes("/Filter")) continue;
      if ((total += body.length) > 32 << 20) break;
      const s = latin1(body);
      if (s.includes("beginbf")) {
        for (const [, kind, block] of s.matchAll(/begin(bfchar|bfrange)([\s\S]*?)end(?:bfchar|bfrange)/g)) {
          if (kind === "bfchar") {
            for (const p of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) cmap.set(parseInt(p[1], 16), hexRunes(p[2]));
          } else for (const p of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
            const lo = parseInt(p[1], 16), hi = parseInt(p[2], 16), to = parseInt(p[3], 16);
            for (let c = lo; c <= hi && c - lo < 4096; c++) cmap.set(c, String.fromCharCode((to + c - lo) & 0xffff));
          }
        }
      } else if (s.includes("BT")) contents.push(s);
    }
    const tok = /\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\)|<[0-9A-Fa-f\s]*>|\[|\]|-?\d*\.?\d+|T[jJdDm*]|BT|ET|'/g;
    let out = "";
    for (const s of contents) {
      let nums = [], lastY = 0;
      for (const [t] of s.matchAll(tok)) {
        if (t[0] === "(") out += pdfLiteral(t.slice(1, -1));
        else if (t[0] === "<") {
          const h = t.slice(1, -1).replace(/\s+/g, "");
          if (cmap.size) for (let i = 0; i + 4 <= h.length; i += 4) out += cmap.get(parseInt(h.slice(i, i + 4), 16)) ?? "";
          else for (let i = 0; i + 2 <= h.length; i += 2) out += String.fromCharCode(parseInt(h.slice(i, i + 2), 16));
        } else if (t === "Td" || t === "TD") { out += nums.length >= 2 && nums[nums.length - 1] !== 0 ? "\n" : " "; nums = []; }
        else if (t === "Tm") { const y = nums[nums.length - 1]; if (y !== undefined && y !== lastY) { out += "\n"; lastY = y; } nums = []; }
        else if (t === "T*" || t === "'" || t === "ET") out += "\n";
        else if (t === "Tj" || t === "TJ" || t === "[" || t === "]" || t === "BT") nums = [];
        else { const n = parseFloat(t); if (!Number.isNaN(n)) { if (n < -180) out += " "; nums.push(n); } }
      }
      out += "\n";
    }
    out = out.replace(/\n\s*\n+/g, "\n");
    if (out.trim().length < 4) throw new Error("No text found. Scanned PDFs are pictures: use your AI for those.");
    return out;
  }

  // Rough text from old .doc, .xls and .ppt files.
  function readLegacy(b) {
    let out = "", run = [], letters = 0;
    const flush = () => { if (run.length >= 12 && letters * 2 > run.length) out += run.join("") + "\n"; run = []; letters = 0; };
    const add = (code) => {
      if (code === 13 || code === 10 || code === 7 || code === 11) return flush();
      const c = String.fromCharCode(code);
      if (code === 9 || (code >= 32 && code < 0x250 && code !== 127) || /\p{Script=Han}/u.test(c)) { run.push(c); if (/\p{L}/u.test(c)) letters++; }
      else flush();
    };
    let ascii = 0;
    for (let i = 0; i + 1 < b.length; i += 2) { const c = b[i] | (b[i + 1] << 8); if (c < 128 && /[a-z]/i.test(String.fromCharCode(c))) ascii++; add(c); }
    flush();
    if (ascii < 40) { out = ""; for (const c of b) add(c); flush(); }
    if (out.length < 12) throw new Error("No readable text in that old Office file.");
    return out;
  }

  function readMail(src) {
    const walk = (raw, depth) => {
      const split = /\r?\n\r?\n/.exec(raw);
      const head = (split ? raw.slice(0, split.index) : "").replace(/\r?\n[ \t]+/g, " ");
      let body = split ? raw.slice(split.index + split[0].length) : raw;
      const header = (n) => new RegExp("^" + n + ":\\s*(.*)$", "im").exec(head)?.[1] || "";
      const type = header("content-type"), media = type.split(";")[0].trim().toLowerCase();
      if (media.startsWith("multipart/") && depth < 4) {
        const edge = /boundary="?([^";]+)"?/i.exec(type)?.[1];
        for (const part of edge ? body.split("--" + edge).slice(1) : []) {
          const t = walk(part.replace(/^\r?\n/, ""), depth + 1);
          if (t) return t;
        }
        return "";
      }
      if (media && !media.startsWith("text/")) return "";
      const enc = header("content-transfer-encoding").trim().toLowerCase();
      let bytes = null;
      if (enc === "base64") { try { bytes = Uint8Array.from(atob(body.replace(/\s+/g, "")), (c) => c.charCodeAt(0)); } catch { return ""; } }
      if (enc === "quoted-printable") bytes = Uint8Array.from(body.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))), (c) => c.charCodeAt(0));
      if (bytes) body = decodeText(bytes);
      return media === "text/html" ? stripHTML(body) : body;
    };
    return walk(src, 0);
  }

  const MEDIA = ["\x89PNG", "\xff\xd8\xff", "GIF8", "RIFF", "ID3", "OggS", "fLaC", "\x1a\x45\xdf\xa3", "II*\x00", "MM\x00*"];

  async function readDocument(name, b) {
    if (b.length > MAX) throw new Error("That file is too big (the limit is 40 MB).");
    const ext = (/\.[^.]*$/.exec(name)?.[0] || "").toLowerCase();
    if (b[0] === 0x1f && b[1] === 0x8b) {
      const inner = await inflate(b, "gzip");
      if (inner[0] === 0x1f && inner[1] === 0x8b) throw new Error("That compressed file can't be read.");
      return readDocument(name.slice(0, name.length - ext.length), inner);
    }
    if (MEDIA.some((m) => starts(b, m)) || (b.length > 12 && latin1(b.subarray(4, 8)) === "ftyp"))
      throw new Error("That is a picture, audio or video file, so there is no text to read.");
    if (starts(b, "PK\x03\x04")) return readZip(b);
    if (starts(b, "%PDF")) return readPDF(b);
    if (starts(b, "{\\rtf")) return readRTF(decodeText(b));
    if (starts(b, "\xd0\xcf\x11\xe0")) return readLegacy(b);
    let text = decodeText(b);
    if (text.includes("\0")) throw new Error("That looks like a picture, video or program, so there is no text to read.");
    if ([".html", ".htm", ".xhtml", ".xml", ".mht", ".fb2", ".svg", ".opml"].includes(ext)) text = stripHTML(text);
    else if (ext === ".ipynb") {
      try { text = JSON.parse(text).cells.map((c) => [].concat(c.source).join("")).join("\n"); }
      catch { throw new Error("That notebook is damaged."); }
    } else if (ext === ".srt" || ext === ".vtt") text = text.replace(/\r/g, "").replace(/^(WEBVTT.*|\d+|[\d:.,]+ --> .*)\n?/gm, "");
    else if (ext === ".eml") text = readMail(text);
    else if (ext === ".tex") text = text.replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?(?:\{([^{}]*)\})?/g, (m, a) => a || "");
    return text;
  }

  /* ---------- text to questions ---------- */
  function parseQA(lines, meta) {
    const out = [];
    let q = "", a = "", last = 0;
    const push = () => { if (q) out.push({ question: q, answer: a }); q = ""; a = ""; last = 0; };
    for (const l of lines) {
      const m = /^\s*(title|q|a|question|answer)\s*[:：]\s*(.*)$/i.exec(l);
      if (m) {
        const tag = m[1][0].toLowerCase();
        if (tag === "t") { meta.title = m[2]; last = 0; }
        else if (tag === "q") { push(); q = m[2]; last = 1; }
        else { a = m[2]; last = 2; }
      } else if (!l.trim()) last = 0;
      else if (last === 1) q += "\n" + l.trim();
      else if (last === 2) a += "\n" + l.trim();
    }
    push();
    return out;
  }
  function parseChoices(lines) {
    const out = [];
    let q = "", choices = [], correct = -1;
    const push = () => {
      if (q && choices.length >= 2 && correct >= 0 && correct < choices.length)
        out.push({ question: q, answer: choices[correct], wrong: choices.filter((_, i) => i !== correct) });
      q = ""; choices = []; correct = -1;
    };
    for (const l of lines) {
      const s = l.trim();
      if (!s) continue;
      let m;
      if ((m = /^\s*(?:correct\s+)?(?:answer|ans|key)\s*[:：-]\s*(.+)$/i.exec(s)) && choices.length) {
        const v = m[1].replace(/^[ ().*]+|[ ().*]+$/g, "");
        if (v.length === 1) correct = v.toUpperCase().charCodeAt(0) - 65;
        else choices.forEach((c, i) => { if (Engine.norm(c) === Engine.norm(v) || (v.length > 2 && Engine.norm(c) === Engine.norm(v.slice(2)))) correct = i; });
        push();
      } else if ((m = /^\s*(\*)?\s*([A-Ha-h])[.)]\s+(.+?)\s*(\*)?$/.exec(s)) && q) {
        if (m[1] || m[4]) correct = choices.length;
        choices.push(m[3]);
      } else if ((m = /^\s*\d{1,4}[.)]\s+(.+)$/.exec(s))) { push(); q = m[1]; }
      else if (!choices.length && q) q += " " + s;
      else { push(); q = s.replace(/^(q|question)\s*[:：]/i, "").trim(); }
    }
    push();
    return out;
  }
  function csvRow(line, sep) {
    const f = [];
    let cur = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c; }
      else if (c === '"' && !cur) quoted = true;
      else if (c === sep) { f.push(cur); cur = ""; }
      else cur += c;
    }
    f.push(cur);
    return f;
  }
  function parsePairs(lines) {
    const use = lines.filter((l) => l.trim());
    let best = [];
    for (const sep of ["\t", "|", " - ", " – ", " — ", " = ", "：", ": ", ";", ","]) {
      const out = [];
      for (const l of use) {
        let f;
        if (sep === "," || sep === ";" || sep === "\t") f = csvRow(l, sep);
        else {
          const t = l.replace(/^[| ]+|[| ]+$/g, ""), i = t.indexOf(sep);
          f = i < 0 ? [t] : [t.slice(0, i), t.slice(i + sep.length)];
        }
        const cells = f.map((x) => x.replace(/^[•*\- ]+/, "").trim()).filter(Boolean);
        if (cells.length < 2 || ["question", "term"].includes(Engine.norm(cells[0]))) continue;
        out.push({ question: cells[0], answer: cells[1], wrong: cells.slice(2) });
      }
      const need = Math.floor((use.length * (sep === "," || sep === ": " ? 8 : 6)) / 10);
      if (out.length > best.length && out.length >= Math.max(1, need)) { best = out; if (sep === "\t") break; }
    }
    return best;
  }

  /* ---------- what kind of file is it ---------- */
  // By name first, then by the first bytes. Never reads the whole file.
  const KIND_EXT = [
    ["doc", "doc docx dot dotx odt rtf pages wpd wps"], ["slides", "ppt pptx pps ppsx odp key"],
    ["sheet", "xls xlsx xlsm ods csv tsv numbers"], ["pdf", "pdf"], ["ebook", "epub mobi azw azw3 fb2 djvu"],
    ["web", "html htm xhtml mht mhtml"], ["notes", "txt md markdown rst org log text tex ipynb opml"],
    ["subs", "srt vtt ass ssa sub"], ["mail", "eml msg mbox"],
    ["picture", "png jpg jpeg jpe gif webp bmp heic heif tif tiff ico avif psd raw cr2 nef"],
    ["audio", "mp3 wav m4a aac ogg oga opus flac wma aiff amr"], ["video", "mp4 m4v mov mkv webm avi wmv flv mpg mpeg 3gp"],
    ["code", "js mjs ts tsx jsx py java c cpp h hpp cs go rs rb php swift kt sql sh bat ps1 json xml yaml yml toml ini css lua r scala dart svg"],
  ].map(([id, list]) => [id, list.split(" ")]);
  function kindOf(name, b) {
    const ext = (/\.([^.]*)$/.exec(name)?.[1] || "").toLowerCase();
    if (ext === "gz") return kindOf(name.slice(0, -3), null);
    for (const [id, list] of KIND_EXT) if (list.includes(ext)) return id;
    if (!b) return "other";
    if (starts(b, "%PDF")) return "pdf";
    if (["\x89PNG", "\xff\xd8\xff", "GIF8", "II*\x00", "MM\x00*"].some((m) => starts(b, m))) return "picture";
    if (["ID3", "OggS", "fLaC"].some((m) => starts(b, m))) return "audio";
    if (starts(b, "\x1a\x45\xdf\xa3") || (b.length > 12 && latin1(b.subarray(4, 8)) === "ftyp")) return "video";
    if (starts(b, "RIFF") && b.length > 12) { const t = latin1(b.subarray(8, 12)); return t === "WAVE" ? "audio" : t === "WEBP" ? "picture" : t === "AVI " ? "video" : "other"; }
    if (starts(b, "{\\rtf") || starts(b, "\xd0\xcf\x11\xe0")) return "doc";
    return "other";
  }

  return { MAX, readDocument, kindOf, parseQA, parseChoices, parsePairs };
})();
