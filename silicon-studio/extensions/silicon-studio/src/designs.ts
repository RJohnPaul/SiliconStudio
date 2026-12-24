/* Copyright (c) Microsoft Corporation. Licensed under the MIT License. */
import * as fs from 'fs';
import * as path from 'path';
import { generateConfig, generateSdc, parseModules } from './newProject';
import { CONFIG_FILE } from './project';

export const designs = [
	{ id: 'fifo', label: 'Synchronous FIFO', detail: 'Four entries with full and empty protection. Check overflow, underflow and wraparound.' },
	{ id: 'alu', label: 'Registered ALU', detail: 'Add, subtract, XOR and compare unsigned operands. Check carry and wraparound.' },
	{ id: 'arbiter', label: 'Priority arbiter', detail: 'Select the lowest requesting lane. Check grants under contention.' },
	{ id: 'serializer', label: 'Serial transmitter', detail: 'Send a parallel word least significant bit first. Check bit order and busy handling.' },
] as const;
type Design = typeof designs[number]['id'];

function circuit(id: Design, w: number) {
	const bus = `[${w - 1}:0]`;
	switch (id) {
		case 'fifo': return {
			ports: `input push, pop, input ${bus} din, output ${bus} dout, output full, empty`,
			body: `reg ${bus} mem [0:3];
reg [1:0] head, tail;
reg [2:0] count;
assign full = count == 4;
assign empty = count == 0;
assign dout = empty ? 0 : mem[head];
wire take = pop && !empty;
wire put = push && !full;
always @(posedge clk) begin
    if (rst) begin
        head <= 0;
        tail <= 0;
        count <= 0;
    end else begin
        if (put) begin
            mem[tail] <= din;
            tail <= tail + 1'b1;
        end
        if (take) head <= head + 1'b1;
        if (put && !take) count <= count + 1'b1;
        if (take && !put) count <= count - 1'b1;
    end
end`,
			signals: `reg push, pop;
reg ${bus} din, queue [0:3];
wire ${bus} dout;
wire full, empty;
integer used, j;
reg accept;`,
			check: `used = 0;
    repeat (100) begin
        push = i < 6 || (i >= 12 && $random % 2 != 0);
        pop = i >= 6 && (i < 12 || $random % 2 != 0);
        din = i;
        accept = push && used < 4;
        if (pop && used > 0) begin
            for (j = 1; j < used; j = j + 1) queue[j-1] = queue[j];
            used = used - 1;
        end
        if (accept) begin
            queue[used] = din;
            used = used + 1;
        end
        @(negedge clk);
        if (full !== (used == 4) || empty !== (used == 0) ||
            (used > 0 && dout !== queue[0])) $fatal(1, "FIFO mismatch at cycle %0d", i);
        i = i + 1;
    end`,
		};
		case 'alu': return {
			ports: `input ${bus} a, b, input [1:0] op, output reg ${bus} result, output reg carry`,
			body: `always @(posedge clk) begin
    if (rst) {carry, result} <= 0;
    else case (op)
        0: {carry, result} <= {1'b0, a} + {1'b0, b};
        1: {carry, result} <= {1'b0, a} - {1'b0, b}; // carry indicates borrow
        2: {carry, result} <= {1'b0, a ^ b};
        3: {carry, result} <= {{${w}{1'b0}}, a < b};
    endcase
end`,
			signals: `reg ${bus} a, b, expected;
reg [1:0] op;
wire ${bus} result;
wire carry;
reg flag;`,
			check: `repeat (128) begin
        a = i == 0 ? -1 : i == 1 ? 0 : $random;
        b = i < 2 ? 1 : $random;
        op = i;
        case (op)
            0: expected = a + b;
            1: expected = a - b;
            2: expected = a ^ b;
            3: expected = a < b;
        endcase
        flag = (op == 0 && expected < a) || (op == 1 && a < b);
        @(negedge clk);
        if ({carry,result} !== {flag,expected}) $fatal(1, "ALU mismatch a=%h b=%h op=%d", a,b,op);
        i = i + 1;
    end`,
		};
		case 'arbiter': return {
			ports: `input ${bus} request, output reg ${bus} grant`,
			body: `// Isolate the lowest set bit. Fixed priority can starve higher lanes.
always @(posedge clk)
    if (rst) grant <= 0;
    else grant <= request & (~request + 1'b1);`,
			signals: `reg ${bus} request, expected;
wire ${bus} grant;
integer j;`,
			check: `repeat (128) begin
        request = i == 0 ? 0 : i <= ${w} ? 1 << (i-1) : $random;
        expected = 0;
        for (j = 0; j < ${w}; j = j + 1)
            if (request[j] && !expected) expected[j] = 1;
        @(negedge clk);
        if (grant !== expected) $fatal(1, "request=%h expected=%h grant=%h", request,expected,grant);
        i = i + 1;
    end`,
		};
		case 'serializer': return {
			ports: `input load, input ${bus} din, output bit_out, busy`,
			body: `reg ${bus} data;
reg [${Math.floor(Math.log2(w))}:0] left;
assign busy = left != 0;
assign bit_out = data[0];
always @(posedge clk) begin
    if (rst) begin
        data <= 0;
        left <= 0;
    end else if (busy) begin
        data <= data >> 1;
        left <= left - 1'b1;
    end else if (load) begin
        data <= din;
        left <= ${w};
    end
end`,
			signals: `reg load;
reg ${bus} din, word_in;
wire bit_out, busy;`,
			check: `repeat (16) begin
        word_in = $random;
        din = word_in;
        load = 1;
        for (i = 0; i < ${w}; i = i + 1) begin
            @(negedge clk);
            if (busy !== 1 || bit_out !== word_in[i]) $fatal(1, "Serial mismatch at bit %0d", i);
            din = ~word_in; // keep load asserted to test rejection while busy
        end
        load = 0;
        @(negedge clk);
        if (busy !== 0) $fatal(1, "Stuck busy");
    end`,
		};
	}
}

function renderRtl(id: Design, c: ReturnType<typeof circuit>) {
	return `module ${id} (input clk, rst, ${c.ports});\n${c.body}\nendmodule\n`;
}

export function createDesign(dir: string, name: string, id: Design, width: number, period: number, platform: string) {
	if (!Number.isInteger(width) || width < 2 || width > 32 || !Number.isInteger(period) || period < 1 || period > 1000) {
		throw new Error('Expected 2–32 bits and a clock period of 1–1000 ns.');
	}
	const c = circuit(id, width);
	const rtl = renderRtl(id, c);
	const tb = `\`timescale 1ns/1ps
module ${id}_tb;
reg clk = 0, rst = 1;
always #${period / 2} clk = ~clk;
${c.signals}
integer i;
${id} dut (.*);
initial begin
    $dumpfile("${id}.vcd");
    $dumpvars(0, ${id}_tb);
    repeat (2) @(negedge clk);
    rst = 0;
    i = 0;
    ${c.check}
    $display("PASS");
    $finish;
end
endmodule
`;
	const mod = parseModules(rtl)[0];
	const open = `rtl/${id}.v`, bench = `tb/${id}_tb.sv`, sdc = `constraints/${id}.sdc`;
	const config = generateConfig({ name, top: id, sources: ['rtl'], testbench: { sources: [bench], top: id + '_tb' }, constraints: [sdc], ports: mod.ports, platform });
	const files = { [open]: rtl, [bench]: tb, [sdc]: generateSdc(mod, period), [CONFIG_FILE]: JSON.stringify(config, null, '\t') + '\n' };
	if (Object.keys(files).some(f => fs.existsSync(path.join(dir, f)))) {
		throw new Error('A project file already exists. Choose a new folder.');
	}
	for (const [file, contents] of Object.entries(files)) {
		const dest = path.join(dir, file);
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.writeFileSync(dest, contents, { flag: 'wx' });
	}
	return open;
}

// Only use the worked examples for an exact match, including reset logic and bit width.
export function designReference(source: string, module: string, command: string): string | undefined {
	const design = designs.find(d => d.id === module);
	const width = Number(/\[(\d+):0\]/.exec(source)?.[1]) + 1;
	if (!design || !(width >= 2 && width <= 32)) { return undefined; }
	const c = circuit(design.id, width);
	if (source.replace(/\r\n/g, '\n').trim() !== renderRtl(design.id, c).trim()) { return undefined; }
	const max = 2 ** width - 1;
	const high = 2 ** (width - 1);
	const notes = {
		arbiter: {
			review: 'The grant is registered. The expression `request & (~request + 1\'b1)` isolates the lowest set bit. Lane 0 can starve every higher lane if it stays asserted. Use rotating priority if fairness is required.',
			tests: [['Idle', 'request=0', 'grant=0'], ['Contention', 'request=3', 'grant=1'], ['Highest lane', `request=${high}`, `grant=${high}`], ['All lanes', `request=${max}`, 'grant=1']],
		},
		alu: {
			review: 'The registered result wraps at the data width. On subtraction, carry reports a borrow. The comparison is unsigned. An unknown opcode leaves the previous result in simulation because the case has no default.',
			tests: [['Overflow', `op=0, a=${max}, b=1`, 'result=0, carry=1'], ['Borrow', 'op=1, a=0, b=1', `result=${max}, carry=1`], ['XOR', 'op=2, a=3, b=1', 'result=2, carry=0'], ['Compare', 'op=3, a=1, b=2', 'result=1, carry=0']],
		},
		fifo: {
			review: 'The queue exposes its head immediately. The pre-edge count controls both enables. A full queue drops a simultaneous push even if a pop succeeds. An empty queue ignores a simultaneous pop. Consumers must sample the old head before popping.',
			tests: [['Underflow', 'pop=1 on empty', 'empty=1, dout=0'], ['Fill', 'Push 0, 1, 2, 3 on successive edges', 'full=1, dout=0'], ['Full boundary', 'push=1, pop=1, din=2', 'full=0, dout=1'], ['Drain', 'Pop three more times', 'empty=1, dout=0']],
		},
		serializer: {
			review: 'The shift register sends the least significant bit first. The load edge presents the first bit. The busy branch has priority over load, so a request on the last busy edge is ignored. A producer must wait for busy to clear.',
			tests: [['Load', 'load=1, din=1', 'busy=1, bit_out=1'], ['Busy reload', `Keep load=1, din=${max} for one more edge`, 'busy=1, bit_out=0'], ['Finish', `load=0 for ${width - 1} more edges`, 'busy=0, bit_out=0']],
		},
	}[design.id];
	const intro = `**${design.label} · ${width} bits** — reference for the unchanged example. Reset is synchronous and active high.`;
	if (command === 'review') {
		return [intro, notes.review, 'Run **Simulate** to check your copy against the included testbench.'].join('\n\n');
	}
	if (command === 'testplan') {
		return [intro, '', 'Pulse rst for one rising edge, then deassert it. Drive unlisted controls low and check after each rising edge. These are expected values.', '',
			'| Scenario | Stimulus | Expected |', '|---|---|---|', ...notes.tests.map(row => '| ' + row.join(' | ') + ' |')].join('\n');
	}
	return undefined;
}
