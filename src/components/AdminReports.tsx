import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { addDays, iso, mondayOf, parse, todayISO, weekNo } from '../lib/dates';
import { downloadXlsx } from '../lib/xlsx';
import type { Sheet } from '../lib/xlsx';
import { friendlyError, hrs } from '../lib/hours';
import type { Data } from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
type View = 'medewerker' | 'project' | 'regels';

const LOOSE = 'Losse klus / overig';
const h2 = (m: number) => Math.round((m / 60) * 100) / 100; // uren als getal voor Excel
const fmtD = (s: string) => {
  const d = parse(s);
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
};

async function fetchAll(table: string, col: string, tie: string, from: string, to: string): Promise<{ rows: Row[]; error?: string }> {
  const out: Row[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await supabase.from(table).select('*').gte(col, from).lte(col, to).order(col).order(tie).range(start, start + 999);
    if (error) return { rows: [], error: error.message };
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return { rows: out };
}

function presets(): [string, string, string][] {
  const t = parse(todayISO());
  const y = t.getFullYear();
  const m = t.getMonth();
  const wk = mondayOf(todayISO());
  return [
    ['Deze week', wk, addDays(wk, 4)],
    ['Vorige week', addDays(wk, -7), addDays(wk, -3)],
    ['Deze maand', iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))],
    ['Vorige maand', iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))],
    ['Dit jaar', `${y}-01-01`, `${y}-12-31`],
    ['Vorig jaar', `${y - 1}-01-01`, `${y - 1}-12-31`],
    ['Alles', '2020-01-01', `${y + 1}-12-31`],
  ];
}

export function AdminReports({ data }: { data: Data }) {
  const P = useMemo(presets, []);
  const [from, setFrom] = useState(P[3][1]);
  const [to, setTo] = useState(P[3][2]);
  const [empId, setEmpId] = useState('');
  const [projId, setProjId] = useState('');
  const [onlyLocked, setOnlyLocked] = useState(false);
  const [view, setView] = useState<View>('medewerker');
  const [raw, setRaw] = useState<{ entries: Row[]; off: Row[]; weeks: Row[] } | null>(null);
  const [err, setErr] = useState('');
  const [openProj, setOpenProj] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!from || !to || from > to) return;
    setRaw(null);
    const [e, o, w] = await Promise.all([
      fetchAll('time_entries', 'work_date', 'id', from, to),
      fetchAll('time_days_off', 'work_date', 'employee_id', from, to),
      fetchAll('time_weeks', 'week_start', 'employee_id', mondayOf(from), to),
    ]);
    const m = e.error || o.error || w.error;
    if (m) {
      setErr(friendlyError(m));
      return;
    }
    setErr('');
    setRaw({ entries: e.rows, off: o.rows, weeks: w.rows });
  }, [from, to]);
  useEffect(() => {
    load();
  }, [load]);

  const empName = (id: string) => data.employees.find((e) => e.id === id)?.name ?? 'Onbekend';
  const proj = (id: string | null) => data.projects.find((p) => p.id === id);
  const projLabel = (r: Row) => (r.is_loose ? LOOSE : proj(r.project_id)?.name ?? 'Onbekend project');

  const lockedKey = useMemo(() => new Set((raw?.weeks ?? []).filter((w) => w.status === 'ingediend').map((w) => w.employee_id + '|' + w.week_start)), [raw]);
  const isLocked = (r: Row) => lockedKey.has(r.employee_id + '|' + mondayOf(r.work_date));

  const entries = useMemo(
    () =>
      (raw?.entries ?? []).filter(
        (r) => (!empId || r.employee_id === empId) && (!projId || (projId === 'loose' ? r.is_loose : r.project_id === projId)) && (!onlyLocked || isLocked(r)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [raw, empId, projId, onlyLocked, lockedKey],
  );
  const offs = useMemo(
    () => (raw?.off ?? []).filter((r) => (!empId || r.employee_id === empId) && (!onlyLocked || isLocked(r))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [raw, empId, onlyLocked, lockedKey],
  );

  /* ---- samenvattingen ---- */
  const weeks: string[] = [];
  for (let w = mondayOf(from); w <= to && weeks.length < 160; w = addDays(w, 7)) weeks.push(w);

  const perEmp = useMemo(() => {
    const m = new Map<string, Map<string, number>>();
    for (const r of entries) {
      const wk = mondayOf(r.work_date);
      const row = m.get(r.employee_id) ?? new Map<string, number>();
      row.set(wk, (row.get(wk) ?? 0) + r.minutes);
      m.set(r.employee_id, row);
    }
    return m;
  }, [entries]);
  const offPerEmp = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of offs) m.set(r.employee_id, (m.get(r.employee_id) ?? 0) + r.minutes);
    return m;
  }, [offs]);

  const perProj = useMemo(() => {
    const m = new Map<string, { label: string; number: string; total: number; byEmp: Map<string, number> }>();
    for (const r of entries) {
      const key = r.is_loose ? 'loose' : r.project_id;
      const p = proj(r.project_id);
      const cur = m.get(key) ?? { label: projLabel(r), number: r.is_loose ? '' : p?.number ?? '', total: 0, byEmp: new Map<string, number>() };
      cur.total += r.minutes;
      cur.byEmp.set(r.employee_id, (cur.byEmp.get(r.employee_id) ?? 0) + r.minutes);
      m.set(key, cur);
    }
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, data.projects]);

  const total = entries.reduce((a, r) => a + r.minutes, 0);
  const totalOff = offs.reduce((a, r) => a + r.minutes, 0);
  const empRows = data.employees.filter((e) => perEmp.has(e.id) || offPerEmp.has(e.id));
  const sortedEntries = [...entries].sort((a, b) => (a.work_date < b.work_date ? -1 : a.work_date > b.work_date ? 1 : empName(a.employee_id).localeCompare(empName(b.employee_id))));

  /* ---- Excel ---- */
  const exportXlsx = () => {
    const sheets: Sheet[] = [];
    sheets.push({
      name: 'Per medewerker per week',
      widths: [28, ...weeks.map(() => 9), 11, 11],
      rows: [
        ['Medewerker', ...weeks.map((w) => 'Wk ' + weekNo(w)), 'Totaal uren', 'Vrij (uren)'],
        ...empRows.map((e) => {
          const row = perEmp.get(e.id);
          const sum = [...(row?.values() ?? [])].reduce((a, b) => a + b, 0);
          return [e.name, ...weeks.map((w) => (row?.get(w) ? h2(row.get(w)!) : null)), h2(sum), h2(offPerEmp.get(e.id) ?? 0)];
        }),
        ['Totaal', ...weeks.map((w) => h2(empRows.reduce((a, e) => a + (perEmp.get(e.id)?.get(w) ?? 0), 0))), h2(total), h2(totalOff)],
      ],
    });
    sheets.push({
      name: 'Per project',
      widths: [36, 14, 12, 16],
      rows: [
        ['Project', 'Projectnummer', 'Totaal uren', 'Aantal medewerkers'],
        ...perProj.map(([, p]) => [p.label, p.number, h2(p.total), p.byEmp.size]),
        ['Totaal', '', h2(total), ''],
      ],
    });
    sheets.push({
      name: 'Project per medewerker',
      widths: [36, 14, 28, 12],
      rows: [
        ['Project', 'Projectnummer', 'Medewerker', 'Uren'],
        ...perProj.flatMap(([, p]) => [...p.byEmp.entries()].sort((a, b) => b[1] - a[1]).map(([id, m]) => [p.label, p.number, empName(id), h2(m)])),
      ],
    });
    sheets.push({
      name: 'Details',
      widths: [12, 8, 26, 34, 14, 36, 40, 10, 14],
      rows: [
        ['Datum', 'Week', 'Medewerker', 'Project', 'Projectnummer', 'Werkzaamheden / omschrijving', 'Materialen', 'Uren', 'Week ingediend'],
        ...sortedEntries.map((r) => [
          fmtD(r.work_date), weekNo(mondayOf(r.work_date)), empName(r.employee_id), projLabel(r),
          r.is_loose ? '' : proj(r.project_id)?.number ?? '', r.note ?? '', (r.materials ?? '').replace(/\n+/g, '; '), h2(r.minutes), isLocked(r) ? 'Ja' : 'Nee',
        ]),
      ],
    });
    sheets.push({
      name: 'Vrij',
      widths: [12, 8, 28, 10],
      rows: [
        ['Datum', 'Week', 'Medewerker', 'Uren vrij'],
        ...[...offs].sort((a, b) => (a.work_date < b.work_date ? -1 : 1)).map((r) => [fmtD(r.work_date), weekNo(mondayOf(r.work_date)), empName(r.employee_id), h2(r.minutes)]),
      ],
    });
    downloadXlsx(`uren ${from} t/m ${to}.xlsx`, sheets);
  };

  return (
    <div className="ah">
      <div className="ar-filters">
        <div className="ar-presets">
          {P.map(([l, f, t]) => (
            <button key={l} className={'btn small' + (from === f && to === t ? ' primary' : '')} onClick={() => { setFrom(f); setTo(t); }}>
              {l}
            </button>
          ))}
        </div>
        <div className="ar-row">
          <label className="f">Van<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="f">Tot en met<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <label className="f">Medewerker
            <select value={empId} onChange={(e) => setEmpId(e.target.value)}>
              <option value="">Alle medewerkers</option>
              {data.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </label>
          <label className="f">Project
            <select value={projId} onChange={(e) => setProjId(e.target.value)}>
              <option value="">Alle projecten</option>
              {[...data.projects].sort((a, b) => a.name.localeCompare(b.name)).map((p) => <option key={p.id} value={p.id}>{p.name}{p.number ? ` (${p.number})` : ''}</option>)}
              <option value="loose">{LOOSE}</option>
            </select>
          </label>
        </div>
        <div className="ar-row between">
          <label className="ah-chk" style={{ marginLeft: 0 }}>
            <input type="checkbox" checked={onlyLocked} onChange={(e) => setOnlyLocked(e.target.checked)} /> Alleen ingediende weken
          </label>
          <button className="btn primary" onClick={exportXlsx} disabled={!raw || from > to}>Exporteer naar Excel</button>
        </div>
      </div>

      {from > to && <div className="banner" role="alert">De einddatum ligt voor de startdatum.</div>}
      {err && <div className="banner" role="alert">{err}</div>}
      {!raw && !err && from <= to && <div className="center">Rapport laden…</div>}

      {raw && (
        <>
          <p className="ah-sum">
            <b>{hrs(total)}</b> uur gewerkt{totalOff ? <> · {hrs(totalOff)} uur vrij</> : null} · {entries.length} regels
            {!onlyLocked && ' · let op: weken die nog niet zijn ingediend kunnen nog wijzigen'}
          </p>
          <div className="ar-tabs" role="tablist">
            {([['medewerker', 'Per medewerker'], ['project', 'Per project'], ['regels', 'Alle regels']] as [View, string][]).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={view === k} className={'btn small' + (view === k ? ' primary' : '')} onClick={() => setView(k)}>{l}</button>
            ))}
          </div>

          {view === 'medewerker' && (
            <div className="tbl-scroll">
              <table className="list ar-tbl">
                <thead>
                  <tr><th>Medewerker</th>{weeks.map((w) => <th key={w} className="num">Wk {weekNo(w)}</th>)}<th className="num">Totaal</th><th className="num">Vrij</th></tr>
                </thead>
                <tbody>
                  {empRows.map((e) => {
                    const row = perEmp.get(e.id);
                    const sum = [...(row?.values() ?? [])].reduce((a, b) => a + b, 0);
                    return (
                      <tr key={e.id}>
                        <td>{e.name}</td>
                        {weeks.map((w) => <td key={w} className="num">{row?.get(w) ? hrs(row.get(w)!) : '–'}</td>)}
                        <td className="num"><b>{hrs(sum)}</b></td>
                        <td className="num">{offPerEmp.get(e.id) ? hrs(offPerEmp.get(e.id)!) : '–'}</td>
                      </tr>
                    );
                  })}
                  {empRows.length === 0 && <tr><td colSpan={weeks.length + 3}>Geen uren in deze periode.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {view === 'project' && (
            <div className="ah-list">
              {perProj.length === 0 && <div className="empty">Geen uren in deze periode.</div>}
              {perProj.map(([key, p]) => (
                <section className="ah-row" key={key}>
                  <button className="ah-head ar-phead" onClick={() => setOpenProj(openProj === key ? null : key)} aria-expanded={openProj === key}>
                    <span className="n">{p.label}{p.number ? <small className="muted"> · {p.number}</small> : null}</span>
                    <span className="h">{hrs(p.total)} u</span>
                  </button>
                  {openProj === key && (
                    <div className="ah-detail">
                      {[...p.byEmp.entries()].sort((a, b) => b[1] - a[1]).map(([id, m]) => (
                        <div className="ah-day" key={id}><div className="ln"><span>{empName(id)}</span><b>{hrs(m)} u</b></div></div>
                      ))}
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}

          {view === 'regels' && (
            <div className="tbl-scroll">
              <table className="list ar-tbl">
                <thead><tr><th>Datum</th><th>Medewerker</th><th>Project</th><th>Werkzaamheden</th><th>Materialen</th><th className="num">Uren</th></tr></thead>
                <tbody>
                  {sortedEntries.slice(0, 500).map((r) => (
                    <tr key={r.id}>
                      <td>{fmtD(r.work_date)}</td><td>{empName(r.employee_id)}</td><td>{projLabel(r)}</td>
                      <td>{r.note}</td><td style={{ whiteSpace: 'pre-line' }}>{r.materials}</td><td className="num">{hrs(r.minutes)}</td>
                    </tr>
                  ))}
                  {sortedEntries.length === 0 && <tr><td colSpan={6}>Geen uren in deze periode.</td></tr>}
                </tbody>
              </table>
              {sortedEntries.length > 500 && <p className="ah-sum" style={{ padding: '0 12px' }}>De eerste 500 van {sortedEntries.length} regels. In de Excel-export staan ze allemaal.</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
