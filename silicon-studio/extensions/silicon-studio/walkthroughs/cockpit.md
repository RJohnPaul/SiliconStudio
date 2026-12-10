# The Silicon Studio cockpit

The cockpit (**Silicon Studio: Open Cockpit**, the dashboard button in the Flow view, or the status bar item) is one window that drives the
whole flow with buttons and forms:

- **Overview** — every stage from lint to export with its status, headline result and a Run button; engine status; the live job log.
- **Simulation** — testbench settings, the simulation console, PASS/FAIL against the golden output file.
- **Synthesis** — top module, cell library, flatten/ABC options, clock period, parameters; area and cell tables; schematics.
- **Shells** — DC Shell, ICC2 Shell and PrimeTime as GUI sessions: command buttons with option fields, a transcript of results.
- **Implementation** — floorplan, routing layers, pin constraints, scenarios; run any range of OpenROAD stages; layout snapshots.
- **Signoff** — timing, power (vectorless and from simulation activity), IR drop, DRC/LVS results.
- **Export** — the handoff bundle with GDSII/OASIS, DEF, SPEF and reports.
