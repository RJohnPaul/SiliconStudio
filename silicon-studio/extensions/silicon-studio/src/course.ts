import type { RunRecord } from './engine';

export interface Lesson {
	id: string;
	chapter: number;
	chapterTitle: string;
	title: string;
	objective: string;
	goal: 'sim' | 'synth' | 'equiv' | 'pnr' | 'drc';
	goalText: string;
	rtl: string;
}

export function passedLesson(goal: Lesson['goal'], run: Pick<RunRecord, 'kind' | 'status' | 'metrics'>): boolean {
	if (run.kind !== (goal === 'drc' ? 'verify' : goal) || run.status !== 'passed') {
		return false;
	}
	const metrics = run.metrics;
	switch (goal) {
		case 'sim': return (metrics?.golden as { matched?: boolean } | undefined)?.matched === true;
		case 'pnr': return (metrics?.stages as { gds?: { status: string } } | undefined)?.gds?.status === 'passed';
		case 'drc': {
			const checks = (metrics?.checks as { name: string; status: string }[] | undefined)?.filter(c => c.name === 'DRC');
			return !!checks?.length && checks.every(c => c.status === 'passed');
		}
		default: return true;
	}
}
