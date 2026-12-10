# Lesson 4: 4:1 Multiplexer

**Chapter 1 — Combinational Logic** · reward **120 XP**

## Objective

Route one of four inputs to the output, chosen by a 2-bit select.

## Brief

A multiplexer is a digital switch. Inside an `always @(*)` block, a `case` on `sel` picks which bit of `d` reaches `y`.

## How to play

1. Open **`rtl/mux4.v`** and fill in the `TODO`.
2. In the cockpit's **Simulation** tab click **Run Simulation** (or **Run Lint** first).
3. When the console matches the golden file, the lesson is complete.

**Goal:** Simulation output matches the golden file.

<details>
<summary>Hint</summary>

`always @(*) case (sel) 2'd0: y = d[0]; 2'd1: y = d[1]; ... endcase` — or simply `assign y = d[sel];`.

</details>

The expected output is in `tb/mux4_tb.expected`. Stuck? **Gamify: Show Lesson Brief** brings this page back; the Quest Hub has a *Reveal Solution* button (no XP penalty — but no *Flawless* bonus either).
