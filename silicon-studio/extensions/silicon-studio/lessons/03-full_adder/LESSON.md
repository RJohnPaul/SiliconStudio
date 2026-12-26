# Lesson 3: Full Adder

**Chapter 1 — Combinational Logic**

## Objective

Add three bits (a, b and a carry in) and produce sum and carry out.

## Brief

A full adder is the building block of every multi-bit adder: it adds `a`, `b` and the carry coming from the bit below.

## Steps

1. Open **`rtl/full_adder.v`** and fill in the `TODO`.
2. In the cockpit's **Simulation** tab click **Run Simulation** (or **Run Lint** first).
3. When the console matches the golden file, the lesson is complete.

**Goal:** Simulation output matches the golden file.

<details>
<summary>Hint</summary>

sum = a ^ b ^ cin. The carry out is 1 when at least two inputs are 1: (a & b) | (cin & (a ^ b)).

</details>

The expected output is in `tb/full_adder_tb.expected`.

Use **Silicon Learn: Open Task** to read this brief again. **Silicon Learn: View Solution** opens a reference beside your work.
