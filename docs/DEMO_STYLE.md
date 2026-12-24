# Demo video style guide

The video has to look like the product. VeilPay's interface is a released
document — security paper, ink, one emerald stamp where an authorised reader
has been — and a demo cut in the house style of a generic tech promo (neon
gradients, whooshes, drop shadows, a bouncing logo) would undercut the one
thing the whole project is selling, which is that it is sober enough to run
payroll through.

So: **the video is the document, filmed.** Nothing in the edit may introduce a
colour, a typeface or a motion the application does not already use.

Grounded in the actual recording: `docs/veilpay-walkthrough.webm`, 1280×800,
25 fps, VP9, 2:58.76, **no audio track**.

---

## 1. Colour — inherited, not invented

Taken from `apps/web/app/globals.css`. The edit adds no fourth colour.

| Token | Hex | In the video it means |
|---|---|---|
| ink | `#13181f` | caption text, title cards, the redaction bar |
| paper | `#e3e7ec` | title-card ground, caption plate |
| stamp | `#047857` | **only** a verified or decrypted value |
| warn | `#9a5b00` | **only** a cap being approached or a refusal |
| mute | `#525d6b` | secondary caption line, chapter number |

Two rules that are not negotiable, because they are the product's semantics:

- **Emerald only ever marks something that was proven.** Never use it for
  emphasis, a progress bar, or a logo.
- **Amber only ever marks a refusal or a limit.** A masked amount is *not*
  amber — masking is the product working, not a warning. The interface spent a
  whole redesign fixing exactly this confusion; do not reintroduce it in the
  edit.

## 2. Type

One family, the app's own: **Archivo** for captions and cards, **IBM Plex
Mono** for any figure, hash, error code or contract ID. A number shown in a
proportional face reads as marketing; the same number in mono reads as a
record. Every figure in this video is a record.

| Element | Size (1280×800) | Weight | Case |
|---|---|---|---|
| Caption, primary | 26 px | 500 | Sentence case |
| Caption, figure | 26 px mono | 500 | As printed |
| Chapter title | 46 px | 600 | Sentence case |
| Chapter number | 18 px mono | 400 | `I`–`VII` |

Never set a caption in all caps, and never put an ALL-CAPS tracked label above
one. Sentence case throughout, including chapter titles.

## 3. Captions

Captions carry the narration, so they come from `DEMO_SCRIPT.md` — the measured
script — and never from a transcription. The script is ground truth; a
transcript is a guess about ground truth.

- **Position:** bottom, 56 px from the frame edge, left-aligned to the content
  column rather than centred. Centred captions float; left-aligned ones belong
  to the page behind them.
- **Plate:** paper at 92 % opacity with a 1 px ink hairline at 12 % — the same
  relationship a panel has to the page in the app. No blur, no shadow, no
  rounded-pill background.
- **Length:** at most two lines, at most 11 words a line. Break on a clause,
  never mid-phrase.
- **Timing:** in 140 ms before the phrase is spoken, out 180 ms after. Opacity
  and a 6 px rise only — never slide in from the side.
- **Figures stay in mono** inside an otherwise proportional caption. `28.75
  XLM`, `ExceedsMaxPerTx (#7)`, `e3518c7e` are set as the records they are.

## 4. Cuts

The raw take is one continuous 2:58 shot, which is honest but slack: the
recorder deliberately holds each act long enough to read. The edit tightens
that without inventing anything.

- **No cut may change the order of events, re-time a transaction, or shorten a
  figure's time on screen below 1.6 s.** A judge who cannot read the hash gains
  nothing from a tighter cut.
- **Trim dead air only**: a stretch where no pixel the viewer cares about
  changes. Target maximum 900 ms of stillness between beats, down from the
  2.3–3.4 s the recorder holds.
- **Cut on action, not between beats** — the frame after a click, the frame a
  figure resolves, the frame a refusal appears.
- Hard cuts only. No dissolves between acts; a 160 ms dip to paper is allowed
  at a chapter boundary and nowhere else.

## 5. Zooms

Subtle, motivated, and rare. A zoom is a pointing finger, not decoration.

- **Range 1.00 → 1.06 maximum.** Anything past 1.08 at 1280×800 reads as a
  crop and the UI's hairlines start to crawl.
- **Duration 480 ms**, ease `cubic-bezier(0.16, 1, 0.3, 1)` — the app's own
  easing curve, so the camera moves the way the interface does.
- **At most one zoom per act**, and only onto a figure the narration is naming
  at that moment: the batch total, the decrypted column, the error code, the
  settlement hash.
- Hold the zoom until the narration leaves the subject, then cut — do not zoom
  back out. Zooming out is a second move that says nothing.

## 6. Animated keywords

One per act, at most, and only for a term the narration has just introduced:
`Pedersen commitment`, `ExceedsMaxPerTx (#7)`, `ML-DSA-65`, `HTTP 402`.

- Set in mono, ink on paper, 22 px, at the right edge of the content column.
- **In:** 180 ms, opacity plus a 4 px rise. **Hold:** 1.4 s. **Out:** 220 ms
  opacity only.
- A keyword never moves after it arrives, and never spins, bounces or glows.
- The one exception the app itself makes is the cipher-scramble reveal, which
  is already in the recording. Do not add a second scramble in the edit — one
  signature motion, used once, is what makes it a signature.

## 7. Sound

There is no audio in the raw take. Everything below is added under the
voiceover, mixed so that **speech is always 12 dB above any effect**.

| Cue | Where | Level |
|---|---|---|
| Soft key-tick | a field being filled | −28 dB |
| Single low knock | a transaction submitted | −22 dB |
| Short ascending pair | a figure decrypting | −20 dB |
| Dry low thud | an on-chain refusal | −18 dB |
| Room tone | throughout | −42 dB |

No whooshes, no risers, no music bed under the honesty table — that section is
read flat and dry on purpose, and scoring it would make it sound like a sales
pitch at exactly the moment it is doing the opposite.

Room tone matters more than it sounds: a demo with pure digital silence between
phrases reads as badly edited, even to people who cannot say why.

## 8. Chapter cards

Seven acts, seven cards, each on screen **1.2 s** — long enough to read, short
enough that nobody resents it.

```
┌──────────────────────────────────────┐
│                                      │
│  III                                 │   <- 18 px mono, mute
│  What a stranger sees                │   <- 46 px Archivo, ink
│  ──────                              │   <- 2 px ink rule, 72 px wide
│                                      │
└──────────────────────────────────────┘
        paper ground, no gradient
```

The rule under the title is the same margin rule the app's panels carry. It is
the only ornament in the entire edit.

## 9. What the edit must never do

- Claim privacy the contract does not provide. Captions are bound by §7 of
  `CLAUDE.md`: named payouts have public amounts, the treasury balance is
  public, and the commitment sum is not a zero-knowledge proof. If a caption
  and the contract disagree, the caption is wrong.
- Speed-ramp a Testnet confirmation to look faster than it was.
- Cut the honesty act, or score it, or shorten it below its narrated length.
- Add a colour, typeface or motion the application does not use.
- Show a figure for less than 1.6 s.
