/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — a persistent Synopsys-style shell (dc_shell / icc2_shell / pt_shell) driven
 *  through pipes, so the cockpit can run one command at a time and show each result separately.
 *  The shells' REPL (shells/common.tcl) prints its prompt after every command; output is split there.
 *  No 'vscode' import: usable from tests.
 *--------------------------------------------------------------------------------------------*/

import * as childProcess from 'child_process';

export interface ShellLaunch {
	command: string;
	args: string[];
	cwd?: string;
	env: Record<string, string>;
	/** e.g. "dc_shell> " */
	prompt: string;
}

export interface ShellResult {
	output: string;
	ok: boolean;
	durationMs: number;
}

export type SessionStatus = 'stopped' | 'starting' | 'ready' | 'busy';

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

/** False when a Tcl command is incomplete (open brace, bracket or quote), which would leave the REPL waiting for more lines. */
export function tclComplete(command: string): boolean {
	let braces = 0;
	let brackets = 0;
	let quoted = false;
	for (let i = 0; i < command.length; i++) {
		const c = command[i];
		if (c === '\\') {
			i++;
		} else if (braces > 0) {
			braces += c === '{' ? 1 : c === '}' ? -1 : 0;
		} else if (c === '"') {
			quoted = !quoted;
		} else if (c === '{' && !quoted) {
			braces++;
		} else if (c === '[') {
			brackets++;
		} else if (c === ']' && brackets > 0) {
			brackets--;
		}
	}
	return braces === 0 && brackets === 0 && !quoted;
}

/** One shell process; commands queue and run one at a time. */
export class ShellSession {
	private child: childProcess.ChildProcess | undefined;
	private buffer = '';
	private pending: { resolve: (r: ShellResult) => void; started: number } | undefined;
	private queue: Promise<unknown> = Promise.resolve();
	private status: SessionStatus = 'stopped';

	constructor(private readonly launch: () => ShellLaunch, private readonly onStatus: (status: SessionStatus, detail?: string) => void) { }

	get state(): SessionStatus {
		return this.status;
	}

	private setStatus(status: SessionStatus, detail?: string): void {
		this.status = status;
		this.onStatus(status, detail);
	}

	/** Starts the shell (if needed) and resolves with its banner once the first prompt appears. */
	start(): Promise<ShellResult> {
		if (this.child) {
			return Promise.resolve({ output: '', ok: true, durationMs: 0 });
		}
		const l = this.launch();
		this.setStatus('starting');
		this.buffer = '';
		const started = Date.now();
		const banner = new Promise<ShellResult>(resolve => { this.pending = { resolve, started }; });
		const child = childProcess.spawn(l.command, l.args, { cwd: l.cwd, env: { ...process.env, ...l.env, SILICON_INTERACTIVE: '1', SILICON_SCRIPT: '' }, windowsHide: true });
		this.child = child;
		// A restarted session's old process may report output or its exit after the new one started: ignore it.
		const onData = (buf: Buffer) => {
			if (this.child !== child) {
				return;
			}
			this.buffer += buf.toString('utf8').replace(ANSI, '');
			if (this.buffer.endsWith(l.prompt) && this.pending) {
				const output = this.buffer.slice(0, -l.prompt.length).replace(/^\? /gm, '').replace(/\n$/, '');
				this.buffer = '';
				const p = this.pending;
				this.pending = undefined;
				this.setStatus('ready');
				p.resolve({ output, ok: !/^Error: /m.test(output), durationMs: Date.now() - p.started });
			}
		};
		child.stdout?.on('data', onData);
		child.stderr?.on('data', onData);
		child.on('error', err => this.child === child && this.closed(`could not start ${l.command}: ${err.message}`));
		child.on('close', (code, signal) => this.child === child && this.closed(code === null ? `stopped (${signal ?? 'killed'})` : `exited with code ${code}`));
		return banner;
	}

	private closed(detail: string): void {
		const output = this.buffer.trim();
		this.buffer = '';
		this.child = undefined;
		const p = this.pending;
		this.pending = undefined;
		this.setStatus('stopped', detail);
		p?.resolve({ output: `${output}${output ? '\n' : ''}[shell ${detail}]`, ok: false, durationMs: Date.now() - p.started });
	}

	/** Runs one command (starting the shell first when it is stopped). */
	exec(command: string): Promise<ShellResult> {
		const job = this.queue.then(async () => {
			if (!tclComplete(command)) {
				return { output: 'Error: incomplete command (unbalanced braces, brackets or quotes); nothing was run.', ok: false, durationMs: 0 };
			}
			if (!this.child) {
				const banner = await this.start();
				if (!this.child) {
					return banner;
				}
			}
			this.setStatus('busy');
			const result = new Promise<ShellResult>(resolve => { this.pending = { resolve, started: Date.now() }; });
			this.child.stdin?.write(command.replace(/\r/g, '') + '\n');
			return result;
		});
		this.queue = job.catch(() => undefined);
		return job;
	}

	stop(): void {
		const child = this.child;
		if (child) {
			this.closed('stopped');
			child.stdin?.end();
			child.kill('SIGTERM');
			setTimeout(() => child.kill('SIGKILL'), 2000).unref();
		}
	}
}
