/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Edit with Flip (Cmd/Ctrl+I): rewrite the selection (or the file) from an instruction,
 *  show the proposal as a diff, and apply it only to the original range of an unchanged document.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'path';
import * as vscode from 'vscode';
import { charBudget, clip } from './context';
import { fenceLanguage } from './gather';
import { chat, OllamaError } from './ollama';
import { EDIT_SYSTEM, editLossWarning, editPrompt, stripFences } from './prompts';

export const SCHEME = 'silicon-flip';

/** What the edit needs from the assistant: settings and a usable model (throws OllamaError when there is none). */
export interface ModelAccess {
	settings(): { endpoint: string; temperature: number; contextWindow: number };
	model(): Promise<string>;
}

/** Virtual documents for the diff (original | proposal), keyed by URI. */
class Proposals implements vscode.TextDocumentContentProvider {
	readonly docs = new Map<string, string>();
	provideTextDocumentContent(uri: vscode.Uri): string {
		return this.docs.get(uri.toString()) ?? '';
	}
}

/** The selection grown to whole lines, or the whole document when nothing is selected. */
function editRange(editor: vscode.TextEditor): vscode.Range {
	const doc = editor.document;
	const s = editor.selection;
	if (s.isEmpty) {
		return new vscode.Range(new vscode.Position(0, 0), doc.lineAt(doc.lineCount - 1).range.end);
	}
	const end = s.end.character === 0 && s.end.line > s.start.line ? s.end : doc.lineAt(s.end.line).range.end;
	return new vscode.Range(s.start.line, 0, end.line, end.character);
}

export function registerInlineEdit(context: vscode.ExtensionContext, access: ModelAccess): void {
	const proposals = new Proposals();
	let counter = 0;

	const closeDiff = async (right: vscode.Uri) => {
		const tabs = vscode.window.tabGroups.all.flatMap(g => g.tabs).filter(t => t.input instanceof vscode.TabInputTextDiff && t.input.modified.toString() === right.toString());
		await vscode.window.tabGroups.close(tabs);
	};

	const editSelection = async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showInformationMessage('Open a file and select code to edit with Flip.');
			return;
		}
		const doc = editor.document;
		const range = editRange(editor);
		const whole = editor.selection.isEmpty;
		const original = doc.getText(range);
		const version = doc.version;
		const name = path.basename(doc.fileName);
		// A range that ends at the start of a line does not include that line.
		const lastLine = range.end.character === 0 && range.end.line > range.start.line ? range.end.line : range.end.line + 1;
		const where = whole ? name : `${name}:${range.start.line + 1}-${lastLine}`;
		const { endpoint, temperature, contextWindow } = access.settings();
		// The reply is about as long as the code, so the code may use at most ~40% of the window.
		if (original.length > charBudget(contextWindow) * 0.4) {
			vscode.window.showWarningMessage(`${whole ? 'This file' : 'The selection'} is too large for Flip's context window (${contextWindow} tokens). Select less code, or raise siliconStudio.ai.contextWindow.`);
			return;
		}
		const instruction = await vscode.window.showInputBox({
			title: `Edit with Flip · ${where}`,
			prompt: whole ? 'Ask Flip to change this file…' : 'Ask Flip to change the selection…',
			placeHolder: 'e.g. add a synchronous active-high reset',
			ignoreFocusOut: true,
		});
		if (!instruction?.trim()) {
			return;
		}
		let model: string;
		try {
			model = await access.model();
		} catch (e) {
			vscode.window.showErrorMessage(`Flip can't edit right now: ${e.message}`);
			return;
		}
		const before = whole ? '' : clip(doc.getText(new vscode.Range(new vscode.Position(0, 0), range.start)), 1500, 'tail');
		const after = whole ? '' : clip(doc.getText(new vscode.Range(range.end, doc.lineAt(doc.lineCount - 1).range.end)), 1000);
		const proposal = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Flip is editing ${where}`, cancellable: true }, async (progress, token) => {
			const abort = new AbortController();
			const sub = token.onCancellationRequested(() => abort.abort());
			try {
				const res = await chat({
					endpoint, model, temperature, numCtx: contextWindow, signal: abort.signal,
					messages: [{ role: 'system', content: EDIT_SYSTEM }, { role: 'user', content: editPrompt(instruction, original, fenceLanguage(doc) || doc.languageId, name, before, after) }],
					onUpdate: answer => progress.report({ message: `${answer.split('\n').length} lines · ${model}` }),
				});
				if (res.truncated) {
					vscode.window.showWarningMessage('Flip reached the token limit. Select a smaller section to edit.');
					return undefined;
				}
				return stripFences(res.answer, original);
			} catch (e) {
				if (!abort.signal.aborted) {
					vscode.window.showErrorMessage(e instanceof OllamaError ? e.message : `Flip's edit failed: ${e.message}`);
				}
				return undefined;
			} finally {
				sub.dispose();
			}
		});
		if (proposal === undefined) {
			return;
		}
		if (!proposal.trim() || proposal === original) {
			vscode.window.showInformationMessage(proposal.trim() ? 'Flip suggests no change.' : 'Flip returned no code.');
			return;
		}
		const id = ++counter;
		const text = doc.getText();
		const start = doc.offsetAt(range.start);
		const end = doc.offsetAt(range.end);
		const left = vscode.Uri.from({ scheme: SCHEME, path: `/${id}/original/${name}` });
		const right = vscode.Uri.from({ scheme: SCHEME, path: `/${id}/flip/${name}` });
		proposals.docs.set(left.toString(), text);
		proposals.docs.set(right.toString(), text.slice(0, start) + proposal + text.slice(end));
		await vscode.commands.executeCommand('vscode.diff', left, right, `${name} ↔ Flip's Edit`, { preview: true });
		const loss = editLossWarning(original, proposal, instruction, where);
		const choice = await (loss ? vscode.window.showWarningMessage(loss, 'Accept', 'Reject') : vscode.window.showInformationMessage(`Apply Flip's edit to ${where}?`, 'Accept', 'Reject'));
		await closeDiff(right);
		proposals.docs.delete(left.toString());
		proposals.docs.delete(right.toString());
		if (choice !== 'Accept') {
			return;
		}
		if (doc.isClosed || doc.version !== version) {
			vscode.window.showWarningMessage(`${name} changed after Flip made the edit, so it was not applied. Run Edit with Flip again.`);
			return;
		}
		const edit = new vscode.WorkspaceEdit();
		edit.replace(doc.uri, range, proposal);
		if (await vscode.workspace.applyEdit(edit)) {
			// Select the inserted text by lines, not offsets: a CRLF document stores each \n of the proposal as two characters.
			const lines = proposal.split('\n');
			const last = new vscode.Position(range.start.line + lines.length - 1, (lines.length === 1 ? range.start.character : 0) + lines[lines.length - 1].length);
			await vscode.window.showTextDocument(doc, { selection: new vscode.Range(range.start, last) });
		}
	};

	context.subscriptions.push(
		vscode.workspace.registerTextDocumentContentProvider(SCHEME, proposals),
		vscode.commands.registerCommand('siliconStudio.ai.editSelection', editSelection),
	);
}
