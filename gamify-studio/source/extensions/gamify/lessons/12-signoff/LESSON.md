# Lesson 12: Clean Silicon

**Chapter 4 — Physical Design** · reward **300 XP**

## Objective

Run physical verification and get a clean DRC result.

## Brief

Before tape-out a layout must obey every design rule of the process. Run the flow through place & route, then **Run DRC + LVS** on the **Signoff** tab (it needs the KLayout tool: **Set Up Tools** installs it). Read the timing, power and IR-drop cards while you are there.

## How to play

1. Open the **Silicon Studio cockpit** (it opens with this lesson).
2. Follow the brief above.
3. The lesson completes as soon as the goal is met.

**Goal:** DRC passes.

<details>
<summary>Hint</summary>

Everything is in the cockpit: no code changes are needed in this lesson.

</details>

The expected output is in `tb/johnson_counter_tb.expected`. Stuck? **Gamify: Show Lesson Brief** brings this page back; the Quest Hub has a *Reveal Solution* button (no XP penalty — but no *Flawless* bonus either).
