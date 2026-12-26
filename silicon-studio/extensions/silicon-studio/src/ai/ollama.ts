/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — the Ollama client Flip talks to: model list, model choice and streaming chat
 *  (POST /api/chat, NDJSON). No vscode import, so Node scripts and tests can load it from out/.
 *--------------------------------------------------------------------------------------------*/

import { BOLT, CORE } from './tapeout';

export interface ModelInfo {
	name: string;
	/** bytes on disk */
	size: number;
	family: string;
	parameterSize: string;
	quantization: string;
}

export interface ChatMessage {
	role: 'system' | 'user' | 'assistant';
	content: string;
}

export interface ChatStats {
	truncated?: boolean;
	evalCount?: number;
	/** generated tokens per second */
	tokensPerSecond?: number;
}

export class OllamaError extends Error {
	constructor(readonly kind: 'offline' | 'model' | 'other', message: string) {
		super(message);
	}
}

/** Flip's own model: Qwen3-1.7B fine-tuned for Silicon Studio, shipped in models/flip and installed with `ollama create`. */
export const FLIP_MODEL = BOLT;

/** Preferred chat models when none is configured, in order (prefixes of the model name). */
export const MODEL_PREFERENCE = [FLIP_MODEL, CORE, 'tapeout', 'qwen3:4b-instruct', 'qwen3', 'qwen2.5-coder', 'llama3.1', 'llama3.2', 'mistral', 'phi3'];
export const DEFAULT_PULL = 'qwen3:4b-instruct';

const base = (endpoint: string) => endpoint.replace(/\/+$/, '');

/** host[:port] of an endpoint that is not this computer (loopback), else ''. Flip only says "on-device" when it is. */
export function remoteHost(endpoint: string): string {
	let host: string;
	try {
		host = new URL(endpoint).host;
	} catch {
		return endpoint;
	}
	return /^(localhost|127(\.\d+){3}|\[::1\])(:\d+)?$/i.test(host) ? '' : host || endpoint;
}

export function isEmbeddingModel(name: string, families: readonly string[] = []): boolean {
	return [name, ...families].some(s => /embed|bert/i.test(s));
}

/** The configured model when installed (a bare name matches name:latest); else the first preferred one; else the first. */
export function pickModel(installed: readonly string[], configured?: string): string | undefined {
	const c = configured?.trim();
	if (c) {
		const hit = installed.find(n => n === c || n === `${c}:latest`);
		if (hit) {
			return hit;
		}
	}
	for (const prefix of MODEL_PREFERENCE) {
		const hit = installed.find(n => n.startsWith(prefix));
		if (hit) {
			return hit;
		}
	}
	return installed[0];
}

/** Splits a byte stream of newline-delimited JSON into objects; keeps a partial last line until more arrives. */
export class NdjsonDecoder {
	private rest = '';

	push(text: string): unknown[] {
		const lines = (this.rest + text).split('\n');
		this.rest = lines.pop() ?? '';
		return lines.flatMap(parseLine);
	}

	end(): unknown[] {
		const last = parseLine(this.rest);
		this.rest = '';
		return last;
	}
}

function parseLine(line: string): unknown[] {
	const t = line.trim();
	if (!t) {
		return [];
	}
	try {
		return [JSON.parse(t)];
	} catch {
		return [];
	}
}

/** Separates reasoning (`<think>…</think>`, possibly still open while streaming) from the answer. */
export function splitThinking(content: string): { answer: string; thinking: string; open: boolean } {
	const thinking: string[] = [];
	let answer = '';
	let rest = content;
	let open = false;
	for (; ;) {
		const start = rest.indexOf('<think>');
		if (start < 0) {
			answer += rest;
			break;
		}
		answer += rest.slice(0, start);
		const end = rest.indexOf('</think>', start + 7);
		if (end < 0) {
			thinking.push(rest.slice(start + 7));
			open = true;
			break;
		}
		thinking.push(rest.slice(start + 7, end));
		rest = rest.slice(end + 8);
	}
	// A model that starts its answer with a bare </think> (the opening tag was in the prompt template).
	const orphan = answer.indexOf('</think>');
	if (orphan >= 0) {
		thinking.unshift(answer.slice(0, orphan));
		answer = answer.slice(orphan + 8);
	}
	// Drop leading blank lines only: the first line's indentation is part of the answer (Edit with Flip keeps it).
	return { answer: answer.replace(/^\s*\n/, ''), thinking: thinking.join('\n').trim(), open };
}

/** fetch() itself failed (no HTTP answer): the server is down, unreachable or the URL is wrong. */
function describe(e: any, endpoint: string): OllamaError {
	if (e instanceof OllamaError) {
		return e;
	}
	const code = e?.name === 'TimeoutError' ? 'timeout' : e?.cause?.code ?? e?.cause?.errors?.[0]?.code ?? e?.cause?.message;
	return new OllamaError('offline', `Ollama isn't answering at ${endpoint}${code ? ` (${code})` : ''}.`);
}

function httpError(status: number, body: string, model?: string): OllamaError {
	let msg = body;
	try {
		msg = JSON.parse(body).error ?? body;
	} catch {
		// plain text
	}
	if (/not found/i.test(msg) && model) {
		return new OllamaError('model', `The model ${model} isn't installed. Run: ollama pull ${model}`);
	}
	return new OllamaError('other', `Ollama answered HTTP ${status}${msg ? `: ${msg}` : ''}`);
}

/** Installed chat models (embedding models left out), as GET /api/tags lists them. */
export async function listModels(endpoint: string, timeoutMs = 2000): Promise<ModelInfo[]> {
	let res: Response;
	try {
		res = await fetch(`${base(endpoint)}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
	} catch (e) {
		throw describe(e, endpoint);
	}
	if (!res.ok) {
		throw httpError(res.status, await res.text());
	}
	const json = await res.json() as { models?: { name?: string; size?: number; details?: { family?: string; families?: string[]; parameter_size?: string; quantization_level?: string } }[] };
	return (json.models ?? []).flatMap(m => {
		const name = String(m.name ?? '');
		const d = m.details ?? {};
		return name && !isEmbeddingModel(name, [d.family ?? '', ...(d.families ?? [])])
			? [{ name, size: Number(m.size) || 0, family: d.family ?? '', parameterSize: d.parameter_size ?? '', quantization: d.quantization_level ?? '' }]
			: [];
	});
}

export interface ChatRequest {
	endpoint: string;
	model: string;
	messages: ChatMessage[];
	temperature?: number;
	numCtx?: number;
	signal?: AbortSignal;
	/** Gives up when Ollama sends nothing for this long (default 2 min: loading a large model and its prompt). */
	idleMs?: number;
	/** Called with the whole reply so far (answer without reasoning, and the reasoning) after each chunk. */
	onUpdate?: (answer: string, thinking: string) => void;
}

/** Streams a chat completion; resolves with the answer, the reasoning and speed. Throws OllamaError (or AbortError). */
export async function chat(req: ChatRequest): Promise<{ answer: string; thinking: string } & ChatStats> {
	// A server that accepts the connection and then hangs must not leave Flip thinking forever.
	const idle = new AbortController();
	const idleMs = req.idleMs ?? 120000;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const arm = () => {
		clearTimeout(timer);
		timer = setTimeout(() => idle.abort(), idleMs);
	};
	arm();
	try {
		return await stream({ ...req, signal: req.signal ? AbortSignal.any([req.signal, idle.signal]) : idle.signal }, arm);
	} catch (e) {
		if (idle.signal.aborted && !req.signal?.aborted) {
			throw new OllamaError('other', `Ollama stopped answering (nothing for ${Math.round(idleMs / 1000)} s). Try again, or restart Ollama.`);
		}
		throw e;
	} finally {
		clearTimeout(timer);
	}
}

async function stream(req: ChatRequest, alive: () => void): Promise<{ answer: string; thinking: string } & ChatStats> {
	let res: Response;
	try {
		res = await fetch(`${base(req.endpoint)}/api/chat`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				model: req.model,
				messages: req.messages,
				stream: true,
				options: { temperature: req.temperature, num_ctx: req.numCtx, num_predict: [FLIP_MODEL, CORE, 'tapeout'].includes(req.model.split(':')[0]) ? 2048 : undefined },
			}),
			signal: req.signal,
		});
	} catch (e) {
		if (e?.name === 'AbortError') {
			throw e;
		}
		throw describe(e, req.endpoint);
	}
	if (!res.ok || !res.body) {
		throw httpError(res.status, await res.text(), req.model);
	}
	const decoder = new NdjsonDecoder();
	const utf8 = new TextDecoder();
	let content = '';
	let reasoning = '';
	const stats: ChatStats = {};
	const take = (objs: unknown[]) => {
		for (const o of objs as { message?: { content?: string; thinking?: string }; error?: string; done?: boolean; done_reason?: string; eval_count?: number; eval_duration?: number }[]) {
			if (o.error) {
				throw httpError(500, JSON.stringify({ error: o.error }), req.model);
			}
			content += o.message?.content ?? '';
			reasoning += o.message?.thinking ?? '';
			if (o.done) {
				if (o.done_reason === 'length') {
					stats.truncated = true;
				}
				stats.evalCount = o.eval_count;
				stats.tokensPerSecond = o.eval_count && o.eval_duration ? o.eval_count / (o.eval_duration / 1e9) : undefined;
			}
		}
		if (objs.length) {
			const s = splitThinking(content);
			req.onUpdate?.(s.answer, [reasoning, s.thinking].filter(Boolean).join('\n'));
		}
	};
	for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
		alive();
		take(decoder.push(utf8.decode(chunk, { stream: true })));
	}
	take(decoder.push(utf8.decode()));
	take(decoder.end());
	const s = splitThinking(content);
	return { answer: s.answer, thinking: [reasoning, s.thinking].filter(Boolean).join('\n'), ...stats };
}
