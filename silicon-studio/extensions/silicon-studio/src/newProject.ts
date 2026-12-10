/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — projects from the user's own design: Verilog port parsing and generation of
 *  silicon.json, a testbench skeleton and an SDC file that match the design's ports.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { CONFIG_FILE, ProjectConfig, toPosix } from './project';

export interface Port {
	name: string;
	direction: 'input' | 'output' | 'inout';
	/** bit width; 0 when the range uses parameters and cannot be evaluated */
	width: number;
	/** declared range text, e.g. "[WIDTH-1:0]" (empty for one bit) */
	range: string;
}

export interface ModuleInfo {
	name: string;
	ports: Port[];
}

function stripComments(text: string): string {
	return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, '');
}

function rangeWidth(range: string, params: Record<string, number>): number {
	const m = /^\[(?<msb>[^:\]]+):(?<lsb>[^\]]+)\]$/.exec(range.replace(/\s+/g, ''));
	if (!m) {
		return range ? 0 : 1;
	}
	const evaluate = (e: string): number | undefined => {
		const expr = e.replace(/[A-Za-z_]\w*/g, id => id in params ? String(params[id]) : 'NaN');
		if (!/^[\d+\-*/()NaN]+$/.test(expr)) {
			return undefined;
		}
		// eslint-disable-next-line no-new-func
		const v = Function(`"use strict"; return (${expr});`)();
		return typeof v === 'number' && isFinite(v) ? Math.trunc(v) : undefined;
	};
	const msb = evaluate(m.groups!.msb), lsb = evaluate(m.groups!.lsb);
	return msb === undefined || lsb === undefined ? 0 : Math.abs(msb - lsb) + 1;
}

/** Modules of a Verilog/SystemVerilog file with their ports (ANSI and non-ANSI headers). */
export function parseModules(source: string): ModuleInfo[] {
	const text = stripComments(source);
	const modules: ModuleInfo[] = [];
	for (const m of text.matchAll(/\bmodule\s+(?:automatic\s+|static\s+)?(?<name>[A-Za-z_][\w$]*)(?<rest>[\s\S]*?)\bendmodule\b/g)) {
		const name = m.groups!.name;
		const body = m.groups!.rest;
		const params: Record<string, number> = {};
		for (const p of body.matchAll(/\b(?:parameter|localparam)\b(?:\s+(?:integer|int|logic|bit|\[[^\]]*\]))*\s+(?<id>[A-Za-z_]\w*)\s*=\s*(?<val>\d+)/g)) {
			params[p.groups!.id] = +p.groups!.val;
		}
		const ports: Port[] = [];
		const seen = new Map<string, Port>();
		const add = (direction: Port['direction'], range: string, names: string) => {
			for (const raw of names.split(',')) {
				const id = /^\s*(?<id>[A-Za-z_][\w$]*)/.exec(raw)?.groups?.id;
				if (!id) {
					continue;
				}
				const port = { name: id, direction, range: range.replace(/\s+/g, ''), width: rangeWidth(range, params) };
				if (seen.has(id)) {
					Object.assign(seen.get(id)!, port);
				} else {
					seen.set(id, port);
					ports.push(port);
				}
			}
		};
		// Header: everything between the module name (after an optional #(...) block) and the first ';'.
		let header = body;
		const hash = /^\s*#\s*\(/.exec(header);
		if (hash) {
			let depth = 0, i = hash[0].length - 1;
			for (; i < header.length; i++) {
				depth += header[i] === '(' ? 1 : header[i] === ')' ? -1 : 0;
				if (!depth) {
					break;
				}
			}
			header = header.slice(i + 1);
		}
		const list = /^\s*\((?<list>[\s\S]*?)\)\s*;/.exec(header)?.groups?.list ?? '';
		const decl = /^(?<dir>input|output|inout)\b(?<type>(?:\s+(?:wire|reg|logic|bit|signed|unsigned|var|tri))*)\s*(?<range>\[[^\]]*\])?\s*(?<names>.*)$/s;
		let current: { dir: Port['direction']; range: string } | undefined;
		for (const item of list.split(/,(?![^\[]*\])/)) {
			const d = decl.exec(item.trim());
			if (d) {
				current = { dir: d.groups!.dir as Port['direction'], range: d.groups!.range ?? '' };
				add(current.dir, current.range, d.groups!.names);
			} else if (current && /^[A-Za-z_]/.test(item.trim())) {
				add(current.dir, current.range, item);
			} else if (/^[A-Za-z_][\w$]*$/.test(item.trim())) {
				seen.set(item.trim(), { name: item.trim(), direction: 'input', range: '', width: 1 }); // non-ANSI: direction comes from the body
				ports.push(seen.get(item.trim())!);
			}
		}
		// Non-ANSI declarations in the body ("input [3:0] a, b;").
		for (const d of body.matchAll(/(?:^|;)\s*(?<dir>input|output|inout)\b(?:\s+(?:wire|reg|logic|signed|unsigned))*\s*(?<range>\[[^\]]*\])?\s*(?<names>[^;]*)(?=;)/g)) {
			if (seen.size && [...d.groups!.names.split(',')].every(n => seen.has(n.trim()))) {
				add(d.groups!.dir as Port['direction'], d.groups!.range ?? '', d.groups!.names);
			}
		}
		modules.push({ name, ports });
	}
	return modules;
}

const CLOCK = /^(i_|in_)?(clk|clock|clk_?i|sys_?clk|clk_?in|aclk|pclk|hclk|clk\d*)$/i;
const RESET = /^(i_|in_)?(rst|reset|rst_?n|reset_?n|rstn|resetn|nrst|nreset|arst|arst_?n|areset|areset_?n|rst_?i|rst_?ni|srst)$/i;

export function guessClock(ports: Port[]): Port | undefined {
	return ports.find(p => p.direction === 'input' && p.width === 1 && CLOCK.test(p.name))
		?? ports.find(p => p.direction === 'input' && p.width === 1 && /clk|clock/i.test(p.name));
}

export function guessReset(ports: Port[]): { port: Port; activeLow: boolean } | undefined {
	const port = ports.find(p => p.direction === 'input' && p.width === 1 && RESET.test(p.name))
		?? ports.find(p => p.direction === 'input' && p.width === 1 && /rst|reset/i.test(p.name));
	return port && { port, activeLow: /(_n|n|_ni|^n.*)$/i.test(port.name.replace(/^(i_|in_)/i, '')) && !/^(i_|in_)?(reset|areset|srst)$/i.test(port.name) };
}

const decl = (p: Port) => `${p.width > 1 ? `[${p.width - 1}:0] ` : p.width === 0 ? `${p.range} ` : ''}${p.name}`;

/** A testbench that clocks and resets the design, drives the other inputs with random values and prints the outputs. */
export function generateTestbench(mod: ModuleInfo, periodNs = 10, cycles = 20): string {
	const clock = guessClock(mod.ports);
	const reset = guessReset(mod.ports);
	const inputs = mod.ports.filter(p => p.direction === 'input' && p !== clock && p !== reset?.port);
	const outputs = mod.ports.filter(p => p.direction !== 'input');
	const tb = `${mod.name}_tb`;
	const half = periodNs / 2;
	const fmt = (p: Port) => p.width === 1 ? '%b' : '%h';
	const watched = [...inputs, ...outputs];
	const display = watched.length
		? `        $display("t=%0t ${watched.map(p => `${p.name}=${fmt(p)}`).join(' ')}", $time${watched.map(p => `, ${p.name}`).join('')});`
		: '        $display("t=%0t", $time);';
	const drive = inputs.map(p => `        ${p.name} = $random;`).join('\n');
	const lines = [
		'`timescale 1ns/1ps',
		'',
		`// Generated by Silicon Studio for ${mod.name}: edit the stimulus below to exercise your design.`,
		`module ${tb};`,
		'',
		...mod.ports.map(p => p.direction === 'input' ? `reg ${decl(p)};` : `wire ${decl(p)};`),
		'',
		`${mod.name} uut (`,
		mod.ports.map(p => `    .${p.name}(${p.name})`).join(',\n'),
		');',
		'',
	];
	if (clock) {
		lines.push(`// ${1000 / periodNs} MHz clock`, `always #${half} ${clock.name} = ~${clock.name};`, '');
	}
	lines.push(
		'initial begin',
		`    $dumpfile("${mod.name}.vcd");`,
		`    $dumpvars(0, ${tb});`,
		...(clock ? [`    ${clock.name} = 0;`] : []),
		...(reset ? [`    ${reset.port.name} = ${reset.activeLow ? 0 : 1};`] : []),
		...inputs.map(p => `    ${p.name} = 0;`),
	);
	if (clock) {
		lines.push(
			...(reset ? [`    #${periodNs * 2};`, `    ${reset.port.name} = ${reset.activeLow ? 1 : 0};`] : []),
			`    repeat (${cycles}) begin`,
			`        @(negedge ${clock.name});`,
			...(drive ? [drive] : []),
			`        @(posedge ${clock.name});`,
			'        #1;',
			display,
			'    end',
		);
	} else {
		lines.push(
			...(reset ? [`    #${periodNs};`, `    ${reset.port.name} = ${reset.activeLow ? 1 : 0};`] : []),
			`    repeat (${cycles}) begin`,
			...(drive ? [drive] : []),
			`        #${periodNs};`,
			display,
			'    end',
		);
	}
	lines.push('    $finish;', 'end', '', 'endmodule', '');
	return lines.join('\n');
}

/** SDC with the design's clock (a virtual clock for combinational designs) and I/O delays on the real ports. */
export function generateSdc(mod: ModuleInfo, periodNs = 10): string {
	const clock = guessClock(mod.ports);
	const name = clock?.name ?? 'vclk';
	const delay = +(periodNs * 0.2).toPrecision(3);
	const inputs = mod.ports.filter(p => p.direction === 'input' && p !== clock).map(p => p.name);
	const outputs = mod.ports.filter(p => p.direction !== 'input').map(p => p.name);
	return [
		`# Generated by Silicon Studio for ${mod.name}: ${1000 / periodNs} MHz${clock ? '' : ' virtual clock (the design has no clock port)'}.`,
		clock ? `create_clock -name ${name} -period ${periodNs} [get_ports ${name}]` : `create_clock -name ${name} -period ${periodNs}`,
		...(inputs.length ? [`set_input_delay ${delay} -clock ${name} [get_ports {${inputs.join(' ')}}]`] : []),
		...(outputs.length ? [`set_output_delay ${delay} -clock ${name} [get_ports {${outputs.join(' ')}}]`] : []),
		'',
	].join('\n');
}

/** silicon.json for a design: defaults that do not depend on any example, with the design's own top, files and reset. */
export function generateConfig(opts: { name: string; top: string; sources: string[]; testbench?: { sources: string[]; top: string }; constraints: string[]; ports: Port[]; platform?: string }): ProjectConfig {
	const reset = guessReset(opts.ports);
	return {
		id: crypto.randomUUID(),
		name: opts.name,
		top: opts.top,
		sources: opts.sources,
		...opts.testbench ? { testbench: { ...opts.testbench, timeoutSeconds: 60 } } : {},
		lint: { engine: 'auto' },
		synthesis: { flatten: true, abc: true, abcGoal: 'timing' },
		...reset ? { equivalence: { reset: reset.port.name, resetActiveLow: reset.activeLow } } : {},
		constraints: opts.constraints,
		physical: { platform: opts.platform ?? 'nangate45', engine: 'auto', utilization: 30, aspectRatio: 1, coreMargin: 2 },
		verification: { drc: true, lvs: true, engine: 'auto' },
	};
}

/** Starter RTL for an empty project: a registered design with a clock, reset, input and output to edit. */
export function starterRtl(top: string): string {
	return `// ${top}: replace this starter logic with your design.
module ${top} (
    input  wire       clk,
    input  wire       rst,
    input  wire [7:0] din,
    output reg  [7:0] dout
);

always @(posedge clk or posedge rst) begin
    if (rst)
        dout <= 8'd0;
    else
        dout <= din;
end

endmodule
`;
}

const write = (file: string, text: string) => {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	if (!fs.existsSync(file)) {
		fs.writeFileSync(file, text);
	}
};

/**
 * Creates a project in `dir` around a design. `rtlFiles` are absolute paths of existing Verilog files (copied into
 * dir/rtl unless they are inside dir already); with none, a starter design named `top` is written. A testbench and an
 * SDC are generated for the top module unless `testbenchFiles` are given. Returns the file to open first.
 */
export function createProject(dir: string, opts: { name: string; top?: string; rtlFiles?: string[]; testbenchFiles?: string[]; platform?: string; periodNs?: number }): { config: ProjectConfig; open: string } {
	fs.mkdirSync(dir, { recursive: true });
	const rel = (abs: string, sub: string) => {
		if (abs.startsWith(dir + path.sep)) {
			return toPosix(path.relative(dir, abs));
		}
		const target = path.join(dir, sub, path.basename(abs));
		write(target, fs.readFileSync(abs, 'utf8'));
		return toPosix(path.relative(dir, target));
	};
	let sources: string[];
	if (opts.rtlFiles?.length) {
		sources = opts.rtlFiles.map(f => rel(f, 'rtl'));
	} else {
		const top = opts.top ?? opts.name.replace(/\W/g, '_');
		write(path.join(dir, 'rtl', `${top}.v`), starterRtl(top));
		sources = [`rtl/${top}.v`];
	}
	const modules = sources.flatMap(f => parseModules(fs.readFileSync(path.join(dir, f), 'utf8')));
	const all = sources.map(f => stripComments(fs.readFileSync(path.join(dir, f), 'utf8'))).join('\n');
	const instantiated = (name: string) => new RegExp(`\\b${name}\\s+(#\\s*\\([^;]*?\\)\\s*)?[A-Za-z_]\\w*\\s*\\(`).test(all);
	const top = modules.find(m => m.name === opts.top) ?? modules.find(m => !instantiated(m.name)) ?? modules[0];
	if (!top) {
		throw new Error('No Verilog module found in the selected files.');
	}
	const period = opts.periodNs ?? 10;
	let testbench: { sources: string[]; top: string } | undefined;
	if (opts.testbenchFiles?.length) {
		const tbSources = opts.testbenchFiles.map(f => rel(f, 'tb'));
		const tbModule = tbSources.flatMap(f => parseModules(fs.readFileSync(path.join(dir, f), 'utf8'))).find(m => !m.ports.length);
		testbench = { sources: tbSources, top: tbModule?.name ?? `${top.name}_tb` };
	} else {
		write(path.join(dir, 'tb', `${top.name}_tb.v`), generateTestbench(top, period));
		testbench = { sources: [`tb/${top.name}_tb.v`], top: `${top.name}_tb` };
	}
	const sdc = `constraints/${top.name}.sdc`;
	write(path.join(dir, sdc), generateSdc(top, period));
	// Sources as folders keep new files in them part of the project.
	const folders = [...new Set(sources.map(f => path.posix.dirname(f)))];
	const asFolders = folders.every(d => d !== '.' && fs.readdirSync(path.join(dir, d)).filter(f => /\.s?v$/i.test(f)).every(f => sources.includes(`${d}/${f}`)));
	const config = generateConfig({ name: opts.name, top: top.name, sources: asFolders ? folders : sources, testbench, constraints: [sdc], ports: top.ports, platform: opts.platform });
	fs.writeFileSync(path.join(dir, CONFIG_FILE), JSON.stringify(config, undefined, '\t') + '\n');
	return { config, open: sources.find(f => parseModules(fs.readFileSync(path.join(dir, f), 'utf8')).some(m => m.name === top.name)) ?? sources[0] };
}
