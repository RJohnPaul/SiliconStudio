# Lesson 5: The D Flip-Flop

**Chapter 2 — Sequential Logic**

## Objective

Store d on every rising clock edge, and clear to 0 while rst is high.

## Brief

Flip-flops give circuits memory. `always @(posedge clk or posedge rst)` runs on each rising clock edge (or when reset rises). Use non-blocking assignment `<=` for registers.

## Steps

1. Open **`rtl/dff.v`** and fill in the `TODO`.
2. In the cockpit's **Simulation** tab click **Run Simulation** (or **Run Lint** first).
3. When the console matches the golden file, the lesson is complete.

**Goal:** Simulation output matches the golden file.

<details>
<summary>Hint</summary>

`if (rst) q <= 1'b0; else q <= d;`

</details>

The expected output is in `tb/dff_tb.expected`.

Use **Silicon Learn: Open Task** to read this brief again. **Silicon Learn: View Solution** opens a reference beside your work.
