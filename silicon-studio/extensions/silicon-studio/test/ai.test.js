// Run from the extension root after compiling (tsc -p .): node --test test/ai.test.js
// Flip, the on-device assistant: the Ollama client (NDJSON decoding, model choice, reasoning split, streaming chat against
// a fake server), context budgeting and formatting, prompts and fence stripping, and the chat view's pure helpers
// (safe markdown, highlighting, suggestions, mood) from media/assistant.js.
'use strict';
const test = require('node:test');
const assert = require('assert');
const http = require('http');
const path = require('path');

const out = path.join(__dirname, '..', 'out', 'ai');
const { NdjsonDecoder, pickModel, isEmbeddingModel, splitThinking, chat, listModels, remoteHost } = require(path.join(out, 'ollama'));
const { charBudget, clip, cornerOf, excerpt, fitHistory, formatProject, formatDiagnostics, timingExcerpt } = require(path.join(out, 'context'));
const { parseSlash, slashInstruction, stripFences, attachment, yosysFormalFixups, helpText } = require(path.join(out, 'prompts'));
const UI = require('../media/assistant.js');

// ---- Ollama client

test('NDJSON decoder: split lines, several per chunk, trailing partial, bad lines skipped', () => {
	const d = new NdjsonDecoder();
	assert.deepStrictEqual(d.push('{"a":1}\n{"b"'), [{ a: 1 }]);
	assert.deepStrictEqual(d.push(':2}\n{"c":3}\n\nnot json\n{"d":'), [{ b: 2 }, { c: 3 }]);
	assert.deepStrictEqual(d.push('4}'), []);
	assert.deepStrictEqual(d.end(), [{ d: 4 }]);
	assert.deepStrictEqual(d.end(), []);
});

test('pickModel: configured when installed, else preference order, else first', () => {
	const installed = ['phi3:medium', 'mistral:7b', 'llama3.1:8b', 'qwen3:4b-instruct', 'llama3.2:latest'];
	assert.deepStrictEqual([
		pickModel(installed, 'mistral:7b'),
		pickModel(installed, 'llama3.2'),
		pickModel(installed, 'gemma:2b'),
		pickModel(installed, ''),
		pickModel(['phi3:medium', 'llama3.1:8b'], undefined),
		pickModel(['qwen3:8b', 'qwen2.5-coder:7b'], ''),
		pickModel(['gemma3:4b', 'tinyllama'], ''),
		pickModel([], 'x'),
	], ['mistral:7b', 'llama3.2:latest', 'qwen3:4b-instruct', 'qwen3:4b-instruct', 'llama3.1:8b', 'qwen3:8b', 'gemma3:4b', undefined]);
});

test('remoteHost: loopback endpoints are on-device, anything else is named', () => {
	assert.deepStrictEqual(['http://127.0.0.1:11434', 'http://localhost:11434/', 'http://[::1]:11434', 'http://127.0.0.2:8080', 'http://10.0.0.7:11434', 'https://ollama.example.com'].map(remoteHost),
		['', '', '', '', '10.0.0.7:11434', 'ollama.example.com']);
	assert.deepStrictEqual([UI.subtitle({ state: 'online', model: 'qwen3:4b-instruct' }), UI.subtitle({ state: 'online', model: 'm', remote: '10.0.0.7:11434' }), UI.subtitle({ state: 'offline' })],
		['qwen3:4b-instruct · on-device', 'm · on 10.0.0.7:11434', 'Asleep · Ollama is offline']);
});

test('embedding models are recognised by name or family', () => {
	assert.deepStrictEqual([
		isEmbeddingModel('nomic-embed-text:latest'), isEmbeddingModel('mxbai-embed-large'), isEmbeddingModel('bge-m3', ['bert']),
		isEmbeddingModel('all-minilm', ['nomic-bert']), isEmbeddingModel('llama3.1:8b', ['llama']), isEmbeddingModel('qwen3:4b-instruct', ['qwen3']),
	], [true, true, true, true, false, false]);
});

test('reasoning is split from the answer: closed, still open, and a bare </think>', () => {
	assert.deepStrictEqual(splitThinking('<think>check widths</think>\n\nUse a 4-bit reg.'), { answer: 'Use a 4-bit reg.', thinking: 'check widths', open: false });
	assert.deepStrictEqual(splitThinking('<think>still going'), { answer: '', thinking: 'still going', open: true });
	assert.deepStrictEqual(splitThinking('plan</think>Answer'), { answer: 'Answer', thinking: 'plan', open: false });
	assert.deepStrictEqual(splitThinking('No reasoning here.'), { answer: 'No reasoning here.', thinking: '', open: false });
	// leading blank lines go, the first line's indentation stays
	assert.deepStrictEqual(splitThinking('<think>x</think>\n\n\t\talways @(*)').answer, '\t\talways @(*)');
});

/** A fake Ollama: /api/tags, and /api/chat streaming `chunks` (raw strings) with a small delay between writes. */
function fakeOllama(handler) {
	return new Promise(resolve => {
		const server = http.createServer(handler);
		server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
	});
}

test('chat streams deltas split across chunks, hides <think>, reports tok/s; models leave out embeddings', async () => {
	const lines = [
		{ message: { content: '<thi' } }, { message: { content: 'nk>reason</think>' } }, { message: { content: 'Hello ' } },
		{ message: { content: 'wörld' } }, { done: true, eval_count: 40, eval_duration: 500_000_000 },
	].map(o => JSON.stringify(o) + '\n').join('');
	let body;
	const { server, url } = await fakeOllama((req, res) => {
		if (req.url === '/api/tags') {
			res.end(JSON.stringify({ models: [{ name: 'qwen3:4b-instruct', size: 2.5e9, details: { family: 'qwen3', parameter_size: '4.0B', quantization_level: 'Q4_K_M' } }, { name: 'nomic-embed-text', details: { family: 'nomic-bert' } }] }));
			return;
		}
		let b = '';
		req.on('data', d => b += d).on('end', () => {
			body = JSON.parse(b);
			// Cut the stream at awkward places, including inside a multi-byte character.
			const buf = Buffer.from(lines);
			const cuts = [3, 17, 60, buf.indexOf('ö') + 1, buf.length];
			let at = 0;
			const next = () => {
				const end = cuts.shift();
				res.write(buf.subarray(at, end));
				at = end;
				if (cuts.length) {
					setTimeout(next, 5);
				} else {
					res.end();
				}
			};
			next();
		});
	});
	try {
		const updates = [];
		const res = await chat({ endpoint: url + '/', model: 'qwen3:4b-instruct', messages: [{ role: 'user', content: 'hi' }], temperature: 0.2, numCtx: 4096, onUpdate: (a, t) => updates.push([a, t]) });
		assert.deepStrictEqual({ answer: res.answer, thinking: res.thinking, tps: res.tokensPerSecond }, { answer: 'Hello wörld', thinking: 'reason', tps: 80 });
		assert.deepStrictEqual({ stream: body.stream, options: body.options, model: body.model }, { stream: true, options: { temperature: 0.2, num_ctx: 4096 }, model: 'qwen3:4b-instruct' });
		assert.ok(updates.every(([a]) => !a.includes('think') && !a.includes('reason')), 'reasoning never shows as the answer');
		assert.deepStrictEqual((await listModels(url)).map(m => [m.name, m.parameterSize, m.quantization]), [['qwen3:4b-instruct', '4.0B', 'Q4_K_M']]);
	} finally {
		server.close();
	}
});

test('chat errors: missing model, an error inside the stream, offline, abort', async () => {
	const { server, url } = await fakeOllama((req, res) => {
		req.resume();
		req.on('end', () => {
			if (req.url === '/api/chat' && req.headers['x-case'] === undefined) {
				const model = 'llama9:1b';
				res.writeHead(404, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify({ error: `model "${model}" not found, try pulling it first` }));
			}
		});
	});
	const { server: s2, url: u2 } = await fakeOllama((req, res) => {
		req.resume();
		req.on('end', () => {
			res.write(JSON.stringify({ message: { content: 'par' } }) + '\n');
			res.end(JSON.stringify({ error: 'out of memory' }) + '\n');
		});
	});
	const { server: s3, url: u3 } = await fakeOllama((req, res) => {
		req.resume();
		res.write(JSON.stringify({ message: { content: 'slow' } }) + '\n');
	});
	const { server: s4, url: u4 } = await fakeOllama(req => req.resume());
	try {
		await assert.rejects(chat({ endpoint: url, model: 'llama9:1b', messages: [] }), { kind: 'model', message: "The model llama9:1b isn't installed. Run: ollama pull llama9:1b" });
		await assert.rejects(chat({ endpoint: u2, model: 'm', messages: [] }), e => e.kind === 'other' && /out of memory/.test(e.message));
		await assert.rejects(chat({ endpoint: 'http://127.0.0.1:59998', model: 'm', messages: [] }), { kind: 'offline', message: "Ollama isn't answering at http://127.0.0.1:59998 (ECONNREFUSED)." });
		await assert.rejects(listModels('http://127.0.0.1:59998'), { kind: 'offline' });
		const ac = new AbortController();
		setTimeout(() => ac.abort(), 50);
		await assert.rejects(chat({ endpoint: u3, model: 'm', messages: [], signal: ac.signal }), { name: 'AbortError' });
		// a server that sends a line and then hangs (u3), or nothing at all (s4), times out instead of thinking forever
		await assert.rejects(chat({ endpoint: u3, model: 'm', messages: [], idleMs: 150 }), { kind: 'other', message: 'Ollama stopped answering (nothing for 0 s). Try again, or restart Ollama.' });
		await assert.rejects(chat({ endpoint: u4, model: 'm', messages: [], idleMs: 150, signal: new AbortController().signal }), { kind: 'other' });
	} finally {
		server.close();
		s2.close();
		s3.closeAllConnections();
		s3.close();
		s4.closeAllConnections();
		s4.close();
	}
});

// ---- context

test('budget: about 3 chars per token, a quarter of the window kept for the answer', () => {
	assert.deepStrictEqual([charBudget(8192), charBudget(2048), charBudget(32768), charBudget(0)], [18432, 3072, 73728, 18432]);
});

test('clip keeps the head or the tail and says how much was cut', () => {
	assert.strictEqual(clip('abcdef', 10), 'abcdef');
	assert.strictEqual(clip('abcdefghij', 4), 'abcd\n[… 6 characters cut …]');
	assert.strictEqual(clip('abcdefghij', 4, 'tail'), '[… 6 characters cut …]\nghij');
});

test('excerpt: whole file when it fits, else whole lines centred on the selection within the cap', () => {
	const lines = Array.from({ length: 100 }, (_, i) => `line ${String(i + 1).padStart(3, '0')}`); // 8 chars + \n
	const text = lines.join('\n');
	assert.deepStrictEqual(excerpt('a\nb', 0, 0, 100), { text: 'a\nb', firstLine: 1, lastLine: 2, whole: true });
	const at50 = excerpt(text, text.indexOf('line 050'), text.indexOf('line 050'), 90);
	assert.deepStrictEqual([at50.firstLine, at50.lastLine, at50.whole], [46, 55, false]);
	assert.ok(at50.text.length <= 90 && at50.text.startsWith('line 046') && at50.text.endsWith('line 055'));
	const start = excerpt(text, 0, 0, 45);
	assert.deepStrictEqual([start.firstLine, start.lastLine], [1, 5]);
	const end = excerpt(text, text.length, text.length, 45);
	assert.deepStrictEqual([end.firstLine, end.lastLine], [96, 100]);
	// A selection longer than the cap is kept from its start.
	const big = excerpt(text, text.indexOf('line 010'), text.indexOf('line 090'), 45);
	assert.deepStrictEqual([big.firstLine, big.lastLine], [10, 14]);
});

test('fitHistory keeps the system and newest message, then the newest history that fits', () => {
	const h = [
		{ role: 'user', content: 'u1'.padEnd(100, '.') }, { role: 'assistant', content: 'a1'.padEnd(100, '.') },
		{ role: 'user', content: 'u2'.padEnd(100, '.') }, { role: 'assistant', content: 'a2'.padEnd(100, '.') },
	];
	const roles = msgs => msgs.map(m => m.role + ':' + m.content.slice(0, 2));
	assert.deepStrictEqual(roles(fitHistory('sys', h, 'now', 1000)), ['system:sy', 'user:u1', 'assistant:a1', 'user:u2', 'assistant:a2', 'user:no']);
	assert.deepStrictEqual(roles(fitHistory('sys', h, 'now', 220)), ['system:sy', 'user:u2', 'assistant:a2', 'user:no']);
	// a history that would start with an assistant turn drops it
	assert.deepStrictEqual(roles(fitHistory('sys', h, 'now', 120)), ['system:sy', 'user:no']);
	const huge = fitHistory('S'.repeat(5000), h, 'Q'.repeat(5000), 4000);
	assert.deepStrictEqual(huge.map(m => m.role), ['system', 'user']);
	assert.ok(huge[0].content.length < 2100 && huge[1].content.length < 2100);
});

test('formatProject: project facts and latest runs in a few lines', () => {
	assert.match(formatProject(undefined), /No Silicon Studio project/);
	assert.strictEqual(formatProject({
		name: 'johnson_counter', top: 'johnson_counter', platform: 'nangate45', clockNs: 10, rtl: ['rtl/johnson_counter.v'],
		testbench: ['tb/johnson_counter_tb.v'], testbenchTop: 'johnson_counter_tb', constraints: ['constraints/johnson_counter.sdc'],
		runs: [{ label: 'Lint', status: 'passed', summary: '0 errors, 0 warnings' }, { label: 'Place & Route', status: 'passed', summary: 'GDSII written', detail: 'setup WNS 0 ns' }],
		running: 'Synthesis',
	}), [
		'Project "johnson_counter": top module johnson_counter, platform nangate45, clock period 10 ns (100 MHz).',
		'RTL: rtl/johnson_counter.v.',
		'Testbench: tb/johnson_counter_tb.v (top johnson_counter_tb).',
		'Constraints: constraints/johnson_counter.sdc.',
		'Latest runs:',
		'- Lint: passed — 0 errors, 0 warnings',
		'- Place & Route: passed — GDSII written (setup WNS 0 ns)',
		'Running now: Synthesis.',
	].join('\n'));
});

test('formatDiagnostics caps the list', () => {
	const d = Array.from({ length: 3 }, (_, i) => ({ line: i + 1, severity: 'warning', message: `w${i}\nmore`, source: 'verilator' }));
	assert.strictEqual(formatDiagnostics(d, 2), 'line 1: warning (verilator): w0\nline 2: warning (verilator): w1\n(+1 more)');
});

test('timingExcerpt keeps slack values and the first max path, without banners', () => {
	const rpt = [
		'='.repeat(40), 'report_tns -digits 3', '-'.repeat(40), 'tns max 0.000', '',
		'='.repeat(40), 'report_worst_slack -max -digits 3', '-'.repeat(40), 'worst slack max 7.824', '',
		'='.repeat(40), 'report_checks -path_delay max -format full_clock_expanded', '-'.repeat(40), 'Startpoint: rst (input port clocked by clk)', 'Endpoint: _9_', '  2.048   data arrival time', '',
		'='.repeat(40), 'report_checks -path_delay min', '-'.repeat(40), 'Startpoint: hold path', '',
		'='.repeat(40), 'report_power', '-'.repeat(40), 'Total 7.68e-06',
	].join('\n');
	assert.strictEqual(timingExcerpt(rpt), 'tns max 0.000\n\nworst slack max 7.824\n\nStartpoint: rst (input port clocked by clk)\nEndpoint: _9_\n  2.048   data arrival time');
	assert.ok(timingExcerpt(rpt, 20).length < 60);
});

// ---- prompts

test('slash commands parse only when known', () => {
	assert.deepStrictEqual([parseSlash('/tb counter add reset checks'), parseSlash('  /EXPLAIN '), parseSlash('/nope'), parseSlash('what is /tb'), parseSlash('/assert\nmore')],
		[{ name: 'tb', rest: 'counter add reset checks' }, { name: 'explain', rest: '' }, undefined, undefined, { name: 'assert', rest: 'more' }]);
	assert.match(slashInstruction('tb', '', { module: 'johnson_counter' }), /johnson_counter_tb.*-g2012|-g2012[\s\S]*johnson_counter_tb/);
	assert.match(slashInstruction('assert', '', { module: 'm' }), /ifdef FORMAL[\s\S]*no concurrent SVA/);
	assert.match(helpText(), /\/assert/);
	assert.strictEqual(attachment('x', 'a ``` b', 'v'), '### x\n```v\na ``​` b\n```');
});

test('stripFences: fenced, prose around a fence, unclosed fence, plain code; lost indentation restored; trailing newline follows the original', () => {
	assert.deepStrictEqual([
		stripFences('```verilog\nassign y = a & b;\n```', 'assign y = a;\n'),
		stripFences('Here you go:\n\n```\n  x <= 1;\n  y <= 0;\n```\nThis sets x.', '  x <= 0;'),
		stripFences('```sv\nlogic a;\n', ''),
		stripFences('  always @(posedge clk) q <= d;\n\n', '  q;\n'),
		stripFences('<<<CODE\nwire w;\nCODE>>>', ''),
		stripFences('~~~\nfoo\n~~~', ''),
		stripFences('always @(posedge clk) begin\n\tq <= 0;\n\nend', '\talways;\n'),
		// qwen3:4b-instruct on a nested selection: only the first line came back without its indentation
		stripFences('always @(posedge clk) begin\n\t\t\tif (rst) q <= 0;\n\t\t\telse q <= d;\n\t\tend', '\t\talways @(posedge clk) begin\n\t\t\tq <= d;\n\t\tend\n'),
	], ['assign y = a & b;\n', '  x <= 1;\n  y <= 0;', 'logic a;', '  always @(posedge clk) q <= d;\n', 'wire w;', 'foo', '\talways @(posedge clk) begin\n\t\tq <= 0;\n\n\tend\n',
		'\t\talways @(posedge clk) begin\n\t\t\tif (rst) q <= 0;\n\t\t\telse q <= d;\n\t\tend\n']);
});

test('yosysFormalFixups rewrites what read_verilog -formal rejects', () => {
	assert.strictEqual(yosysFormalFixups('assert(q == {$past(q)[2:0], ~$past(q)[3]});'), 'assert(q == {$past(q[2:0]), ~$past(q[3])});');
	assert.strictEqual(yosysFormalFixups('assert property (a == b);'), 'assert(a == b);');
	assert.strictEqual(yosysFormalFixups('$past(q[1])'), '$past(q[1])');
});

// ---- chat view helpers (media/assistant.js)

test('markdown is escaped: no raw HTML, no attribute injection, links go through data-href', () => {
	const html = UI.renderMarkdown('Hi <script>alert(1)</script> <img src=x onerror=alert(1)>\n\n[click](https://ollama.com/download?a="b") and `<b>code</b>`');
	assert.ok(!/<script|<img/.test(html), html);
	assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
	assert.ok(html.includes('<a href="#" data-href="https://ollama.com/download?a=&quot;b&quot;"'));
	assert.ok(html.includes('<code>&lt;b&gt;code&lt;/b&gt;</code>'));
	assert.ok(!UI.renderMarkdown('```html\n<script>x</script>\n```').includes('<script>'));
	assert.ok(!UI.renderMarkdown('> <iframe>').includes('<iframe'));
	assert.ok(!UI.renderMarkdown('| <a> | b |\n|---|---|\n| <svg onload=x> | y |').includes('<svg'));
	// model text cannot make the trusted action elements the click handler looks for, nor break out of an attribute
	const spoof = UI.renderMarkdown('<button data-act="replace" data-msg="enable" data-cmd="x">Fix</button>\n# <i data-fill="/fix">\n- [a](x" data-cmd="y) **[b](u_v_w)** `<b data-prompt=1>`\n```v" data-act="insert\nx\n```');
	assert.ok(!/<(button|i|b)[ >]|data-(cmd|msg|fill|prompt|act)="/.test(spoof), spoof);
});

test('markdown blocks: headings, paragraphs, emphasis, fences, lists, tables', () => {
	assert.strictEqual(UI.renderMarkdown('# Title\nOne **bold** and *it* and _it_ in snake_case_name.\nline two'),
		'<h3>Title</h3><p>One <strong>bold</strong> and <em>it</em> and <em>it</em> in snake_case_name.<br>line two</p>');
	assert.strictEqual(UI.renderMarkdown('- a\n- b\n  - b1\n  continued\n\n1. x\n2. y'),
		'<ul><li>a</li><li>b<ul><li>b1 continued</li></ul></li></ul><ol><li>x</li><li>y</li></ol>');
	assert.strictEqual(UI.renderMarkdown('3. third\n4. fourth'), '<ol start="3"><li>third</li><li>fourth</li></ol>');
	const code = UI.renderMarkdown('Text\n```verilog\nmodule m; // c\nendmodule\n```\nAfter', { actions: ['copy', 'replace'] });
	assert.match(code, /^<p>Text<\/p><div class="fl-code" data-lang="verilog">[\s\S]*data-act="copy"[\s\S]*data-act="replace"[\s\S]*<\/div><p>After<\/p>$/);
	assert.ok(code.includes('<span class="fl-tk-k">module</span> m; <span class="fl-tk-c">// c</span>\n<span class="fl-tk-k">endmodule</span>'));
	// an unclosed fence while streaming runs to the end and is marked open
	assert.match(UI.renderMarkdown('```tcl\ncreate_clock -period 10'), /fl-code fl-code-open[\s\S]*<span class="fl-tk-k">create_clock<\/span> <span class="fl-tk-v">-period<\/span> <span class="fl-tk-n">10<\/span>/);
	assert.strictEqual(UI.renderMarkdown('## Timing ##\n#### C# and #1 delays'), '<h4>Timing</h4><h6>C# and #1 delays</h6>');
	// a long run of spaces in a heading renders quickly (the old pattern took seconds and froze the view)
	const t0 = Date.now();
	assert.strictEqual(UI.renderMarkdown('# a' + ' '.repeat(20000) + 'x'), `<h3>a${' '.repeat(20000)}x</h3>`);
	assert.ok(Date.now() - t0 < 200, `${Date.now() - t0} ms`);
	assert.match(UI.renderMarkdown('| Check | Slack |\n|---|:--:|\n| setup | 7.8 |'), /<table><thead><tr><th>Check<\/th><th>Slack<\/th><\/tr><\/thead><tbody><tr><td>setup<\/td><td>7.8<\/td><\/tr><\/tbody><\/table>/);
});

test('highlight: Verilog numbers, system tasks, strings; unknown languages only escaped', () => {
	assert.strictEqual(UI.highlight("q <= 4'b0001; $display(\"<ok>\");", 'v'),
		'q &lt;= <span class="fl-tk-n">4&#39;b0001</span>; <span class="fl-tk-v">$display</span>(<span class="fl-tk-s">&quot;&lt;ok&gt;&quot;</span>);');
	assert.strictEqual(UI.highlight('<b>', 'python'), '&lt;b&gt;');
});

test('suggestions adapt to the project', () => {
	const labels = p => UI.suggestions(p).map(s => s.prompt);
	assert.deepStrictEqual(labels({ top: 'cnt', hasTiming: true }), ['/tb', '/timing', '/assert', '/sdc']);
	assert.deepStrictEqual(labels({ top: 'cnt', lintFailed: true, hasTiming: true }), ['/tb', '/lint', '/timing', '/assert']);
	assert.deepStrictEqual(labels({ top: 'cnt' }), ['/tb', '/assert', '/sdc']);
	assert.strictEqual(UI.suggestions(undefined)[0].prompt, '/explain');
	assert.strictEqual(UI.suggestions({ top: 'cnt' })[0].label, 'Write a testbench for cnt');
});

test('mood follows the state', () => {
	const on = { state: 'online' };
	assert.deepStrictEqual([
		UI.mood({ ai: { state: 'offline' } }),
		UI.mood({ ai: { state: 'disabled' } }),
		UI.mood({ ai: on, busy: true, streaming: { text: '' } }),
		UI.mood({ ai: on, busy: true, streaming: { text: 'Hi' } }),
		UI.mood({ ai: on, busy: true }),
		UI.mood({ ai: on, cheer: true, project: { failing: true } }),
		UI.mood({ ai: on, lastError: true }),
		UI.mood({ ai: on, project: { failing: true } }),
		UI.mood({ ai: { state: 'nomodel' } }),
		UI.mood({ ai: on, project: { allPassed: true } }),
		UI.mood({ ai: on }),
	], ['sleeping', 'sleeping', 'thinking', 'talking', 'thinking', 'happy', 'worried', 'worried', 'worried', 'happy', 'idle']);
});

test('slash popup matches only a bare /word', () => {
	const cmds = [{ name: 'tb' }, { name: 'timing' }, { name: 'explain' }];
	assert.deepStrictEqual([UI.slashMatches('/t', cmds).map(c => c.name), UI.slashMatches('/', cmds).length, UI.slashMatches('/tb x', cmds).length, UI.slashMatches('hi /t', cmds).length],
		[['tb', 'timing'], 3, 0, 0]);
});

// ---- the extension side (src/ai/assistant.ts) with a small vscode stub and a fake Ollama

/** Just enough of the vscode API for registerAssistant (loaded once); `cur` is what the current harness sees. */
const cur = {};
const disposable = { dispose() { } };
const fakeUri = p => ({ scheme: 'file', path: p, fsPath: p, toString: () => 'file://' + p });
const vscodeStub = {
	Uri: { joinPath: (u, ...p) => fakeUri(path.join(u.path, ...p)), parse: s => fakeUri(s.replace(/^file:\/\//, '')), file: fakeUri },
	StatusBarAlignment: { Right: 2 }, ConfigurationTarget: { Global: 1 }, QuickPickItemKind: { Separator: -1 }, ProgressLocation: { Notification: 15 },
	ThemeIcon: class { }, EventEmitter: class { constructor() { this.event = () => disposable; } fire() { } dispose() { } },
	Range: class { constructor(...a) { this.a = a; } }, Position: class { }, WorkspaceEdit: class { replace() { } },
	window: {
		get activeTextEditor() { return cur.editor; },
		createStatusBarItem: () => ({ show() { }, hide() { }, dispose() { } }),
		createTerminal: () => ({ show() { }, sendText: t => cur.effects.push('terminal: ' + t) }),
		registerWebviewViewProvider: (_id, p) => { cur.provider = p; return disposable; },
		onDidChangeActiveTextEditor: () => disposable, onDidChangeTextEditorSelection: () => disposable,
		showInformationMessage: async () => undefined, showWarningMessage: async () => undefined, showErrorMessage: async () => undefined,
	},
	workspace: {
		getConfiguration: () => ({ get: (k, d) => cur.config[k] ?? d, update: async () => { } }),
		onDidChangeConfiguration: () => disposable, onDidCloseTextDocument: () => disposable,
		registerTextDocumentContentProvider: () => disposable, asRelativePath: u => path.basename(u.path), textDocuments: [],
	},
	languages: { getDiagnostics: () => [] },
	commands: {
		registerCommand: (id, f) => { cur.commands.set(id, f); return disposable; },
		executeCommand: async (id, ...a) => cur.commands.has(id) ? cur.commands.get(id)(...a) : cur.effects.push('command: ' + id),
	},
	env: { openExternal: async u => cur.effects.push('open: ' + u.path), clipboard: { writeText: async () => { } } },
};

/** registerAssistant against a fake Ollama at `endpoint` with `editor` active; records what the view is sent. */
function vscodeHarness(endpoint, editor) {
	const Module = require('module');
	const commands = new Map();
	const sent = [];
	Object.assign(cur, { editor, provider: undefined, commands, effects: [], config: { enabled: true, endpoint, model: '', temperature: 0.2, contextWindow: 8192 } });
	const resolve = Module._resolveFilename;
	Module._resolveFilename = function (request, ...rest) {
		return request === 'vscode' ? 'vscode-ai-stub' : resolve.call(this, request, ...rest);
	};
	require.cache['vscode-ai-stub'] = { id: 'vscode-ai-stub', filename: 'vscode-ai-stub', loaded: true, exports: vscodeStub };
	const { registerAssistant } = require(path.join(out, 'assistant'));
	Module._resolveFilename = resolve;
	const memento = new Map();
	const context = { extensionUri: fakeUri('/ext'), subscriptions: [], workspaceState: { get: k => memento.get(k), update: async (k, v) => memento.set(k, v) } };
	registerAssistant({ context, store: () => undefined, tools: () => undefined, running: () => undefined, runJob: async () => undefined, onDidChange: () => disposable, log() { } });
	let onMessage;
	cur.provider.resolveWebviewView({
		webview: { cspSource: 'csp', asWebviewUri: u => u, postMessage: m => sent.push(JSON.parse(JSON.stringify(m))), onDidReceiveMessage: f => { onMessage = f; return disposable; } },
		onDidChangeVisibility: () => disposable, onDidDispose: () => disposable, visible: true,
	});
	const until = async (what, ms = 3000) => {
		for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 10))) {
			if (what()) {
				return;
			}
		}
		throw new Error('timed out');
	};
	const lastState = () => sent.filter(m => m.type === 'state').pop();
	return { send: m => onMessage(m), command: id => commands.get(id)(), sent, lastState, until, dispose: () => context.subscriptions.forEach(s => s.dispose()) };
}

test('assistant: webview messages are checked (model names for the shell, links, commands)', async () => {
	const v = vscodeHarness('http://127.0.0.1:59997');
	try {
		for (const model of ['llama3.2:1b', 'hf.co/org/model:Q4_K_M', 'x; rm -rf ~', '$(touch /tmp/p)', '`id`', 'a\nrm -rf ~', "a'b", 'a b', '-h', undefined, 42]) {
			await v.send({ type: 'pullModel', model });
		}
		for (const href of ['https://ollama.com/download', 'javascript:alert(1)', 'vscode://settings', 'data:text/html,x', 'file:///etc/passwd', 'command:workbench.action.terminal.new', 42]) {
			await v.send({ type: 'link', href });
		}
		await v.send({ type: 'command', command: 'siliconStudio.formal' });
		await v.send({ type: 'command', command: 'workbench.action.terminal.new' });
		await v.send({ type: 'command', command: 'constructor' });
		const pull = 'terminal: ollama pull qwen3:4b-instruct';
		assert.deepStrictEqual(cur.effects, ['terminal: ollama pull llama3.2:1b', 'terminal: ollama pull hf.co/org/model:Q4_K_M', pull, pull, pull, pull, pull, pull, pull, pull, pull,
			'open: https://ollama.com/download', 'command: siliconStudio.formal']);
	} finally {
		v.dispose();
	}
});

/** A text editor on `text` with the selection [from, to) (offsets). */
function fakeEditor(text, from, to) {
	const pos = off => {
		const before = text.slice(0, off).split('\n');
		return { line: before.length - 1, character: before[before.length - 1].length };
	};
	const offsetAt = p => text.split('\n').slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.character;
	const document = {
		uri: { scheme: 'file', path: '/p/big.v', fsPath: '/p/big.v', toString: () => 'file:///p/big.v' },
		fileName: '/p/big.v', isUntitled: false, isClosed: false, languageId: 'verilog', version: 1, lineCount: text.split('\n').length,
		getText: r => r ? text.slice(offsetAt(r.start), offsetAt(r.end)) : text, offsetAt,
	};
	return { document, selection: { isEmpty: from === to, start: pos(from), end: pos(to) } };
}

test('assistant: New Chat while an answer streams leaves the view ready for the next question', async () => {
	const { server, url } = await fakeOllama((req, res) => {
		if (req.url === '/api/tags') {
			res.end(JSON.stringify({ models: [{ name: 'qwen3:4b-instruct' }] }));
			return;
		}
		req.resume();
		res.write(JSON.stringify({ message: { content: 'Thinking about it' } }) + '\n');
	});
	const v = vscodeHarness(url);
	try {
		await v.send({ type: 'ready' });
		await v.until(() => v.lastState()?.ai.state === 'online');
		const asked = v.send({ type: 'send', text: 'hi' });
		await v.until(() => v.sent.some(m => m.type === 'stream'));
		await v.command('siliconStudio.ai.newChat');
		await asked;
		assert.deepStrictEqual({ busy: v.lastState().busy, messages: v.lastState().messages.length }, { busy: false, messages: 0 });
	} finally {
		v.dispose();
		server.closeAllConnections();
		server.close();
	}
});

test('assistant: Replace Selection is offered only when the model saw the whole selection', async () => {
	const { server, url } = await fakeOllama((req, res) => {
		if (req.url === '/api/tags') {
			res.end(JSON.stringify({ models: [{ name: 'qwen3:4b-instruct' }] }));
			return;
		}
		req.resume();
		res.end(JSON.stringify({ message: { content: '```verilog\nwire w;\n```' }, done: true }) + '\n');
	});
	const canReplace = async text => {
		const v = vscodeHarness(url, fakeEditor(text, 0, text.length));
		try {
			await v.send({ type: 'ready' });
			await v.until(() => v.lastState()?.ai.state === 'online');
			await v.send({ type: 'send', text: 'tidy this', useSelection: true });
			return v.lastState().messages.find(m => m.role === 'assistant').canReplace;
		} finally {
			v.dispose();
		}
	};
	try {
		const line = 'assign y = a & b; // ...........................................\n';
		assert.deepStrictEqual([await canReplace(line.repeat(10)), await canReplace(line.repeat(1000))], [true, false]);
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

// ---- timing answers and the edit guard (accuracy with small models)

test('timing instruction: no fix menu when met, only the failing checks\' fixes when violated', () => {
	const { timingInstruction } = require(path.join(out, 'prompts'));
	const met = slashInstruction('timing', '', { violated: [] });
	assert.ok(/No check is VIOLATED/.test(met) && /propose no fixes/.test(met) && !/pipeline|repair_timing|set_multicycle_path/.test(met), met);
	const setup = timingInstruction(['setup']);
	assert.ok(/Setup is VIOLATED; hold is not violated/.test(setup) && /pipeline/.test(setup) && !/hold buffers/.test(setup) && /never offer them/.test(setup) && /create_clock/.test(setup), setup);
	const hold = timingInstruction(['hold']);
	assert.ok(/Hold is VIOLATED/.test(hold) && /repair_timing -hold/.test(hold) && !/pipeline/.test(hold), hold);
	// An old run with only the OpenSTA text report: the sign of the slack decides.
	assert.ok(/violated only when its slack is negative/.test(timingInstruction(undefined)));
});

test('pathInstruction: the verdict of an attached timing path decides whether fixes are wanted', () => {
	const { pathInstruction } = require(path.join(out, 'prompts'));
	const met = pathInstruction('Setup path (Signoff): _7_/Q -> q[1] (group clk, clock clk -> clk)\nSlack 7.817 ns (met): required 8.000 ns, arrival 0.183 ns; 1 logic level\nTimes in ns.');
	assert.ok(/MEETS timing with a slack of \+7\.817 ns/.test(met) && /propose no fixes/.test(met), met);
	const bad = pathInstruction('Setup path (Signoff): _158_/Q -> _163_/D (group clk)\nSlack -0.070 ns (VIOLATED): required 0.327 ns\nTimes in ns.');
	assert.ok(/VIOLATED with a slack of -0\.070 ns/.test(bad) && /at least 0\.070 ns longer/.test(bad) && /pipeline/.test(bad), bad);
	assert.ok(/hold buffers/.test(pathInstruction('Hold path: a -> b (group clk)\nSlack -0.010 ns (VIOLATED): x')));
	assert.strictEqual(pathInstruction('module counter; endmodule'), undefined);
	// With the project's clock the relaxed period is computed (llama3.1:8b said 0.3 + 0.070 = 0.360), and the
	// largest delays are quoted (both models named the wrong stages).
	const withClock = pathInstruction('Setup path (Signoff): _158_/Q -> _163_/D (group clk)\nSlack -0.070 ns (VIOLATED): required 0.327 ns\nTimes in ns.\nLargest delays: _158_/Q DFF_X1 0.102 ns, _148_/S HA_X1 0.047 ns.', 0.3);
	assert.ok(/relax the clock from 0\.3 ns to 0\.37 ns \(create_clock -period 0\.37 in the SDC file\)/.test(withClock) && /its delay goes mostly to _158_\/Q DFF_X1 0\.102 ns, _148_\/S HA_X1 0\.047 ns/.test(withClock), withClock);
});

test('timingGuide: free timing questions get the verdict, and fixes only for a failing check', () => {
	const { timingGuide } = require(path.join(out, 'prompts'));
	const met = timingGuide([]);
	assert.ok(/every check is MET/.test(met) && !/pipeline|create_clock/.test(met), met);
	const bad = timingGuide(['setup']);
	assert.ok(/Setup is VIOLATED/.test(bad) && /pipeline/.test(bad) && !/hold buffers/.test(bad) && /Never suggest timing exceptions/.test(bad), bad);
});

test('editLossWarning: warns when an edit silently drops most of the selection', () => {
	const { editLossWarning } = require(path.join(out, 'prompts'));
	const file = Array.from({ length: 40 }, (_, i) => i % 5 === 4 ? '' : `line ${i}`).join('\n') + '\n';
	const kept = file.split('\n').slice(6, 14).join('\n');
	assert.deepStrictEqual([
		editLossWarning(file, kept, 'Add a one-line comment above the always block', 'johnson_counter.v:1-40'),
		editLossWarning(file, `// comment\n${file}`, 'Add a comment', 'f.v'),
		editLossWarning(file, kept, 'Remove the formal block', 'f.v'),
		editLossWarning(file, kept, 'simplify this', 'f.v'),
		editLossWarning('a\nb\nc\nd\ne\n', 'a\n', 'Add a comment', 'f.v'),
		// exactly half kept is not "more than half" dropped
		editLossWarning('1\n2\n3\n4\n5\n6\n', '1\n2\n3\n', 'Add a comment', 'f.v'),
	], ["Flip's edit deletes 32 of 40 lines of johnson_counter.v:1-40. Check the diff before you accept.", undefined, undefined, undefined, undefined, undefined]);
});

test('editPrompt: all lines and the last line, except for a removal', () => {
	const { editPrompt } = require(path.join(out, 'prompts'));
	const code = 'module c;\n`ifdef FORMAL\n`endif\nendmodule\n';
	const keep = editPrompt('Add a comment', code, 'verilog', 'c.v', '', '');
	const remove = editPrompt('Remove the formal block', code, 'verilog', 'c.v', '', '');
	assert.ok(/all 4 lines/.test(keep) && /Its last line is: endmodule$/.test(keep), keep);
	assert.ok(!/all 4 lines/.test(remove) && /leave out what the instruction removes/.test(remove), remove);
});

test('editLossWarning: block lines lost (cut short, formal block dropped) and instructions that only look like removal', () => {
	const { editLossWarning } = require(path.join(out, 'prompts'));
	const rtl = 'module c(input clk, output reg [3:0] q);\nalways @(posedge clk)\n\tq <= q + 1;\n`ifdef FORMAL\n\treg past = 0;\n\talways @(posedge clk) past <= 1;\n\talways @(*) assert(q < 16);\n`endif\nendmodule\n';
	const noFormal = 'module c(input clk, output reg [3:0] q);\n// count\nalways @(posedge clk)\n\tq <= q + 1;\n\t// a\n\t// b\n\t// c\n\t// d\nendmodule\n';
	assert.deepStrictEqual([
		// same line count, formal block gone
		editLossWarning(rtl, noFormal, 'Add a comment above the always block', 'c.v'),
		// cut short: no `endif / endmodule
		editLossWarning(rtl, rtl.split('\n').slice(0, 7).join('\n'), 'Add a comment', 'c.v:1-9'),
		// "combinational" and "do not remove" are not removal requests
		editLossWarning(rtl, 'always @(posedge clk)\n\tq <= q + 1;\n', 'Add a combinational output', 'c.v') !== undefined,
		editLossWarning(rtl, 'always @(posedge clk)\n\tq <= q + 1;\n', 'Add a comment; do not remove anything', 'c.v') !== undefined,
		// legitimate: removal asked for, a rename, an always block rewritten in place
		editLossWarning(rtl, noFormal, 'Remove the formal block', 'c.v'),
		editLossWarning(rtl, rtl.replace(/\bq\b/g, 'count'), 'Rename q to count', 'c.v'),
		editLossWarning(rtl, rtl.replace('always @(posedge clk)\n\tq <= q + 1;', 'always @(posedge clk) q <= q + 4\'d1;'), 'Use a sized constant', 'c.v'),
	], [
		'Flip\'s edit removes 4 lines that open or close a block in c.v (e.g. "`ifdef FORMAL"), which the instruction did not ask for. Check the diff before you accept.',
		'Flip\'s edit removes 2 lines that open or close a block in c.v:1-9 (e.g. "`endif"), which the instruction did not ask for. Check the diff before you accept.',
		true, true, undefined, undefined, undefined,
	]);
});

test('timingAttachment: signoff facts from timing_paths.json, one post-synthesis line, verdicts for the instruction', () => {
	const fs = require('fs');
	const os = require('os');
	const Module = require('module');
	const resolve = Module._resolveFilename;
	Module._resolveFilename = function (request, ...rest) {
		return request === 'vscode' ? 'vscode-ai-stub' : resolve.call(this, request, ...rest);
	};
	require.cache['vscode-ai-stub'] = { id: 'vscode-ai-stub', filename: 'vscode-ai-stub', loaded: true, exports: vscodeStub };
	const { timingAttachment } = require(path.join(out, 'gather'));
	const { RunStore } = require(path.join(out, '..', 'engine'));
	const { loadProject } = require(path.join(out, '..', 'project'));
	Module._resolveFilename = resolve;
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flip-timing-'));
	try {
		fs.mkdirSync(path.join(dir, 'rtl'));
		fs.writeFileSync(path.join(dir, 'rtl', 'c.v'), 'module c(input clk); endmodule\n');
		fs.writeFileSync(path.join(dir, 'silicon.json'), JSON.stringify({ id: 'x', name: 'c', top: 'c', sources: ['rtl'] }));
		const timing = (wns, holdWs) => JSON.stringify({
			version: 1, clocks: [{ name: 'clk', period_ns: 10 }], metrics: { setup_ws_ns: wns, setup_tns_ns: Math.min(0, wns), setup_violations: wns < 0 ? 1 : 0, hold_ws_ns: holdWs, hold_violations: holdWs < 0 ? 1 : 0 },
			setup: { checks: [] }, hold: { checks: [] }, fanout: {}, endpoints: [['q', wns]],
		});
		const run = (id, kind, rel, json, metrics = {}) => {
			const d = path.join(dir, '.silicon', 'runs', id);
			fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true });
			fs.writeFileSync(path.join(d, 'run.json'), JSON.stringify({ id, kind, status: 'passed', startedAt: id, summary: '', inputs: [], outputs: [], diagnostics: { errors: 0, warnings: 0 }, metrics }));
			if (json) {
				fs.writeFileSync(path.join(d, rel), json);
			}
		};
		const store = () => new RunStore(loadProject(dir), '0');
		// No clock constrained: OpenSTA timed nothing, so Flip answers itself (qwen3:4b invented "fmax 1.2 GHz, met").
		run('0-synth', 'synth', 'outputs/sta/timing_paths.json', JSON.stringify({ version: 1, clocks: [], metrics: { setup_ws_ns: null, hold_ws_ns: null, fmax_mhz: null }, setup: { checks: [] }, hold: { checks: [] }, fanout: {}, endpoints: [] }));
		let t = timingAttachment(store());
		assert.ok(/^OpenSTA timed no paths in the post-synthesis run 0-synth: no clock is constrained/.test(t.unchecked) && /create_clock/.test(t.unchecked), t.unchecked);
		run('1-synth', 'synth', 'outputs/sta/timing_paths.json', timing(7.9, 0.058));
		// Post-synthesis only: full facts and the hint to run place and route.
		t = timingAttachment(store());
		assert.deepStrictEqual([t.label, t.violated, /^## Post-synthesis timing \(synthesis run 1-synth/.test(t.text), /Setup: MET on all 1 endpoints/.test(t.text), /Run Place & Route/.test(t.text)], ['Timing (1-synth)', [], true, true, true]);
		// Signoff leads; post-synthesis becomes one comparison line without a verdict word.
		run('2-pnr', 'pnr', 'outputs/pnr/reports/timing_paths.json', timing(-0.5, 0.06), { stages: { finish: {} } });
		t = timingAttachment(store());
		assert.deepStrictEqual([t.label, t.violated, t.text.split('\n').filter(l => /^(Setup|Hold):/.test(l)), t.text.split('\n').pop()], ['Timing (2-pnr)', ['setup'], [
			'Setup: VIOLATED, worst slack -0.500 ns, TNS -0.500 ns, 1 of 1 endpoint fails.', 'Hold: MET, no violations, worst slack +0.060 ns.',
		], 'For comparison, post-synthesis estimate (ideal clocks, no wires): worst setup slack +7.900 ns, worst hold slack +0.058 ns, fmax 476.2 MHz.']);
		assert.ok(/^## Signoff timing \(place and route run 2-pnr/.test(t.text) && /may be out of date/.test(t.text), t.text);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test('cornerOf names the one liberty corner', () => {
	assert.strictEqual(cornerOf('sky130hd sky130_fd_sc_hd__tt_025C_1v80.lib'), 'tt_025C_1v80 (typical process, 25 °C, 1.80 V)');
	assert.strictEqual(cornerOf('sky130_fd_sc_hd__ss_n40C_1v60.lib'), 'ss_n40C_1v60 (slow-slow process, -40 °C, 1.60 V)');
	assert.strictEqual(cornerOf('nangate45 NangateOpenCellLibrary_typical.lib'), 'typical');
	assert.strictEqual(cornerOf(undefined), undefined);
});

test('Tapeout requests enforce the bundled limit even on older installs and flag truncated answers', async () => {
	let options;
	const { server, url } = await fakeOllama((req, res) => {
		let data = '';
		req.on('data', chunk => data += chunk).on('end', () => {
			options = JSON.parse(data).options;
			res.end(JSON.stringify({ message: { content: 'module partial' }, done: true, done_reason: 'length' }));
		});
	});
	try {
		const reply = await chat({ endpoint: url, model: 'tapeout:latest', messages: [{ role: 'user', content: 'test' }] });
		assert.deepStrictEqual([options.num_predict, reply.truncated], [2048, true]);
	} finally {
		server.close();
	}
});
