'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { reportsFor, explicitReports } = require('../out/ai/reports');

// Handwritten evaluation questions kept separate from training. Includes non-report requests.
const questions = {
	synth: ['How much area did we use?', 'Break down the mapped cells for me', 'Did synthesis succeed?', 'Give me a gate count please', 'How many flip flops were inferred?'],
	sim: ['Why did the testbench fail?', 'What happened during simulation?', 'Show the last sim output', 'Has iverilog reported errors?', 'Any mismatched vectors this time?'],
	formal: ['Which property failed yesterday?', 'Did formal pass on the latest design?', 'Can you explain the counterexample?', 'Was the proof successful?', 'Which assertion failed here?'],
	lint: ['Does Verilator complain?', 'Tell me about the lint errors', 'Are there unused ports here?', 'Any undriven signals?', 'Explain this width mismatch'],
	timing: ['Is slack negative?', 'Tell me the Fmax', 'How fast is the fastest clock?', 'Show OpenSTA results', 'What is the maximum frequency?'],
	signoff: ['Did LVS succeed?', 'Any DRC errors?', 'Was sign-off clean?', 'Are there antenna violations?', 'Check the layout versus schematic results'],
	none: ['Write me a testbench for an adder', 'Add a synchronous reset', 'How does a mux work?', 'Explain this always block', 'Generate a clock divider', 'What is an assertion?', 'How do I configure my editor?', 'Create a new project', 'Refactor the module', 'Write a property for reset'],
};

test('report retrieval improves on explicit-only matching across short questions', () => {
	const cases = Object.entries(questions).flatMap(([label, qs]) => qs.map(q => [q, label]));
	const misses = route => cases.filter(([q, label]) => (route(q)[0] ?? 'none') !== label);
	const before = misses(explicitReports);
	const after = misses(reportsFor);
	console.log('Correct out of', cases.length, 'before', cases.length - before.length, 'after', cases.length - after.length, 'misses', after);
	assert.ok(after.length < before.length && after.length <= 8);
	assert.deepEqual(after.filter(([, label]) => label === 'none'), []);
});

test('explicit mixed requests survive and unknown or pasted code inputs abstain', () => {
	assert.deepEqual(reportsFor('Compare WNS and LVS'), ['timing', 'signoff']);
	for (const text of ['constructor', 'xyz', '', '```verilog\nmodule sim;\n```', 'synthesis '.repeat(100)]) {
		assert.deepEqual(reportsFor(text), []);
	}
});

test('generic quantity questions do not request synthesis data', () => {
	for (const q of ['How many bits are needed?', 'How many modules are here?', 'How many ports?', 'How many unrelated things?']) {
		assert.deepEqual(reportsFor(q), []);
	}
	assert.deepEqual(reportsFor('How many DFF_X1 cells were mapped in synthesis?'), ['synth']);
});

test('placement and routing questions retrieve the physical run', () => {
	for (const q of ['Where is congestion worst?', 'Did routing finish?', 'How much wirelength did we use?', 'Show me the floorplan utilization', 'What happened during placement?', 'Did CTS succeed?']) {
		assert.deepEqual(reportsFor(q), ['pnr'], q);
	}
	for (const q of ['What is a floorplan?', 'How do I route my design?', 'Create a FIFO']) {
		assert.deepEqual(reportsFor(q), [], q);
	}
});
