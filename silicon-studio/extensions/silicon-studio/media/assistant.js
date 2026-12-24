/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip's chat view (secondary side bar). Data arrives by postMessage from src/ai/assistant.ts:
 *  'state' (ai status, messages, project), 'stream' (the reply being written), 'context' (editor chips),
 *  'focus', 'done'. The pure part (markdown, highlighting, suggestions, mood) is exported for Node tests.
 *--------------------------------------------------------------------------------------------*/
(function () {
	'use strict';

	// ---- pure ----------------------------------------------------------------------------------

	const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

	const VERILOG_KW = new Set(('module endmodule input output inout wire reg logic integer genvar parameter localparam assign always always_ff always_comb always_latch initial begin end if else case casez casex endcase default for while repeat forever generate endgenerate function endfunction task endtask posedge negedge or and not signed unsigned typedef enum struct packed interface endinterface modport package endpackage import assert assume cover property sequence endproperty endsequence bit byte int automatic return unique priority').split(' '));
	const TCL_KW = new Set(('set proc if else elseif foreach for while return expr puts source current_design create_clock create_generated_clock set_input_delay set_output_delay set_clock_uncertainty set_clock_latency set_false_path set_multicycle_path set_max_delay set_min_delay set_load set_driving_cell set_input_transition get_ports get_pins get_clocks get_nets all_inputs all_outputs all_registers remove_from_collection group_path').split(' '));
	const TOKENS = {
		verilog: /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?)|(\d*'[sS]?[bBoOdDhH]\s*[0-9a-fA-FxXzZ_?]+|\b\d[\d_]*(?:\.\d+)?\b)|([$`][A-Za-z_][\w$]*)|([A-Za-z_][\w$]*)/g,
		tcl: /((?:^|(?<=[;\s]))#[^\n]*)|("(?:\\.|[^"\\\n])*"?)|(\b\d+(?:\.\d+)?\b)|(\$\{?[A-Za-z_][\w:]*\}?|(?<=\s)-[A-Za-z_]\w*)|([A-Za-z_][\w:]*)/gm,
	};
	const LANG = { verilog: 'verilog', v: 'verilog', systemverilog: 'verilog', sv: 'verilog', tcl: 'tcl', sdc: 'tcl', xdc: 'tcl', bash: 'tcl', sh: 'tcl', shell: 'tcl', zsh: 'tcl' };

	/** Escaped HTML of `code` with token spans for Verilog/SystemVerilog and Tcl/SDC/shell; other languages are only escaped. */
	function highlight(code, lang) {
		const kind = LANG[String(lang || '').toLowerCase()];
		if (!kind) {
			return esc(code);
		}
		const kw = kind === 'verilog' ? VERILOG_KW : TCL_KW;
		const re = new RegExp(TOKENS[kind].source, TOKENS[kind].flags);
		let out = '';
		let last = 0;
		for (let m; (m = re.exec(code));) {
			if (m[0] === '') {
				re.lastIndex++;
				continue;
			}
			const cls = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : m[4] ? 'v' : kw.has(m[5]) ? 'k' : '';
			out += esc(code.slice(last, m.index)) + (cls ? `<span class="fl-tk-${cls}">${esc(m[0])}</span>` : esc(m[0]));
			last = m.index + m[0].length;
		}
		return out + esc(code.slice(last));
	}

	/** Inline markdown on raw text: `code`, **bold**, *italic*, _italic_, [links](url). Everything is escaped. */
	function inline(text) {
		return String(text).split(/(`+)([\s\S]*?)\1/).map((part, i, all) => {
			if (i % 3 === 1) {
				return '';
			}
			if (i % 3 === 2) {
				return `<code>${esc(part)}</code>`;
			}
			return esc(part)
				.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="#" data-href="${u}" title="${u}">${t}</a>`)
				.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
				.replace(/__(?=\S)([\s\S]*?\S)__/g, '<strong>$1</strong>')
				.replace(/(^|[^*\w])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '$1<em>$2</em>')
				.replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w])/g, '$1<em>$2</em>');
		}).join('');
	}

	const ACTION_ICONS = { copy: ['copy', 'Copy'], insert: ['insert', 'Insert at Cursor'], replace: ['replace', 'Replace Selection'], newFile: ['new-file', 'New File'] };

	function codeBlock(code, lang, actions, open) {
		const tools = (actions || []).map(a => `<button class="fl-code-btn" data-act="${a}" title="${ACTION_ICONS[a][1]}" aria-label="${ACTION_ICONS[a][1]}"><i class="codicon codicon-${ACTION_ICONS[a][0]}"></i></button>`).join('');
		return `<div class="fl-code${open ? ' fl-code-open' : ''}" data-lang="${esc(lang)}"><div class="fl-code-bar"><span class="fl-code-lang">${esc(lang || 'text')}</span><span class="fl-code-tools">${tools}</span></div><pre><code>${highlight(code, lang)}</code></pre></div>`;
	}

	const cells = row => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());

	/**
	 * Safe markdown → HTML for chat answers: paragraphs, headings, bold/italic, inline code, fenced code (an unclosed
	 * fence while streaming runs to the end), lists (two levels), quotes, tables, rules, links (opened by the extension).
	 * Raw HTML is never passed through. opts.actions: code block buttons.
	 */
	function renderMarkdown(md, opts) {
		const o = opts || {};
		const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
		const out = [];
		let para = [];
		let list;
		const flushPara = () => {
			if (para.length) {
				out.push(`<p>${para.map(inline).join('<br>')}</p>`);
				para = [];
			}
		};
		const flushList = () => {
			if (list) {
				const item = it => `<li>${inline(it.text)}${it.sub.length ? `<${it.subType}>${it.sub.map(s => `<li>${inline(s)}</li>`).join('')}</${it.subType}>` : ''}</li>`;
				out.push(`<${list.type}${list.start > 1 ? ` start="${list.start}"` : ''}>${list.items.map(item).join('')}</${list.type}>`);
				list = undefined;
			}
		};
		const flush = () => {
			flushPara();
			flushList();
		};
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			const fence = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/.exec(line);
			if (fence) {
				flush();
				const body = [];
				let closed = false;
				for (i++; i < lines.length; i++) {
					if (new RegExp(`^\\s*${fence[1][0] === '`' ? '`' : '~'}{${fence[1].length},}\\s*$`).test(lines[i])) {
						closed = true;
						break;
					}
					body.push(lines[i]);
				}
				out.push(codeBlock(body.join('\n'), fence[2], o.actions, !closed));
				continue;
			}
			// (A single (.*) and a separate trim: "(.*?)\s*#*\s*$" backtracks cubically on long runs of spaces.)
			const heading = /^\s{0,3}(#{1,6})[ \t]+(.*)$/.exec(line);
			if (heading) {
				flush();
				const level = Math.min(6, heading[1].length + 2);
				out.push(`<h${level}>${inline(heading[2].replace(/(^|\s)#+\s*$/, '').trim())}</h${level}>`);
				continue;
			}
			if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
				flush();
				out.push('<hr>');
				continue;
			}
			if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1] || '')) {
				flush();
				const head = cells(line);
				const rows = [];
				for (i += 2; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) {
					rows.push(cells(lines[i]));
				}
				i--;
				out.push(`<div class="fl-table"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${head.map((_, k) => `<td>${inline(r[k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
				continue;
			}
			const quote = /^\s{0,3}>\s?(.*)$/.exec(line);
			if (quote) {
				flush();
				const body = [quote[1]];
				while (i + 1 < lines.length && /^\s{0,3}>/.test(lines[i + 1])) {
					body.push(lines[++i].replace(/^\s{0,3}>\s?/, ''));
				}
				out.push(`<blockquote>${renderMarkdown(body.join('\n'), o)}</blockquote>`);
				continue;
			}
			const item = /^(\s*)([-*+]|(\d+)[.)])\s+(.*)$/.exec(line);
			if (item) {
				flushPara();
				const type = item[3] ? 'ol' : 'ul';
				const indent = item[1].replace(/\t/g, '  ').length;
				if (list && indent >= list.indent + 2 && list.items.length) {
					const last = list.items[list.items.length - 1];
					last.subType ||= type;
					last.sub.push(item[4]);
					continue;
				}
				if (!list || list.type !== type) {
					flushList();
					list = { type, indent, start: item[3] ? parseInt(item[3], 10) : 1, items: [] };
				}
				list.items.push({ text: item[4], sub: [], subType: '' });
				continue;
			}
			if (!line.trim()) {
				flushPara();
				// A blank line ends a list unless the next line continues it.
				if (list && !/^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i + 1] || '')) {
					flushList();
				}
				continue;
			}
			if (list && /^\s+\S/.test(line)) {
				const last = list.items[list.items.length - 1];
				if (last.sub.length) {
					last.sub[last.sub.length - 1] += ' ' + line.trim();
				} else {
					last.text += ' ' + line.trim();
				}
				continue;
			}
			flushList();
			para.push(line);
		}
		flush();
		return out.join('');
	}

	/** 3–4 starting points adapted to the project. Each: label (shown), prompt (sent), icon. */
	function suggestions(project) {
		const p = project || undefined;
		const list = [];
		if (p && p.top) {
			list.push({ label: `Write a testbench for ${p.top}`, prompt: '/tb', icon: 'beaker' });
		}
		if (p && p.lintFailed) {
			list.push({ label: 'Why did lint fail?', prompt: '/lint', icon: 'warning' });
		}
		if (p && p.hasTiming) {
			list.push({ label: 'Explain the critical path', prompt: '/timing', icon: 'pulse' });
		}
		if (p && p.top) {
			list.push({ label: `Add formal properties to ${p.top}`, prompt: '/assert', icon: 'verified' });
			list.push({ label: `Write SDC constraints for ${p.top}`, prompt: '/sdc', icon: 'watch' });
		}
		if (!p) {
			list.push(
				{ label: 'Explain the open file', prompt: '/explain', icon: 'book' },
				{ label: 'Write a parameterised FIFO in Verilog', prompt: 'Write a synchronous FIFO in Verilog with parameters for width and depth, full/empty flags, and a short explanation.', icon: 'code' },
				{ label: 'How do I constrain a clock in SDC?', prompt: 'How do I constrain a 100 MHz clock and the I/O delays in SDC? Show a short example.', icon: 'watch' },
			);
		}
		return list.slice(0, 4);
	}

	/** Flip's face for the whole view. s: { ai, busy, streaming: { text } | undefined, cheer, lastError, project } */
	function mood(s) {
		const ai = s.ai && s.ai.state;
		if (!ai || ai === 'offline' || ai === 'disabled') {
			return 'sleeping';
		}
		if (s.streaming) {
			return s.streaming.text ? 'talking' : 'thinking';
		}
		if (s.busy) {
			return 'thinking';
		}
		if (s.cheer) {
			return 'happy';
		}
		if (s.lastError || ai === 'nomodel' || (s.project && s.project.failing)) {
			return 'worried';
		}
		if (s.project && s.project.allPassed) {
			return 'happy';
		}
		return 'idle';
	}

	/** The header line under "Flip": the model and where it runs, or why Flip can't answer. */
	function subtitle(ai) {
		return { online: `${ai.model} · ${ai.remote ? `on ${ai.remote}` : 'on-device'}`, checking: 'Waking up…', offline: 'Asleep · Ollama is offline', disabled: 'Turned off', nomodel: 'No chat model installed' }[ai.state] || '';
	}

	/** Slash commands matching what is typed (only while the text is a bare "/word"). */
	function slashMatches(text, commands) {
		const m = /^\/(\w*)$/.exec(text || '');
		return m ? (commands || []).filter(c => c.name.startsWith(m[1].toLowerCase())) : [];
	}

	const api = { esc, inline, highlight, renderMarkdown, suggestions, mood, subtitle, slashMatches };
	if (typeof module === 'object' && module.exports) {
		module.exports = api;
	}
	if (typeof globalThis !== 'undefined') {
		globalThis.SiliconAssistant = api;
	}
	if (typeof acquireVsCodeApi !== 'function' || typeof document === 'undefined') {
		return;
	}

	// ---- webview -------------------------------------------------------------------------------

	const vscode = acquireVsCodeApi();
	const Flip = globalThis.SiliconFlip;
	const saved = vscode.getState() || {};
	const app = document.getElementById('app');
	const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

	/** Element builder: h('div.a.b', { attrs, on*: handler }, ...children). */
	const h = (sel, attrs, ...kids) => {
		const [tag, ...cls] = sel.split('.');
		const e = document.createElement(tag || 'div');
		if (cls.length) {
			e.className = cls.join(' ');
		}
		for (const [k, v] of Object.entries(attrs || {})) {
			if (v === undefined || v === null || v === false) {
				continue;
			}
			if (k.startsWith('on')) {
				e.addEventListener(k.slice(2), v);
			} else if (k === 'html') {
				e.innerHTML = v;
			} else {
				e.setAttribute(k, v === true ? '' : String(v));
			}
		}
		for (const k of kids.flat(Infinity)) {
			if (k !== undefined && k !== null && k !== false) {
				e.append(k instanceof Node ? k : document.createTextNode(String(k)));
			}
		}
		return e;
	};
	const ic = name => h('i.codicon.codicon-' + name, { 'aria-hidden': 'true' });
	const post = msg => vscode.postMessage(msg);

	let S = { ai: { state: 'checking', endpoint: '' }, messages: [], commands: [], busy: false };
	let chips = { file: undefined, selection: undefined };
	const removed = { file: '', selection: '' };
	let cheer = false;
	let cheerTimer;
	let popupIndex = 0;
	let mainKey = '';
	let pinned = true;

	// Static skeleton: header, scrolling main, composer. Only parts are re-rendered.
	const avatar = h('div.fl-avatar');
	const sub = h('button.fl-sub', { type: 'button', title: 'Choose Flip\'s model', onclick: () => post({ type: 'selectModel' }) });
	const header = h('header.fl-head', null, avatar, h('div.fl-head-text', null, h('div.fl-name', null, 'Flip'), sub));
	const main = h('main.fl-main', { onscroll: () => { pinned = main.scrollTop + main.clientHeight >= main.scrollHeight - 40; } });
	const chipRow = h('div.fl-chips');
	const input = h('textarea.fl-input', { rows: 1, placeholder: 'Ask Flip, or type / for commands', 'aria-label': 'Message Flip', 'aria-autocomplete': 'list', 'aria-controls': 'fl-popup', spellcheck: 'false' });
	const popup = h('div.fl-popup', { id: 'fl-popup', role: 'listbox', 'aria-label': 'Slash commands', hidden: true });
	/** Screen readers hear finished answers and errors from here, once. */
	const live = h('div.fl-sr', { role: 'status', 'aria-live': 'polite' });
	const slashBtn = h('button.fl-pill', { type: 'button', title: 'Slash commands', 'data-fill': '/' }, h('span.fl-slash', null, '/'), h('span', null, 'Commands'));
	const sendBtn = h('button.fl-send', { type: 'button' });
	const note = h('div.fl-note', { hidden: true });
	const box = h('div.fl-box', null, chipRow, input, h('div.fl-bar', null, slashBtn, h('span.fl-hint', null, '⏎ send · ⇧⏎ new line'), sendBtn));
	const composer = h('footer.fl-composer', null, popup, box, note);
	app.append(header, main, composer, live);
	Flip.mount(avatar, { mood: 'idle', size: 34, title: 'Flip' });
	input.value = saved.draft || '';

	const offline = () => ['offline', 'disabled', 'nomodel'].includes(S.ai.state);
	const streamingMsg = () => S.messages.find(m => m.streaming);
	const lastError = () => {
		const last = S.messages[S.messages.length - 1];
		return !!(last && last.error);
	};

	const updateMood = () => {
		const m = mood({ ai: S.ai, busy: S.busy, streaming: streamingMsg(), cheer, lastError: lastError(), project: S.project });
		Flip.setMood(avatar, m);
		const hero = main.querySelector('.fl-hero');
		if (hero) {
			Flip.setMood(hero, m === 'worried' && !S.messages.length && !offline() ? 'idle' : m);
		}
	};

	const renderHeader = () => {
		const state = S.ai.state;
		sub.replaceChildren(...[h('span.fl-dot.fl-dot-' + state), h('span.fl-sub-text', null, subtitle(S.ai)), state === 'online' ? ic('chevron-down') : null].filter(Boolean));
	};

	// ---- messages

	const codeActions = m => ['copy', 'insert', ...(m.canReplace ? ['replace'] : []), 'newFile'];

	const thinkingBox = m => m.thinking ? h('details.fl-think', null, h('summary', null, ic('lightbulb'), m.streaming && !m.text ? 'Thinking…' : 'Thinking'), h('div.fl-think-body', null, m.thinking)) : null;

	const botBody = m => {
		const parts = [thinkingBox(m)];
		if (m.streaming && !m.text) {
			parts.push(m.thinking ? null : h('div.fl-typing', { 'aria-label': 'Flip is thinking' }, h('span'), h('span'), h('span')));
		} else if (m.text) {
			parts.push(h('div.fl-md', { html: renderMarkdown(m.text, { actions: m.streaming ? [] : codeActions(m) }) }));
		}
		if (m.error) {
			const fix = m.error.kind === 'offline' ? h('button.fl-btn.fl-small', { type: 'button', 'data-msg': 'retry' }, ic('refresh'), 'Retry')
				: m.error.kind === 'model' ? h('button.fl-btn.fl-small', { type: 'button', 'data-msg': 'pullModel', 'data-model': (/ollama (?:pull|create) (\S+)/.exec(m.error.text) || [])[1] }, ic('cloud-download'), /ollama create/.test(m.error.text) ? 'Install Flip\'s Model' : 'Pull a Model') : null;
			parts.push(h('div.fl-error', null, ic('error'), h('span', null, m.error.text), fix));
		}
		if (!m.streaming) {
			if (m.actions && m.actions.length && m.text && !m.error) {
				parts.push(h('div.fl-actions', null, m.actions.map(a => h('button.fl-btn.fl-small.fl-secondary', { type: 'button', 'data-cmd': a.command }, ic(a.icon), a.label))));
			}
			const meta = [m.stopped ? 'stopped' : '', m.model || '', m.tps ? `${m.tps.toFixed(0)} tok/s` : ''].filter(Boolean).join(' · ');
			if (meta) {
				parts.push(h('div.fl-meta', null, meta));
			}
		}
		return parts;
	};

	const messageNode = m => {
		if (m.role === 'user') {
			return h('div.fl-msg.fl-user', { 'data-id': m.id },
				h('div.fl-bubble', null, m.text),
				m.chips && m.chips.length ? h('div.fl-msg-chips', null, m.chips.map(c => h('span.fl-chip.fl-chip-static', { title: c }, ic(/:\d/.test(c) ? 'selection' : /^\d{8}T/.test(c) ? 'history' : 'file-code'), h('span', null, c)))) : null);
		}
		if (m.role === 'status') {
			return h('div.fl-status.fl-status-' + m.state, { 'data-id': m.id }, ic(m.state === 'running' ? 'loading' : m.state === 'passed' ? 'pass' : 'error'), h('span', null, m.text));
		}
		return h('div.fl-msg.fl-bot', { 'data-id': m.id }, h('div.fl-bot-avatar', { html: Flip.svg({ mood: 'idle', size: 20, title: '' }) }), h('div.fl-bot-body', null, botBody(m)));
	};

	const sleepingCard = () => {
		const st = S.ai.state;
		if (st === 'disabled') {
			return h('section.fl-card', null, h('h2', null, 'Flip is turned off'), h('p', null, 'Turn Flip on to chat about your design. It runs entirely on this computer.'),
				h('div.fl-card-actions', null, h('button.fl-btn', { type: 'button', 'data-msg': 'enable' }, ic('debug-start'), 'Turn On Flip'), h('button.fl-btn.fl-secondary', { type: 'button', 'data-msg': 'settings' }, ic('settings-gear'), 'Settings')));
		}
		if (st === 'nomodel') {
			return h('section.fl-card', null, h('h2', null, 'Flip needs a model'), h('p', null, S.ai.bundled ? 'Ollama is running. Install tapeout, Flip\'s own model: 1.7B parameters, fine-tuned for Silicon Studio, and it ships with this app (no download).' : 'Ollama is running but has no chat model yet. qwen3:4b-instruct (2.5 GB) is quick and good at Verilog.'),
				h('div.fl-card-actions', null, h('button.fl-btn', { type: 'button', 'data-msg': 'pullModel' }, ic('cloud-download'), S.ai.bundled ? 'Install Flip\'s Model' : 'Pull a Model'), h('button.fl-btn.fl-secondary', { type: 'button', 'data-msg': 'retry' }, ic('refresh'), 'Retry')));
		}
		return h('section.fl-card', null,
			h('h2', null, 'Flip is asleep'),
			h('p', null, 'Ollama isn\'t answering at ', h('code', null, S.ai.endpoint), '.'),
			h('div.fl-card-actions', null,
				h('button.fl-btn', { type: 'button', 'data-msg': 'retry' }, ic('refresh'), 'Retry'),
				h('button.fl-btn.fl-secondary', { type: 'button', 'data-msg': 'installOllama' }, ic('link-external'), 'Install Ollama'),
				h('button.fl-btn.fl-secondary', { type: 'button', 'data-msg': 'pullModel' }, ic('cloud-download'), 'Pull a Model'),
				h('button.fl-btn.fl-ghost', { type: 'button', 'data-msg': 'settings' }, ic('settings-gear'), 'Settings')),
			h('p.fl-card-foot', null, ic('sync'), 'Checking again every 15 seconds.'));
	};

	const emptyState = () => h('section.fl-empty', null,
		h('div.fl-hero', { html: Flip.svg({ mood: 'idle', size: 92, title: 'Flip' }) }),
		offline() ? null : h('h1', null, 'Hi, I\'m Flip'),
		offline() ? null : h('p.fl-lede', null, S.ai.remote ? `I run through Ollama on ${S.ai.remote}, not on this computer. I know your project, your runs and your Verilog.` : 'I run on this computer through Ollama. I know your project, your runs and your Verilog.'),
		offline() ? null : h('div.fl-suggest', null, suggestions(S.project).map(s => h('button.fl-suggestion', { type: 'button', 'data-prompt': s.prompt, 'data-title': s.label }, ic(s.icon), h('span', null, s.label), ic('arrow-right')))),
		offline() ? null : h('div.fl-cmds', null, (S.commands || []).filter(c => c.name !== 'help').map(c => h('button.fl-cmd', { type: 'button', title: c.description, 'data-fill': '/' + c.name + ' ' }, '/' + c.name))));

	const growth = new ResizeObserver(() => {
		if (pinned) {
			main.scrollTop = main.scrollHeight;
		}
	});

	const renderMain = () => {
		const key = JSON.stringify([S.ai.state, S.ai.endpoint, S.messages, S.project, S.commands.length]);
		if (key === mainKey) {
			return;
		}
		mainKey = key;
		const top = main.scrollTop;
		const kids = [];
		if (!S.messages.length) {
			kids.push(emptyState());
		}
		if (offline()) {
			kids.push(sleepingCard());
		}
		if (S.messages.length) {
			kids.push(h('div.fl-thread', null, S.messages.map(messageNode)));
		}
		main.replaceChildren(...kids);
		main.scrollTop = pinned ? main.scrollHeight : top;
		// Late layout (fonts, wrapping) keeps a pinned thread at the bottom.
		growth.disconnect();
		kids.forEach(k => growth.observe(k));
	};

	const renderComposer = () => {
		const off = offline();
		input.disabled = off;
		box.classList.toggle('fl-disabled', off);
		note.hidden = !off;
		note.textContent = off ? (S.ai.state === 'disabled' ? 'Flip is turned off.' : S.ai.state === 'nomodel' ? (S.ai.bundled ? 'Install Flip\'s model to start.' : 'Pull a chat model to start.') : 'Start Ollama to chat — Flip checks again every 15 s.') : '';
		sendBtn.replaceChildren(ic(S.busy ? 'debug-stop' : 'arrow-up'));
		sendBtn.classList.toggle('fl-stop', S.busy);
		sendBtn.title = S.busy ? 'Stop (Esc)' : 'Send (Enter)';
		sendBtn.setAttribute('aria-label', sendBtn.title);
		sendBtn.disabled = !S.busy && (off || !input.value.trim());
		renderChips();
	};

	const renderChips = () => {
		const list = [];
		if (chips.file && removed.file !== chips.file.label) {
			list.push(h('span.fl-chip', { title: 'The open file (around the cursor) is sent with your question' }, ic('file-code'), h('span', null, chips.file.label), h('button.fl-chip-x', { type: 'button', title: 'Don\'t send this file', 'aria-label': 'Remove ' + chips.file.label, 'data-remove': 'file' }, ic('close'))));
		}
		if (chips.selection && removed.selection !== chips.selection.label) {
			list.push(h('span.fl-chip.fl-chip-sel', { title: 'The selected code is sent with your question' }, ic('selection'), h('span', null, chips.selection.label), h('button.fl-chip-x', { type: 'button', title: 'Don\'t send the selection', 'aria-label': 'Remove ' + chips.selection.label, 'data-remove': 'selection' }, ic('close'))));
		}
		chipRow.replaceChildren(...list);
		chipRow.hidden = !list.length;
	};

	const render = () => {
		renderHeader();
		renderMain();
		renderComposer();
		updateMood();
	};

	// ---- streaming

	let streamFrame = 0;
	const renderStream = () => {
		streamFrame = 0;
		const m = streamingMsg();
		const node = m && main.querySelector(`.fl-msg[data-id="${CSS.escape(m.id)}"] .fl-bot-body`);
		if (!node) {
			return;
		}
		const wasPinned = pinned;
		const thinkOpen = !!node.querySelector('.fl-think[open]');
		node.replaceChildren(...botBody(m).filter(Boolean));
		const think = node.querySelector('.fl-think');
		if (think && thinkOpen) {
			think.open = true;
		}
		if (wasPinned) {
			main.scrollTop = main.scrollHeight;
		}
		updateMood();
	};

	// ---- composer

	const grow = () => {
		input.style.height = 'auto';
		input.style.height = Math.min(input.scrollHeight, 220) + 'px';
	};

	const renderPopup = () => {
		const list = slashMatches(input.value, S.commands);
		if (!list.length || input.disabled) {
			popup.hidden = true;
			input.removeAttribute('aria-activedescendant');
			return;
		}
		popupIndex = Math.max(0, Math.min(popupIndex, list.length - 1));
		popup.hidden = false;
		input.setAttribute('aria-activedescendant', 'fl-opt-' + popupIndex);
		popup.replaceChildren(...list.map((c, i) => h('div.fl-popup-item' + (i === popupIndex ? '.fl-active' : ''), { id: 'fl-opt-' + i, role: 'option', 'aria-selected': i === popupIndex ? 'true' : 'false', 'data-fill': '/' + c.name + ' ' },
			h('span.fl-popup-name', null, '/' + c.name), c.hint ? h('span.fl-popup-hint', null, c.hint) : null, h('span.fl-popup-desc', null, c.description))));
	};

	const fill = text => {
		input.value = text;
		input.focus();
		input.setSelectionRange(text.length, text.length);
		onInput();
	};

	const onInput = () => {
		grow();
		renderPopup();
		sendBtn.disabled = !S.busy && (offline() || !input.value.trim());
		vscode.setState({ draft: input.value });
	};

	const send = (text, title) => {
		if (!text.trim() || S.busy || offline()) {
			return;
		}
		pinned = true;
		post({ type: 'send', text, title, useFile: !!chips.file && removed.file !== chips.file.label, useSelection: !!chips.selection && removed.selection !== chips.selection.label });
	};

	const submit = () => {
		if (S.busy) {
			post({ type: 'stop' });
			return;
		}
		const text = input.value;
		if (!text.trim() || offline()) {
			return;
		}
		send(text);
		input.value = '';
		onInput();
	};

	input.addEventListener('input', onInput);
	input.addEventListener('keydown', e => {
		if (e.isComposing) {
			return;
		}
		const list = popup.hidden ? [] : slashMatches(input.value, S.commands);
		if (list.length) {
			if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				popupIndex = (popupIndex + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length;
				renderPopup();
				return;
			}
			if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
				e.preventDefault();
				const c = list[popupIndex];
				// "/help" needs no argument: send it right away.
				if (c.name === 'help' && e.key === 'Enter') {
					input.value = '/help';
					submit();
				} else {
					fill('/' + c.name + ' ');
				}
				return;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				popup.hidden = true;
				input.removeAttribute('aria-activedescendant');
				return;
			}
		}
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			if (!S.busy) {
				submit();
			}
		} else if (e.key === 'Escape' && S.busy) {
			post({ type: 'stop' });
		}
	});
	sendBtn.addEventListener('click', submit);

	// ---- clicks (delegated)

	app.addEventListener('click', e => {
		const t = e.target instanceof Element ? e.target : null;
		if (!t) {
			return;
		}
		const act = t.closest('[data-act]');
		if (act) {
			const block = act.closest('.fl-code');
			const code = block.querySelector('pre code').textContent;
			const msg = act.closest('.fl-msg');
			post({ type: act.dataset.act, code, lang: block.dataset.lang, id: msg && msg.dataset.id });
			if (act.dataset.act === 'copy') {
				act.replaceChildren(ic('check'));
				act.classList.add('fl-done');
				setTimeout(() => { act.replaceChildren(ic('copy')); act.classList.remove('fl-done'); }, 1200);
			}
			return;
		}
		const link = t.closest('a[data-href]');
		if (link) {
			e.preventDefault();
			post({ type: 'link', href: link.dataset.href });
			return;
		}
		const remove = t.closest('[data-remove]');
		if (remove) {
			const k = remove.dataset.remove;
			removed[k] = chips[k] ? chips[k].label : '';
			renderChips();
			input.focus();
			return;
		}
		const fillBtn = t.closest('[data-fill]');
		if (fillBtn) {
			fill(fillBtn.dataset.fill);
			return;
		}
		const prompt = t.closest('[data-prompt]');
		if (prompt) {
			send(prompt.dataset.prompt, prompt.dataset.title);
			return;
		}
		const cmd = t.closest('[data-cmd]');
		if (cmd) {
			post({ type: 'command', command: cmd.dataset.cmd });
			return;
		}
		const msg = t.closest('[data-msg]');
		if (msg) {
			post({ type: msg.dataset.msg, model: msg.dataset.model });
		}
	});

	// ---- messages from the extension

	window.addEventListener('message', ({ data: m }) => {
		switch (m && m.type) {
			case 'state':
				S = m;
				render();
				break;
			case 'stream': {
				const msg = S.messages.find(x => x.id === m.id);
				if (msg) {
					msg.text = m.text;
					msg.thinking = m.thinking;
					streamFrame ||= requestAnimationFrame(renderStream);
				}
				break;
			}
			case 'context':
				chips = { file: m.file, selection: m.selection };
				// A new selection or file brings its chip back.
				if (!m.selection) {
					removed.selection = '';
				}
				renderChips();
				break;
			case 'focus':
				if (m.attachSelection) {
					removed.selection = '';
					removed.file = '';
					renderChips();
				}
				input.focus();
				break;
			case 'done': {
				// 'state' (already rendered) came first: read the finished answer, or its error, once.
				const body = main.querySelector(`.fl-msg[data-id="${CSS.escape(String(m.id))}"] .fl-bot-body`);
				const said = body && (body.querySelector('.fl-error') || body.querySelector('.fl-md'));
				live.textContent = said ? (m.ok ? 'Flip: ' : '') + said.textContent : '';
				if (m.ok) {
					cheer = true;
					clearTimeout(cheerTimer);
					cheerTimer = setTimeout(() => { cheer = false; updateMood(); }, reduceMotion.matches ? 1500 : 3000);
					updateMood();
				}
				break;
			}
		}
	});

	grow();
	renderComposer();
	post({ type: 'ready' });
})();
