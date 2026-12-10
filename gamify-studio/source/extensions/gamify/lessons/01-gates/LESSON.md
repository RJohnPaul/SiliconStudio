# Lesson 1: Hello, Gates

**Chapter 1 — Combinational Logic** · reward **100 XP**

## Objective

Make all four outputs correct for every input combination.

## Brief

Every digital chip is built from a handful of logic gates. Use `assign` with the bitwise operators `&` (AND), `|` (OR), `^` (XOR) and `~` (NOT).

## How to play

1. Open **`rtl/gates.v`** and fill in the `TODO`.
2. In the cockpit's **Simulation** tab click **Run Simulation** (or **Run Lint** first).
3. When the console matches the golden file, the lesson is complete.

**Goal:** Simulation output matches the golden file.

<details>
<summary>Hint</summary>

`assign y_and = a & b;` — and NAND is the inverse of AND: `~(a & b)`.

</details>

The expected output is in `tb/gates_tb.expected`. Stuck? **Gamify: Show Lesson Brief** brings this page back; the Quest Hub has a *Reveal Solution* button (no XP penalty — but no *Flawless* bonus either).
