# Lesson 8: Sequence Detector FSM

**Chapter 2 — Sequential Logic** · reward **200 XP**

## Objective

Raise y for one cycle each time the input stream x ends in 1, 0, 1 (overlaps allowed).

## Brief

Finite-state machines are how hardware follows a protocol. Track how much of `101` you have seen: nothing, `1`, `10`. On a `1` after `10`, the output is 1 — and the last `1` can start the next match.

## How to play

1. Open **`rtl/seq_detect.v`** and fill in the `TODO`.
2. In the cockpit's **Simulation** tab click **Run Simulation** (or **Run Lint** first).
3. When the console matches the golden file, the lesson is complete.

**Goal:** Simulation output matches the golden file.

<details>
<summary>Hint</summary>

States S0 (nothing), S1 (saw 1), S2 (saw 10). S0: x?S1:S0. S1: x?S1:S2. S2: x?S1(y=1):S0. Register y from the transition.

</details>

The expected output is in `tb/seq_detect_tb.expected`. Stuck? **Gamify: Show Lesson Brief** brings this page back; the Quest Hub has a *Reveal Solution* button (no XP penalty — but no *Flawless* bonus either).
