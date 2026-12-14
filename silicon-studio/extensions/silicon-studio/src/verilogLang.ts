/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Verilog/SystemVerilog language intelligence: outline, workspace symbols, go to definition,
 *  references, highlights, rename, hover, completion, signature help, port-direction inlay hints and the
 *  module code lenses (Simulate, Synthesize, Schematic, Set as Top, Ask Flip). The parsing and every query
 *  live in verilogIndex.ts (pure, tested); this file only feeds it documents and converts positions.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { rtlSources, testbenchSources } from './project';
import type { StudioServices } from './services';
import * as V from './verilogIndex';

const LANGUAGES = ['verilog', 'systemverilog'];
const SELECTOR: vscode.DocumentFilter[] = LANGUAGES.flatMap(language => ['file', 'untitled'].map(scheme => ({ language, scheme })));
const GLOB = '**/*.{v,sv,vh,svh}';
const EXCLUDE = '{**/.silicon/**,**/node_modules/**,**/exports/**}';
/** EXCLUDE for watcher events and closed documents: run snapshots in .silicon must never join the index (rename would edit them). */
const excluded = (u: vscode.Uri) => /\/(\.silicon|node_modules|exports)\//.test(u.path);
const MAX_FILES = 3000;
/** Larger files are usually generated netlists: not worth indexing. */
const MAX_BYTES = 4 * 1024 * 1024;
const FLIP_CONTEXT_CHARS = 12000;

const isHdl = (d: vscode.TextDocument) => LANGUAGES.includes(d.languageId) && (d.uri.scheme === 'file' || d.uri.scheme === 'untitled');

/** Parsed files by URI string: open documents by version, the rest of the workspace loaded lazily from disk. */
class VerilogIndex {
	private readonly files = new Map<string, V.FileIndex>();
	private readonly versions = new Map<string, number>();
	private loading: Promise<void> | undefined;

	constructor(private readonly services: StudioServices) { }

	/** The index of an open document, re-parsed when its version changed. */
	doc(d: vscode.TextDocument): V.FileIndex {
		const key = d.uri.toString();
		let fi = this.files.get(key);
		if (!fi || this.versions.get(key) !== d.version) {
			fi = V.parse(d.getText());
			this.files.set(key, fi);
			this.versions.set(key, d.version);
		}
		return fi;
	}

	/** Every indexed file, with open documents up to date. */
	async all(): Promise<V.Files> {
		this.loading ??= this.load();
		await this.loading;
		for (const d of vscode.workspace.textDocuments) {
			if (isHdl(d)) {
				this.doc(d);
			}
		}
		return this.files;
	}

	get loaded(): boolean {
		return this.loading !== undefined;
	}

	/** Indexes project sources (they may sit outside the workspace) not seen yet. */
	async addProjectSources(): Promise<void> {
		const project = this.services.store()?.project;
		if (!project) {
			return;
		}
		const files = [...rtlSources(project.root, project.config), ...testbenchSources(project.root, project.config)].map(f => vscode.Uri.file(project.abs(f)));
		await Promise.all(files.filter(u => !this.files.has(u.toString())).map(u => this.read(u)));
	}

	/** (Re)reads a file from disk unless it is open in an editor. */
	async read(uri: vscode.Uri): Promise<void> {
		const key = uri.toString();
		if (vscode.workspace.textDocuments.some(d => d.uri.toString() === key)) {
			return;
		}
		try {
			if ((await vscode.workspace.fs.stat(uri)).size > MAX_BYTES) {
				return;
			}
			const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
			this.files.set(key, V.parse(text));
			this.versions.set(key, -1);
		} catch {
			this.remove(uri);
		}
	}

	remove(uri: vscode.Uri): void {
		this.files.delete(uri.toString());
		this.versions.delete(uri.toString());
	}

	private async load(): Promise<void> {
		const uris = await vscode.workspace.findFiles(GLOB, EXCLUDE, MAX_FILES);
		await Promise.all(uris.map(u => this.read(u)));
		await this.addProjectSources();
	}
}

const position = (fi: V.FileIndex, offset: number) => {
	const p = V.positionOf(fi, offset);
	return new vscode.Position(p.line, p.character);
};
const range = (fi: V.FileIndex, start: number, end: number) => new vscode.Range(position(fi, start), position(fi, end));
const location = (files: V.Files, l: V.Loc) => new vscode.Location(vscode.Uri.parse(l.key), range(files.get(l.key)!, l.start, l.end));

function outline(fi: V.FileIndex): vscode.DocumentSymbol[] {
	const S = vscode.SymbolKind;
	const sym = (name: string, detail: string, kind: vscode.SymbolKind, from: number, to: number, selStart = from, selEnd = to) =>
		new vscode.DocumentSymbol(name || '?', detail, kind, range(fi, from, Math.max(to, selEnd)), range(fi, selStart, selEnd));
	const declDetail = (d: V.Decl) => [d.direction, d.type, d.width, d.dims, d.value !== undefined && d.kind !== 'signal' ? `= ${d.value}` : ''].filter(Boolean).join(' ');
	const declSym = (d: V.Decl) => sym(d.name, declDetail(d),
		d.kind === 'port' ? S.Field : d.kind === 'parameter' || d.kind === 'localparam' ? S.Constant : d.kind === 'enum' ? S.EnumMember : d.kind === 'typedef' ? S.TypeParameter : S.Variable, d.start, d.end);
	return fi.modules.map(m => {
		const s = sym(m.name, m.kind === 'module' ? `${m.ports.length} ports` : m.kind, m.kind === 'interface' ? S.Interface : m.kind === 'package' ? S.Package : S.Module, m.from, m.to, m.start, m.end);
		const portNames = new Set(m.ports.map(p => p.name));
		s.children = [
			...m.params.map(declSym),
			...m.ports.map(declSym),
			...m.decls.filter(d => !(d.direction && portNames.has(d.name))).map(declSym),
			...m.instances.map(x => sym(x.name, x.type, S.Object, x.typeStart, x.to, x.start, x.end)),
			...m.blocks.map(b => sym(b.name ? `${b.label} : ${b.name}` : b.label, '', S.Event, b.from, b.to, b.from, b.from + b.kind.length)),
			...m.functions.map(f => {
				const fs_ = sym(f.name, f.kind, f.kind === 'task' ? S.Method : S.Function, f.from, f.to, f.start, f.end);
				fs_.children = f.decls.map(declSym);
				return fs_;
			}),
			...m.generates.map(g => sym(g.name, 'generate', S.Namespace, g.from, g.to, g.start, g.end)),
		];
		return s;
	});
}

/** Loose subsequence match, as VS Code filters workspace symbols itself. */
const matches = (query: string, name: string) => {
	let i = 0;
	const q = query.toLowerCase();
	for (const c of name.toLowerCase()) {
		if (c === q[i]) {
			i++;
		}
	}
	return i === q.length;
};

function includeTarget(files: V.Files, doc: vscode.TextDocument, inc: string, services: StudioServices): vscode.Uri | undefined {
	const dirs: string[] = [];
	if (doc.uri.scheme === 'file') {
		dirs.push(path.dirname(doc.uri.fsPath));
	}
	const project = services.store()?.project;
	if (project) {
		dirs.push(...(project.config.includeDirs ?? []).map(d => path.resolve(project.root, d)), project.root);
	}
	for (const d of dirs) {
		const f = path.resolve(d, inc);
		if (fs.existsSync(f)) {
			return vscode.Uri.file(f);
		}
	}
	const tail = '/' + inc.replace(/\\/g, '/');
	const key = [...files.keys()].find(k => vscode.Uri.parse(k).path.endsWith(tail));
	return key ? vscode.Uri.parse(key) : undefined;
}

const COMPLETION_KINDS: Record<V.ItemKind, vscode.CompletionItemKind> = {
	signal: vscode.CompletionItemKind.Variable,
	port: vscode.CompletionItemKind.Field,
	parameter: vscode.CompletionItemKind.Constant,
	module: vscode.CompletionItemKind.Module,
	system: vscode.CompletionItemKind.Function,
	macro: vscode.CompletionItemKind.Constant,
	directive: vscode.CompletionItemKind.Keyword,
	function: vscode.CompletionItemKind.Function,
	instance: vscode.CompletionItemKind.Reference,
	enum: vscode.CompletionItemKind.EnumMember,
	typedef: vscode.CompletionItemKind.TypeParameter,
};

/** Registers symbols, navigation, hovers, completion and code lenses for Verilog and SystemVerilog. */
export function registerVerilogLanguage(services: StudioServices): void {
	const index = new VerilogIndex(services);
	const subs = services.context.subscriptions;
	const code = (doc: vscode.TextDocument, text: string) => new vscode.MarkdownString().appendCodeblock(text, doc.languageId);
	/** Files plus the key and offset of a position. */
	const at = async (doc: vscode.TextDocument, pos: vscode.Position) => ({ files: await index.all(), key: doc.uri.toString(), offset: doc.offsetAt(pos) });

	subs.push(vscode.commands.registerCommand('siliconStudio.signalMap', async (uri?: vscode.Uri, start?: number) => {
		const editor = vscode.window.activeTextEditor;
		if (!editor || !isHdl(editor.document) || (uri && uri.toString() !== editor.document.uri.toString())) {
			return vscode.window.showInformationMessage('Open a Verilog or SystemVerilog file to browse its signals.');
		}
		const doc = editor.document;
		const fi = index.doc(doc);
		const modules = fi.modules.filter(m => m.kind === 'module' && (start === undefined || m.start === start));
		if (!modules.length) {
			return vscode.window.showInformationMessage('No matching module in the active file.');
		}
		type Entry = vscode.QuickPickItem & { decl?: V.Decl; copy?: V.Module };
		const picker = vscode.window.createQuickPick<Entry>();
		picker.title = 'Signal Map';
		picker.placeholder = 'Search by signal, module, direction or width';
		picker.matchOnDescription = true;
		const items: Entry[] = [];
		for (const m of modules) {
			items.push({ label: m.name, kind: vscode.QuickPickItemKind.Separator });
			items.push({ label: '$(copy) Copy instance', description: m.name, copy: m });
			for (const d of V.moduleSignals(m)) {
				const icon = d.direction === 'input' ? 'arrow-right' : d.direction === 'output' ? 'arrow-left' : d.direction ? 'arrow-both' : 'symbol-variable';
				items.push({ label: `$(${icon}) ${d.name}`, description: [m.name, d.direction || 'internal', d.type, d.width, d.dims].filter(Boolean).join('  '), decl: d });
			}
		}
		picker.items = items;
		const previous = editor.visibleRanges[0];
		let jumped = false;
		const changes = vscode.workspace.onDidChangeTextDocument(e => {
			if (e.document === doc && e.contentChanges.length) {
				picker.hide();
			}
		});
		picker.onDidChangeActive(([item]) => {
			const d = item?.decl;
			if (d) {
				editor.revealRange(range(fi, d.start, d.end), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
			}
		});
		picker.onDidAccept(async () => {
			const item = picker.selectedItems[0];
			if (item?.decl) {
				const r = range(fi, item.decl.start, item.decl.end);
				editor.selection = new vscode.Selection(r.start, r.end);
				editor.revealRange(r);
				jumped = true;
			}
			picker.hide();
			if (item?.copy) {
				await vscode.env.clipboard.writeText(V.instanceSnippet(item.copy, true));
				vscode.window.setStatusBarMessage(`Copied ${item.copy.name} instance`, 2500);
			}
		});
		picker.onDidHide(() => {
			changes.dispose();
			picker.dispose();
			if (!jumped && previous && !doc.isClosed) {
				editor.revealRange(previous, vscode.TextEditorRevealType.AtTop);
			}
		});
		picker.show();
		return undefined;
	}));

	// keep the index current: open documents re-parse lazily by version, plus a debounced parse while typing
	let typing: ReturnType<typeof setTimeout> | undefined;
	const watcher = vscode.workspace.createFileSystemWatcher(GLOB);
	subs.push(
		watcher,
		watcher.onDidCreate(u => index.loaded && !excluded(u) && index.read(u)),
		watcher.onDidChange(u => index.loaded && !excluded(u) && index.read(u)),
		watcher.onDidDelete(u => index.remove(u)),
		vscode.workspace.onDidChangeTextDocument(e => {
			if (isHdl(e.document) && e.contentChanges.length) {
				clearTimeout(typing);
				typing = setTimeout(() => index.doc(e.document), 300);
			}
		}),
		vscode.workspace.onDidCloseTextDocument(d => {
			if (isHdl(d)) {
				index.remove(d.uri);
				if (d.uri.scheme === 'file' && index.loaded && !excluded(d.uri)) {
					index.read(d.uri);
				}
			}
		}),
		services.onDidChange(() => index.loaded && index.addProjectSources()),
		{ dispose: () => clearTimeout(typing) },
	);

	subs.push(vscode.languages.registerDocumentSymbolProvider(SELECTOR, {
		provideDocumentSymbols: doc => outline(index.doc(doc)),
	}, { label: 'Verilog' }));

	subs.push(vscode.languages.registerWorkspaceSymbolProvider({
		provideWorkspaceSymbols: async query => {
			const files = await index.all();
			const out: vscode.SymbolInformation[] = [];
			for (const [key, fi] of files) {
				const uri = vscode.Uri.parse(key);
				const container = vscode.workspace.asRelativePath(uri);
				for (const m of fi.modules) {
					if (matches(query, m.name)) {
						out.push(new vscode.SymbolInformation(m.name, m.kind === 'interface' ? vscode.SymbolKind.Interface : m.kind === 'package' ? vscode.SymbolKind.Package : vscode.SymbolKind.Module, container, new vscode.Location(uri, range(fi, m.start, m.end))));
					}
				}
				for (const x of fi.macros) {
					if (matches(query, x.name)) {
						out.push(new vscode.SymbolInformation('`' + x.name, vscode.SymbolKind.Constant, container, new vscode.Location(uri, range(fi, x.start, x.end))));
					}
				}
			}
			return out;
		},
	}));

	subs.push(vscode.languages.registerDefinitionProvider(SELECTOR, {
		provideDefinition: async (doc, pos) => {
			const { files, key, offset } = await at(doc, pos);
			const inc = files.get(key)?.includes.find(x => offset >= x.start && offset <= x.end);
			if (inc) {
				const uri = includeTarget(files, doc, inc.path, services);
				return uri ? new vscode.Location(uri, new vscode.Position(0, 0)) : undefined;
			}
			return V.definitionAt(files, key, offset).map(l => location(files, l));
		},
	}));

	subs.push(vscode.languages.registerReferenceProvider(SELECTOR, {
		provideReferences: async (doc, pos, ctx) => {
			const { files, key, offset } = await at(doc, pos);
			return V.referencesAt(files, key, offset, ctx.includeDeclaration)?.map(l => location(files, l));
		},
	}));

	subs.push(vscode.languages.registerDocumentHighlightProvider(SELECTOR, {
		provideDocumentHighlights: async (doc, pos) => {
			const { files, key, offset } = await at(doc, pos);
			const fi = files.get(key)!;
			const decl = V.definitionAt(files, key, offset).find(l => l.key === key);
			return V.referencesAt(files, key, offset, true)?.filter(l => l.key === key).map(l =>
				new vscode.DocumentHighlight(range(fi, l.start, l.end), l.start === decl?.start ? vscode.DocumentHighlightKind.Write : vscode.DocumentHighlightKind.Read));
		},
	}));

	subs.push(vscode.languages.registerRenameProvider(SELECTOR, {
		prepareRename: async (doc, pos) => {
			const { files, key, offset } = await at(doc, pos);
			const r = V.prepareRenameAt(files, key, offset);
			if ('error' in r) {
				throw new Error(r.error);
			}
			return { range: range(files.get(key)!, r.start, r.end), placeholder: r.placeholder };
		},
		provideRenameEdits: async (doc, pos, newName) => {
			const { files, key, offset } = await at(doc, pos);
			const r = V.renameAt(files, key, offset, newName);
			if ('error' in r) {
				throw new Error(r.error);
			}
			const edit = new vscode.WorkspaceEdit();
			for (const e of r.edits) {
				edit.replace(vscode.Uri.parse(e.key), range(files.get(e.key)!, e.start, e.end), e.text);
			}
			return edit;
		},
	}));

	subs.push(vscode.languages.registerHoverProvider(SELECTOR, {
		provideHover: async (doc, pos) => {
			const { files, key, offset } = await at(doc, pos);
			const h = V.hoverAt(files, key, offset);
			if (!h) {
				return undefined;
			}
			const md = h.code ? code(doc, h.code) : new vscode.MarkdownString();
			if (h.text) {
				md.appendMarkdown((h.code ? '\n\n' : '') + h.text);
			}
			if (h.key && h.key !== key) {
				md.appendMarkdown(`\n\n_${vscode.workspace.asRelativePath(vscode.Uri.parse(h.key))}_`);
			}
			const fi = files.get(key)!;
			const ti = V.tokenAt(fi, offset);
			return new vscode.Hover(md, ti >= 0 ? range(fi, fi.tokens[ti].s, fi.tokens[ti].e) : undefined);
		},
	}));

	subs.push(vscode.languages.registerCompletionItemProvider(SELECTOR, {
		provideCompletionItems: async (doc, pos) => {
			const { files, key, offset } = await at(doc, pos);
			const prefix = doc.lineAt(pos.line).text.slice(0, pos.character);
			// `$` and `` ` `` alone are not part of a word yet: replace them explicitly
			const lead = /[$`][\w$]*$/.exec(prefix)?.[0];
			const leadRange = lead ? new vscode.Range(pos.translate(0, -lead.length), pos) : undefined;
			return V.completionsAt(files, key, offset).map(c => {
				const item = new vscode.CompletionItem(c.label, COMPLETION_KINDS[c.kind]);
				item.detail = c.detail;
				item.sortText = c.sort ? c.sort + c.label : undefined;
				if (c.insert !== undefined) {
					item.insertText = c.snippet ? new vscode.SnippetString(c.insert) : c.insert;
				}
				if (c.doc) {
					item.documentation = code(doc, c.doc);
				}
				if (leadRange && (c.kind === 'system' || c.kind === 'macro' || c.kind === 'directive')) {
					item.range = leadRange;
				}
				return item;
			});
		},
	}, '.', '$', '`'));

	subs.push(vscode.languages.registerSignatureHelpProvider(SELECTOR, {
		provideSignatureHelp: async (doc, pos) => {
			const { files, key, offset } = await at(doc, pos);
			const s = V.signatureAt(files, key, offset);
			if (!s) {
				return undefined;
			}
			const info = new vscode.SignatureInformation(s.label);
			info.parameters = s.params.map(p => new vscode.ParameterInformation(p));
			const help = new vscode.SignatureHelp();
			help.signatures = [info];
			help.activeSignature = 0;
			help.activeParameter = s.active;
			return help;
		},
	}, { triggerCharacters: ['(', ','], retriggerCharacters: ['.'] }));

	subs.push(vscode.languages.registerInlayHintsProvider(SELECTOR, {
		provideInlayHints: async (doc, r) => {
			const files = await index.all();
			const key = doc.uri.toString();
			const fi = files.get(key)!;
			return V.portHints(files, key, doc.offsetAt(r.start), doc.offsetAt(r.end)).map(h => {
				const hint = new vscode.InlayHint(position(fi, h.offset), h.label, vscode.InlayHintKind.Parameter);
				hint.tooltip = h.tooltip;
				hint.paddingRight = true;
				return hint;
			});
		},
	}));

	// ---- code lenses above each module ----
	const lensesChanged = new vscode.EventEmitter<void>();
	let rtlFiles: Set<string> | undefined;
	subs.push(
		lensesChanged,
		services.onDidChange(() => {
			rtlFiles = undefined;
			lensesChanged.fire();
		}),
		vscode.workspace.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('siliconStudio.language.codeLens') || e.affectsConfiguration('siliconStudio.ai.enabled')) {
				lensesChanged.fire();
			}
		}),
	);
	subs.push(vscode.languages.registerCodeLensProvider(SELECTOR, {
		onDidChangeCodeLenses: lensesChanged.event,
		provideCodeLenses: doc => {
			if (!vscode.workspace.getConfiguration('siliconStudio.language').get<boolean>('codeLens', true)) {
				return [];
			}
			const fi = index.doc(doc);
			const project = services.store()?.project;
			if (project && !rtlFiles) {
				rtlFiles = new Set(rtlSources(project.root, project.config).map(f => path.resolve(project.abs(f))));
			}
			const flip = vscode.workspace.getConfiguration('siliconStudio.ai').get<boolean>('enabled', true);
			const inRtl = doc.uri.scheme === 'file' && !!rtlFiles?.has(path.resolve(doc.uri.fsPath));
			const lenses: vscode.CodeLens[] = [];
			for (const m of fi.modules.filter(x => x.kind === 'module')) {
				const line = new vscode.Range(position(fi, m.from), position(fi, m.from));
				const add = (title: string, command: string, args?: unknown[], tooltip?: string) => lenses.push(new vscode.CodeLens(line, { title, command, arguments: args, tooltip }));
				if (project && m.name === project.config.top && inRtl) {
					add('$(play) Simulate', 'siliconStudio.simulate', undefined, 'Run the project testbench');
					add('Synthesize', 'siliconStudio.synthesize', undefined, 'Synthesize the top module with Yosys');
					add('Schematic', 'siliconStudio.showSchematic', undefined, 'Open the schematic of the top module');
				} else if (project && m.name === project.config.testbench?.top) {
					add('$(play) Simulate', 'siliconStudio.simulate', undefined, 'Run this testbench');
				} else if (project && inRtl) {
					add('Set as Top', 'siliconStudio.selectTop', [m.name], `Make ${m.name} the project's top module`);
				}
				add(`$(circuit-board) ${m.ports.length} ports`, 'siliconStudio.signalMap', [doc.uri, m.start], 'Browse signals or copy a named instance');
				if (flip) {
					let source = fi.text.slice(m.from, m.to);
					if (source.length > FLIP_CONTEXT_CHARS) {
						source = source.slice(0, FLIP_CONTEXT_CHARS) + '\n// … (truncated)';
					}
					add('$(silicon-flip) Ask Flip', 'siliconStudio.ai.ask', [{
						prompt: `Explain what module ${m.name} does, its interface and anything risky.`,
						title: `Explain ${m.name}`,
						context: source,
					}], `Ask Flip to explain ${m.name}`);
				}
			}
			return lenses;
		},
	}));
}
