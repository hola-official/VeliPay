/**
 * Builds a narration track aligned to the finished cut.
 *
 *   node scripts/voiceover.mjs                 # synthesise, report the fit
 *   node scripts/voiceover.mjs --voice Zira    # pick a voice
 *   node scripts/voiceover.mjs --rate 1        # -10 (slow) .. 10 (fast)
 *   node scripts/voiceover.mjs --mux           # and lay it into the video
 *
 * Speech comes from the Windows speech engine, which is already on the
 * machine -- no model download, no API key, nothing to upload. It is a
 * placeholder voice: good enough to cut against and to check the timing, not
 * good enough to submit. Record over it with
 *   node scripts/edit-demo.mjs --voice docs/voiceover.wav
 * and this script's real value remains, which is the fit report below.
 *
 * Alignment comes from docs/demo-output/timeline.json -- act positions in the
 * FINISHED cut. Neither the raw recording's timestamps nor the ones printed in
 * DEMO_SCRIPT.md locate anything in the edited file: trimming moves the acts
 * and every chapter card pushes what follows later.
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "..");
const DOCS = path.join(ROOT, "docs");
const OUT = path.join(DOCS, "demo-output");
const VOICE_DIR = path.join(OUT, "voice");
const TRACK = path.join(DOCS, "voiceover.wav");

const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const VOICE = arg("--voice", "Zira");
/* Kokoro is an offline neural voice that ships with the unveo skill; SAPI is
   the one Windows already has. Kokoro sounds enough better that it is the
   default when its model is on disk, but SAPI stays reachable so this script
   still runs on a machine without unveo. */
const UNVEO_HOME = path.join(os.homedir(), ".unveo");
const UNVEO_PY = path.join(UNVEO_HOME, "venv", "Scripts", "python.exe");
const UNVEO_SKILL = path.join(os.homedir(), ".claude", "skills", "unveo");
const KOKORO_VOICE = arg("--kokoro-voice", "bm_fable");
const KOKORO_RATE = arg("--kokoro-rate", "+0%");
const ENGINE = arg("--engine", "");
/* How many Kokoro processes to run at once. One process does not saturate
   this machine -- onnxruntime's own threading got it to about 2.5 of 4 cores
   and no further -- so the remaining speed is in running several. Each loads
   its own copy of the model (about 450 MB), which is the reason this is a
   choice and not simply the core count. */
const JOBS = Math.max(1, Number(arg("--jobs", "1")) || 1);

/**
 * How to read the terms a speech engine gets wrong.
 *
 * These are spelled for the ear, not the eye. A listener hears "B N two five
 * four" and knows the curve; they hear espeak's attempt at "BN254" and hear
 * noise. Left alone deliberately: Soroban, NIST and FIPS, which are said as
 * words and which espeak already reads correctly.
 */
const SAY_AS = {
  XLM: "X L M",
  BN254: "B N two-five-four",
  ed25519: "E D twenty-five five nineteen",
  "ML-DSA-65": "M L D S A sixty-five",
  API: "A P I",
  USDC: "U S D C",
  SDK: "S D K",
  CLI: "C L I",
  MCP: "M C P",
  "HKDF-SHA256": "H K D F, S H A two fifty-six",
  X25519: "X twenty-five five nineteen",
  "AES-256-GCM": "A E S two fifty-six, G C M",
  SAC: "S A C",
  "SEP-41": "SEP forty-one",
  x402: "x four-oh-two",
};
const RATE = Number(arg("--rate", "0"));
const MUX = process.argv.includes("--mux");

const CANDIDATES = [
  process.env.FFMPEG_DIR && path.join(process.env.FFMPEG_DIR, "ffmpeg.exe"),
  "ffmpeg",
  path.join(process.env.USERPROFILE ?? "", "tools", "ffmpeg", "ffmpeg.exe"),
  path.join(process.env.LOCALAPPDATA ?? "", "Microsoft", "WinGet", "Links", "ffmpeg.exe"),
].filter(Boolean);
let FF = "ffmpeg";
let FP = "ffprobe";

async function resolveFfmpeg() {
  for (const c of CANDIDATES) {
    try {
      await exec(c, ["-version"]);
      FF = c;
      FP = c === "ffmpeg" ? "ffprobe" : path.join(path.dirname(c), "ffprobe.exe");
      return true;
    } catch {
      /* next */
    }
  }
  return false;
}

const exists = async (f) => !!(await fs.stat(f).catch(() => null));

const dur = async (f) =>
  Number((await exec(FP, ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", f])).stdout.trim());

/**
 * Speak one act to a wav. The text goes via a UTF-8 file rather than the
 * command line: the narration contains apostrophes, em dashes and parentheses,
 * all of which PowerShell would otherwise try to interpret.
 */
async function speak(text, wav, txt) {
  await fs.writeFile(txt, text, "utf8");
  const ps = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$match = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Name -like '*${VOICE}*' } | Select-Object -First 1
if ($match) { $s.SelectVoice($match.VoiceInfo.Name) }
$s.Rate = ${Math.max(-10, Math.min(10, RATE))}
$s.SetOutputToWaveFile('${wav.replace(/\\/g, "\\\\")}')
$s.Speak([IO.File]::ReadAllText('${txt.replace(/\\/g, "\\\\")}', [Text.Encoding]::UTF8))
$s.Dispose()`;
  await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { maxBuffer: 1 << 24 });
}

async function main() {
  if (!(await resolveFfmpeg())) {
    console.error("\n  ffmpeg not found. See scripts/edit-demo.mjs for where it is looked for.\n");
    process.exit(1);
  }
  let timeline;
  try {
    timeline = JSON.parse(await fs.readFile(path.join(OUT, "timeline.json"), "utf8"));
  } catch {
    console.error("\n  docs/demo-output/timeline.json is missing. Run: npm run demo:edit\n");
    process.exit(1);
  }
  await fs.mkdir(VOICE_DIR, { recursive: true });

  const engine = ENGINE || ((await exists(UNVEO_PY)) ? "kokoro" : "sapi");
  if (engine === "kokoro" && !(await exists(UNVEO_PY))) {
    console.error("\n  Kokoro was asked for but unveo's venv is not at " + UNVEO_PY +
      "\n  Install it with: npx unveo@latest --agent claude\n");
    process.exit(1);
  }
  const spoken_acts = timeline.acts.filter((a) => a.narration);
  if (engine === "kokoro") {
    /* One process for every act: loading the model costs far more than
       speaking a line, so per-act calls would dominate the run. */
    /* Longest act first into the emptiest shard, so one 140-word act does not
       leave two processes idle while the third finishes. */
    const shards = Array.from({ length: Math.min(JOBS, spoken_acts.length) }, () => []);
    for (const a of [...spoken_acts].sort((x, y) => y.narration.length - x.narration.length)) {
      shards.sort((u, v) => u.reduce((n, b) => n + b.narration.length, 0) - v.reduce((n, b) => n + b.narration.length, 0));
      shards[0].push(a);
    }
    console.log(`\n  kokoro ${KOKORO_VOICE} · rate ${KOKORO_RATE} · ${spoken_acts.length} acts` +
      `${shards.length > 1 ? ` · ${shards.length} processes` : ""}\n`);

    const runs = await Promise.all(shards.map(async (acts, i) => {
      const job = path.join(VOICE_DIR, `kokoro-job${i}.json`);
      await fs.writeFile(job, JSON.stringify({
        voice: KOKORO_VOICE,
        rate: KOKORO_RATE,
        say_as: SAY_AS,
        jobs: acts.map((a) => ({ text: a.narration, wav: path.join(VOICE_DIR, `act${a.n}.wav`) })),
      }), "utf8");
      return exec(UNVEO_PY, [path.join(ROOT, "scripts", "kokoro-say.py"), job], {
        env: { ...process.env, UNVEO_SKILL, UNVEO_HOME },
        maxBuffer: 1 << 24,
      }).catch((e) => ({ stdout: "", stderr: String(e) }));
    }));
    const bad = runs.flatMap((r) => (r.stdout || "").split(/\r?\n/))
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .find((o) => o && o.error);
    if (bad) { console.error(`\n  ${bad.error}\n`); process.exit(1); }
    const missing = spoken_acts.filter((a) => !fsSync.existsSync(path.join(VOICE_DIR, `act${a.n}.wav`)));
    if (missing.length) {
      console.error(`\n  no audio for act(s) ${missing.map((a) => a.n).join(", ")}:\n` +
        runs.map((r) => r.stderr).filter(Boolean).join("\n").slice(0, 900) + "\n");
      process.exit(1);
    }
  }

  if (engine === "sapi") console.log(`\n  voice ${VOICE} · rate ${RATE}\n`);
  const pieces = [];
  let over = 0;

  for (const a of timeline.acts) {
    if (!a.narration) continue;
    const wav = path.join(VOICE_DIR, `act${a.n}.wav`);
    if (engine === "sapi") {
      const txt = path.join(VOICE_DIR, `act${a.n}.txt`);
      await speak(a.narration, wav, txt);
    }
    const spoken = await dur(wav);
    const fits = spoken <= a.screenSec;
    if (!fits) over += spoken - a.screenSec;
    console.log(
      `  ${String(a.n).padStart(2)}. ${a.title.slice(0, 38).padEnd(38)} ` +
        `${spoken.toFixed(1)}s spoken / ${a.screenSec.toFixed(1)}s screen  ` +
        `${fits ? "ok" : `OVER by ${(spoken - a.screenSec).toFixed(1)}s`}`,
    );
    pieces.push({ ...a, wav, spoken });
  }

  /* Lay each act's speech at its own start time, padding the gaps with
     silence, so the words land on the pictures they describe. adelay takes
     milliseconds; amix would duck the levels, so amerge-free summation via
     `amix=normalize=0` keeps each clip at the level it was spoken. */
  const inputs = [];
  const filters = [];
  for (const [i, p] of pieces.entries()) {
    inputs.push("-i", p.wav);
    const ms = Math.round(p.startSec * 1000);
    filters.push(`[${i}:a]adelay=${ms}|${ms},aresample=48000[a${i}]`);
  }
  const total = timeline.acts.at(-1).startSec + timeline.acts.at(-1).screenSec;
  filters.push(
    `${pieces.map((_, i) => `[a${i}]`).join("")}amix=inputs=${pieces.length}:normalize=0:dropout_transition=0,` +
      `apad=whole_dur=${total.toFixed(2)}[out]`,
  );

  await exec(FF, [
    "-hide_banner", "-loglevel", "error", "-y",
    ...inputs,
    "-filter_complex", filters.join(";"),
    "-map", "[out]", "-ac", "2", "-ar", "48000", TRACK,
  ], { maxBuffer: 1 << 26 });

  console.log(`\n  track     ${path.relative(ROOT, TRACK)}  (${(await dur(TRACK)).toFixed(1)}s)`);
  if (over > 0.5) {
    console.log(`  WARNING   narration overruns its pictures by ${over.toFixed(1)}s in total`);
    console.log(`            slow the recording, or cut words -- see docs/STORYBOARD.md`);
  }

  if (MUX) {
    /* timeline.json records the cut it was written for, but that file can be
       gone or renamed -- a tour render and a short render write different
       names, and the media is gitignored, so whichever was built last is what
       survives. Falling back beats failing after an hour of synthesis, and
       the chosen file is printed, because quietly narrating a different video
       than the one asked for would be worse than an error. */
    const named = path.join(DOCS, path.basename(timeline.video ?? ""));
    const video = (await exists(named))
      ? named
      : (await [path.join(DOCS, "veilpay-tour.mp4"), path.join(DOCS, "veilpay-demo.mp4")]
          .reduce(async (acc, f) => (await acc) || ((await exists(f)) ? f : null), Promise.resolve(null)));
    if (!video) {
      console.error(`\n  no video to narrate. timeline.json names ${timeline.video}, which is not there,` +
        `\n  and neither veilpay-tour.mp4 nor veilpay-demo.mp4 is in docs/. Record one first:` +
        `\n    npm run demo:tour   (or demo:record), then npm run demo:edit\n`);
      process.exit(1);
    }
    if (video !== named) {
      console.log(`  note      timeline.json names ${path.basename(named)}, which is gone; ` +
        `using ${path.basename(video)}`);
    }
    const out = video.replace(/\.mp4$/, "-narrated.mp4");
    await exec(FF, [
      "-hide_banner", "-loglevel", "error", "-y",
      "-i", video, "-i", TRACK,
      "-map", "0:v:0", "-map", "1:a:0",
      "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", out,
    ], { maxBuffer: 1 << 26 });
    console.log(`  narrated  ${path.relative(ROOT, out)}  (${(await dur(out)).toFixed(1)}s)`);
  }
  console.log(`\n  This is a synthetic placeholder voice. Record your own over it:`);
  console.log(`    node scripts/edit-demo.mjs --voice docs/voiceover.wav\n`);
}

main().catch((e) => {
  console.error(`\n  voiceover failed: ${(e.stderr || e.message).split("\n").slice(0, 3).join(" ")}\n`);
  process.exit(1);
});
