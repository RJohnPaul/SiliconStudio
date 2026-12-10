# Lesson 9: Map It to Gates

**Chapter 3 — Synthesis & Proof** · reward **200 XP**

## Objective

Synthesize the Johnson counter onto the nangate45 standard cells.

## Brief

Synthesis turns RTL into real library cells. Open the **Synthesis** tab of the cockpit and click **Synthesize**. Then open the **Gate-level Schematic**: four DFFR_X1 flip-flops in a row, with the last one's Q̄ feeding the first one's D. Compare the area table with the RTL view.

## How to play

1. Open the **Silicon Studio cockpit** (it opens with this lesson).
2. Follow the brief above.
3. The lesson completes as soon as the goal is met.

**Goal:** Synthesis passes.

<details>
<summary>Hint</summary>

Everything is in the cockpit: no code changes are needed in this lesson.

</details>

The expected output is in `tb/johnson_counter_tb.expected`. Stuck? **Gamify: Show Lesson Brief** brings this page back; the Quest Hub has a *Reveal Solution* button (no XP penalty — but no *Flawless* bonus either).
