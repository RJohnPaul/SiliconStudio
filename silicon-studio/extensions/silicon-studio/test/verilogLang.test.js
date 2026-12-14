// Run from the extension root after compiling (tsc -p .): node --test test/verilogLang.test.js
// Self-check for src/verilogIndex.ts: the tolerant Verilog/SystemVerilog lexer, outline parser and the queries
// behind definition, references, rename, hover, completion and signature help.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

const ext = path.join(__dirname, '..');
const V = require(path.join(ext, 'out', 'verilogIndex'));

const read = rel => fs.readFileSync(path.join(ext, rel), 'utf8');
/** Offset of the n-th (0-based) occurrence of needle, plus delta. */
const at = (text, needle, n = 0, delta = 0) => {
	let i = -1;
	for (let k = 0; k <= n; k++) {
		i = text.indexOf(needle, i + 1);
		assert.ok(i >= 0, `${needle} #${n} not found`);
	}
	return i + delta;
};
const files = map => new Map(Object.entries(map).map(([k, t]) => [k, V.parse(t)]));
const slice = (fs_, l) => fs_.get(l.key).text.slice(l.start, l.end);

test('ANSI header: parameters, ports with direction, type and width', () => {
	const fi = V.parse(read('templates/pwm/rtl/pwm.v'));
	const m = fi.modules[0];
	assert.deepStrictEqual({ name: m.name, ansi: m.ansi, ports: m.ports.map(V.declText), params: m.params.map(V.declText), decls: m.decls.map(V.declText) }, {
		name: 'pwm', ansi: true,
		ports: ['input wire clk', 'input wire rst', 'input wire en', 'input wire [WIDTH-1:0] duty', 'output reg out'],
		params: ['parameter WIDTH = 8'],
		decls: ['wire [WIDTH-1:0] count', 'wire lt'],
	});
	// exact positions: every name range slices back to its name
	for (const d of [...m.ports, ...m.params, ...m.decls]) {
		assert.strictEqual(fi.text.slice(d.start, d.end), d.name);
	}
	assert.strictEqual(fi.text.slice(m.start, m.end), 'pwm');
	assert.deepStrictEqual(V.positionOf(fi, m.ports[3].start), { line: 10, character: 28 });
});

test('instances: named, positional, several per statement, #() with named and positional values', () => {
	const text = [
		'module top(input clk, output [1:0] y);',
		'  wire a, b, c;',
		'  counter #(.WIDTH(4), .STEP(1)) u_a (.clk(clk), .rst(1\'b0), .count(a)), u_b (.clk(clk), .count(b));',
		'  inv #(2) u_inv (a, b);',
		'  inv u_x [1:0] (c, y);',
		'  sub u_w (.*);',
		'  sub u_i (.clk, .y);',
		'endmodule',
	].join('\n');
	const m = V.parse(text).modules[0];
	assert.deepStrictEqual(m.instances.map(i => ({
		type: i.type, name: i.name,
		params: i.params.map(c => c.port ? `${c.port}=${c.expr}` : `#${c.index}=${c.expr}`),
		conns: i.conns.map(c => c.wildcard ? '.*' : c.port ? `${c.port}=${c.expr}${c.implicit ? '(implicit)' : ''}` : `#${c.index}=${c.expr}`),
	})), [
		{ type: 'counter', name: 'u_a', params: ['WIDTH=4', 'STEP=1'], conns: ['clk=clk', 'rst=1\'b0', 'count=a'] },
		{ type: 'counter', name: 'u_b', params: ['WIDTH=4', 'STEP=1'], conns: ['clk=clk', 'count=b'] },
		{ type: 'inv', name: 'u_inv', params: ['#0=2'], conns: ['#0=a', '#1=b'] },
		{ type: 'inv', name: 'u_x', params: [], conns: ['#0=c', '#1=y'] },
		{ type: 'sub', name: 'u_w', params: [], conns: ['.*'] },
		{ type: 'sub', name: 'u_i', params: [], conns: ['clk=clk(implicit)', 'y=y(implicit)'] },
	]);
	const u = m.instances[1];
	assert.strictEqual(text.slice(u.start, u.end), 'u_b');
	assert.strictEqual(text.slice(u.typeStart, u.typeEnd), 'counter');
	assert.strictEqual(text.slice(u.conns[1].start, u.conns[1].end), 'count');
	assert.deepStrictEqual(m.decls.map(d => d.name), ['a', 'b', 'c']);
});

test('non-ANSI ports take direction and width from body declarations; several declarations per line', () => {
	const text = [
		'module old (a, b, q, r);',
		'  input a, b;',
		'  output [3:0] q;',
		'  output reg r;',
		'  reg [3:0] q;',
		'  wire [7:0] w1, w2 = 8\'h0f, mem [0:3];',
		'  integer i, j;',
		'  parameter P = 3, Q = P + 1;',
		'  localparam [1:0] S0 = 2\'d0;',
		'  genvar g;',
		'endmodule',
	].join('\n');
	const m = V.parse(text).modules[0];
	assert.deepStrictEqual({ ansi: m.ansi, ports: m.ports.map(V.declText), decls: m.decls.map(V.declText) }, {
		ansi: false,
		ports: ['input a', 'input b', 'output [3:0] q', 'output reg r'],
		decls: ['input a', 'input b', 'output [3:0] q', 'output reg r', 'reg [3:0] q', 'wire [7:0] w1', 'wire [7:0] w2 = 8\'h0f', 'wire [7:0] mem[0:3]',
			'integer i', 'integer j', 'parameter P = 3', 'parameter Q = P + 1', 'localparam [1:0] S0 = 2\'d0', 'genvar g'],
	});
	// a non-ANSI port's header name and its body declaration are both found
	assert.strictEqual(text.slice(m.ports[2].start, m.ports[2].end), 'q');
});

test('SystemVerilog: logic, typedef enum, interface.modport ports, functions and tasks, generate labels, packages', () => {
	const text = [
		'package cfg_pkg;',
		'  parameter int DEPTH = 16;',
		'  typedef logic [7:0] byte_t;',
		'endpackage',
		'interface bus_if; logic req; modport master(output req); endinterface',
		'module fsm import cfg_pkg::*; #(parameter int W = 8, localparam L = W * 2) (',
		'  input  logic clk, rst_n,',
		'  bus_if.master bus,',
		'  output byte_t data [2]',
		');',
		'  typedef enum logic [1:0] {IDLE, RUN = 2\'d1, DONE} state_t;',
		'  state_t state, next;',
		'  function automatic logic [7:0] parity(input logic [7:0] d);',
		'    logic acc;',
		'    return ^d;',
		'  endfunction',
		'  task automatic pulse; input int n; endtask',
		'  always_ff @(posedge clk or negedge rst_n) begin : seq',
		'    if (!rst_n) state <= IDLE; else state <= next;',
		'  end',
		'  always_comb next = state;',
		'  for (genvar i = 0; i < 2; i++) begin : g_lane',
		'    assign data[i] = 8\'(i);',
		'  end',
		'endmodule : fsm',
	].join('\n');
	const fi = V.parse(text);
	assert.deepStrictEqual(fi.modules.map(m => `${m.kind} ${m.name}`), ['package cfg_pkg', 'interface bus_if', 'module fsm']);
	const m = fi.modules[2];
	assert.deepStrictEqual({
		params: m.params.map(V.declText),
		ports: m.ports.map(V.declText),
		decls: m.decls.map(d => `${d.kind}:${d.name}:${d.type}`),
		functions: m.functions.map(f => `${f.kind} ${f.name} [${f.decls.map(V.declText)}]`),
		blocks: m.blocks.map(b => b.label + (b.name ? ' : ' + b.name : '')),
		generates: m.generates.map(g => g.name),
	}, {
		params: ['parameter int W = 8', 'localparam L = W * 2'],
		ports: ['input logic clk', 'input logic rst_n', 'bus_if.master bus', 'output byte_t data[2]'],
		decls: ['typedef:state_t:enum logic', 'enum:IDLE:state_t', 'enum:RUN:state_t', 'enum:DONE:state_t', 'signal:state:state_t', 'signal:next:state_t', 'genvar:i:'],
		functions: ['function parity [input logic [7:0] d,logic acc]', 'task pulse [input int n]'],
		blocks: ['always_ff @(posedge clk or negedge rst_n) : seq', 'always_comb'],
		generates: ['g_lane'],
	});
	assert.strictEqual(m.to, text.length, 'endmodule : label belongs to the module');
});

test('keywords inside comments and strings are ignored; offsets stay exact', () => {
	const text = [
		'// module fake(input x); endmodule',
		'/* module also_fake;',
		'   wire nope; */',
		'module real_one (input clk /* output junk */, output q); // wire hidden;',
		'  initial $display("module in_string; wire s;");',
		'  assign q = clk; (* keep *) wire kept;',
		'endmodule',
	].join('\n');
	const fi = V.parse(text);
	assert.deepStrictEqual(fi.modules.map(m => m.name), ['real_one']);
	const m = fi.modules[0];
	assert.deepStrictEqual([m.ports.map(V.declText), m.decls.map(d => d.name)], [['input clk', 'output q'], ['kept']]);
	assert.strictEqual(text.slice(m.decls[0].start, m.decls[0].end), 'kept');
	assert.ok(V.inCommentOrString(fi, at(text, 'hidden')));
	assert.ok(V.inCommentOrString(fi, at(text, 'in_string')));
	assert.ok(V.inCommentOrString(fi, at(text, 'also_fake')));
	assert.ok(!V.inCommentOrString(fi, at(text, 'assign')));
});

test('`define, `ifdef and `include: macros, includes, both branches parsed', () => {
	const text = [
		'`timescale 1ns/1ps',
		'`include "defs.vh"',
		'`define WIDTH 8',
		'`define MAX(a, b) ((a) > (b) ? (a) : (b)) // larger',
		'`define MULTI(x) \\',
		'  x + \\',
		'  1',
		'module m (input [`WIDTH-1:0] d, output [`WIDTH-1:0] q);',
		'`ifdef FAST',
		'  assign q = d;',
		'`else',
		'  wire slow;',
		'  assign q = `MAX(d, 0);',
		'`endif',
		'endmodule',
	].join('\n');
	const fi = V.parse(text);
	assert.deepStrictEqual(fi.macros.map(x => ({ name: x.name, args: x.args, value: x.value })), [
		{ name: 'WIDTH', args: undefined, value: '8' },
		{ name: 'MAX', args: ['a', 'b'], value: '((a) > (b) ? (a) : (b))' },
		{ name: 'MULTI', args: ['x'], value: 'x +\n1' },
	]);
	assert.deepStrictEqual(fi.includes.map(x => [x.path, text.slice(x.start, x.end)]), [['defs.vh', '"defs.vh"']]);
	const m = fi.modules[0];
	assert.deepStrictEqual([m.ports.map(V.declText), m.decls.map(d => d.name)], [['input [`WIDTH-1:0] d', 'output [`WIDTH-1:0] q'], ['slow']]);
	const fs_ = files({ a: text });
	assert.deepStrictEqual(V.definitionAt(fs_, 'a', at(text, '`MAX(d', 0, 2)).map(l => slice(fs_, l)), ['MAX']);
	assert.deepStrictEqual(V.definitionAt(fs_, 'a', at(text, 'FAST', 0, 1)).map(l => l.key), [], 'FAST is not defined');
	assert.deepStrictEqual(V.resolveAt(fi, at(text, 'defs.vh')), { kind: 'include', path: 'defs.vh', start: at(text, '"defs'), end: at(text, '"defs') + 9 });
	assert.match(V.hoverAt(fs_, 'a', at(text, '`WIDTH-1', 0, 3)).code, /^`define WIDTH 8$/);
});

test('malformed and half-typed input never throws', () => {
	const samples = [
		'', 'module', 'module m (', 'module m (input a, output', 'module m #(parameter', 'module m; counter u (.a(', 'module m; counter #(.W(',
		'module m; always @(posedge clk) begin if (a', 'module m; function f(', 'endmodule endmodule', ')))]]]}}}', '`define', '`include "x',
		'module m; wire [7:0 a; endmodule', 'module m; typedef enum {A, B', '"unterminated', '/* open comment', '(* attr', "4'b", "'", '$', '\\esc',
		'module m; begin : end endmodule', 'module m; for (genvar i = 0; i <', 'module m; assign = ; ; ; endmodule', 'module m(.a(x), .b); endmodule',
	];
	const mixed = read('templates/pwm/rtl/pwm.v');
	for (let cut = 0; cut < mixed.length; cut += 7) {
		samples.push(mixed.slice(0, cut), mixed.slice(cut));
	}
	for (const s of samples) {
		const fs_ = files({ k: s });
		for (let o = 0; o <= s.length; o += Math.max(1, Math.floor(s.length / 15))) {
			V.definitionAt(fs_, 'k', o);
			V.referencesAt(fs_, 'k', o, true);
			V.hoverAt(fs_, 'k', o);
			V.completionsAt(fs_, 'k', o);
			V.signatureAt(fs_, 'k', o);
			V.prepareRenameAt(fs_, 'k', o);
		}
	}
	// a half-typed instance still yields its module and connections typed so far
	const m = V.parse('module t; counter u_c (\n  .clk(clk),\n  .').modules[0];
	assert.deepStrictEqual(m.instances.map(i => [i.type, i.name, i.conns.map(c => c.port)]), [['counter', 'u_c', ['clk', undefined]]]);
});

test('re-parsing a 5000-line file takes under 30 ms', () => {
	const unit = read('templates/pwm/rtl/pwm.v').replace(/module pwm/, 'module pwm_N');
	const lines = unit.split('\n').length;
	let text = '';
	for (let i = 0; text.split('\n').length < 5000; i++) {
		text += unit.replace('pwm_N', `pwm_${i}`) + '\n';
	}
	assert.ok(text.split('\n').length >= 5000 && lines > 10);
	V.parse(text); // warm up the JIT
	const times = [];
	for (let r = 0; r < 5; r++) {
		const t0 = process.hrtime.bigint();
		const fi = V.parse(text);
		times.push(Number(process.hrtime.bigint() - t0) / 1e6);
		assert.ok(fi.modules.length > 100);
	}
	const best = Math.min(...times);
	console.log(`5k-line parse: best ${best.toFixed(1)} ms, all ${times.map(t => t.toFixed(1)).join(', ')} ms`);
	assert.ok(best < 30, `parse took ${best} ms`);
});

// ---- queries over the PWM template (three files) ----

const pwm = () => files({
	'pwm.v': read('templates/pwm/rtl/pwm.v'),
	'counter.v': read('templates/pwm/rtl/counter.v'),
	'comparator.v': read('templates/pwm/rtl/comparator.v'),
	'pwm_tb.v': read('templates/pwm/tb/pwm_tb.v'),
});

test('definition: module type, .port, parameter override, local signal, instance name', () => {
	const fs_ = pwm();
	const t = fs_.get('pwm.v').text;
	const def = o => V.definitionAt(fs_, 'pwm.v', o).map(l => `${l.key}:${slice(fs_, l)}:${V.positionOf(fs_.get(l.key), l.start).line}`);
	assert.deepStrictEqual({
		type: def(at(t, 'counter #')),
		port: def(at(t, '.count', 0, 2)),
		param: def(at(t, '.WIDTH', 0, 1)),
		local: def(at(t, 'lt & en')),
		port2: def(at(t, 'lt & en', 0, 5)),
		inst: def(at(t, 'u_cmp')),
	}, {
		type: ['counter.v:counter:3'],
		port: ['counter.v:count:9'],
		param: ['counter.v:WIDTH:4'],
		local: ['pwm.v:lt:14'],
		port2: ['pwm.v:en:9'],
		inst: ['comparator.v:comparator:3'],
	});
});

test('references: module instantiations, ports with their connections, locals never in comments', () => {
	const fs_ = pwm();
	const t = fs_.get('counter.v').text;
	const refs = (k, o, decl) => V.referencesAt(fs_, k, o, decl).map(l => `${l.key}:${V.positionOf(fs_.get(l.key), l.start).line}`).sort();
	assert.deepStrictEqual(refs('counter.v', at(t, 'counter #'), true), ['counter.v:3', 'pwm.v:16']);
	// the port `en` of counter: declaration, use inside counter, and pwm's `.en (en)` connection
	assert.deepStrictEqual(refs('counter.v', at(t, 'en,'), true), ['counter.v:14', 'counter.v:8', 'pwm.v:19']);
	assert.deepStrictEqual(refs('counter.v', at(t, 'en,'), false), ['counter.v:14', 'pwm.v:19']);
	const p = fs_.get('pwm.v').text;
	// `lt` in pwm: the declaration, the .lt (lt) expression, the always block; not the `.lt` port name and not "glitch" in a comment
	assert.deepStrictEqual(refs('pwm.v', at(p, 'wire             lt', 0, 17), true), ['pwm.v:14', 'pwm.v:26', 'pwm.v:34']);
});

test('rename: a port renames its connections across files; a signal keeps the ports it connects to', () => {
	const fs_ = pwm();
	const c = fs_.get('counter.v').text;
	const apply = (edits, key) => {
		let text = fs_.get(key).text;
		for (const e of edits.filter(x => x.key === key).sort((a, b) => b.start - a.start)) {
			text = text.slice(0, e.start) + e.text + text.slice(e.end);
		}
		return text;
	};
	const r = V.renameAt(fs_, 'counter.v', at(c, 'count\n'), 'value');
	assert.ok(!r.error);
	assert.match(apply(r.edits, 'counter.v'), /output reg  \[WIDTH-1:0\] value\n/);
	assert.match(apply(r.edits, 'counter.v'), /value <= value \+ 1'b1;/);
	const pwmAfter = apply(r.edits, 'pwm.v');
	assert.match(pwmAfter, /\.value \(count\)/);
	assert.match(pwmAfter, /wire \[WIDTH-1:0\] count;/, 'the signal in pwm keeps its name');
	assert.match(pwmAfter, /\.a  \(count\)/);

	const p = fs_.get('pwm.v').text;
	const r2 = V.renameAt(fs_, 'pwm.v', at(p, 'count;'), 'cnt');
	const after2 = apply(r2.edits, 'pwm.v');
	assert.match(after2, /\.count \(cnt\)/);
	assert.match(after2, /\.a  \(cnt\)/);
	assert.deepStrictEqual(r2.edits.filter(e => e.key !== 'pwm.v'), []);
});

test('rename: .port shorthand connections are expanded; keywords and unknown names are rejected', () => {
	const fs_ = files({
		'sub.sv': 'module sub(input logic clk, output logic y); assign y = clk; endmodule',
		'top.sv': 'module top(input logic clk, output logic y);\n  sub u (.clk, .y);\nendmodule',
	});
	const s = fs_.get('sub.sv').text;
	const t = fs_.get('top.sv').text;
	const r = V.renameAt(fs_, 'sub.sv', at(s, 'clk'), 'ck');
	assert.deepStrictEqual(r.edits.map(e => `${e.key}:${slice(fs_, e)}->${e.text}`).sort(), ['sub.sv:clk->ck', 'sub.sv:clk->ck', 'top.sv:clk->ck(clk)']);
	const r2 = V.renameAt(fs_, 'top.sv', at(t, 'clk'), 'sys_clk');
	assert.deepStrictEqual(r2.edits.map(e => `${e.key}:${slice(fs_, e)}->${e.text}`).sort(), ['top.sv:clk->clk(sys_clk)', 'top.sv:clk->sys_clk']);
	assert.deepStrictEqual(V.prepareRenameAt(fs_, 'top.sv', at(t, 'logic')), { error: '\'logic\' is a keyword.' });
	assert.ok(V.prepareRenameAt(fs_, 'sub.sv', at(s, 'assign y', 0, 7)).placeholder === 'y');
	assert.deepStrictEqual(V.renameAt(fs_, 'top.sv', at(t, 'clk'), 'wire'), { error: '\'wire\' is not a valid Verilog identifier.' });
	const undeclared = files({ 'u.v': 'module u; assign x = y; endmodule' });
	assert.deepStrictEqual(V.prepareRenameAt(undeclared, 'u.v', 21), { error: 'No declaration of \'y\' found.' });
});

test('hover: module signature, instance, signal, port, system task', () => {
	const fs_ = pwm();
	const t = fs_.get('pwm.v').text;
	assert.deepStrictEqual(V.hoverAt(fs_, 'pwm.v', at(t, 'counter #')), {
		code: 'module counter #(\n    parameter WIDTH = 8\n) (\n    input  wire             clk,\n    input  wire             rst,\n    input  wire             en,\n    output reg  [WIDTH-1:0] count\n);',
		key: 'counter.v', text: undefined,
	});
	assert.strictEqual(V.hoverAt(fs_, 'pwm.v', at(t, 'u_cmp')).text, 'Instance `u_cmp` of `comparator`');
	assert.deepStrictEqual(V.hoverAt(fs_, 'pwm.v', at(t, 'count;')), { code: 'wire [WIDTH-1:0] count' });
	assert.deepStrictEqual(V.hoverAt(fs_, 'pwm.v', at(t, '.lt', 0, 1)), { code: 'output wire lt', text: 'Port of `comparator`', key: 'comparator.v' });
	const tb = fs_.get('pwm_tb.v').text;
	assert.match(V.hoverAt(fs_, 'pwm_tb.v', at(tb, '$finish', 0, 2)).text, /^\*\*\$finish\*\* — End the simulation\.$/);
});

test('completion: module snippet with aligned named ports, ports after a dot, $ system tasks, ` macros', () => {
	const tb = 'module tb;\n  reg clk;\n  coun\nendmodule\n';
	const fs_ = files({ 'tb.v': tb, 'counter.v': read('templates/pwm/rtl/counter.v'), 'defs.vh': '`define RESET_VALUE 0' });
	const items = V.completionsAt(fs_, 'tb.v', at(tb, 'coun', 0, 4));
	const counter = items.find(i => i.label === 'counter');
	assert.strictEqual(counter.insert, 'counter #(\n\t.WIDTH (${1:8})\n) ${2:u_counter} (\n\t.clk   (${3:clk}),\n\t.rst   (${4:rst}),\n\t.en    (${5:en}),\n\t.count (${6:count})\n);$0');
	assert.ok(items.some(i => i.label === 'clk' && i.kind === 'signal'));
	assert.ok(!items.some(i => i.label === 'tb'), 'a module is not offered inside itself');

	const half = 'module tb;\n  counter u_c (\n    .clk (clk),\n    .\n';
	const fs2 = files({ 'tb.v': half, 'counter.v': read('templates/pwm/rtl/counter.v') });
	const ports = V.completionsAt(fs2, 'tb.v', at(half, '.\n', 0, 1));
	assert.deepStrictEqual(ports.map(i => `${i.label}|${i.insert}`), ['rst|rst(${1:rst})', 'en|en(${1:en})', 'count|count(${1:count})']);
	const params = 'module tb;\n  counter #(.';
	assert.deepStrictEqual(V.completionsAt(files({ 'tb.v': params, 'counter.v': read('templates/pwm/rtl/counter.v') }), 'tb.v', params.length).map(i => i.label), ['WIDTH']);

	const sys = 'module tb; initial $dis';
	assert.ok(V.completionsAt(files({ k: sys }), 'k', sys.length).some(i => i.label === '$display' && /newline/.test(i.detail)));
	const mac = 'module tb; wire [`';
	const macs = V.completionsAt(fs_.set('k', V.parse(mac)), 'k', mac.length).map(i => i.label);
	assert.ok(macs.includes('`RESET_VALUE') && macs.includes('`define'));
	const cmt = 'module tb; // coun';
	assert.deepStrictEqual(V.completionsAt(files({ k: cmt }), 'k', cmt.length), []);

	// Identifiers may contain $: escaped everywhere in the snippet, not only inside placeholders.
	const dollar = V.parse('module m$x #(parameter W$1 = 8) (input a$b); endmodule');
	assert.strictEqual(V.instanceSnippet(dollar.modules[0]), 'm\\$x #(\n\t.W\\$1 (${1:8})\n) ${2:u_m\\$x} (\n\t.a\\$b (${3:a\\$b})\n);$0');
	assert.strictEqual(V.instanceSnippet({ ...dollar.modules[0], params: [] }).split('\n')[0], 'm\\$x ${1:u_m\\$x} (');
	const dot = 'module tb;\n  m$x u (\n    .';
	const dp = V.completionsAt(files({ 'tb.v': dot, 'm.v': 'module m$x (input a$b); endmodule' }), 'tb.v', dot.length);
	assert.deepStrictEqual(dp.map(i => i.insert), ['a\\$b(${1:a\\$b})']);
});

test('signature help: the port being connected is active', () => {
	const fs_ = pwm();
	const t = fs_.get('pwm.v').text;
	const sig = V.signatureAt(fs_, 'pwm.v', at(t, '(count)', 0, 1));
	assert.strictEqual(sig.label, 'counter (input wire clk, input wire rst, input wire en, output reg [WIDTH-1:0] count)');
	assert.strictEqual(sig.label.slice(...sig.params[sig.active]), 'output reg [WIDTH-1:0] count');
	const pos = 'module t; comparator u (x, ';
	const fs2 = files({ t: pos, c: read('templates/pwm/rtl/comparator.v') });
	assert.strictEqual(V.signatureAt(fs2, 't', pos.length).active, 1);
	const hints = V.portHints(fs_, 'pwm.v', 0, t.length).map(h => `${t.slice(h.offset, h.offset + 4)}${h.label}`);
	assert.deepStrictEqual(hints, ['.clk→', '.rst→', '.en →', '.cou←', '.a  →', '.b  →', '.lt ←']);
});

test('Johnson template and testbench: outline material and cross-file navigation', () => {
	const fs_ = files({ 'rtl.v': read('templates/johnson/rtl/johnson_counter.v'), 'tb.v': read('templates/johnson/tb/johnson_counter_tb.v') });
	const m = fs_.get('rtl.v').modules[0];
	assert.deepStrictEqual([m.ports.map(V.declText), m.blocks.length, m.decls.map(d => d.name)], [['input wire clk', 'input wire rst', 'output reg [3:0] q'], 6, ['past_valid', 'q_prev', 'rst_prev', 'changed']]);
	const tb = fs_.get('tb.v');
	assert.deepStrictEqual(tb.modules[0].blocks.map(b => b.label), ['always #5', 'initial']);
	const t = tb.text;
	assert.deepStrictEqual(V.definitionAt(fs_, 'tb.v', at(t, '.q(', 0, 1)).map(l => `${l.key}:${slice(fs_, l)}`), ['rtl.v:q']);
	// $dumpvars(0, johnson_counter_tb) names the module itself
	assert.deepStrictEqual(V.definitionAt(fs_, 'tb.v', at(t, 'johnson_counter_tb)')).map(l => l.key), ['tb.v']);
});

test('Signal Map resolves legacy ports once and preserves internal buses', () => {
	const m = V.parse('module top(clk, q); input clk; output [7:0] q; reg [7:0] q; wire [3:0] data; endmodule').modules[0];
	assert.deepStrictEqual(V.moduleSignals(m).map(d => [d.name, d.width]), [['clk', ''], ['q', '[7:0]'], ['data', '[3:0]']]);
});

test('Copy instance keeps HDL dollar signs and emits plain named connections', () => {
	const m = V.parse('module foo #(parameter N = $clog2(8))(input clk); endmodule').modules[0];
	assert.strictEqual(V.instanceSnippet(m, true), 'foo #(\n\t.N ($clog2(8))\n) u_foo (\n\t.clk (clk)\n);');
});
