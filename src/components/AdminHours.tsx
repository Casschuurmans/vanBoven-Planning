import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { DAYS, addDays, mondayOf, todayISO, weekNo } from '../lib/dates';
import { NORM, dayState, fmtDay, friendlyError, hrs, isComplete } from '../lib/hours';
import type { Data } from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
interface Loaded {
  entries: Row[];
  off: Row[];
  weeks: Row[];
}

/** Beheerdersoverzicht van de uren: wie heeft een week ingediend, wat is er ingevuld, week heropenen. */
export function AdminHours({ data, toast }: { data: Data; toast: (m: string) => void }) {
  const thisWeek = mondayOf(todayISO());
  const [week, setWeek] = useState(addDays(thisWeek, -7)); // standaard de vorige week: die moet meestal nog worden gecontroleerd
  const [d, setD] = useState<Loaded | null>(null);
  const [err, setErr] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [openEmp, setOpenEmp] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const to = addDays(week, 4);
    const [e, o, w] = await Promise.all([
      supabase.from('time_entries').select('*').gte('work_date', week).lte('work_date', to).order('created_at'),
      supabase.from('time_days_off').select('*').gte('work_date', week).lte('work_date', to),
      supabase.from('time_weeks').select('*').eq('week_start', week),
    ]);
    const m = e.error?.message || o.error?.message || w.error?.message;
    if (m) {
      setErr(friendlyError(m));
      return;
    }
    setErr('');
    setD({ entries: e.data ?? [], off: o.data ?? [], weeks: w.data ?? [] });
  }, [week]);

  useEffect(() => {
    setD(null);
    setOpenEmp(null);
    setArmed(null);
    load();
  }, [load]);

  const reopen = async (empId: string) => {
    if (armed !== empId) {
      setArmed(empId);
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc('reopen_week', { p_employee: empId, p_week_start: week });
    setBusy(false);
    setArmed(null);
    if (error) return toast('Heropenen is niet gelukt: ' + friendlyError(error.message));
    toast('Week heropend. De medewerker kan weer wijzigen.');
    load();
  };

  const projName = (id: string | null) => {
    const p = data.projects.find((x) => x.id === id);
    return p ? p.name + (p.number ? ` (${p.number})` : '') : 'Onbekend project';
  };

  const dates = [0, 1, 2, 3, 4].map((i) => addDays(week, i));
  const rows = data.employees.map((emp) => {
    const entries = (d?.entries ?? []).filter((x) => x.employee_id === emp.id);
    const off = (d?.off ?? []).filter((x) => x.employee_id === emp.id);
    const submitted = (d?.weeks ?? []).some((x) => x.employee_id === emp.id && x.status === 'ingediend');
    const per = dates.map((date) => {
      const worked = entries.filter((x) => x.work_date === date).reduce((a, x) => a + x.minutes, 0);
      const o = off.find((x) => x.work_date === date)?.minutes ?? 0;
      return { date, worked, off: o, state: dayState(worked, o) };
    });
    return {
      emp,
      entries,
      per,
      submitted,
      worked: per.reduce((a, x) => a + x.worked, 0),
      offTotal: per.reduce((a, x) => a + x.off, 0),
      complete: per.filter((x) => isComplete(x.state)).length,
    };
  });
  const shown = rows.filter((r) => !onlyOpen || !r.submitted);
  const nSub = rows.filter((r) => r.submitted).length;
  const totalWorked = rows.reduce((a, r) => a + r.worked, 0);

  return (
    <div className="ah">
      <div className="ah-bar">
        <button className="btn" onClick={() => setWeek(addDays(week, -7))} aria-label="Vorige week">
          ‹
        </button>
        <div className="ah-title">
          <b>Week {weekNo(week)}</b>
          <span>
            {fmtDay(week)} t/m {fmtDay(addDays(week, 4))}
          </span>
        </div>
        <button className="btn" onClick={() => setWeek(addDays(week, 7))} aria-label="Volgende week">
          ›
        </button>
        {week !== thisWeek && (
          <button className="btn" onClick={() => setWeek(thisWeek)}>
            Deze week
          </button>
        )}
        <label className="ah-chk">
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> Alleen nog niet ingediend
        </label>
      </div>

      {err && (
        <div className="banner" role="alert">
          {err}
        </div>
      )}
      {!d && !err && <div className="center">Uren laden…</div>}

      {d && (
        <>
          <p className="ah-sum">
            <b>
              {nSub} van {rows.length}
            </b>{' '}
            medewerkers hebben deze week ingediend · samen <b>{hrs(totalWorked)}</b> uur gewerkt
          </p>
          {shown.length === 0 && <div className="empty">Niemand om te tonen.</div>}
          <div className="ah-list">
            {shown.map((r) => {
              const isOpen = openEmp === r.emp.id;
              return (
                <section key={r.emp.id} className="ah-row">
                  <button className="ah-head" onClick={() => setOpenEmp(isOpen ? null : r.emp.id)} aria-expanded={isOpen}>
                    <span className="n">{r.emp.name}</span>
                    <span className="days" aria-label={`${r.complete} van 5 dagen compleet`}>
                      {r.per.map((p) => (
                        <i key={p.date} className={'dd ' + p.state} title={`${DAYS[dates.indexOf(p.date)]}: ${hrs(p.worked + p.off)} uur`} />
                      ))}
                    </span>
                    <span className="h">
                      {hrs(r.worked)} u{r.offTotal ? <small> + {hrs(r.offTotal)} vrij</small> : null}
                    </span>
                    {r.submitted ? <span className="u-chip done">Ingediend</span> : r.complete === 5 ? <span className="u-chip open">Compleet, niet ingediend</span> : r.worked + r.offTotal === 0 ? <span className="u-chip part">Niets ingevuld</span> : <span className="u-chip part">{r.complete}/5 dagen</span>}
                  </button>
                  {isOpen && (
                    <div className="ah-detail">
                      {r.per.map((p, i) => {
                        const lines = r.entries.filter((x) => x.work_date === p.date);
                        return (
                          <div className="ah-day" key={p.date}>
                            <div className="dh">
                              <b>
                                {DAYS[i]} {fmtDay(p.date)}
                              </b>
                              <span className={p.state === 'part' || p.state === 'none' ? 'bad' : ''}>
                                {p.state === 'off' ? 'Vrij' : `${hrs(p.worked + p.off)} / ${hrs(NORM)} uur`}
                              </span>
                            </div>
                            {lines.map((l) => (
                              <div className="ln" key={l.id}>
                                <span>
                                  {l.is_loose ? 'Losse klus' : projName(l.project_id)}
                                  {l.note ? <em> · {l.note}</em> : null}
                                  {l.materials ? <pre>{l.materials}</pre> : null}
                                </span>
                                <b>{hrs(l.minutes)} u</b>
                              </div>
                            ))}
                            {p.off > 0 && (
                              <div className="ln muted">
                                <span>Vrij</span>
                                <b>{hrs(p.off)} u</b>
                              </div>
                            )}
                            {lines.length === 0 && p.off === 0 && <div className="ln muted">Niets ingevuld</div>}
                          </div>
                        );
                      })}
                      {r.submitted && (
                        <button className={'btn danger' + (armed === r.emp.id ? ' armed' : '')} disabled={busy} onClick={() => reopen(r.emp.id)}>
                          {armed === r.emp.id ? 'Zeker weten? Klik nogmaals om te heropenen' : 'Week heropenen voor wijzigingen'}
                        </button>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
