// Gamify Studio — Quest Hub (editor panel, data-mode="hub") and Quest Log (side bar, data-mode="log").
// Plain DOM; every string from the state goes through textContent.
(function () {
	'use strict';
	const vscode = acquireVsCodeApi();
	const mode = document.body.dataset.mode;
	const app = document.getElementById('app');
	const saved = vscode.getState() || {};
	const ui = { tab: saved.tab || 'campaign', selected: saved.selected };
	let state;

	const TABS = [['campaign', 'Campaign', 'map'], ['daily', 'Daily Quests', 'calendar'], ['achievements', 'Achievements', 'milestone'], ['stats', 'Stats', 'graph']];
	const KIND_LABEL = { lint: 'Lint', sim: 'Simulation', synth: 'Synthesis', equiv: 'Equivalence', pnr: 'Place & Route', verify: 'Verification' };

	function h(tag, attrs, ...children) {
		const [name, ...classes] = tag.split('.');
		const e = document.createElement(name);
		if (classes.length) { e.className = classes.join(' '); }
		for (const [k, v] of Object.entries(attrs || {})) {
			if (v === undefined || v === null || v === false) { continue; }
			if (k.startsWith('on')) { e.addEventListener(k.slice(2), v); } else if (k === 'class') { e.classList.add(...String(v).split(' ').filter(Boolean)); } else if (k === 'style') { e.setAttribute('style', v); } else { e.setAttribute(k, v === true ? '' : v); }
		}
		for (const c of children.flat()) {
			if (c === undefined || c === null || c === false) { continue; }
			e.append(c instanceof Node ? c : document.createTextNode(String(c)));
		}
		return e;
	}
	const ic = (name, cls) => h(`span.codicon.codicon-${name}${cls ? '.' + cls : ''}`, { 'aria-hidden': 'true' });
	const post = m => vscode.postMessage(m);
	const persist = () => vscode.setState({ tab: ui.tab, selected: ui.selected });
	const ago = iso => {
		const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
		if (s < 60) { return 'just now'; }
		for (const [d, u] of [[86400, 'd'], [3600, 'h'], [60, 'm']]) { if (s >= d) { return `${Math.floor(s / d)}${u} ago`; } }
		return '';
	};
	const btn = (label, icon, onclick, kind = 'secondary', attrs = {}) => h(`button.gm-btn.gm-${kind}`, { type: 'button', onclick, ...attrs }, icon && ic(icon), label && h('span', null, label));

	// ---- profile -------------------------------------------------------------------------------

	function levelBadge(level, size) {
		return h(`div.gm-badge${size ? '.gm-badge-' + size : ''}`, { title: `Level ${level}` }, h('span.gm-badge-num', null, String(level)), h('span.gm-badge-lv', null, 'LV'));
	}

	function xpBar(p) {
		const pct = p.span ? Math.min(100, (100 * p.into) / p.span) : 0;
		return h('div.gm-xp', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(p.span), 'aria-valuenow': String(p.into), 'aria-label': 'Experience' },
			h('div.gm-xp-fill', { style: `width:${pct}%` }), h('div.gm-xp-text', null, `${p.into} / ${p.span} XP`));
	}

	function profile() {
		const p = state.profile;
		const s = state.stats;
		const unlocked = state.achievements.filter(a => a.unlockedAt).length;
		return h('header.gm-hero', null,
			levelBadge(p.level, 'xl'),
			h('div.gm-hero-main', null,
				h('div.gm-hero-kicker', null, 'Gamify Studio'),
				h('h1', null, p.title),
				xpBar(p),
				h('div.gm-hero-sub', null, `${p.xp} XP total · ${p.next} XP to level ${p.level + 1}`)),
			h('div.gm-hero-stats', null,
				stat('flame', p.streak, p.streak === 1 ? 'day streak' : 'day streak', p.streak > 0 ? 'hot' : ''),
				stat('mortar-board', `${s.lessonsDone}/${s.lessonsTotal}`, 'lessons'),
				stat('milestone', `${unlocked}/${state.achievements.length}`, 'achievements')));
	}
	function stat(icon, value, label, cls) {
		return h(`div.gm-stat${cls ? '.gm-' + cls : ''}`, null, ic(icon), h('div.gm-stat-v', null, String(value)), h('div.gm-stat-k', null, label));
	}

	// ---- campaign ------------------------------------------------------------------------------

	function campaign() {
		const chapters = [];
		for (const l of state.lessons) {
			let c = chapters.find(x => x.n === l.chapter);
			if (!c) { c = { n: l.chapter, title: l.chapterTitle, lessons: [] }; chapters.push(c); }
			c.lessons.push(l);
		}
		const selected = state.lessons.find(l => l.id === ui.selected) || state.lessons.find(l => l.id === state.current) || state.lessons.find(l => l.id === state.next) || state.lessons[0];
		return h('div.gm-campaign', null,
			h('div.gm-map', null, chapters.map(c => {
				const done = c.lessons.filter(l => l.status === 'done').length;
				return h('section.gm-chapter', { class: done === c.lessons.length ? 'gm-cleared' : '' },
					h('div.gm-chapter-head', null,
						h('span.gm-chapter-n', null, `Chapter ${c.n}`),
						h('h2', null, c.title),
						h('span.gm-chapter-count', null, `${done}/${c.lessons.length}`, done === c.lessons.length ? ic('pass-filled') : null)),
					h('ol.gm-path', null, c.lessons.map(l => h('li', null,
						h('button.gm-node', {
							type: 'button', class: `gm-${l.status}${l.id === selected.id ? ' gm-selected' : ''}${l.id === state.next ? ' gm-next' : ''}`,
							title: `${l.title} — ${l.status === 'locked' ? 'locked' : l.status === 'done' ? 'complete' : 'available'}`,
							onclick: () => { ui.selected = l.id; persist(); render(); },
						}, l.status === 'done' ? ic(l.flawless ? 'star-full' : 'check') : l.status === 'locked' ? ic('lock') : h('span', null, String(state.lessons.indexOf(l) + 1))),
						h('span.gm-node-label', null, l.title)))));
			})),
			lessonCard(selected));
	}

	function lessonCard(l) {
		const n = state.lessons.indexOf(l) + 1;
		const status = l.status === 'done' ? (l.flawless ? 'Complete — flawless' : 'Complete') : l.status === 'locked' ? 'Locked: finish the lesson before it' : l.current ? 'In progress (open now)' : l.started ? 'Started' : 'Ready';
		return h('aside.gm-lesson', { class: `gm-${l.status}` },
			h('div.gm-lesson-kicker', null, `Lesson ${n} · Chapter ${l.chapter}`),
			h('h2', null, l.title),
			h('p.gm-objective', null, l.objective),
			h('ul.gm-facts', null,
				h('li', null, ic('target'), h('span', null, l.goalText)),
				h('li', null, ic('star-full'), h('span', null, `${l.xp} XP · +50 flawless bonus`)),
				h('li', null, ic(l.status === 'done' ? 'pass-filled' : l.status === 'locked' ? 'lock' : 'circle-large-outline'), h('span', null, status))),
			h('div.gm-actions', null,
				l.current
					? btn('Show Brief', 'book', () => post({ type: 'command', id: 'showLesson' }), 'primary')
					: btn(l.status === 'done' ? 'Replay' : l.started ? 'Continue' : 'Start Lesson', 'play', () => post({ type: 'startLesson', id: l.id }), 'primary'),
				l.current && btn('Open Cockpit', 'dashboard', () => post({ type: 'command', id: 'openCockpit' })),
				(l.started || l.status === 'done') && l.goal === 'sim' && btn('Reveal Solution', 'eye', () => post({ type: 'revealSolution', id: l.id }), 'ghost')),
			l.completedAt && h('div.gm-muted', null, `Completed ${ago(l.completedAt)}`));
	}

	// ---- daily ---------------------------------------------------------------------------------

	function daily() {
		const d = state.daily;
		const left = Math.max(0, Date.parse(d.resetsAt) - Date.now());
		const hours = Math.floor(left / 3600000), mins = Math.floor((left % 3600000) / 60000);
		const done = d.quests.filter(q => q.progress >= q.goal).length;
		return h('div.gm-daily', null,
			h('div.gm-daily-head', null,
				h('h2', null, 'Today\'s Quests'),
				h('span.gm-muted', null, ic('history'), ` New quests in ${hours}h ${mins}m`)),
			h('div.gm-quests', null, d.quests.map(q => {
				const pct = Math.min(100, (100 * q.progress) / q.goal);
				const complete = q.progress >= q.goal;
				return h('div.gm-quest', { class: complete ? 'gm-complete' : '' },
					h('div.gm-quest-icon', null, ic(complete ? 'pass-filled' : q.icon)),
					h('div.gm-quest-main', null,
						h('div.gm-quest-title', null, q.title),
						h('div.gm-progress', null, h('div.gm-progress-fill', { style: `width:${pct}%` })),
						h('div.gm-muted', null, `${q.progress} / ${q.goal}`)),
					h('div.gm-reward', null, `+${q.xp}`, h('small', null, 'XP')));
			})),
			h('div.gm-bonus', { class: d.bonus ? 'gm-complete' : '' }, ic(d.bonus ? 'gift' : 'lock'),
				h('span', null, d.bonus ? 'Daily bonus claimed: +50 XP' : `Finish all three for a +50 XP bonus (${done}/3)`)));
	}

	// ---- achievements --------------------------------------------------------------------------

	function achievements() {
		const list = [...state.achievements].sort((a, b) => (b.unlockedAt ? 1 : 0) - (a.unlockedAt ? 1 : 0));
		return h('div.gm-ach-grid', null, list.map(a => h('div.gm-ach', { class: a.unlockedAt ? 'gm-unlocked' : 'gm-locked', title: a.detail },
			h('div.gm-ach-icon', null, ic(a.unlockedAt ? a.icon : 'lock')),
			h('div.gm-ach-title', null, a.unlockedAt ? a.title : a.title),
			h('div.gm-ach-detail', null, a.detail),
			a.unlockedAt && h('div.gm-ach-date', null, ago(a.unlockedAt)))));
	}

	// ---- stats ---------------------------------------------------------------------------------

	function stats() {
		const runs = state.stats.runs;
		const max = Math.max(1, ...Object.values(runs).map(r => r.passed + r.failed));
		return h('div.gm-stats', null,
			h('section.gm-box', null, h('h2', null, 'Flow Runs'),
				Object.keys(KIND_LABEL).map(k => {
					const r = runs[k] || { passed: 0, failed: 0 };
					return h('div.gm-bar-row', null, h('span.gm-bar-label', null, KIND_LABEL[k]),
						h('div.gm-bar', null, h('div.gm-bar-pass', { style: `width:${(100 * r.passed) / max}%` }), h('div.gm-bar-fail', { style: `width:${(100 * r.failed) / max}%` })),
						h('span.gm-bar-n', null, `${r.passed} ✓ · ${r.failed} ✗`));
				}),
				h('div.gm-kv', null, h('span', null, 'Design files saved'), h('strong', null, String(state.stats.saves))),
				h('div.gm-kv', null, h('span', null, 'Days played'), h('strong', null, String(state.stats.daysActive))),
				h('div.gm-kv', null, h('span', null, 'Best streak'), h('strong', null, `${state.profile.bestStreak} days`))),
			h('section.gm-box', null, h('h2', null, 'Recent XP'),
				state.feed.length ? h('ul.gm-feed', null, state.feed.map(f => h('li', null, ic(f.icon), h('span.gm-feed-text', null, f.text), h('span.gm-feed-xp', null, `+${f.xp}`), h('span.gm-muted', null, ago(f.at)))))
					: h('p.gm-muted', null, 'Run a lint, a simulation or a lesson to earn your first XP.')));
	}

	// ---- quest log (side bar) ------------------------------------------------------------------

	function questLog() {
		const p = state.profile;
		const next = state.lessons.find(l => l.id === (state.current || state.next));
		return h('div.gm-log', null,
			h('div.gm-log-profile', null, levelBadge(p.level), h('div', null, h('div.gm-log-title', null, p.title), xpBar(p)),
				h('div.gm-log-streak', { title: 'Day streak', class: p.streak ? 'gm-hot' : '' }, ic('flame'), h('span', null, String(p.streak)))),
			next ? h('div.gm-log-card', null,
				h('div.gm-muted', null, state.current ? 'Current lesson' : 'Next lesson'),
				h('div.gm-log-lesson', null, next.title),
				h('div.gm-log-obj', null, next.objective),
				h('div.gm-actions', null,
					state.current ? btn('Brief', 'book', () => post({ type: 'command', id: 'showLesson' }), 'primary') : btn('Play', 'play', () => post({ type: 'startLesson', id: next.id }), 'primary'),
					btn('Campaign', 'map', () => post({ type: 'openHub', tab: 'campaign' }))))
				: h('div.gm-log-card', null, h('div.gm-log-lesson', null, 'Campaign complete!'), btn('Achievements', 'milestone', () => post({ type: 'openHub', tab: 'achievements' }), 'primary')),
			h('div.gm-log-head', null, h('span', null, 'Daily Quests'), h('button.gm-link', { type: 'button', onclick: () => post({ type: 'openHub', tab: 'daily' }) }, 'All')),
			h('ul.gm-log-quests', null, state.daily.quests.map(q => h('li', { class: q.progress >= q.goal ? 'gm-complete' : '' },
				ic(q.progress >= q.goal ? 'pass-filled' : q.icon), h('span', null, q.title), h('span.gm-muted', null, `${q.progress}/${q.goal}`)))),
			btn('Open Quest Hub', 'rocket', () => post({ type: 'openHub' }), 'secondary', { class: 'gm-wide' }));
	}

	// ---- render --------------------------------------------------------------------------------

	function render() {
		if (!state) { return; }
		if (mode === 'log') { app.replaceChildren(questLog()); return; }
		const panels = { campaign, daily, achievements, stats };
		app.replaceChildren(
			profile(),
			h('nav.gm-tabs', { role: 'tablist' }, TABS.map(([id, label, icon]) => h('button.gm-tab', {
				type: 'button', role: 'tab', 'aria-selected': String(ui.tab === id), class: ui.tab === id ? 'gm-active' : '',
				onclick: () => { ui.tab = id; persist(); render(); },
			}, ic(icon), h('span', null, label),
				id === 'daily' && state.daily.quests.some(q => q.progress < q.goal) ? h('span.gm-dot') : null))),
			h('main.gm-panel', null, panels[ui.tab]()));
	}

	// ---- celebrations --------------------------------------------------------------------------

	const canvas = document.getElementById('confetti');
	const ctx = canvas.getContext('2d');
	let pieces = [];
	let raf = 0;
	function confetti(amount) {
		canvas.width = innerWidth; canvas.height = innerHeight;
		const colors = ['#ffd166', '#06d6a0', '#118ab2', '#ef476f', '#a78bfa', '#5eead4'];
		for (let i = 0; i < amount; i++) {
			pieces.push({ x: innerWidth / 2 + (Math.random() - 0.5) * innerWidth * 0.4, y: innerHeight * 0.3, vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 12 - 4, r: Math.random() * 6 + 3, c: colors[i % colors.length], a: Math.random() * 6, life: 120 + Math.random() * 60 });
		}
		if (!raf) { raf = requestAnimationFrame(tick); }
	}
	function tick() {
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		pieces = pieces.filter(p => p.life-- > 0 && p.y < canvas.height + 20);
		for (const p of pieces) {
			p.vy += 0.3; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += 0.15;
			ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.globalAlpha = Math.min(1, p.life / 40);
			ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore();
		}
		raf = pieces.length ? requestAnimationFrame(tick) : 0;
	}
	const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
	function celebrate(c) {
		const toast = h('div.gm-toast', { class: `gm-toast-${c.kind}`, role: 'status' }, h('div.gm-toast-icon', null, ic(c.icon)),
			h('div', null, h('div.gm-toast-kind', null, { level: 'Level up', achievement: 'Achievement unlocked', lesson: 'Lesson complete', daily: 'Daily quest' }[c.kind]),
				h('div.gm-toast-title', null, c.title), h('div.gm-toast-detail', null, c.detail)));
		document.body.append(toast);
		setTimeout(() => toast.classList.add('gm-toast-out'), 4200);
		setTimeout(() => toast.remove(), 4800);
		if (!reduceMotion && mode === 'hub') { confetti(c.kind === 'daily' ? 60 : 160); }
	}

	window.addEventListener('message', e => {
		const m = e.data;
		if (m.type === 'state') { state = m.state; render(); }
		if (m.type === 'tab' && m.tab) { ui.tab = m.tab; persist(); render(); }
		if (m.type === 'celebrate') { celebrate(m.celebration); }
	});
	setInterval(() => { if (state && mode === 'hub' && ui.tab === 'daily') { render(); } }, 60000);
	post({ type: 'ready' });
}());
