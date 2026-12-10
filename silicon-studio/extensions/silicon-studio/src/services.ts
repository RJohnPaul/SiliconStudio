/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — what the extension entry point hands to feature modules (Home, Flip, Verilog language).
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
import type { RunRecord, RunStore, ToolInfo, ToolName } from './engine';
import type { RunKind } from './project';

export interface StudioServices {
	readonly context: vscode.ExtensionContext;
	/** The open project's run store, when a folder with silicon.json is open. */
	store(): RunStore | undefined;
	/** Detected engines; undefined until the first detection finishes. */
	tools(): Record<ToolName, ToolInfo> | undefined;
	/** The kind of the job that is running now, if any. */
	running(): RunKind | undefined;
	/** Queues a flow step the same way the Silicon Studio commands do. Resolves with its run, or undefined when it could not start. */
	runJob(kind: RunKind): Promise<RunRecord | undefined>;
	/** Fires (debounced) whenever the project, its runs, the engines or the running job change. */
	readonly onDidChange: vscode.Event<void>;
	/** Appends a line to the Silicon Studio output channel. */
	log(line: string): void;
}
