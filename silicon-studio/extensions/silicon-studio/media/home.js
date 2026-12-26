/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Home page webview (src/home.ts). The page loads codicons, flip.css, home.css, flip.js and this
 *  script. The pure helpers (greeting, shortcuts, engines, Flip status, recent projects) are exported as
 *  SiliconHome and for Node (test/home.test.js); the DOM part only runs inside a webview.
 *--------------------------------------------------------------------------------------------*/
(() => {
	'use strict';

	// ---- pure helpers (no DOM) ----------------------------------------------------------------------------------

	const greeting = hour => hour < 5 ? 'Working late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

	const isMac = platform => platform === 'darwin';

	/** The four shortcuts Home teaches, with key caps for the platform. */
	const shortcuts = platform => {
		const mod = isMac(platform) ? '⌘' : 'Ctrl';
		const shift = isMac(platform) ? '⇧' : 'Shift';
		return [
			{ label: 'Ask Flip', keys: [mod, 'L'], command: 'siliconStudio.ai.focus' },
			{ label: 'Edit with Flip', keys: [mod, 'I'] },
			{ label: 'Command Palette', keys: isMac(platform) ? [shift, mod, 'P'] : [mod, shift, 'P'], command: 'workbench.action.showCommands' },
			{ label: 'Go to File', keys: [mod, 'P'], command: 'workbench.action.quickOpen' },
		];
	};

	/** The engines Home shows, in flow order: [engine, name, what it does in the flow]. */
	const ENGINES = [
		['yosys', 'Yosys', 'Synthesis'],
		['iverilog', 'Icarus Verilog', 'Simulation'],
		['verilator', 'Verilator', 'Lint'],
		['openroad', 'OpenROAD', 'Place & route · STA'],
		['klayout', 'KLayout', 'DRC · GDSII'],
		['magic', 'Magic', 'Extraction'],
		['netgen', 'Netgen', 'LVS'],
	];

	/** One chip per engine; undefined while the engines are still being detected. */
	const engines = tools => {
		if (!Array.isArray(tools)) {
			return undefined;
		}
		return ENGINES.map(([id, label, role]) => {
			const t = tools.find(x => x && x.name === id);
			const ok = !!t && t.mode !== 'unavailable';
			return { id, label, role, ok, version: ok ? (t.version || 'installed') + (t.mode === 'wasm' ? ' · wasm' : '') : 'missing', detail: t ? t.detail || '' : 'not detected' };
		});
	};

	/** Ollama models that can chat (embedding models are left out). */
	const chatModels = names => (names || []).filter(n => typeof n === 'string' && n && !/embed|bge-|minilm|nomic-bert|rerank/i.test(n));

	const host = endpoint => String(endpoint || '').replace(/^\w+:\/\//, '').replace(/\/+$/, '');
	/** host:port of an Ollama that is not on this computer, else ''. */
	const remote = endpoint => {
		const h = host(endpoint).split('/')[0];
		return h && !/^(localhost|127(\.\d+){3}|\[::1\])(:\d+)?$/i.test(h) ? h : '';
	};

	/** What Flip's card says: mascot mood, tone (ok | warn | bad | wait | off), title, detail and the actions to offer. */
	const flipStatus = ai => {
		const a = ai || { state: 'checking' };
		if (a.state === 'disabled') {
			return { mood: 'sleeping', tone: 'off', title: 'Flip is turned off', detail: 'On-device AI is off in Settings (siliconStudio.ai.enabled).', actions: [] };
		}
		if (a.state === 'checking') {
			return { mood: 'thinking', tone: 'wait', title: 'Looking for Ollama…', detail: host(a.endpoint), actions: [] };
		}
		if (a.state === 'offline') {
			return { mood: 'sleeping', tone: 'bad', title: 'Flip is asleep', detail: `Ollama is not running at ${host(a.endpoint)}. Install or start it, then retry.`, actions: ['install', 'retry'] };
		}
		const models = chatModels(a.models);
		if (!models.length) {
			return { mood: 'worried', tone: 'warn', title: 'No chat model yet', detail: 'Ollama is running but has no chat model. In a terminal: ollama pull qwen3:4b-instruct', actions: ['retry'], models };
		}
		// A bare name means name:latest, as Flip resolves it.
		if (a.model && !models.includes(a.model) && !models.includes(`${a.model}:latest`)) {
			return { mood: 'worried', tone: 'warn', title: 'Model not installed', detail: `${a.model} is not in Ollama. Pick another model or pull it.`, actions: ['model', 'retry'], models };
		}
		return { mood: 'idle', tone: 'ok', title: 'Flip is online', detail: `${models.length} chat model${models.length === 1 ? '' : 's'} · ${a.model || 'automatic choice'}${remote(a.endpoint) ? ` · on ${remote(a.endpoint)}, not this computer` : ''}`, actions: ['model', 'ask'], models, model: a.model || '' };
	};

	const splitPath = p => {
		const trimmed = p.replace(/(.)[\\/]+$/, '$1');
		const name = trimmed.split(/[\\/]/).pop() || trimmed;
		return { name, parent: trimmed.slice(0, trimmed.length - name.length).replace(/[\\/]+$/, '') };
	};

	/** Replaces the home folder prefix with ~. */
	const tildify = (p, home) => home && (p === home || p.startsWith(home + '/') || p.startsWith(home + '\\')) ? '~' + p.slice(home.length) : p;

	/** Recent folders for the list: unique, newest first, at most `max`, with display name and shortened parent folder. */
	const recentProjects = (list, home, max = 6) => {
		const seen = new Set();
		const out = [];
		for (const r of list || []) {
			if (!r || typeof r.path !== 'string' || !r.path || seen.has(r.path)) {
				continue;
			}
			seen.add(r.path);
			const { name, parent } = splitPath(r.path);
			out.push({ path: r.path, name, dir: tildify(parent, home) || '/', silicon: !!r.silicon });
			if (out.length >= max) {
				break;
			}
		}
		return out;
	};

	const Home = { greeting, shortcuts, ENGINES, engines, chatModels, flipStatus, tildify, recentProjects };
	if (typeof module === 'object' && module.exports) {
		module.exports = Home;
	}
	globalThis.SiliconHome = Home;
	if (typeof acquireVsCodeApi !== 'function') {
		return;
	}

	// ---- webview ------------------------------------------------------------------------------------------------

	const vscode = acquireVsCodeApi();
	const post = m => vscode.postMessage(m);
	const run = (id, args) => post({ type: 'command', id, args });
	const app = document.getElementById('app');
	const reduced = matchMedia('(prefers-reduced-motion: reduce)');

	const h = (tag, props, ...children) => {
		const e = document.createElement(tag);
		for (const [k, v] of Object.entries(props || {})) {
			if (v === undefined || v === null || v === false) {
				continue;
			}
			if (k === 'class') {
				e.className = v;
			} else if (k.startsWith('on')) {
				e.addEventListener(k.slice(2), v);
			} else {
				e.setAttribute(k, v === true ? '' : v);
			}
		}
		e.append(...children.flat().filter(c => c !== undefined && c !== null && c !== false));
		return e;
	};
	const ic = name => h('span', { class: `codicon codicon-${name}`, 'aria-hidden': 'true' });
	/** Static decorative markup (no user data). */
	const art = markup => {
		const t = document.createElement('template');
		t.innerHTML = markup.trim();
		return t.content.firstChild;
	};
	const keys = list => h('span', { class: 'hm-keys' }, list.map(k => h('kbd', null, k)));
	const button = (label, icon, onclick, kind = 'secondary') => h('button', { class: `hm-btn hm-${kind}`, onclick }, icon ? ic(icon) : null, label);

	let state;
	let tip = 0;

	// Routed metal on the hero: wires with vias, and a few signal pulses travelling along them.
	const TRACES = ['M0 46 H210 L238 74 H420 L446 48 H640', 'M0 150 H120 L150 120 H330 L360 150 H560 L590 120 H800', 'M260 0 V36 L238 58', 'M520 220 V178 L548 150', 'M690 0 V60 L720 90 H800', 'M80 220 V190 L110 160 H200'];
	const heroArt = () => art(`<svg class="hm-traces" viewBox="0 0 800 220" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
		<g class="hm-wires">${TRACES.map(d => `<path d="${d}"/>`).join('')}</g>
		<g class="hm-pulses">${TRACES.map((d, i) => `<path d="${d}" style="animation-delay:${(i * 1.3).toFixed(1)}s"/>`).join('')}</g>
		<g class="hm-vias"><circle cx="210" cy="46" r="4"/><circle cx="420" cy="74" r="4"/><circle cx="640" cy="48" r="4"/><circle cx="330" cy="120" r="4"/><circle cx="560" cy="150" r="4"/><circle cx="720" cy="90" r="4"/><circle cx="200" cy="160" r="4"/></g>
	</svg>`);

	// Template thumbnails: the Johnson counter's 8-state bit pattern and three PWM duty cycles.
	const JOHNSON = ['0000', '1000', '1100', '1110', '1111', '0111', '0011', '0001'];
	const johnsonArt = () => art(`<svg class="hm-art" viewBox="0 0 120 72" aria-hidden="true">${JOHNSON.map((s, r) => [...s].map((b, c) =>
		`<rect x="${14 + r * 12.5}" y="${8 + c * 15}" width="9" height="11" rx="2" class="${b === '1' ? 'on' : 'off'}" style="animation-delay:${(r * 0.12).toFixed(2)}s"/>`).join('')).join('')}</svg>`);
	const pwmWave = (y, duty) => {
		let d = `M6 ${y + 12}`;
		for (let x = 6; x < 114; x += 27) {
			const w = 27 * duty;
			d += ` V${y} H${(x + w).toFixed(1)} V${y + 12} H${x + 27}`;
		}
		return `<path d="${d}"/>`;
	};
	const pwmArt = () => art(`<svg class="hm-art hm-wave" viewBox="0 0 120 72" aria-hidden="true">${pwmWave(6, 0.25)}${pwmWave(29, 0.5)}${pwmWave(52, 0.8)}</svg>`);

	// ---- sections -----------------------------------------------------------------------------------------------

	const bubbleText = s => {
		const mod = isMac(state.platform) ? '⌘' : 'Ctrl+';
		if (s.tone === 'bad' || s.tone === 'off') {
			return s.tone === 'off' ? 'I\'m switched off. Turn me on in Settings whenever you like.' : 'Zzz… Start Ollama and I\'ll wake right up.';
		}
		const tips = [
			'Hi, I\'m Flip! I run on this computer, so your RTL never leaves it.',
			`Select some Verilog and press ${mod}L. I get the file and line numbers too.`,
			'Negative slack? Ask me to walk you through the critical path.',
			`${mod}I rewrites a selection in place: try "add a synchronous reset".`,
			'I\'m named after the flip-flop: one bit of memory, always on the clock edge.',
		];
		return tips[tip % tips.length];
	};

	/** The hero is built once and updated in place, so Flip keeps breathing (and its tip bubble) across states. */
	let heroEl, heroFlip, heroBubble, heroGreet, heroVer, heroTone;
	const hero = () => {
		const s = flipStatus(state.ai);
		if (!heroEl) {
			heroFlip = h('div', { class: 'hm-flip-art' });
			heroBubble = h('div', { class: 'hm-bubble', role: 'status' });
			const flipButton = h('button', {
				class: 'hm-flip', title: 'Say hi to Flip', 'aria-label': 'Flip, the on-device assistant. Click for a tip.',
				onmouseenter: () => !['bad', 'off'].includes(flipStatus(state.ai).tone) && SiliconFlip.setMood(heroFlip, 'happy'),
				onmouseleave: () => SiliconFlip.setMood(heroFlip, flipStatus(state.ai).mood),
				onclick: () => {
					tip++;
					heroBubble.textContent = bubbleText(flipStatus(state.ai));
					heroBubble.classList.remove('hm-pop');
					void heroBubble.offsetWidth;
					heroBubble.classList.add('hm-pop');
				},
			}, heroFlip);
			SiliconFlip.mount(heroFlip, { mood: s.mood, size: 136, title: null });
			heroGreet = h('p', { class: 'hm-greet' });
			heroVer = h('span', { class: 'hm-ver' });
			heroEl = h('header', { class: 'hm-hero' },
				heroArt(),
				h('div', { class: 'hm-hero-flip' }, flipButton, heroBubble),
				h('div', { class: 'hm-hero-text' },
					heroGreet,
					h('h1', { class: 'hm-wordmark' }, h('span', null, 'Silicon'), ' Studio', heroVer),
					h('p', { class: 'hm-tagline' }, 'RTL to GDSII on your Mac — open tools, on-device AI.'),
				),
			);
		}
		heroGreet.textContent = `${greeting(new Date().getHours())}.`;
		heroVer.textContent = state.version ? `v${state.version}` : '';
		if (heroTone !== s.tone) {
			heroTone = s.tone;
			SiliconFlip.setMood(heroFlip, s.mood);
			heroBubble.textContent = bubbleText(s);
		}
		return heroEl;
	};

	const startTiles = () => {
		const mod = isMac(state.platform) ? '⌘' : 'Ctrl';
		const p = state.project;
		const tile = (icon, title, desc, onclick, primary, extra) => h('button', { class: `hm-tile${primary ? ' hm-tile-primary' : ''}`, onclick },
			h('span', { class: 'hm-tile-icon' }, ic(icon)),
			h('span', { class: 'hm-tile-text' }, h('span', { class: 'hm-tile-title' }, title), h('span', { class: 'hm-tile-desc' }, desc)),
			extra || null);
		return h('section', { class: 'hm-start', 'aria-label': 'Start' },
			tile('add', 'New Project…', 'From your Verilog or an example', () => run('siliconStudio.newProject'), !p),
			tile('folder-opened', 'Open Folder…', 'Any folder with a silicon.json', () => run('workbench.action.files.openFolder')),
			tile('book', 'Silicon Learn', 'Continue the 12 hands-on tasks', () => run('siliconStudio.lesson')),
			tile('circuit-board', 'Open Cockpit', p ? (state.running ? `${p.name} · job running` : `Continue with ${p.name}`) : 'Run lint, sim, synthesis, P&R', () => run('siliconStudio.openCockpit'), !!p),
			tile('sparkle', 'Ask Flip', 'Chat with your on-device AI', () => run('siliconStudio.ai.focus'), false, keys([mod, 'L'])),
		);
	};

	const card = (cls, title, right, ...body) => h('section', { class: `hm-card ${cls}` },
		h('div', { class: 'hm-card-head' }, h('h2', null, title), right || null), ...body);

	const diagram = d => () => art(`<svg class="hm-art" viewBox="0 0 120 72" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg>`);
	const templates = () => card('hm-templates', 'Start from an Example', null,
		h('div', { class: 'hm-tpl-grid' },
			[['johnson', 'Johnson Counter', '4-bit twisted-ring counter with a golden-output testbench, SDC and Nangate45 place and route.', johnsonArt, ['1 module', 'Golden sim', 'P&R']],
				['pwm', 'PWM Generator', 'Multi-file design with a self-checking testbench, SDC and three floorplan scenarios.', pwmArt, ['3 modules', 'Self-checking', 'Floorplans']],
				['fifo', 'Synchronous FIFO', 'Buffer a stream and test what happens when the queue fills or drains.', diagram('M16 18h88v36H16z M38 18v36 M60 18v36 M82 18v36'), ['4 entries', '2–32 bits']],
				['alu', 'Registered ALU', 'Exercise carry, borrow, XOR and unsigned comparison at the clock edge.', diagram('M22 12h24l14 14 14-14h24L82 58H38z'), ['4 operations', '2–32 bits']],
				['arbiter', 'Priority Arbiter', 'Resolve competing requests and check which lane wins each cycle.', diagram('M8 12h30l40 24h34 M8 36h70 M8 60h30l40-24'), ['2–32 lanes', 'Self-checking']],
				['serializer', 'Serial Transmitter', 'Shift a word onto one wire and test a second load while busy.', diagram('M4 52h14V20h18v32h18V20h36v32h26'), ['LSB first', '2–32 bits']]]
				.map(([id, title, text, draw, tags]) => h('button', { class: 'hm-tpl', onclick: () => run('siliconStudio.newProject', { template: id }), 'aria-label': `New project from the ${title} example` },
					h('span', { class: 'hm-tpl-art' }, draw()),
					h('span', { class: 'hm-tpl-body' },
						h('span', { class: 'hm-tpl-title' }, title, ic('arrow-right')),
						h('span', { class: 'hm-tpl-text' }, text),
						h('span', { class: 'hm-tags' }, tags.map(t => h('span', { class: 'hm-tag' }, t)))))),
		));

	const recent = () => {
		const list = recentProjects(state.recent, state.home);
		return card('hm-recent', 'Recent', h('button', { class: 'hm-link', onclick: () => run('workbench.action.openRecent') }, 'More…'),
			list.length ? h('ul', { class: 'hm-list' }, list.map(r => h('li', null, h('button', { class: 'hm-row', title: r.path, onclick: () => post({ type: 'openRecent', path: r.path }) },
				h('span', { class: `hm-row-icon${r.silicon ? ' hm-si' : ''}` }, ic(r.silicon ? 'circuit-board' : 'folder')),
				h('span', { class: 'hm-row-name' }, r.name),
				h('span', { class: 'hm-row-dir' }, h('bdi', { dir: 'ltr' }, r.dir)),
				r.silicon ? h('span', { class: 'hm-badge' }, 'Project') : null))))
				: h('div', { class: 'hm-empty' }, ic('history'), h('div', null, h('strong', null, 'Nothing here yet'), h('p', null, 'Folders you open show up here. Start with an example above.'))));
	};

	const flipCard = () => {
		const s = flipStatus(state.ai);
		const art_ = h('div', { class: 'hm-flip-mini' });
		SiliconFlip.mount(art_, { mood: s.mood, size: 56, title: null });
		const actions = {
			install: () => button('Install Ollama', 'cloud-download', () => post({ type: 'installOllama' }), 'primary'),
			retry: () => button('Retry', 'refresh', () => post({ type: 'retry' })),
			model: () => button('Choose Model…', 'settings', () => run('siliconStudio.ai.selectModel')),
			ask: () => button('Ask Flip', 'sparkle', () => run('siliconStudio.ai.focus'), 'primary'),
		};
		return card(`hm-flipcard hm-tone-${s.tone}`, 'Flip · On-Device AI', h('span', { class: 'hm-state' }, h('span', { class: 'hm-dot' }), s.tone === 'ok' ? 'Online' : s.tone === 'wait' ? 'Checking' : s.tone === 'warn' ? 'Needs a model' : s.tone === 'off' ? 'Off' : 'Offline'),
			h('div', { class: 'hm-flip-body' }, art_, h('div', null, h('strong', null, s.title), h('p', null, s.detail))),
			s.models && s.models.length ? h('div', { class: 'hm-models' }, s.models.slice(0, 5).map(m => h('span', { class: `hm-chip${m === s.model ? ' hm-chip-on' : ''}` }, m)), s.models.length > 5 ? h('span', { class: 'hm-chip hm-chip-more' }, `+${s.models.length - 5}`) : null) : null,
			s.actions.length ? h('div', { class: 'hm-actions' }, s.actions.map(a => actions[a]())) : null);
	};

	const toolchain = () => {
		const list = engines(state.tools);
		const ready = list ? list.filter(e => e.ok).length : 0;
		return card('hm-tools', 'Toolchain', list ? h('span', { class: `hm-count${ready === list.length ? ' hm-count-ok' : ''}` }, `${ready}/${list.length} ready`) : h('span', { class: 'hm-count' }, ic('loading codicon-modifier-spin'), 'Detecting'),
			h('div', { class: 'hm-engines' }, (list || ENGINES.map(([id, label, role]) => ({ id, label, role, ok: false, version: '…', detail: '', pending: true }))).map(e =>
				h('div', { class: `hm-engine${e.ok ? ' hm-ok' : e.pending ? ' hm-pending' : ' hm-missing'}`, title: e.detail },
					h('span', { class: 'hm-engine-top' }, h('span', { class: 'hm-dot' }), h('span', { class: 'hm-engine-name' }, e.label)),
					h('span', { class: 'hm-engine-ver' }, e.version),
					h('span', { class: 'hm-engine-role' }, e.role)))),
			h('div', { class: 'hm-actions' },
				button('Set Up Tools…', 'tools', () => run('siliconStudio.setupTools'), list && ready < list.length ? 'primary' : 'secondary'),
				button('Show Engine Status', 'pulse', () => run('siliconStudio.toolStatus'), 'ghost')));
	};

	const shortcutCard = () => card('hm-keys-card', 'Shortcuts', h('button', { class: 'hm-link', onclick: () => run('workbench.action.showCommands') }, 'All Commands'),
		h('ul', { class: 'hm-shortcuts' }, shortcuts(state.platform).map(s => h('li', null,
			s.command ? h('button', { class: 'hm-sc', onclick: () => run(s.command) }, h('span', null, s.label), keys(s.keys))
				: h('div', { class: 'hm-sc' }, h('span', null, s.label), keys(s.keys))))));

	const footer = () => h('footer', { class: 'hm-foot' },
		h('span', null, ic('lock'), 'Everything runs on this computer: open-source EDA tools and a local model. No cloud, no telemetry from your design.'),
		h('button', { class: 'hm-link', onclick: () => run('workbench.action.selectTheme') }, ic('symbol-color'), 'Theme…'));

	// ---- render -------------------------------------------------------------------------------------------------

	let first = true;
	const render = () => {
		const buttons = () => [...app.querySelectorAll('button')];
		const focused = buttons().indexOf(document.activeElement);
		const scroll = document.scrollingElement.scrollTop;
		app.replaceChildren(
			hero(),
			startTiles(),
			h('div', { class: 'hm-grid' },
				h('div', { class: 'hm-col' }, templates(), recent()),
				h('div', { class: 'hm-col hm-side' }, flipCard(), toolchain(), shortcutCard())),
			footer());
		if (first && !reduced.matches) {
			app.classList.add('hm-enter');
			setTimeout(() => app.classList.remove('hm-enter'), 1200);
		}
		first = false;
		document.scrollingElement.scrollTop = scroll;
		if (focused >= 0) {
			buttons()[focused]?.focus();
		}
	};

	let last = '';
	window.addEventListener('message', e => {
		const m = e.data;
		const json = m && m.type === 'state' ? JSON.stringify(m) : '';
		if (json && json !== last) {
			last = json;
			state = m;
			render();
		}
	});
	post({ type: 'ready' });
})();
