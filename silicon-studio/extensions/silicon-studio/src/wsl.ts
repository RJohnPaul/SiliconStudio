/* Copyright (c) Microsoft Corporation. Licensed under the MIT License. */
import type { ToolInfo } from './engine';

export const distribution = 'SiliconStudio-EDA-1';
export const linuxTools = {
	iverilog: 'iverilog', vvp: 'vvp', yosys: 'yosys', verilator: 'verilator',
	openroad: 'openroad', klayout: 'python3', klayoutApp: 'klayout',
};

/** The private distribution uses WSL's default automount root. Never interpret a project path as shell text. */
export function linuxPath(value: string): string {
	if (/^\\\\/.test(value)) {
		throw new Error('Choose a local drive for the Windows physical flow. UNC paths are unsupported.');
	}
	return value.replace(/^([a-z]):[\\/](.*)$/i, (_, drive, tail) => '/mnt/' + drive.toLowerCase() + '/' + tail.replace(/\\/g, '/'));
}

export function toolPath(tool: ToolInfo, value: string): string {
	return tool.linuxCommand ? linuxPath(value) : value;
}

export function toolArgs(tool: ToolInfo, args: string[], cwd?: string, env: Record<string, string> = {}): string[] {
	if (!tool.linuxCommand) { return [...tool.prefixArgs, ...args]; }
	const vars = Object.entries(env).map(([key, value]) => key + '=' + linuxPath(value));
	const mapped = args.map(a => a.replace(/^([a-z_]+=)?([a-z]:[\\/].*)$/i, (_, prefix, file) => (prefix ?? '') + linuxPath(file)));
	return ['--distribution', distribution, '--user', 'studio', '--cd', cwd ? linuxPath(cwd) : '/home/studio',
		'--exec', '/usr/bin/env', 'PATH=/usr/local/bin:/usr/bin:/bin', 'KMP_AFFINITY=disabled', 'KMP_TOPOLOGY_METHOD=flat', 'QT_QPA_PLATFORM=offscreen', ...vars, tool.linuxCommand, ...mapped];
}
