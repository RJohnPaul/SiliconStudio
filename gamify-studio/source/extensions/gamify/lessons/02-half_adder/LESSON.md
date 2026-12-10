# Lesson 2: Half Adder

**Chapter 1 — Combinational Logic** · reward **100 XP**

## Objective

Add two bits: produce their sum and the carry.

## Brief

Adding two single bits gives a 2-bit result. The low bit is the **sum**, the high bit the **carry**. Look at the truth table: which gate matches each column?

## How to play

1. Open **`rtl/half_adder.v`** and fill in the `TODO`.
2. In the cockpit's **Simulation** tab click **Run Simulation** (or **Run Lint** first).
3. When the console matches the golden file, the lesson is complete.

**Goal:** Simulation output matches the golden file.

<details>
<summary>Hint</summary>

sum is 1 when exactly one input is 1 (XOR); carry is 1 only when both are 1 (AND).

</details>

The expected output is in `tb/half_adder_tb.expected`. Stuck? **Gamify: Show Lesson Brief** brings this page back; the Quest Hub has a *Reveal Solution* button (no XP penalty — but no *Flawless* bonus either).
