import { createHash } from 'crypto';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';

export const BOLT = 'tapeout-bolt';
export const CORE = 'tapeout-core';
export const coreBase = 'https://github.com/RJohnPaul/SiliconStudio/releases/download/v1.141.7/';
export const parts = ['Tapeout-Core-Q4_K_M.gguf.01', 'Tapeout-Core-Q4_K_M.gguf.02'];
export const digest = '7332eb4a66ffb9258cd7ad0c5e0300fae794c1f4ccc798a4ccce2938453e923d';

export async function downloadCore(file: string, signal: AbortSignal, progress: (bytes: number) => void, get = fetch): Promise<void> {
	const hash = createHash('sha256');
	const output = await fs.promises.open(file, 'wx');
	let bytes = 0;
	try {
		for (const part of parts) {
			const response = await get(coreBase + part, { signal });
			if (!response.ok || !response.body) {
				throw new Error('Core download failed (' + response.status + ')');
			}
			const reader = response.body.getReader();
			while (true) {
				const { done, value } = await reader.read();
				if (done) {
					break;
				}
				bytes += value.byteLength;
				if (bytes > 3000000000) {
					throw new Error('Unexpected Core download size');
				}
				hash.update(value);
				await output.writeFile(value);
				progress(bytes);
			}
		}
		if (hash.digest('hex') !== digest) {
			throw new Error('Core checksum mismatch. Installation cancelled.');
		}
	} finally {
		await output.close();
	}
}

export async function installTapeout(name: typeof CORE | typeof BOLT, bundle: string, storage: string, endpoint: string, signal: AbortSignal, progress: (bytes: number) => void) {
	let temp: string | undefined;
	try {
		if (name === CORE) {
			await fs.promises.mkdir(storage, { recursive: true });
			temp = await fs.promises.mkdtemp(path.join(storage, 'core-'));
			await downloadCore(path.join(temp, 'tapeout-core.gguf'), signal, progress);
			await fs.promises.copyFile(path.join(bundle, '..', '..', 'resources', 'tapeout', 'Core.Modelfile'), path.join(temp, 'Modelfile'));
		}
		const bin = process.platform === 'darwin' ? ['/usr/local/bin/ollama', '/opt/homebrew/bin/ollama', '/Applications/Ollama.app/Contents/Resources/ollama'].find(f => fs.existsSync(f)) : undefined;
		await promisify(execFile)(bin ?? 'ollama', ['create', name, '-f', 'Modelfile'], {
			cwd: temp ?? bundle, signal, env: { ...process.env, OLLAMA_HOST: endpoint }, maxBuffer: 16 * 1024 * 1024,
		});
	} finally {
		if (temp) {
			await fs.promises.rm(temp, { recursive: true, force: true });
		}
	}
}
