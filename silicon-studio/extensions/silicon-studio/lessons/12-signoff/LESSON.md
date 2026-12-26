# Lesson 12: Clean Silicon

**Chapter 4 — Physical Design**

## Objective

Run physical verification and get a clean DRC result.

## Brief

Before tape-out a layout must obey every design rule of the process. Run the flow through place & route, then **Run DRC + LVS** on the **Signoff** tab (it needs the KLayout tool: **Set Up Tools** installs it). Read the timing, power and IR-drop cards while you are there.

## Steps

1. Open the **Silicon Studio cockpit**.
2. Follow the brief above.
3. The lesson completes as soon as the goal is met.

**Goal:** DRC passes.

<details>
<summary>Hint</summary>

Everything is in the cockpit: no code changes are needed in this lesson.

</details>

The expected output is in `tb/johnson_counter_tb.expected`.

Use **Silicon Learn: Open Task** to read this brief again. **Silicon Learn: View Solution** opens a reference beside your work.
