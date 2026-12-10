import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { addDays, mondayOf, todayISO } from './lib/dates';
import { friendlyError } from './lib/hours';
import type { DayOff, Entry, HProject, WeekRow } from './lib/hours';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

export const WEEKS_BACK = 10; // zo ver terug kan een medewerker bladeren
export const WEEKS_FWD = 1; // en zo ver vooruit

const mapEntry = (r: Row): Entry => ({
  id: r.id,
  date: r.work_date,
  minutes: r.minutes,
  projectId: r.project_id,
  isLoose: r.is_loose,
  note: r.note ?? '',
  materials: r.materials ?? '',
});
const mapOff = (r: Row): DayOff => ({ date: r.work_date, minutes: r.minutes });
const mapProject = (r: Row): HProject => ({
  id: r.id,
  name: r.name,
  number: r.number ?? '',
  status: r.status,
  kind: r.kind,
  selectable: !!r.selectable,
});
const mapWeek = (r: Row): WeekRow => ({ weekStart: r.week_start, status: r.status, submittedAt: r.submitted_at });

function fail(error: { message: string } | null): void {
  if (error) throw new Error(friendlyError(error.message));
}

/** Haalt de eigen uren op en bevat de acties van de medewerker. De database bepaalt wat mag. */
export function useMyHours(employeeId: string | null) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [off, setOff] = useState<DayOff[]>([]);
  const [weeks, setWeeks] = useState<WeekRow[]>([]);
  const [projects, setProjects] = useState<HProject[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    if (!employeeId) {
      setError('Er is geen medewerker aan dit account gekoppeld.');
      setStatus('error');
      return;
    }
    const thisWeek = mondayOf(todayISO());
    const from = addDays(thisWeek, -7 * WEEKS_BACK);
    const to = addDays(thisWeek, 7 * WEEKS_FWD + 4);
    const [p, e, o, w] = await Promise.all([
      supabase.from('hours_projects').select('*').order('name'),
      supabase.from('time_entries').select('*').gte('work_date', from).lte('work_date', to).order('created_at'),
      supabase.from('time_days_off').select('*').gte('work_date', from).lte('work_date', to),
      supabase.from('time_weeks').select('*').gte('week_start', from).lte('week_start', to),
    ]);
    const err = p.error?.message || e.error?.message || o.error?.message || w.error?.message;
    if (err) {
      setError(friendlyError(err));
      setStatus('error');
      return;
    }
    setError('');
    setProjects((p.data ?? []).map(mapProject));
    setEntries((e.data ?? []).map(mapEntry));
    setOff((o.data ?? []).map(mapOff));
    setWeeks((w.data ?? []).map(mapWeek));
    setStatus('ready');
  }, [employeeId]);

  useEffect(() => {
    reload();
    // Opnieuw laden als de medewerker terugkomt naar de app (bijvoorbeeld nadat kantoor een week heeft heropend).
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  const actions = useMemo(
    () => ({
      async saveEntry(e: Omit<Entry, 'id'> & { id?: string }): Promise<void> {
        const row = {
          employee_id: employeeId,
          work_date: e.date,
          minutes: e.minutes,
          project_id: e.projectId,
          is_loose: e.isLoose,
          note: e.note,
          materials: e.materials,
        };
        if (e.id) {
          const { data, error: er } = await supabase.from('time_entries').update(row).eq('id', e.id).select().single();
          fail(er);
          setEntries((l) => l.map((x) => (x.id === e.id ? mapEntry(data as Row) : x)));
        } else {
          const { data, error: er } = await supabase.from('time_entries').insert(row).select().single();
          fail(er);
          setEntries((l) => [...l, mapEntry(data as Row)]);
        }
      },
      async deleteEntry(id: string): Promise<void> {
        const { error: er } = await supabase.from('time_entries').delete().eq('id', id);
        fail(er);
        setEntries((l) => l.filter((x) => x.id !== id));
      },
      async saveOff(date: string, minutes: number): Promise<void> {
        const { data, error: er } = await supabase
          .from('time_days_off')
          .upsert({ employee_id: employeeId, work_date: date, minutes }, { onConflict: 'employee_id,work_date' })
          .select()
          .single();
        fail(er);
        setOff((l) => [...l.filter((x) => x.date !== date), mapOff(data as Row)]);
      },
      async deleteOff(date: string): Promise<void> {
        const { error: er } = await supabase.from('time_days_off').delete().eq('employee_id', employeeId).eq('work_date', date);
        fail(er);
        setOff((l) => l.filter((x) => x.date !== date));
      },
      async submitWeek(weekStart: string): Promise<void> {
        const { error: er } = await supabase.rpc('submit_week', { p_week_start: weekStart });
        fail(er);
        await reload();
      },
    }),
    [employeeId, reload],
  );

  return { entries, off, weeks, projects, status, error, reload, actions };
}

export type HoursActions = ReturnType<typeof useMyHours>['actions'];
