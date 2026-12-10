import { MONTHS, parse } from './dates';

/** Een volle werkdag is 8 uur, opgeslagen in minuten. */
export const NORM = 480;

export interface Entry {
  id: string;
  date: string;
  minutes: number;
  projectId: string | null;
  isLoose: boolean;
  note: string; // werkzaamheden; bij een losse klus de verplichte omschrijving
  materials: string; // een materiaal per regel
}
export interface DayOff {
  date: string;
  minutes: number; // 480 = hele dag, 240 = halve dag
}
export interface HProject {
  id: string;
  name: string;
  number: string;
  status: string;
  kind: 'project' | 'klus';
  selectable: boolean;
}
export interface WeekRow {
  weekStart: string;
  status: 'open' | 'ingediend';
  submittedAt: string | null;
}

/** 7,5 uur, 6,25 uur, enzovoort */
export function hrs(minutes: number): string {
  return (minutes / 60).toLocaleString('nl-NL', { maximumFractionDigits: 2 });
}

export type DayState = 'off' | 'ok' | 'over' | 'part' | 'none';

export function dayState(worked: number, off: number): DayState {
  const t = worked + off;
  if (off >= NORM && worked === 0) return 'off';
  if (t >= NORM) return t > NORM ? 'over' : 'ok';
  return t > 0 ? 'part' : 'none';
}
export function isComplete(s: DayState): boolean {
  return s === 'off' || s === 'ok' || s === 'over';
}

/** "17 november" */
export function fmtDay(s: string): string {
  const d = parse(s);
  return d.getDate() + ' ' + MONTHS[d.getMonth()];
}

/** Vertaalt technische meldingen van de database naar begrijpelijke taal. */
export function friendlyError(msg: string): string {
  if (msg.includes('row-level security')) return 'Dit kan niet worden opgeslagen. Is deze week al ingediend?';
  if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) return 'Geen verbinding. Probeer het opnieuw.';
  return msg;
}
