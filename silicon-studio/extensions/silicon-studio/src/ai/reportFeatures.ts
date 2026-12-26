// Shared by the offline trainer and Flip. Binary features keep repeated words from dominating.
export function reportFeatures(text: string): string[] {
	const words = text.toLowerCase().match(/[a-z][a-z0-9]*/g) ?? [];
	const features = new Set<string>();
	for (let i = 0; i < words.length; i++) {
		features.add(words[i]);
		if (i) {
			features.add(words[i - 1] + ' ' + words[i]);
		}
	}
	return [...features];
}
