/*---------------------------------------------------------------------------------------------
 *  Gamify Studio — the game model: XP and levels, streaks, daily quests, achievements and
 *  lesson completion, driven by Silicon Studio runs and editor activity. Pure (no 'vscode').
 *--------------------------------------------------------------------------------------------*/

/** A lesson of the campaign (lessons/catalog.json). */
export interface Lesson {
	id: string;
	key: string;
	chapter: number;
	chapterTitle: string;
	title: string;
	objective: string;
	goal: 'sim' | 'synth' | 'equiv' | 'pnr' | 'drc';
	goalText: string;
	xp: number;
	top: string;
	rtl: string;
}

/** The parts of a Silicon Studio run.json the game reads. */
export interface Run {
	id: string;
	kind: string;
	status: string;
	summary: string;
	startedAt: string;
	durationMs?: number;
	metrics?: Record<string, any>;
}

export interface DailyQuest {
	id: string;
	title: string;
	icon: string;
	goal: number;
	progress: number;
	xp: number;
}

export interface Progress {
	version: 1;
	/** Runs started before this are history, not play. */
	since: string;
	xp: number;
	achievements: Record<string, string>;
	lessons: Record<string, { at: string; flawless: boolean }>;
	/** Lessons whose solution was revealed (no Flawless bonus). */
	revealed: string[];
	counted: string[];
	stats: {
		runs: Record<string, { passed: number; failed: number }>;
		saves: number;
		saveXp: { day: string; xp: number };
		days: string[];
		streak: number;
		bestStreak: number;
	};
	daily: { day: string; quests: DailyQuest[]; bonus: boolean };
	feed: { at: string; text: string; xp: number; icon: string }[];
	/** Per project folder: kinds that failed, and when each kind last passed. */
	projects: Record<string, { failed: string[]; passed: Record<string, string> }>;
}

/** Something worth a celebration in the UI. */
export interface Celebration {
	kind: 'level' | 'achievement' | 'lesson' | 'daily';
	title: string;
	detail: string;
	icon: string;
}

export interface Achievement {
	id: string;
	title: string;
	detail: string;
	icon: string;
}

export const ACHIEVEMENTS: Achievement[] = [
	{ id: 'first-steps', title: 'Hello, Studio', detail: 'Open Gamify Studio for the first time', icon: 'rocket' },
	{ id: 'first-lint', title: 'Clean Slate', detail: 'Pass your first lint', icon: 'checklist' },
	{ id: 'first-sim', title: "It's Alive!", detail: 'Pass your first simulation', icon: 'pulse' },
	{ id: 'golden', title: 'Golden Touch', detail: 'Match a golden output file exactly', icon: 'star-full' },
	{ id: 'first-fail', title: 'Learning by Breaking', detail: 'Your first failing run — everyone has one', icon: 'bug' },
	{ id: 'bug-hunter', title: 'Bug Hunter', detail: 'Fix a failing simulation', icon: 'debug' },
	{ id: 'first-synth', title: 'Gate Keeper', detail: 'Synthesize a design to standard cells', icon: 'circuit-board' },
	{ id: 'prover', title: 'Formally Correct', detail: 'Prove RTL and netlist equivalent', icon: 'verified' },
	{ id: 'placed', title: 'Layout Artist', detail: 'Place and route all the way to GDSII', icon: 'layers' },
	{ id: 'zero-drc', title: 'Zero Defects', detail: 'Route a design with 0 DRC violations', icon: 'shield' },
	{ id: 'positive-slack', title: 'Timing Closed', detail: 'Meet timing with positive setup slack', icon: 'watch' },
	{ id: 'drc-clean', title: 'Clean Silicon', detail: 'Pass a foundry-style DRC deck', icon: 'pass-filled' },
	{ id: 'lvs', title: 'Matchmaker', detail: 'Pass layout-versus-schematic (sky130)', icon: 'git-compare' },
	{ id: 'full-flow', title: 'Tape-out Ready', detail: 'Lint, simulate, synthesize, prove and route one project within an hour', icon: 'package' },
	{ id: 'speedrun', title: 'Speedrunner', detail: 'Place and route in under 10 seconds', icon: 'zap' },
	{ id: 'sky', title: 'Sky Walker', detail: 'Route a design on SkyWater 130 nm', icon: 'cloud' },
	{ id: 'orfs', title: 'Flow Master', detail: 'Route with OpenROAD-flow-scripts', icon: 'server-process' },
	{ id: 'night-owl', title: 'Night Owl', detail: 'Run a job between midnight and 5 am', icon: 'eye' },
	{ id: 'streak-3', title: 'On a Roll', detail: 'Play three days in a row', icon: 'flame' },
	{ id: 'streak-7', title: 'Week Warrior', detail: 'Play seven days in a row', icon: 'calendar' },
	{ id: 'saves-100', title: 'Prolific', detail: 'Save 100 design files', icon: 'save-all' },
	{ id: 'daily-all', title: 'Quest Completionist', detail: 'Finish all three daily quests in a day', icon: 'tasklist' },
	{ id: 'chapter-1', title: 'Logic Initiate', detail: 'Clear Chapter 1: Combinational Logic', icon: 'symbol-boolean' },
	{ id: 'chapter-2', title: 'State Keeper', detail: 'Clear Chapter 2: Sequential Logic', icon: 'history' },
	{ id: 'chapter-3', title: 'Synthesis Sorcerer', detail: 'Clear Chapter 3: Synthesis & Proof', icon: 'wand' },
	{ id: 'chapter-4', title: 'Silicon Graduate', detail: 'Clear Chapter 4: Physical Design — the whole campaign', icon: 'mortar-board' },
	{ id: 'level-5', title: 'Rising Star', detail: 'Reach level 5', icon: 'sparkle' },
	{ id: 'level-10', title: 'Tape-out Legend', detail: 'Reach level 10', icon: 'milestone' },
];

const TITLES = ['Novice Tinkerer', 'Gate Apprentice', 'Logic Crafter', 'Flip-Flop Adept', 'Synthesis Sorcerer', 'Timing Tamer', 'Layout Artisan', 'Signoff Sage', 'Silicon Architect', 'Tape-out Legend'];

const RUN_XP: Record<string, number> = { lint: 10, sim: 20, synth: 25, equiv: 30, pnr: 60, verify: 40 };
const FAILED_RUN_XP = 3;
const ACHIEVEMENT_XP = 25;
const SAVE_XP_PER_DAY = 20;
const DAILY_BONUS_XP = 50;
const FLAWLESS_XP = 50;

const DAILY_POOL: Omit<DailyQuest, 'progress'>[] = [
	{ id: 'sim2', title: 'Run 2 simulations', icon: 'pulse', goal: 2, xp: 30 },
	{ id: 'lint', title: 'Pass a lint', icon: 'checklist', goal: 1, xp: 20 },
	{ id: 'synth', title: 'Synthesize a design', icon: 'circuit-board', goal: 1, xp: 30 },
	{ id: 'saves10', title: 'Save 10 design files', icon: 'save', goal: 10, xp: 20 },
	{ id: 'pnr', title: 'Place and route a design', icon: 'layers', goal: 1, xp: 40 },
	{ id: 'lesson', title: 'Complete a lesson', icon: 'mortar-board', goal: 1, xp: 50 },
	{ id: 'equiv', title: 'Prove an equivalence', icon: 'verified', goal: 1, xp: 30 },
	{ id: 'fix', title: 'Fix a failing run', icon: 'debug', goal: 1, xp: 40 },
];

/** Total XP at which `level` starts (level 1 at 0, 2 at 100, 3 at 300, 4 at 600, ...). */
export function levelStart(level: number): number {
	return 50 * (level - 1) * level;
}

/** Level, title and progress within the level for an XP total. */
export function levelOf(xp: number): { level: number; title: string; into: number; span: number; next: number } {
	let level = 1;
	while (levelStart(level + 1) <= xp) {
		level++;
	}
	const span = levelStart(level + 1) - levelStart(level);
	return { level, title: TITLES[Math.min(level, TITLES.length) - 1], into: xp - levelStart(level), span, next: levelStart(level + 1) - xp };
}

/** Local calendar day, YYYY-MM-DD. */
export function dayOf(date: Date): string {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function previousDay(day: string): string {
	const d = new Date(`${day}T12:00:00`);
	d.setDate(d.getDate() - 1);
	return dayOf(d);
}

/** Three daily quests, the same for everyone on a given day. */
export function dailyQuests(day: string): DailyQuest[] {
	let h = 0;
	for (const c of day) {
		h = (h * 31 + c.charCodeAt(0)) >>> 0;
	}
	const pool = [...DAILY_POOL];
	const picked: DailyQuest[] = [];
	for (let i = 0; i < 3; i++) {
		h = (h * 1103515245 + 12345) >>> 0;
		picked.push({ ...pool.splice(h % pool.length, 1)[0], progress: 0 });
	}
	return picked;
}

export function newProgress(now: Date): Progress {
	return {
		version: 1, since: now.toISOString(), xp: 0, achievements: {}, lessons: {}, revealed: [], counted: [],
		stats: { runs: {}, saves: 0, saveXp: { day: '', xp: 0 }, days: [], streak: 0, bestStreak: 0 },
		daily: { day: dayOf(now), quests: dailyQuests(dayOf(now)), bonus: false },
		feed: [], projects: {},
	};
}

/** Applies game events to a Progress; every method returns what to celebrate. */
export class Game {
	constructor(readonly p: Progress, private readonly lessons: Lesson[]) { }

	private award(xp: number, text: string, icon: string, out: Celebration[], now: Date, feed = true): void {
		if (xp <= 0) {
			return;
		}
		const before = levelOf(this.p.xp).level;
		this.p.xp += xp;
		if (feed) {
			this.p.feed.unshift({ at: now.toISOString(), text, xp, icon });
			this.p.feed.length = Math.min(this.p.feed.length, 40);
		}
		const after = levelOf(this.p.xp);
		if (after.level > before) {
			out.push({ kind: 'level', title: `Level ${after.level}!`, detail: `You are now a ${after.title}.`, icon: 'arrow-circle-up' });
			if (after.level >= 5) {
				this.unlock('level-5', out, now);
			}
			if (after.level >= 10) {
				this.unlock('level-10', out, now);
			}
		}
	}

	unlock(id: string, out: Celebration[], now: Date): void {
		const a = ACHIEVEMENTS.find(x => x.id === id);
		if (!a || this.p.achievements[id]) {
			return;
		}
		this.p.achievements[id] = now.toISOString();
		out.push({ kind: 'achievement', title: a.title, detail: a.detail, icon: a.icon });
		this.award(ACHIEVEMENT_XP, `Achievement: ${a.title}`, a.icon, out, now);
	}

	/** First activity of a day: streak, daily quests. */
	touchDay(now: Date, out: Celebration[] = []): Celebration[] {
		const day = dayOf(now);
		if (this.p.daily.day !== day) {
			this.p.daily = { day, quests: dailyQuests(day), bonus: false };
		}
		const s = this.p.stats;
		if (!s.days.includes(day)) {
			s.streak = s.days.includes(previousDay(day)) ? s.streak + 1 : 1;
			s.bestStreak = Math.max(s.bestStreak, s.streak);
			s.days.push(day);
			s.days.splice(0, Math.max(0, s.days.length - 400));
			if (s.streak > 1) {
				this.award(5 * Math.min(s.streak, 10), `${s.streak}-day streak`, 'flame', out, now);
			}
			if (s.streak >= 3) {
				this.unlock('streak-3', out, now);
			}
			if (s.streak >= 7) {
				this.unlock('streak-7', out, now);
			}
		}
		return out;
	}

	private quest(id: string, amount: number, out: Celebration[], now: Date): void {
		this.touchDay(now, out);
		const q = this.p.daily.quests.find(x => x.id === id);
		if (!q || q.progress >= q.goal) {
			return;
		}
		q.progress = Math.min(q.goal, q.progress + amount);
		if (q.progress >= q.goal) {
			out.push({ kind: 'daily', title: 'Daily quest complete', detail: q.title, icon: q.icon });
			this.award(q.xp, `Daily quest: ${q.title}`, q.icon, out, now);
			if (!this.p.daily.bonus && this.p.daily.quests.every(x => x.progress >= x.goal)) {
				this.p.daily.bonus = true;
				this.award(DAILY_BONUS_XP, 'All daily quests done', 'tasklist', out, now);
				this.unlock('daily-all', out, now);
			}
		}
	}

	/** A saved Verilog/SystemVerilog/Tcl file. */
	save(now: Date): Celebration[] {
		const out: Celebration[] = [];
		const s = this.p.stats;
		s.saves++;
		const day = dayOf(now);
		if (s.saveXp.day !== day) {
			s.saveXp = { day, xp: 0 };
		}
		if (s.saveXp.xp < SAVE_XP_PER_DAY) {
			s.saveXp.xp++;
			this.award(1, 'Saved a design file', 'save', out, now, false);
		}
		if (s.saves >= 100) {
			this.unlock('saves-100', out, now);
		}
		this.quest('saves10', 1, out, now);
		return out;
	}

	/**
	 * A finished Silicon Studio run of the project in `root` (lessonId: the lesson that project plays, if any).
	 * Runs are counted once, and only when they started after the game began.
	 */
	run(run: Run, root: string, lessonId: string | undefined, now: Date): Celebration[] {
		const out: Celebration[] = [];
		if (run.status === 'running' || this.p.counted.includes(run.id) || run.startedAt < this.p.since) {
			return out;
		}
		this.p.counted.push(run.id);
		this.p.counted.splice(0, Math.max(0, this.p.counted.length - 3000));
		this.touchDay(now, out);
		const passed = run.status === 'passed';
		const hadFailed = (this.p.projects[root]?.failed ?? []).includes(run.kind);
		const stats = this.p.stats.runs[run.kind] ??= { passed: 0, failed: 0 };
		const project = this.p.projects[root] ??= { failed: [], passed: {} };
		const m = run.metrics ?? {};
		const label: Record<string, string> = { lint: 'Lint', sim: 'Simulation', synth: 'Synthesis', equiv: 'Equivalence', pnr: 'Place & route', verify: 'Physical verification' };
		const icons: Record<string, string> = { lint: 'checklist', sim: 'pulse', synth: 'circuit-board', equiv: 'verified', pnr: 'layers', verify: 'shield' };
		const icon = icons[run.kind] ?? 'play';
		if (new Date(run.startedAt).getHours() < 5) {
			this.unlock('night-owl', out, now);
		}
		const verifyChecks = (m.checks ?? []) as { name: string; status: string }[];
		const drcPassed = run.kind === 'verify' && verifyChecks.some(c => c.name === 'DRC' && c.status === 'passed');
		// Physical verification without an LVS deck is "inconclusive": a clean DRC still counts as a pass for the game.
		if (passed || drcPassed) {
			stats.passed++;
			this.award(RUN_XP[run.kind] ?? 5, `${label[run.kind] ?? run.kind} passed`, icon, out, now);
			if (project.failed.includes(run.kind)) {
				project.failed = project.failed.filter(k => k !== run.kind);
				this.quest('fix', 1, out, now);
				if (run.kind === 'sim') {
					this.unlock('bug-hunter', out, now);
				}
			}
			project.passed[run.kind] = run.startedAt;
		} else if (run.status !== 'cancelled') {
			stats.failed++;
			if (!project.failed.includes(run.kind)) {
				project.failed.push(run.kind);
			}
			this.award(FAILED_RUN_XP, `${label[run.kind] ?? run.kind} ${run.status} — keep going`, 'debug-alt', out, now);
			this.unlock('first-fail', out, now);
		}
		if (run.kind === 'sim') {
			this.quest('sim2', 1, out, now);
		}
		if (passed) {
			const gds = m.stages?.gds?.status === 'passed';
			switch (run.kind) {
				case 'lint': this.unlock('first-lint', out, now); this.quest('lint', 1, out, now); break;
				case 'sim':
					this.unlock('first-sim', out, now);
					if (m.golden?.matched) {
						this.unlock('golden', out, now);
					}
					break;
				case 'synth': this.unlock('first-synth', out, now); this.quest('synth', 1, out, now); break;
				case 'equiv': this.unlock('prover', out, now); this.quest('equiv', 1, out, now); break;
				case 'pnr':
					this.quest('pnr', 1, out, now);
					if (gds) {
						this.unlock('placed', out, now);
					}
					if (m.stages?.route?.drc_violations === 0) {
						this.unlock('zero-drc', out, now);
					}
					if (m.stages?.finish?.setup_ws_ns > 0) {
						this.unlock('positive-slack', out, now);
					}
					if ((run.durationMs ?? Infinity) < 10000) {
						this.unlock('speedrun', out, now);
					}
					if (m.platform === 'sky130hd') {
						this.unlock('sky', out, now);
					}
					if (m.engine === 'orfs') {
						this.unlock('orfs', out, now);
					}
					break;
			}
			const hour = 3600 * 1000;
			if (['lint', 'sim', 'synth', 'equiv', 'pnr'].every(k => project.passed[k] && Date.parse(run.startedAt) - Date.parse(project.passed[k]) < hour)) {
				this.unlock('full-flow', out, now);
			}
		}
		if (drcPassed) {
			this.unlock('drc-clean', out, now);
		}
		if (run.kind === 'verify' && verifyChecks.some(c => c.name === 'LVS' && c.status === 'passed')) {
			this.unlock('lvs', out, now);
		}
		if (lessonId) {
			this.lessonRun(lessonId, run, hadFailed, out, now);
		}
		return out;
	}

	private lessonRun(lessonId: string, run: Run, hadFailed: boolean, out: Celebration[], now: Date): void {
		const lesson = this.lessons.find(l => l.id === lessonId);
		if (!lesson || this.p.lessons[lesson.id]) {
			return;
		}
		const kind = { sim: 'sim', synth: 'synth', equiv: 'equiv', pnr: 'pnr', drc: 'verify' }[lesson.goal];
		if (run.kind !== kind) {
			return;
		}
		const m = run.metrics ?? {};
		const done = {
			sim: run.status === 'passed' && !!m.golden?.matched,
			synth: run.status === 'passed',
			equiv: run.status === 'passed',
			pnr: run.status === 'passed' && m.stages?.gds?.status === 'passed',
			drc: ((m.checks ?? []) as { name: string; status: string }[]).some(c => c.name === 'DRC' && c.status === 'passed'),
		}[lesson.goal];
		if (!done) {
			return;
		}
		// Flawless: solved without revealing the solution and without a failing run of the goal step first.
		const flawless = !this.p.revealed.includes(lesson.id) && !hadFailed;
		this.p.lessons[lesson.id] = { at: now.toISOString(), flawless };
		out.push({ kind: 'lesson', title: `Lesson complete: ${lesson.title}`, detail: flawless ? `+${lesson.xp + FLAWLESS_XP} XP, flawless!` : `+${lesson.xp} XP`, icon: 'mortar-board' });
		this.award(lesson.xp, `Lesson: ${lesson.title}`, 'mortar-board', out, now);
		if (flawless) {
			this.award(FLAWLESS_XP, `Flawless: ${lesson.title}`, 'sparkle', out, now);
		}
		this.quest('lesson', 1, out, now);
		const chapter = this.lessons.filter(l => l.chapter === lesson.chapter);
		if (chapter.every(l => this.p.lessons[l.id])) {
			this.unlock(`chapter-${lesson.chapter}`, out, now);
		}
	}

	/** A lesson is playable when it is the first one or the one before it is complete. */
	unlocked(lesson: Lesson): boolean {
		const i = this.lessons.indexOf(lesson);
		return i <= 0 || !!this.p.lessons[this.lessons[i - 1].id];
	}
}
