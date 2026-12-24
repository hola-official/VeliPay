# Storyboard

Seven acts, cut to land at **3:30–4:30**, hard ceiling 5:00. Shot list below is
what the camera does; the words are in `DEMO_SCRIPT.md`; the look is governed by
`DEMO_STYLE.md`.

The spine of the whole thing is one argument, in this order, and the order is
the point:

> A public ledger would show everyone's salary. → Here is a payroll run where it
> does not. → Here is a stranger failing to read it. → Here is the one person
> who can. → Here is the money arriving in a currency someone can spend. →
> Here is a machine that cannot overspend. → Here is exactly what we still do
> not hide.

An investor-shaped demo would end on the strongest feature. This one ends on the
limitations, because every claim before it becomes credible retroactively. That
is a deliberate structural choice, not modesty.

---

## I · The problem, on a live contract — `0:00`

```
┌────────────────────────────────────────────┐
│  VeilPay                        Testnet ●  │
│                                            │
│  Confidential payroll on Stellar           │
│  ▓▓▓▓▓▓▓  ▓▓▓▓▓▓  ▓▓▓▓▓▓▓                 │  <- ink bars, then they wipe
│  12.00    9.50    7.25          ✓ AUDITED  │     to emerald figures
└────────────────────────────────────────────┘
      hold  ·  no zoom  ·  no keyword
```

Open on the one image that *is* the product: three struck-out amounts wiping
away into verified figures. It plays once, on load, unprompted. Let it finish —
do not cut into it, do not zoom. The first thing a judge sees should be the
thesis, moving.

**Caption:** "Everyone would see what everyone earns."
**Cut on:** the audit stamp landing.

## II · A sealed batch — `0:18`

```
┌────────────────────────────────────────────┐
│  New sealed batch                          │
│  Amara O.   12      Engineer   INV-114     │  <- fields fill, 420 ms apart
│  Dayo T.    9.5     Designer   INV-115     │
│  Ngozi E.   7.25    Contractor INV-116     │
│  ────────────────────────────────          │
│  Public batch total    28.75 XLM   [Seal]  │  <- ZOOM 1.00→1.06 here
└────────────────────────────────────────────┘
      keyword: Pedersen commitment
```

The typing is the shot — three real people, real amounts, filled at a human
pace. Then the single zoom of the act onto **28.75 XLM**, held while the
narration says the commitments add. The word `Pedersen commitment` arrives at
the right margin as it is spoken and does not move again.

**Do not** cut the Testnet confirmation shorter than it took. The wait is
evidence.

**Caption:** "Three people. The chain never learns what any one of them got."
**Cut on:** the claim links appearing.

## III · What a stranger sees — `0:55`

```
┌────────────────────────────────────────────┐
│  What a stranger sees                      │
│  Batch 1   total 28.75 XLM   3 slots       │
│  slot 1   ████████████  sealed             │  <- three ink bars,
│  slot 2   ████████████  sealed             │     no figures anywhere
│  slot 3   ████████████  sealed             │
│  Commitment sum checks out ✓               │  <- emerald, re-run in browser
└────────────────────────────────────────────┘
      zoom onto the three sealed bars
```

This is the act that earns the project. The frame must contain **a total and no
parts** — if a per-slot figure is visible anywhere on screen, the shot is wrong
and the claim is wrong with it.

The emerald tick is load-bearing: it re-ran in the viewer's own browser. Hold it
1.8 s so that registers.

**Caption:** "One total. Three slots. Not one amount among them."
**Cut on:** the solvency tick.

## IV · The auditor opens it — `1:24`

```
┌────────────────────────────────────────────┐
│  Auditor                                   │
│  [Load Demo Auditor View Key]              │
│  ▓▓▓▓▓  →  a7f3…  →  12.00 XLM  ✓          │  <- cipher-scramble,
│  ▓▓▓▓▓  →  9c21…  →   9.50 XLM  ✓          │     already in the app
│  ▓▓▓▓▓  →  4e8b…  →   7.25 XLM  ✓          │
│                      [Export Tax CSV]      │
└────────────────────────────────────────────┘
      zoom onto the resolving column
```

The cipher-scramble is the app's one signature motion. Film it, do not augment
it — no added glow, no second scramble, no slow-motion. Zoom onto the column as
the characters lock, and hold on the emerald ticks: the figures are not merely
decrypted, they are checked against commitments the chain has held since the
payout.

Then `Export Tax CSV`, briefly. Compliance is not glamorous and should not be
filmed as though it were; it is there because an auditor's accountant has to
file something.

**Caption:** "Decrypted in this browser. The key is never sent."
**Cut on:** the CSV appearing.

## V · Paid in the money they actually spend — `1:49`

```
┌────────────────────────────────────────────┐
│  In another currency                       │
│  [ ₦ tNGNC ]  [ € tEURC ]  [ $ USDC ]      │
│  ₦ 5,000.00                                │  <- the ₦ is the shot
│  quote  →  ~31.4 XLM from treasury         │
│  Venue: Soroswap (allow-listed pair)       │
└────────────────────------------------------┘
      no zoom · keyword: quoted backwards
```

The quietest act and the one that decides market fit. A contractor in Lagos is
owed five thousand naira, not "some XLM". The naira symbol in the amount field
is the entire argument, so give it the frame.

Say "quoted backwards from what they are owed" over the quote line — that
inversion is what makes this payroll rather than a swap widget.

**Caption:** "Owed in naira. Quoted backwards from what they are owed."
**Cut on:** the quote resolving.

## VI · Agents that cannot overspend — `2:26` *(terminal clip)*

```
┌────────────────────────────────────────────┐
│ $ npm run demo:agent                       │
│   check_budget      → 41.0 of 60.0 left    │
│   pay_contractor 5  → paid, record #8      │
│   pay_contractor 101→ ExceedsMaxPerTx (#7) │  <- amber, ZOOM here
│   rejected by the Soroban contract         │
└────────────────────────────────────────────┘
      keyword: ExceedsMaxPerTx (#7)
```

Cut to a terminal. Playwright records a browser, not a desktop, so screen-record
this separately — `DEMO_SCRIPT.md` marks the insert point and the real output is
in `docs/demo-output/demo-agent.txt`.

The refusal is the shot, not the payment. Zoom onto `#7` and let the narration
land the point: it came from the chain, not from a prompt that asked nicely.
Follow with the x402 exchange in the same clip — `402`, the signed entry, `200`,
and the fee charged to the facilitator.

**Caption:** "The refusal is the contract's, not the prompt's."
**Cut on:** the error code.

## VII · What is not private — `2:26`+ *(browser)*

```
┌────────────────────────────────────────────┐
│  What stays private, and what does not     │
│  ────────────────────────────────────      │
│  Named payout amounts      public          │
│  Treasury balance          public          │
│  Sealed slot amounts       hidden ✓        │
│  Receipt contents          auditor only ✓  │
└────────────────────────────────────────────┘
      no zoom · no keyword · no music
```

Flat, dry, unscored. No zoom, no effect, no music bed. The table is read as
plainly as it is printed.

Ending here is the structural bet of the whole video: a judge who has just
watched someone volunteer their own limitations re-reads the previous three
minutes as credible. Scoring this section, or cutting it for time, throws that
away.

**Caption:** "Everything we hide, we hide for a reason we can show you."
**Last frame:** the live contract ID, mono, on paper. No logo animation.

---

## Cutting order, if it runs long

1. Trim act V to the naira field and the quote line only (−12 s).
2. Trim act IV's CSV beat (−6 s).
3. Tighten act II's field-filling to two payees (−8 s).

Never cut act VII. Never cut the Testnet wait in act II.
