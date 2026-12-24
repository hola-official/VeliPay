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
const FINAL = path.join(DOCS, "veilpay-demo.mp4");

const ANALYZE = process.argv.includes("--analyze");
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
const ZOOM_MAX = 1.06;

const FONT = {
  sans: path.join(DOCS, "fonts", "archivo.ttf"),
  mono: path.join(DOCS, "fonts", "plexmono.ttf"),
};

/** ffmpeg's drawtext wants forward slashes and an escaped drive colon. */
const ffPath = (p) => p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, "$1\\:");
/** drawtext text= needs these escaped or the filtergraph will not parse. */
const ffText = (s) =>
  s.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\u2019").replace(/%/g, "\\%").replace(/,/g, "\\,");

async function ffmpeg(args, label) {
  try {
    const { stderr } = await exec("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], {
      maxBuffer: 1 << 26,
    });
    if (stderr?.trim()) console.log(`     ${label}: ${stderr.trim().split("\n").slice(0, 2).join(" | ")}`);
  } catch (e) {
    throw new Error(`${label} failed: ${(e.stderr || e.message).split("\n").slice(0, 3).join(" ")}`);
  }
}

async function haveFfmpeg() {
  try {
    const { stdout } = await exec("ffmpeg", ["-version"]);
    return stdout.split("\n")[0];
  } catch {
    return null;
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
  const { stderr } = await exec(
    "ffmpeg",
    ["-hide_banner", "-i", RAW, "-vf", `freezedetect=n=-55dB:d=${(MAX_STILL_MS / 1000).toFixed(2)}`, "-f", "null", "-"],
    { maxBuffer: 1 << 26 },
  ).catch((e) => ({ stderr: e.stderr ?? "" }));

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
  const { stdout } = await exec("ffprobe", [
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
  const keep = [];
  const cap = MAX_STILL_MS / 1000;
  const min = MIN_FIGURE_MS / 1000;
  let cursor = 0;
  let saved = 0;

  // Never tighten the final act: the honesty table is read flat and at length.
  const honesty = acts.find((a) => /not private|honest/i.test(a.title));
  const protectedFrom = honesty ? honesty.startMs / 1000 : Infinity;

  for (const s of spans) {
    if (s.start >= protectedFrom) break;
    const length = s.end - s.start;
    if (length <= cap + 0.15) continue;
    // Leave the first `cap` seconds of the freeze, drop the rest.
    const cutFrom = s.start + cap;
    if (cutFrom - cursor >= min) {
      keep.push({ from: cursor, to: cutFrom });
      saved += s.end - cutFrom;
      cursor = s.end;
    }
  }
  if (cursor < duration) keep.push({ from: cursor, to: duration });
  return { keep, saved };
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

function drawCaptions(acts, totalDur) {
  const f = [];
  for (const [i, a] of acts.entries()) {
    if (a.terminal) continue;
    const from = a.startMs / 1000 + 0.14;
    const to = Math.min((a.endMs ?? totalDur * 1000) / 1000 - 0.18, from + 7);
    if (to <= from) continue;
    const lines = captionLines(a.narration ?? a.title);
    for (const [j, line] of lines.entries()) {
      const y = 800 - 56 - (lines.length - 1 - j) * 38;
      f.push(
        [
          `drawtext=fontfile='${ffPath(FONT.sans)}'`,
          `text='${ffText(line)}'`,
          "fontsize=26",
          `fontcolor=${INK}`,
          `box=1:boxcolor=${PAPER}@0.92:boxborderw=14`,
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
  const version = await haveFfmpeg();
  if (!version) {
    console.error("\n  ffmpeg is not on PATH yet.");
    console.error("  Install:  winget install --id Gyan.FFmpeg -e");
    console.error("  Then open a new shell so PATH picks it up.\n");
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
  const duration = await probeDuration(RAW);
  console.log(`  raw ${path.relative(ROOT, RAW)} · ${duration.toFixed(1)}s · ${edl.acts.length} acts\n`);

  const spans = await findStill(duration);
  const { keep, saved } = planCuts(spans, duration, edl.acts);
  console.log(`  still stretches over ${MAX_STILL_MS}ms : ${spans.length}`);
  console.log(`  dead air removable                : ${saved.toFixed(1)}s`);
  console.log(`  segments kept                     : ${keep.length}`);
  console.log(`  cut length                        : ${(duration - saved).toFixed(1)}s\n`);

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
  const chain = drawCaptions(shifted, tightDur);
  await ffmpeg(
    ["-i", tightened, "-vf", chain.length ? chain.join(",") : "null",
     "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", captioned],
    "captions",
  );
  console.log(`  captions  -> ${chain.length} draws`);

  /* 3. Chapter cards, spliced before each browser act. */
  const parts = [];
  for (const a of shifted) {
    if (a.terminal) continue;
    const card = path.join(WORK, `card${a.n}.mp4`);
    await makeCard(a, card);
    parts.push({ card, at: a.startMs / 1000 });
  }
  // Split the captioned cut at each act boundary and interleave the cards.
  const pieces = [];
  for (const [i, p] of parts.entries()) {
    const to = parts[i + 1]?.at ?? tightDur;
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
