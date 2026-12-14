// Shared by the offline trainer and Flip. Binary features keep repeated words from dominating.
export function reportFeatures(text: string): string[] {
	const words = text.toLowerCase().match(/[a-z][a-z0-9]*/g) ?? [];
	return [...new Set(words.flatMap((w, i) => i ? [w, words[i - 1] + ' ' + w] : [w]))];
}
