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

  console.log(`\n  voice ${VOICE} · rate ${RATE}\n`);
  const pieces = [];
  let over = 0;

  for (const a of timeline.acts) {
    if (!a.narration) continue;
    const wav = path.join(VOICE_DIR, `act${a.n}.wav`);
    const txt = path.join(VOICE_DIR, `act${a.n}.txt`);
    await speak(a.narration, wav, txt);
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
    const video = path.join(DOCS, path.basename(timeline.video));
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
