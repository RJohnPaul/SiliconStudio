/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip dataset, step 3: answers from a local open-weight teacher
 *  (qwen3:4b-instruct, Apache-2.0) behind automatic checks, for what no generator writes:
 *  - /tb: kept only if it compiles with the design in Icarus (-g2012), runs to PASS without
 *    FAIL, compares outputs, and FAILs on a mutant of the design (so it really checks);
 *  - general Verilog / digital-design questions (~10 % of the data, keeps general ability):
 *    kept only without reasoning tags, of sane length, and with every Verilog module in the
 *    answer compiling.
 *  Writes $FLIP_WORK/dataset/teacher-{train,test}.jsonl.  node teacher.js [maxTb=120]
 *--------------------------------------------------------------------------------------------*/
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WORK, sh } = require('./designs');
const C = require('./capture');

const TEACHER = 'qwen3:4b-instruct';
const EXT = path.resolve(__dirname, '../..');
const { chat } = require(path.join(EXT, 'out/ai/ollama'));
const DS = path.join(WORK, 'dataset');
const blocks = (text, langs) => [...text.matchAll(/```([\w-]*)[^\n]*\n([\s\S]*?)```/g)].filter(m => !langs || langs.includes(m[1].toLowerCase())).map(m => m[2]);

async function ask(messages, temperature) {
	try {
		const r = await chat({ endpoint: 'http://127.0.0.1:11434', model: TEACHER, messages, temperature, numCtx: 8192, idleMs: 180000 });
		return r.thinking ? '' : r.answer.trim();
	} catch {
		return '';
	}
}

/** Mutant: the first non-blocking next-state update of an output gets an extra inversion of bit 0. */
function mutate(rtl) {
	const lines = rtl.split('\n');
	const i = lines.findIndex(l => /^\s+\w+ <= .+;\s*$/.test(l) && !/f_past_valid|assert|assume/.test(l) && !/<= *('0|\{|0|\w+'(b|h|d)0+;)/.test(l));
	if (i < 0) {
		return undefined;
	}
	lines[i] = lines[i].replace(/<= (.+);/, '<= ($1) ^ 1\'b1;');
	return lines.join('\n');
}

function runTb(d, tb, rtlText) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flip-tb-'));
	fs.writeFileSync(path.join(dir, path.basename(d.rtlFile)), rtlText);
	fs.writeFileSync(path.join(dir, 'tb.v'), tb);
	const c = sh('iverilog', ['-g2012', '-o', 'sim', path.basename(d.rtlFile), 'tb.v'], { cwd: dir });
	const r = c.status === 0 ? sh('vvp', ['-n', 'sim'], { cwd: dir, timeout: 20000 }) : undefined;
	fs.rmSync(dir, { recursive: true, force: true });
	if (!r) {
		return 'compile';
	}
	return r.status === 0 && /PASS/.test(r.stdout) && !/FAIL/.test(r.stdout) ? 'pass' : 'fail';
}

/** /tb runs on the copy without the formal block (build.js): with it, the teacher copied $past() into testbenches. */
const srcDir = d => {
	const v = path.join(WORK, 'variants', `${d.id}-noformal`);
	return fs.existsSync(v) ? v : d.dir;
};

function tbOk(d, answer) {
	const tb = blocks(answer, ['verilog', 'systemverilog', 'sv', '']).find(x => /\bmodule\s+\w+_tb\b/.test(x));
	if (!tb || !/!==|!=/.test(tb) || !/\$finish/.test(tb)) {
		return false;
	}
	const rtl = fs.readFileSync(path.join(srcDir(d), d.rtlFile), 'utf8');
	if (runTb(d, tb, rtl) !== 'pass') {
		return false;
	}
	const m = mutate(rtl);
	return !!m && runTb(d, tb, m) === 'fail';
}

const GENERAL = [
	'What is the difference between blocking and non-blocking assignments in Verilog?',
	'When does a combinational always block infer a latch, and how do I avoid it?',
	'Explain setup time and hold time.',
	'What is clock domain crossing and why is a two-flop synchronizer used?',
	'What is the difference between a Moore and a Mealy state machine?',
	'Why use one-hot encoding for an FSM?',
	'What does $past do in a formal property?',
	'What is k-induction in formal verification?',
	'What is the difference between synchronous and asynchronous reset?',
	'Why should a reset be synchronized before use?',
	'What is a multicycle path?',
	'What is clock skew and how does it affect setup and hold?',
	'What does ABC do in a Yosys synthesis flow?',
	'What is the difference between wire and reg in Verilog-2005?',
	'What does logic mean in SystemVerilog?',
	'Explain what always_ff and always_comb do.',
	'What is a Gray code counter used for?',
	'How does an LFSR generate pseudo-random numbers?',
	'What is the purpose of a testbench?',
	'Why should a testbench use $dumpfile and $dumpvars?',
	'What is static timing analysis?',
	'What is worst negative slack versus total negative slack?',
	'What does place and route do?',
	'What are DRC and LVS checks?',
	'What is a standard cell library?',
	'What is the difference between a latch and a flip-flop?',
	'What is metastability?',
	'How do I write a parameterized module in Verilog?',
	'What is a generate block used for?',
	'Write a Verilog 2-to-1 multiplexer.',
	'Write a Verilog module for a 4-bit adder with carry out.',
	'Write a D flip-flop with asynchronous active-low reset in Verilog.',
	'Write a rising-edge detector in Verilog.',
	'Write a parameterized N-bit register with enable in Verilog.',
	'Write a two-flop synchronizer in Verilog.',
	'Write a simple 3-state traffic light FSM in Verilog.',
	'How do I convert binary to Gray code in Verilog?',
	'What is the difference between == and === in Verilog?',
	'What are X and Z values in Verilog simulation?',
	'Why are initial blocks not synthesizable for ASICs?',
	'What does the timescale directive do?',
	'What does fmax mean?',
	'How does pipelining improve fmax?',
	'What is retiming?',
	'What is fanout and why does high fanout slow a path?',
	'What is the difference between a combinational and a sequential circuit?',
	'What is a clock gating cell?',
	'What is the purpose of set_input_delay?',
	'What is a false path?',
	'What does a hold violation mean and how is it usually fixed?',
	'What is utilization in floorplanning?',
	'What is clock tree synthesis?',
	'What is the difference between RTL simulation and gate-level simulation?',
	'What is equivalence checking?',
	'Explain what a FIFO is and where it is used.',
	'How do I count the number of ones in a vector in Verilog?',
	'What are the rules for writing synthesizable Verilog?',
	'What is a sensitivity list?',
	'Hi Flip, who are you?',
	'Thanks, that helped!',
	'Can you summarize what a PWM generator does?',
	'What is duty cycle?',
	'How do I avoid a combinational loop?',
	'What is the difference between Verilog and SystemVerilog?',
	'What is an assertion in SystemVerilog?',
	'Why can\'t Yosys read concurrent SVA properties in this flow?',
	'What is a ring counter?',
	'What is a Johnson counter?',
	'What is a clock divider and what are its pitfalls?',
	'Should I use a clock divider output as a clock?',
	'What is an enable-based clock (clock enable) and why is it preferred?',
	'Explain two\'s complement arithmetic in Verilog with signed.',
	'What does the $clog2 function do?',
	'What is the difference between localparam and parameter?',
	'How do I write a case statement that avoids latches?',
	'What is a priority encoder? Write one in Verilog.',
	'What is a barrel shifter?',
	'What is the area of a design measured in after synthesis?',
	'What does a cell like AOI21 do?',
	'What is a half adder versus a full adder?',
];

function generalOk(answer) {
	if (!answer || answer.length < 80 || answer.length > 3500 || /<\/?think>/.test(answer)) {
		return false;
	}
	for (const b of blocks(answer, ['verilog', 'systemverilog', 'sv']).filter(x => /\bmodule\b/.test(x))) {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flip-gen-'));
		fs.writeFileSync(path.join(dir, 'a.sv'), b);
		const r = sh('iverilog', ['-g2012', '-o', 'sim', 'a.sv'], { cwd: dir });
		fs.rmSync(dir, { recursive: true, force: true });
		if (r.status !== 0) {
			return false;
		}
	}
	return true;
}

(async () => {
	await C.start();
	const maxTb = +(process.argv[2] ?? 120);
	const designs = JSON.parse(fs.readFileSync(path.join(WORK, 'designs.json'), 'utf8'));
	const out = { train: [], test: [] };
	// General answers already made by an earlier run are kept (they do not depend on the designs).
	const prev = path.join(DS, 'teacher-train.jsonl');
	if (fs.existsSync(prev)) {
		out.train.push(...fs.readFileSync(prev, 'utf8').split('\n').filter(Boolean).map(JSON.parse).filter(x => x.kind === 'general'));
	}
	const write = () => {
		for (const s of ['train', 'test']) {
			fs.writeFileSync(path.join(DS, `teacher-${s}.jsonl`), out[s].map(x => JSON.stringify(x)).join('\n') + (out[s].length ? '\n' : ''));
		}
	};
	// General questions, asked inside a training project (the real system prompt with project facts).
	const home = designs.find(d => d.split === 'train');
	for (const q of GENERAL.filter(q => !out.train.some(x => x.id === `general:${q}`))) {
		const r = await C.capture(home.dir, undefined, h => h.send(q));
		const a = await ask(r.messages, 0.3);
		if (generalOk(a)) {
			out.train.push({ id: `general:${q}`, kind: 'general', design: 'general', split: 'train', messages: [...r.messages, { role: 'assistant', content: a }] });
		}
		console.log(`general ${generalOk(a) ? 'ok' : 'drop'}: ${q}`);
	}
	write();
	let n = 0;
	for (const d of designs.filter(x => x.split === 'train')) {
		if (n >= maxTb) {
			break;
		}
		n++;
		const f = path.join(srcDir(d), d.rtlFile);
		const r = await C.capture(srcDir(d), C.editorOn(f), h => h.send('/tb'));
		let kept = false;
		for (const t of [0.3, 0.7, 0.9]) {
			const a = await ask(r.messages, t);
			if (a && tbOk(d, a)) {
				out.train.push({ id: `${d.id}:tb`, kind: 'tb', design: d.id, split: 'train', messages: [...r.messages, { role: 'assistant', content: a }] });
				kept = true;
				break;
			}
		}
		console.log(`tb ${d.id}: ${kept ? 'kept' : 'drop'}`);
		write();
	}
	C.stop();
	process.exit(0);
})().catch(e => {
	console.error(e);
	process.exit(1);
});
