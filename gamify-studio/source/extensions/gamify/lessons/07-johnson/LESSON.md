# Lesson 7: Johnson Counter

**Chapter 2 — Sequential Logic** · reward **180 XP**

## Objective

Build the 4-bit Johnson counter: shift left and feed the inverted last bit back into bit 0.

## Brief

A Johnson (twisted-ring) counter is a shift register whose last output, inverted, feeds the first input. Four flip-flops walk through 8 states: 0000 → 0001 → 0011 → 0111 → 1111 → 1110 → 1100 → 1000 → 0000.

## How to play

1. Open **`rtl/johnson_counter.v`** and fill in the `TODO`.
2. In the cockpit's **Simulation** tab click **Run Simulation** (or **Run Lint** first).
3. When the console matches the golden file, the lesson is complete.

**Goal:** Simulation output matches the golden file.

<details>
<summary>Hint</summary>

Concatenation builds the next value: `q <= {q[2:0], ~q[3]};`

</details>

The expected output is in `tb/johnson_counter_tb.expected`. Stuck? **Gamify: Show Lesson Brief** brings this page back; the Quest Hub has a *Reveal Solution* button (no XP penalty — but no *Flawless* bonus either).
