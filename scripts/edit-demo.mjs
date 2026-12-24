/**
 * Edits the raw walkthrough into a cut demo.
 *
 *   node scripts/edit-demo.mjs --analyze   # report dead air, change nothing
 *   node scripts/edit-demo.mjs             # cut + captions + zooms + cards
 *   node scripts/edit-demo.mjs --voice docs/voiceover.wav
 *
 * Reads docs/demo-output/edl.json -- the edit list the recorder itself wrote,
 * so cuts are made against what the run actually did rather than inferred from
 * frame differences. Where the EDL is absent it falls back to parsing the
 * timestamps out of DEMO_SCRIPT.md.
 *
 * Governed by docs/DEMO_STYLE.md. The rules that are enforced in code here,
 * because they are the ones easy to break by accident:
 *   - no figure on screen for less than MIN_FIGURE_MS
 *   - no zoom past 1.06
 *   - the honesty act is never trimmed
 *   - captions come from the script, never from a transcript
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "..");
const DOCS = path.join(ROOT, "docs");
const OUT = path.join(DOCS, "demo-output");
const WORK = path.join(OUT, "work");
const RAW = path.join(DOCS, "veilpay-walkthrough.webm");
/* The short judge cut and the full tour are different films from different
   takes, and both are wanted. Naming them the same file meant whichever ran
   last silently replaced the other. The EDL records which mode recorded it. */
let FINAL = path.join(DOCS, "veilpay-demo.mp4");

const ANALYZE = process.argv.includes("--analyze");
const NO_ZOOM = process.argv.includes("--no-zoom");
const voiceAt = process.argv.indexOf("--voice");
const VOICE = voiceAt > -1 ? path.resolve(process.argv[voiceAt + 1]) : null;

/* ---- Style, from docs/DEMO_STYLE.md ----------------------------------- */
const INK = "0x13181f";
const PAPER = "0xe3e7ec";
const MUTE = "0x525d6b";
const FPS = 25;
const MAX_STILL_MS = 900;    // trim stillness beyond this
const MIN_FIGURE_MS = 1600;  // never show a figure for less than this
const CARD_MS = 1200;        // chapter card on screen
// 1.06 was the style guide ceiling, but on this UI a centre crop at 1.06
// visibly eats the console sidebar -- 3% a side is ~38px, and the nav lives
// there. 1.035 reads as a push without removing anything a viewer needs.
// Pass --no-zoom to drop it entirely.
const ZOOM_MAX = 1.035;

const FONT = {
  sans: path.join(DOCS, "fonts", "archivo.ttf"),
  mono: path.join(DOCS, "fonts", "plexmono.ttf"),
};

/** ffmpeg's drawtext wants forward slashes and an escaped drive colon. */
const ffPath = (p) => p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, "$1\\:");
/** drawtext text= needs these escaped or the filtergraph will not parse. */
const ffText = (s) =>
  s.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\u2019").replace(/%/g, "\\%").replace(/,/g, "\\,");

/**
 * Where ffmpeg is. PATH first, then the places a winget install puts it --
 * winget drops the binary before it updates PATH, and a shell opened earlier
 * never sees the change at all, so looking only at PATH fails on a machine
 * where ffmpeg is perfectly well installed.
 */
const CANDIDATES = [
  process.env.FFMPEG_DIR && path.join(process.env.FFMPEG_DIR, "ffmpeg.exe"),
  "ffmpeg",
  path.join(process.env.USERPROFILE ?? "", "tools", "ffmpeg", "ffmpeg.exe"),
  path.join(process.env.LOCALAPPDATA ?? "", "Microsoft", "WinGet", "Links", "ffmpeg.exe"),
].filter(Boolean);
let FF = "ffmpeg";
let FP = "ffprobe";

async function resolveFfmpeg() {
  for (const cand of CANDIDATES) {
    try {
      const { stdout } = await exec(cand, ["-version"]);
      FF = cand;
      FP = cand === "ffmpeg" ? "ffprobe" : path.join(path.dirname(cand), "ffprobe.exe");
      return stdout.split("\n")[0];
    } catch {
      /* try the next one */
    }
  }
  return null;
}

async function ffmpeg(args, label) {
  try {
    const { stderr } = await exec(FF, ["-hide_banner", "-loglevel", "error", "-y", ...args], {
      maxBuffer: 1 << 26,
    });
    if (stderr?.trim()) console.log(`     ${label}: ${stderr.trim().split("\n").slice(0, 2).join(" | ")}`);
  } catch (e) {
    throw new Error(`${label} failed: ${(e.stderr || e.message).split("\n").slice(0, 3).join(" ")}`);
  }
}



/* ---- The edit list ----------------------------------------------------- */
async function loadEdl() {
  try {
    return JSON.parse(await fs.readFile(path.join(OUT, "edl.json"), "utf8"));
  } catch {
    // Older takes predate edl.json; recover the act boundaries from the script
    // so an existing recording can still be cut without re-recording it.
    const md = await fs.readFile(path.join(ROOT, "DEMO_SCRIPT.md"), "utf8");
    const acts = [];
    const re = /^## (\d+):(\d{2}) · (\d+)\. (.+)$/gm;
    let m;
    while ((m = re.exec(md))) {
      const startMs = (Number(m[1]) * 60 + Number(m[2])) * 1000;
      const title = m[4].replace(/\s*\[.*\]$/, "").trim();
      acts.push({ n: Number(m[3]), id: `act${m[3]}`, title, startMs, terminal: /\[.*terminal.*\]/.test(m[4]) });
    }
    const quotes = [...md.matchAll(/^> (.+)$/gm)].map((q) => q[1]);
    acts.forEach((a, i) => {
      a.narration = quotes[i] ?? "";
      a.words = (a.narration.match(/\S+/g) ?? []).length;
    });

    /* DEMO_SCRIPT.md quotes FINISHED-CUT times: each act after a terminal one
       is pushed later by the length of the terminal clip that gets spliced in.
       The browser track has no such clip, so those timestamps have to be
       un-shifted before they can index into it -- otherwise the last act is
       quoted at 3:00 against a 2:58 recording and every cut after it is wrong. */
    let shift = 0;
    for (const a of acts) {
      a.startMs = Math.max(0, a.startMs - shift);
      if (a.terminal) shift += (a.words / 150) * 60000;
    }
    acts.forEach((a, i) => {
      a.endMs = acts[i + 1]?.startMs ?? null;
    });
    console.log("  no edl.json — recovered act boundaries from DEMO_SCRIPT.md");
    return { video: path.relative(ROOT, RAW), fps: FPS, acts, recovered: true };
  }
}

/* ---- Find real dead air ------------------------------------------------ */
async function findStill(duration) {
  // freezedetect reports stretches where the picture does not change. The EDL
  // says where the recorder MEANT to pause; this says where it actually sat
  // still, which also catches network waits nobody planned.
  // -55dB means "almost bit-identical", which nothing in this app ever is:
  // the connection dot pulses on a 2s loop and the freshness line ticks, so a
  // screen a human reads as perfectly static still differs frame to frame.
  // -42dB treats "nothing a viewer cares about moved" as still, which is the
  // question actually being asked.
  const threshold = process.env.FREEZE_DB ?? "-42dB";
  const { stderr, failed } = await exec(
    FF,
    ["-hide_banner", "-i", RAW, "-vf", `freezedetect=n=${threshold}:d=${(MAX_STILL_MS / 1000).toFixed(2)}`, "-f", "null", "-"],
    { maxBuffer: 1 << 26 },
  ).catch((e) => ({ stderr: e.stderr ?? "", failed: !e.stderr }));
  // A swallowed failure here looks exactly like "no dead air found", which
  // would silently produce an uncut video. Say so instead.
  if (failed) throw new Error("freezedetect produced no output — ffmpeg could not read the video");

  const spans = [];
  let start = null;
  for (const line of stderr.split("\n")) {
    const s = line.match(/freeze_start:\s*([\d.]+)/);
    const e = line.match(/freeze_end:\s*([\d.]+)/);
    if (s) start = Number(s[1]);
    if (e && start !== null) {
      spans.push({ start, end: Number(e[1]) });
      start = null;
    }
  }
  if (start !== null) spans.push({ start, end: duration });
  return spans;
}

async function probeDuration(file) {
  const { stdout } = await exec(FP, [
    "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file,
  ]);
  return Number(stdout.trim());
}

/**
 * Keep every moment, but cap how long the picture may sit still. A freeze is
 * shortened to MAX_STILL_MS rather than removed, so nothing that happened is
 * ever cut out -- only waiting is.
 */
function planCuts(spans, duration, acts) {
  const min = MIN_FIGURE_MS / 1000;

  /* A still screen is not automatically dead air. The recorder holds each act
     for as long as its narration needs, so most of this stillness is the time
     a viewer spends LISTENING. Cut it and the voiceover no longer fits the
     picture -- which is the one thing the recording was built to guarantee.

     So an act may only be tightened by its overrun: the screen time it has
     beyond what its own narration requires. An act that is already shorter
     than its narration has no dead air to give, however still it looks. */
  const budget = new Map();
  for (const [i, a] of acts.entries()) {
    const end = a.endMs ?? duration * 1000;
    const screen = end - a.startMs;
    const needs = a.needsMs ?? (a.words ? (a.words / 150) * 60000 : screen);
    const protectedAct = a.terminal || /not private|honest/i.test(a.title);
    budget.set(i, { from: a.startMs / 1000, to: end / 1000, overrun: protectedAct ? 0 : Math.max(0, screen - needs) / 1000 });
  }

  const actAt = (t) => [...budget.entries()].find(([, b]) => t >= b.from && t < b.to)?.[0];

  const keep = [];
  let cursor = 0;
  let saved = 0;
  for (const s of spans) {
    const i = actAt(s.start);
    if (i === undefined) continue;
    const b = budget.get(i);
    if (b.overrun <= 0.2) continue;             // this act owes its time to the voice
    const length = s.end - s.start;
    const take = Math.min(length - min, b.overrun);
    if (take <= 0.2) continue;
    const cutFrom = s.end - take;
    if (cutFrom - cursor >= min) {
      keep.push({ from: cursor, to: cutFrom });
      saved += take;
      b.overrun -= take;
      cursor = s.end;
    }
  }
  if (cursor < duration) keep.push({ from: cursor, to: duration });
  return { keep, saved, budget };
}

/* ---- Captions ---------------------------------------------------------- */
/** Two lines, at most 11 words a line, broken on a clause. */
function captionLines(text) {
  const clauses = text.split(/(?<=[.;:—])\s+/);
  const pick = clauses[0].split(/\s+/).length >= 4 ? clauses[0] : text;
  const words = pick.replace(/\s+/g, " ").trim().split(" ").slice(0, 22);
  if (words.length <= 11) return [words.join(" ")];
  const half = Math.ceil(words.length / 2);
  return [words.slice(0, half).join(" "), words.slice(half).join(" ")];
}

/**
 * One keyword per act, and only a term the narration has just introduced.
 * Matched on the act id so a re-timed recording keeps them attached to the
 * right moment. Set in mono, because every one of these is a record.
 */
const KEYWORDS = {
  sealed: "Pedersen commitment",
  public: "one total, no parts",
  auditor: "X25519 -> AES-256-GCM",
  currency: "quoted backwards",
  agents: "ExceedsMaxPerTx (#7)",
  honesty: "",
};

/** Titles, for takes recovered from DEMO_SCRIPT.md where ids are act1..actN. */
const KEYWORD_BY_TITLE = [
  [/sealed batch/i, KEYWORDS.sealed],
  [/stranger sees/i, KEYWORDS.public],
  [/auditor opens/i, KEYWORDS.auditor],
  [/money they actually spend|another currency/i, KEYWORDS.currency],
  [/overspend|agent/i, KEYWORDS.agents],
];

function keywordFor(a) {
  if (a.id in KEYWORDS) return KEYWORDS[a.id];
  return KEYWORD_BY_TITLE.find(([re]) => re.test(a.title))?.[1] ?? "";
}

/** Keyword: 180 ms in, 1.4 s hold, 220 ms out. Arrives, then never moves. */
function drawKeywords(acts, totalDur) {
  const f = [];
  for (const a of acts) {
    const word = keywordFor(a);
    if (!word || a.terminal) continue;
    const end = (a.endMs ?? totalDur * 1000) / 1000;
    const from = Math.min(a.startMs / 1000 + 1.1, end - 2.0);
    const to = Math.min(from + 1.8, end - 0.3);
    if (to <= from) continue;
    f.push(
      [
        `drawtext=fontfile='${ffPath(FONT.mono)}'`,
        `text='${ffText(word)}'`,
        "fontsize=22",
        `fontcolor=${INK}`,
        `box=1:boxcolor=${PAPER}@0.94:boxborderw=12`,
        `bordercolor=${INK}@0.10:borderw=1`,
        "x=w-tw-96",
        "y=96",
        // opacity ramp via alpha, so it fades rather than snapping on
        `alpha='if(lt(t,${from.toFixed(2)}),0,if(lt(t,${(from + 0.18).toFixed(2)}),(t-${from.toFixed(2)})/0.18,` +
          `if(lt(t,${(to - 0.22).toFixed(2)}),1,if(lt(t,${to.toFixed(2)}),(${to.toFixed(2)}-t)/0.22,0))))'`,
        `enable='between(t,${from.toFixed(2)},${to.toFixed(2)})'`,
      ].join(":"),
    );
  }
  return f;
}

/**
 * A subtle push onto the figure the narration is naming. One per act, capped
 * at ZOOM_MAX -- past about 1.08 at this size the UI's hairlines start to
 * crawl and the whole frame looks resampled, which is worse than no zoom.
 *
 * zoompan runs on its own timebase, so the window is expressed in frames
 * rather than seconds: `on` is the output frame number.
 */
function drawZooms(acts, totalDur, fps = FPS) {
  if (NO_ZOOM) return [];
  const windows = [];
  for (const a of acts) {
    if (a.terminal || /honest|not private/i.test(a.title)) continue;  // never zoom the honesty act
    const end = (a.endMs ?? totalDur * 1000) / 1000;
    const from = a.startMs / 1000 + 1.6;
    const to = Math.min(from + 0.48, end - 0.6);
    if (to <= from) continue;
    windows.push({ a: Math.round(from * fps), b: Math.round(to * fps), hold: Math.round((end - 0.3) * fps) });
  }
  if (!windows.length) return [];
  // Build one piecewise expression: ramp inside each window, hold after, 1 elsewhere.
  const z = windows
    .map((w) => `if(between(on,${w.a},${w.b}),1+${(ZOOM_MAX - 1).toFixed(3)}*(on-${w.a})/${w.b - w.a},` +
                `if(between(on,${w.b},${w.hold}),${ZOOM_MAX},`)
    .join("");
  const expr = `${z}1${")".repeat(windows.length * 2)}`;
  return [
    `zoompan=z='${expr}':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1280x800:fps=${fps}`,
  ];
}

function drawCaptions(acts, totalDur) {
  const f = [];
  for (const [i, a] of acts.entries()) {
    if (a.terminal) continue;
    const from = a.startMs / 1000 + 0.14;
    const to = Math.min((a.endMs ?? totalDur * 1000) / 1000 - 0.18, from + 7);
    if (to <= from) continue;
    const lines = captionLines(a.narration ?? a.title);
    for (const [j, line] of lines.entries()) {
      // 56 px was measured to the TOP of the glyphs, so a two-line caption ran
      // within a few pixels of the frame edge. Measure up from the bottom of
      // the last line instead.
      const y = 800 - 72 - 34 - (lines.length - 1 - j) * 38;
      f.push(
        [
          `drawtext=fontfile='${ffPath(FONT.sans)}'`,
          `text='${ffText(line)}'`,
          "fontsize=26",
          `fontcolor=${INK}`,
          // A paper plate on a paper page is invisible, so the caption floated
          // loose over the UI. The hairline is the same relationship a panel
          // has to the page in the app.
          `box=1:boxcolor=${PAPER}@0.94:boxborderw=16`,
          `bordercolor=${INK}@0.10:borderw=1`,
          "x=72",
          `y=${y}`,
          `enable='between(t,${from.toFixed(2)},${to.toFixed(2)})'`,
        ].join(":"),
      );
    }
  }
  return f;
}

/* ---- Chapter cards ----------------------------------------------------- */
async function makeCard(a, file) {
  const num = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"][a.n - 1] ?? String(a.n);
  const filters = [
    `drawtext=fontfile='${ffPath(FONT.mono)}':text='${ffText(num)}':fontsize=18:fontcolor=${MUTE}:x=104:y=330`,
    `drawtext=fontfile='${ffPath(FONT.sans)}':text='${ffText(a.title)}':fontsize=46:fontcolor=${INK}:x=104:y=372`,
    // the margin rule the app's panels carry -- the only ornament in the edit
    `drawbox=x=104:y=448:w=72:h=2:color=${INK}:t=fill`,
    // 160 ms dip in and out, the one transition allowed at a chapter boundary
    `fade=t=in:st=0:d=0.16,fade=t=out:st=${(CARD_MS / 1000 - 0.16).toFixed(2)}:d=0.16`,
  ];
  await ffmpeg(
    [
      "-f", "lavfi", "-i", `color=c=${PAPER}:s=1280x800:r=${FPS}:d=${(CARD_MS / 1000).toFixed(2)}`,
      "-vf", filters.join(","),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
      file,
    ],
    `card ${a.n}`,
  );
}

/* ---- Main -------------------------------------------------------------- */
async function main() {
  const version = await resolveFfmpeg();
  if (!version) {
    console.error("\n  ffmpeg is not on PATH yet.");
    console.error("  Install:  winget install --id Gyan.FFmpeg -e");
    console.error("  Or point at one:  FFMPEG_DIR=/path/to/bin npm run demo:edit\n");
    process.exit(1);
  }
  await fs.access(RAW).catch(() => {
    console.error(`\n  ${path.relative(ROOT, RAW)} is missing. Record it first: npm run demo:record\n`);
    process.exit(1);
  });
  for (const face of Object.values(FONT)) {
    await fs.access(face).catch(() => {
      console.error(`\n  missing typeface ${path.relative(ROOT, face)} — see docs/DEMO_STYLE.md\n`);
      process.exit(1);
    });
  }
  await fs.mkdir(WORK, { recursive: true });

  console.log(`\n  ${version}`);
  const edl = await loadEdl();
  if (edl.tour) FINAL = path.join(DOCS, "veilpay-tour.mp4");
  const duration = await probeDuration(RAW);
  console.log(`  raw ${path.relative(ROOT, RAW)} · ${duration.toFixed(1)}s · ${edl.acts.length} acts\n`);

  const spans = await findStill(duration);
  const { keep, saved } = planCuts(spans, duration, edl.acts);
  console.log(`  still stretches over ${MAX_STILL_MS}ms : ${spans.length}`);
  console.log(`  dead air removable                : ${saved.toFixed(1)}s`);
  console.log(`  segments kept                     : ${keep.length}`);
  // Compare like with like: the browser track only owes screen time to the
  // acts that are IN it. A terminal act is a separate clip by design, so
  // counting its narration against the browser track invents a shortfall.
  const need = (a) => a.needsMs ?? (a.words / (edl.wpm ?? 150)) * 60000;
  const narrationMs = edl.acts.filter((a) => !a.terminal).reduce((n, a) => n + need(a), 0);
  const terminalMs = edl.acts.filter((a) => a.terminal).reduce((n, a) => n + need(a), 0);
  console.log(`  terminal clip to shoot            : ${(terminalMs / 1000).toFixed(1)}s (separate)`);
  console.log(`  cut length                        : ${(duration - saved).toFixed(1)}s`);
  console.log(`  narration needs                   : ${(narrationMs / 1000).toFixed(1)}s`);
  const slack = duration - saved - narrationMs / 1000;
  console.log(`  picture minus voice               : ${slack >= 0 ? "+" : ""}${slack.toFixed(1)}s${slack < 0 ? "  <-- the voiceover will not fit" : ""}\n`);

  if (ANALYZE) {
    await fs.writeFile(
      path.join(OUT, "dead-air.json"),
      `${JSON.stringify({ duration, maxStillMs: MAX_STILL_MS, spans, keep, savedSeconds: saved }, null, 2)}\n`,
    );
    console.log("  wrote docs/demo-output/dead-air.json (nothing was changed)\n");
    return;
  }

  /* 1. Tighten: keep every event, cap the waiting. */
  const segs = [];
  for (const [i, k] of keep.entries()) {
    const file = path.join(WORK, `seg${String(i).padStart(2, "0")}.mp4`);
    await ffmpeg(
      ["-ss", k.from.toFixed(3), "-to", k.to.toFixed(3), "-i", RAW,
       "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-an", file],
      `segment ${i + 1}/${keep.length}`,
    );
    segs.push(file);
  }
  const listFile = path.join(WORK, "segments.txt");
  await fs.writeFile(listFile, segs.map((s) => `file '${s.replace(/\\/g, "/")}'`).join("\n"));
  const tightened = path.join(WORK, "tightened.mp4");
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", tightened], "concat");
  console.log(`  tightened -> ${(await probeDuration(tightened)).toFixed(1)}s`);

  /* 2. Captions, from the script. Act times shift once dead air is gone, so
        rescale them by the same ratio rather than quoting stale timestamps. */
  const tightDur = await probeDuration(tightened);
  const ratio = tightDur / duration;
  const shifted = edl.acts.map((a) => ({
    ...a,
    startMs: a.startMs * ratio,
    endMs: (a.endMs ?? duration * 1000) * ratio,
  }));
  const captioned = path.join(WORK, "captioned.mp4");
  const chain = [...drawZooms(shifted, tightDur), ...drawCaptions(shifted, tightDur), ...drawKeywords(shifted, tightDur)];
  await ffmpeg(
    ["-i", tightened, "-vf", chain.length ? chain.join(",") : "null",
     "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", captioned],
    "captions",
  );
  console.log(`  captions  -> ${drawCaptions(shifted, tightDur).length} draws, ${drawKeywords(shifted, tightDur).length} keywords, ${drawZooms(shifted, tightDur).length ? "zoom on" : "no zoom"}`);

  /* 3. Chapter cards, spliced before each browser act. */
  const parts = [];
  for (const a of shifted) {
    if (a.terminal) continue;
    const card = path.join(WORK, `card${a.n}.mp4`);
    await makeCard(a, card);
    // Carry the act itself. Looking it up by start time later matches the
    // wrong one: a terminal act takes no browser time, so the act after it
    // begins at exactly the same timestamp.
    parts.push({ card, at: a.startMs / 1000, act: a });
  }
  // Split the captioned cut at each act boundary and interleave the cards.
  const pieces = [];
  for (const [i, p] of parts.entries()) {
    // Never hand ffmpeg a range that runs backwards, whatever the act times say.
    const to = Math.min(parts[i + 1]?.at ?? tightDur, tightDur);
    if (to - p.at < 0.2) {
      console.log(`     body ${i + 1}: skipped, ${(to - p.at).toFixed(2)}s`);
      pieces.push(p.card);
      continue;
    }
    const body = path.join(WORK, `body${i}.mp4`);
    await ffmpeg(
      ["-ss", p.at.toFixed(3), "-to", to.toFixed(3), "-i", captioned,
       "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-an", body],
      `body ${i + 1}`,
    );
    pieces.push(p.card, body);
  }
  const finalList = path.join(WORK, "final.txt");
  await fs.writeFile(finalList, pieces.map((s) => `file '${s.replace(/\\/g, "/")}'`).join("\n"));

  const silent = path.join(WORK, "silent.mp4");
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", finalList, "-c", "copy", silent], "assemble");

  /* 4. Audio. There is none in the raw take, so this only runs when a
        voiceover is supplied; room tone alone would be dishonest padding. */
  if (VOICE) {
    await fs.access(VOICE);
    await ffmpeg(
      ["-i", silent, "-i", VOICE, "-map", "0:v:0", "-map", "1:a:0",
       "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", FINAL],
      "voiceover",
    );
  } else {
    await fs.copyFile(silent, FINAL);
  }

  /* Where each act begins in the FINISHED cut. Dead-air trimming moves the
     acts and every chapter card pushes the rest later, so neither the raw
     timestamps nor the ones in DEMO_SCRIPT.md locate anything in this file.
     The voiceover is aligned against this, not against either of those. */
  let at = 0;
  const timeline = [];
  for (const [i, part] of parts.entries()) {
    const body = Math.max(0, Math.min(parts[i + 1]?.at ?? tightDur, tightDur) - part.at);
    at += CARD_MS / 1000;
    const act = part.act;
    timeline.push({
      n: act?.n ?? i + 1,
      id: act?.id ?? `act${i + 1}`,
      title: act?.title ?? "",
      startSec: Number(at.toFixed(3)),
      screenSec: Number(body.toFixed(3)),
      narration: act?.narration ?? "",
    });
    at += body;
  }
  await fs.writeFile(
    path.join(OUT, "timeline.json"),
    `${JSON.stringify({ video: path.relative(ROOT, FINAL), cardSec: CARD_MS / 1000, acts: timeline }, null, 2)}\n`,
  );

  const out = await probeDuration(FINAL);
  const mins = `${Math.floor(out / 60)}:${String(Math.round(out % 60)).padStart(2, "0")}`;
  console.log(`\n  cut       ${path.relative(ROOT, FINAL)}  (${mins})`);
  console.log(`  cards     ${parts.length}`);
  console.log(`  audio     ${VOICE ? path.relative(ROOT, VOICE) : "none — pass --voice docs/voiceover.wav"}`);
  if (out > 300) console.log(`  WARNING   over the 5:00 ceiling by ${Math.round(out - 300)}s`);
  console.log();
}

main().catch((e) => {
  console.error(`\n  edit failed: ${e.message}\n`);
  process.exit(1);
});
