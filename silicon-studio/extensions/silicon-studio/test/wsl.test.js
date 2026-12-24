/* Copyright (c) Microsoft Corporation. Licensed under the MIT License. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { linuxPath, toolArgs, toolPath, distribution } = require('../out/wsl');

test('WSL preserves spaces and punctuation in drive paths and KLayout variables', () => {
	const dir = 'D:\\Chip design\\one & two';
	const tool = { linuxCommand: 'klayout' };
	const args = toolArgs(tool, ['-rd', 'in_gds=' + dir + '\\6_final.gds', '-r', 'C:/Tools/verify.lydrc'], dir, { SILICON_CONFIG: dir + '\\config.tcl' });
	assert.deepEqual(args.slice(0, 8), ['--distribution', distribution, '--user', 'studio', '--cd', '/mnt/d/Chip design/one & two', '--exec', '/usr/bin/env']);
	assert.deepEqual(args.slice(-5), ['klayout', '-rd', 'in_gds=/mnt/d/Chip design/one & two/6_final.gds', '-r', '/mnt/c/Tools/verify.lydrc']);
	assert.ok(args.includes('SILICON_CONFIG=/mnt/d/Chip design/one & two/config.tcl'));
	assert.equal(toolPath(tool, dir), '/mnt/d/Chip design/one & two');
	assert.equal(linuxPath('inputs/rtl/a.v'), 'inputs/rtl/a.v');
	assert.throws(() => linuxPath('\\\\server\\share'), /UNC/);
});
test('native and WebAssembly argument handling remains unchanged', () => {
	assert.deepEqual(toolArgs({ prefixArgs: ['runner'] }, ['-s', 'script.ys']), ['runner', '-s', 'script.ys']);
	assert.equal(toolPath({}, '/Volumes/Chip A'), '/Volumes/Chip A');
});
