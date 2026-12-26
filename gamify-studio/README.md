> Archived standalone edition. Current lessons ship with [Silicon Studio](../silicon-studio/extensions/silicon-studio/lessons) as Silicon Learn.

# Gamify Studio

Gamify Studio is a separate app built from a copy of Silicon Studio. It keeps the whole chip-design flow (cockpit,
lint, simulation, synthesis, place and route, signoff, DRC/LVS, GUI shells, AI chat) and adds a game layer whose
purpose is **learning digital design**. Silicon Studio itself (`../silicon-studio`, its app and its DMG) is not changed
by anything in this folder.

```
gamify-studio/
├── source/                 a full copy of the Silicon Studio source, rebranded, plus extensions/gamify
├── VSCode-darwin-arm64/    Gamify Studio.app (after a build)
├── dist/                   Gamify-Studio-<version>-arm64.dmg
└── .tools -> ../.tools     the shared build toolchain (Node 24, OpenROAD)
```

## What the game adds

- **Campaign** — 12 lessons in 4 chapters: *Combinational Logic* (gates, half adder, full adder, 4:1 mux),
  *Sequential Logic* (D flip-flop, counter, Johnson counter, `101` sequence-detector FSM), *Synthesis & Proof* (map to
  cells, prove equivalence), *Physical Design* (place and route to GDSII, clean DRC). Each lesson is a real Silicon
  Studio project with a brief (`LESSON.md`), a starter design with `TODO`s, a testbench and a golden output file.
  The tools check your work: a lesson is complete when the simulation output matches the golden file, or when
  synthesis / equivalence / place and route / DRC pass. Lessons unlock in order; *Reveal Solution* is there when stuck.
- **XP and levels** — every passing run earns XP (lint 10, simulation 20, synthesis 25, equivalence 30, place & route 60,
  verification 40; a failing run still earns 3), lessons 100–300 XP (+50 *Flawless* when solved without a failing
  attempt or a revealed solution), saving design files 1 XP each (up to 20 a day). Ten titles from *Novice Tinkerer* to
  *Tape-out Legend*.
- **Daily quests** — three a day (e.g. "Run 2 simulations", "Fix a failing run", "Place and route a design"), +50 XP
  when all three are done.
- **Streaks** — consecutive days played, with a growing bonus.
- **28 achievements** — *It's Alive!*, *Golden Touch*, *Bug Hunter*, *Zero Defects*, *Timing Closed*, *Clean Silicon*,
  *Speedrunner*, *Flow Master* (ORFS), *Sky Walker* (sky130), chapter clears, streaks and more.
- **UI** — the **Quest Hub** (profile with level badge and XP bar, campaign map, daily quests, achievement badges,
  stats and an XP feed), the **Quest Log** in its own activity-bar view, an XP/level/streak item in the status bar, and
  celebrations (toasts, confetti, notifications) for level-ups, lessons and achievements.

How it works: `extensions/gamify` watches the run records Silicon Studio writes (`<project>/.silicon/runs/<id>/run.json`)
and file saves, and scores them in `src/progress.ts`; progress is stored per user in the app's global state.
It opens the Quest Hub in an empty window, and the lesson brief plus the cockpit when a lesson folder opens.
Lesson projects are created in `~/Gamify Studio Lessons` (setting `gamify.lessonsFolder`).
Settings: `gamify.openHubOnStartup`, `gamify.celebrations`, `gamify.lessonsFolder`; **Gamify: Reset Progress…** starts over.

Gamify Studio has its own name, bundle id (`dev.gamifystudio.app`), settings folder (`~/.gamify-studio`) and icon, so
it installs and runs next to Silicon Studio. Both share the EDA tools in `~/.silicon-studio/tools`.

## Build

```bash
cd ~/Desktop/nithishprojj/gamify-studio/source && ./scripts/silicon-studio.sh dmg
```

The DMG is ad-hoc signed like Silicon Studio's: on another Mac allow the first launch once with
`xattr -dr com.apple.quarantine "/Applications/Gamify Studio.app"` (see *Read Me First.txt* in the DMG), or build with
`SIGN_IDENTITY` and `NOTARY_PROFILE` for a notarized DMG. Tools: **Set Up Tools…** inside the app, as in
[../process-setup.md](../process-setup.md).

To work on the game only: `npm run gulp compile-extension:gamify` in `source/`, then reload the window.
The lessons are generated from reference solutions (each golden file is the solution's simulation output).
