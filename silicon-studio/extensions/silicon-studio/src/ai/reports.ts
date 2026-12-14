import { reportFeatures } from './reportFeatures';
import { labels, weights } from './reportWeights';

const TIMING_QUESTION = /\b(timing|slack|fmax|wns|tns|critical path|(setup|hold) (time|violation|check)s?)\b/i;
const SIGNOFF_QUESTION = /\b(drc|lvs|sign-?off|tape[- ]?out|physical verification|corners?|netgen|klayout)\b/i;

type Report = Exclude<typeof labels[number], 'none'>;

/** Preserve explicit requests (including mixed timing and signoff questions). */
export function explicitReports(text: string): Report[] {
	const reports: Report[] = [];
	if (TIMING_QUESTION.test(text)) {
		reports.push('timing');
	}
	if (SIGNOFF_QUESTION.test(text)) {
		reports.push('signoff');
	}
	return reports;
}

export function reportsFor(text: string): Report[] {
	const explicit = explicitReports(text);
	if (explicit.length || text.length > 600 || text.includes('```')) {
		return explicit;
	}
	const scores = labels.map(() => 0);
	for (const f of reportFeatures(text)) {
		if (Object.hasOwn(weights, f)) {
			weights[f].forEach((w, i) => scores[i] += w);
		}
	}
	const best = Math.max(...scores);
	const label = labels[scores.indexOf(best)];
	const confidence = 1 / scores.reduce((sum, v) => sum + Math.exp(v - best), 0);
	return label !== 'none' && confidence >= 0.55 ? [label] : [];
}
