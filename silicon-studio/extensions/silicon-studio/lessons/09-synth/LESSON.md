# Lesson 9: Map It to Gates

**Chapter 3 — Synthesis & Proof**

## Objective

Synthesize the Johnson counter onto the nangate45 standard cells.

## Brief

Synthesis turns RTL into real library cells. Open the **Synthesis** tab of the cockpit and click **Synthesize**. Then open the **Gate-level Schematic**: four DFFR_X1 flip-flops in a row, with the last one's Q̄ feeding the first one's D. Compare the area table with the RTL view.

## Steps

1. Open the **Silicon Studio cockpit**.
2. Follow the brief above.
3. The lesson completes as soon as the goal is met.

**Goal:** Synthesis passes.

<details>
<summary>Hint</summary>

Everything is in the cockpit: no code changes are needed in this lesson.

</details>

The expected output is in `tb/johnson_counter_tb.expected`.

Use **Silicon Learn: Open Task** to read this brief again. **Silicon Learn: View Solution** opens a reference beside your work.
