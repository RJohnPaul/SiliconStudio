# Lesson 6: 4-bit Counter

**Chapter 2 — Sequential Logic**

## Objective

Count up by one on every clock edge while en is 1; hold otherwise; wrap from 15 to 0.

## Brief

A counter is a register that adds one to itself. 4-bit arithmetic wraps around automatically: 15 + 1 = 0.

## Steps

1. Open **`rtl/counter.v`** and fill in the `TODO`.
2. In the cockpit's **Simulation** tab click **Run Simulation** (or **Run Lint** first).
3. When the console matches the golden file, the lesson is complete.

**Goal:** Simulation output matches the golden file.

<details>
<summary>Hint</summary>

`if (rst) q <= 4'd0; else if (en) q <= q + 4'd1;`

</details>

The expected output is in `tb/counter_tb.expected`.

Use **Silicon Learn: Open Task** to read this brief again. **Silicon Learn: View Solution** opens a reference beside your work.
