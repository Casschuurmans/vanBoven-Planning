import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../supabase';
import { useMyHours, WEEKS_BACK, WEEKS_FWD } from '../hoursData';
import type { HoursActions } from '../hoursData';
import { DAYS, DS, addDays, dayIdx, mondayOf, todayISO, weekNo } from '../lib/dates';
import { NORM, dayState, fmtDay, hrs, isComplete } from '../lib/hours';
import type { DayState, Entry, HProject } from '../lib/hours';

interface Props {
  session: Session;
  name: string | null;
  employeeId: string | null;
}

type SheetState = null | { t: 'entry'; id?: string } | { t: 'off' } | { t: 'submit' };
type Run = (p: Promise<unknown>, ok: string) => Promise<boolean>;

const LOOSE_COLOR = '#475569';
const OFF_COLOR = '#8791a8';
const PALETTE = ['#002C84', '#B29B61', '#2f7d5b', '#b4553a', '#6b4fa0', '#2a7f9e', '#8a6d1d', '#a03a6a'];
function colorFor(id?: string): string {
  if (!id) return LOOSE_COLOR;
  let n = 0;
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[n % PALETTE.length];
}
const cssVar = (c: string) => ({ ['--c' as string]: c });

/* ---------- kleine onderdelen ---------- */
function Mark({ s, filled }: { s: DayState; filled: number }) {
  if (s === 'ok' || s === 'over')
    return (
      <span className="u-mark ok" aria-label="Dag compleet">
        ✓
      </span>
    );
  if (s === 'off')
    return (
      <span className="u-mark off" aria-label="Vrij">
        vrij
      </span>
    );
  if (s === 'part')
    return (
      <span className="u-mark part" aria-label="Nog niet compleet">
        {hrs(filled)}
      </span>
    );
  return (
    <span className="u-mark none" aria-label="Nog niets ingevuld">
      –
    </span>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="u-ov" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="u-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="u-sheet-head">
          <h2>{title}</h2>
          <button type="button" className="u-nav small" onClick={onClose} aria-label="Sluiten">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Stepper({ value, onChange, min = 15, max = 960, hint }: { value: number; onChange: (v: number) => void; min?: number; max?: number; hint: string }) {
  return (
    <div className="u-stepper">
      <button type="button" onClick={() => onChange(Math.max(min, value - 15))} aria-label="Een kwartier minder" disabled={value <= min}>
        −
      </button>
      <div className="val">
        {hrs(value)}
        <small>{hint}</small>
      </div>
      <button type="button" onClick={() => onChange(Math.min(max, value + 15))} aria-label="Een kwartier meer" disabled={value >= max}>
        +
      </button>
    </div>
  );
}

/* ---------- uren toevoegen of wijzigen ---------- */
function EntrySheet({
  entry,
  date,
  rest,
  projects,
  actions,
  run,
  onClose,
}: {
  entry?: Entry;
  date: string;
  rest: number;
  projects: HProject[];
  actions: HoursActions;
  run: Run;
  onClose: () => void;
}) {
  const [projectId, setProjectId] = useState(entry ? (entry.isLoose ? 'loose' : entry.projectId ?? '') : '');
  const [minutes, setMinutes] = useState(entry ? entry.minutes : rest);
  const [note, setNote] = useState(entry?.note ?? '');
  const [materials, setMaterials] = useState(entry?.materials ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const loose = projectId === 'loose';

  const selectable = projects.filter((p) => p.selectable);
  const current = entry && entry.projectId ? projects.find((p) => p.id === entry.projectId) : undefined;
  const stale = current && !current.selectable ? current : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!projectId) return setErr('Kies eerst een project of een losse klus.');
    if (loose && !note.trim()) return setErr('Vul bij een losse klus een omschrijving in.');
    setBusy(true);
    const ok = await run(
      actions.saveEntry({
        id: entry?.id,
        date,
        minutes,
        projectId: loose ? null : projectId,
        isLoose: loose,
        note: note.trim(),
        materials: materials.trim(),
      }),
      'Opgeslagen',
    );
    setBusy(false);
    if (ok) onClose();
  };
  const del = async () => {
    if (!entry) return;
    if (!confirmDel) {
      setConfirmDel(true);
      return;
    }
    setBusy(true);
    const ok = await run(actions.deleteEntry(entry.id), 'Regel verwijderd');
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Sheet title={entry ? 'Uren aanpassen' : 'Uren toevoegen'} onClose={onClose}>
      <form className="u-form" onSubmit={submit} noValidate>
        <label className="f">
          Project of klus
          <select
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setErr('');
            }}
          >
            <option value="">Kies een project of klus</option>
            <optgroup label="Projecten">
              {selectable
                .filter((p) => p.kind === 'project')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.number ? ` (${p.number})` : ''}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Overig">
              {selectable
                .filter((p) => p.kind === 'klus')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              <option value="loose">Losse klus / overige werkzaamheden</option>
            </optgroup>
            {stale && (
              <optgroup label="Niet meer actief">
                <option value={stale.id}>{stale.name}</option>
              </optgroup>
            )}
          </select>
        </label>
        {loose ? (
          <label className="f">
            Omschrijving (verplicht)
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Bijvoorbeeld: materiaal ophalen bij leverancier"
              autoFocus
            />
          </label>
        ) : null}
        <div>
          <div className="u-lbl">Aantal uren</div>
          <Stepper value={minutes} onChange={setMinutes} hint="stappen van een kwartier" />
        </div>
        <div className="u-quick">
          {[30, 60, 120, 240].map((m) => (
            <button type="button" key={m} onClick={() => setMinutes(m)}>
              {hrs(m)}
            </button>
          ))}
          <button type="button" onClick={() => setMinutes(rest)}>
            Rest van de dag ({hrs(rest)})
          </button>
        </div>
        {!loose && (
          <label className="f">
            Werkzaamheden (optioneel)
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Bijvoorbeeld: metselwerk gevel noordzijde" />
          </label>
        )}
        <label className="f">
          Gebruikte materialen (optioneel)
          <textarea
            rows={5}
            style={{ minHeight: 120 }}
            value={materials}
            onChange={(e) => setMaterials(e.target.value)}
            placeholder={'Zet elk materiaal op een nieuwe regel.\nBijvoorbeeld:\n200 bakstenen\n4 zakken mortel'}
          />
        </label>
        {err && (
          <div className="err" role="alert">
            {err}
          </div>
        )}
        <button className="u-btn primary block" type="submit" disabled={busy}>
          {busy ? 'Bezig…' : 'Opslaan'}
        </button>
        {entry && (
          <button className="u-btn danger block" type="button" onClick={del} disabled={busy}>
            {confirmDel ? 'Zeker weten? Tik nogmaals om te verwijderen' : 'Deze regel verwijderen'}
          </button>
        )}
      </form>
    </Sheet>
  );
}

/* ---------- vrij opgeven ---------- */
function OffSheet({
  date,
  worked,
  current,
  actions,
  run,
  onClose,
}: {
  date: string;
  worked: number;
  current: number;
  actions: HoursActions;
  run: Run;
  onClose: () => void;
}) {
  const rest = NORM - worked;
  const [minutes, setMinutes] = useState(Math.max(15, Math.min(current || 240, rest)));
  const [busy, setBusy] = useState(false);
  const after = NORM - worked - minutes;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(actions.saveOff(date, minutes), 'Vrij opgeslagen');
    setBusy(false);
    if (ok) onClose();
  };
  const remove = async () => {
    setBusy(true);
    const ok = await run(actions.deleteOff(date), 'Vrij weggehaald');
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Sheet title="Vrij opgeven" onClose={onClose}>
      <form className="u-form" onSubmit={save}>
        <p className="u-sub">
          Hoeveel uur ben je op {DAYS[dayIdx(date)].toLowerCase()} {fmtDay(date)} vrij? Deze uren tellen mee voor een volle dag van 8 uur.
        </p>
        <div className="u-quick">
          <button type="button" disabled={240 > rest} onClick={() => setMinutes(240)}>
            Halve dag (4)
          </button>
          <button type="button" disabled={480 > rest} onClick={() => setMinutes(480)}>
            Hele dag (8)
          </button>
        </div>
        <div>
          <div className="u-lbl">Of een paar uur</div>
          <Stepper value={minutes} onChange={setMinutes} max={rest} hint={after > 0 ? `daarna nog ${hrs(after)} uur te werken` : 'hele dag gedekt'} />
        </div>
        <button className="u-btn primary block" type="submit" disabled={busy}>
          {busy ? 'Bezig…' : 'Opslaan'}
        </button>
        {current > 0 && (
          <button className="u-btn danger block" type="button" onClick={remove} disabled={busy}>
            Vrij weghalen
          </button>
        )}
      </form>
    </Sheet>
  );
}

/* ---------- week indienen ---------- */
function SubmitSheet({
  week,
  worked,
  off,
  actions,
  run,
  onClose,
}: {
  week: string;
  worked: number;
  off: number;
  actions: HoursActions;
  run: Run;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const ok = await run(actions.submitWeek(week), 'Week ingediend. Bedankt!');
    setBusy(false);
    onClose();
    return ok;
  };
  return (
    <Sheet title={`Week ${weekNo(week)} definitief indienen?`} onClose={onClose}>
      <div className="u-form">
        <p className="u-sub" style={{ color: 'var(--fg)' }}>
          Je hebt <b>{hrs(worked)} uur</b> gewerkt{off ? <> en <b>{hrs(off)} uur</b> vrij opgegeven</> : null}. Na het indienen kun je niets meer wijzigen. Alleen kantoor kan de week weer openzetten.
        </p>
        <button className="u-btn primary block" onClick={go} disabled={busy}>
          {busy ? 'Bezig…' : 'Ja, week indienen'}
        </button>
        <button className="u-btn block" onClick={onClose} disabled={busy}>
          Nog even controleren
        </button>
      </div>
    </Sheet>
  );
}

/* ---------- hoofdscherm ---------- */
export function EmployeeApp({ session, name, employeeId }: Props) {
  const h = useMyHours(employeeId);
  const thisWeek = mondayOf(todayISO());
  const [tab, setTab] = useState<'uren' | 'weken'>('uren');
  const [week, setWeek] = useState(thisWeek);
  const [dayI, setDayI] = useState(() => {
    const i = dayIdx(todayISO());
    return i > 4 ? 0 : i;
  });
  const [sheet, setSheet] = useState<SheetState>(null);
  const [toastMsg, setToastMsg] = useState('');
  const timer = useRef<number | undefined>(undefined);

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastMsg(''), 3200);
  }, []);
  const run: Run = useCallback(
    async (p, ok) => {
      try {
        await p;
        toast(ok);
        return true;
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Er ging iets mis. Probeer het opnieuw.');
        return false;
      }
    },
    [toast],
  );
  const close = useCallback(() => setSheet(null), []);

  const workedOn = (d: string) => h.entries.filter((e) => e.date === d).reduce((a, e) => a + e.minutes, 0);
  const offOn = (d: string) => h.off.find((x) => x.date === d)?.minutes ?? 0;
  const stateOn = (d: string) => dayState(workedOn(d), offOn(d));
  const weekDates = (ws: string) => [0, 1, 2, 3, 4].map((i) => addDays(ws, i));
  const projectOf = (id: string | null) => h.projects.find((p) => p.id === id);
  const isLocked = (ws: string) => h.weeks.some((w) => w.weekStart === ws && w.status === 'ingediend');

  const dates = weekDates(week);
  const locked = isLocked(week);
  const wWorked = dates.reduce((a, d) => a + workedOn(d), 0);
  const wOff = dates.reduce((a, d) => a + offOn(d), 0);
  const doneDays = dates.filter((d) => isComplete(stateOn(d))).length;
  const missing = dates.filter((d) => !isComplete(stateOn(d)));
  const canPrev = week > addDays(thisWeek, -7 * WEEKS_BACK);
  const canNext = week < addDays(thisWeek, 7 * WEEKS_FWD);

  /* ---- Mijn uren ---- */
  const hoursView = () => {
    const d = dates[dayI];
    const worked = workedOn(d);
    const o = offOn(d);
    const filled = worked + o;
    const st = stateOn(d);
    const lines = h.entries.filter((e) => e.date === d);
    const pct = Math.min(100, Math.round((filled / NORM) * 100));
    const rest = Math.max(15, NORM - filled);

    let msg: ReactNode;
    if (st === 'off') msg = <div className="u-msg">Je hebt deze dag helemaal vrij opgegeven. Dat telt als compleet.</div>;
    else if (st === 'ok') msg = <div className="u-msg ok">✓ Dag compleet{o ? ` (met ${hrs(o)} uur vrij)` : ''}</div>;
    else if (st === 'over') msg = <div className="u-msg over">Je hebt {hrs(filled - NORM)} uur meer dan 8 uur ingevuld. Klopt dat? De uren blijven staan.</div>;
    else if (st === 'part')
      msg = (
        <div className="u-msg part">
          Nog {hrs(NORM - filled)} uur te gaan voor een volle dag{o ? ` (je hebt ${hrs(o)} uur vrij opgegeven)` : ''}.
        </div>
      );
    else msg = <div className="u-msg part">Nog niets ingevuld.</div>;

    return (
      <>
        <div className="u-weekbar">
          <button className="u-nav" onClick={() => setWeek(addDays(week, -7))} aria-label="Vorige week" disabled={!canPrev}>
            ‹
          </button>
          <div className="mid">
            <h2>Week {weekNo(week)}</h2>
            <small>
              {fmtDay(week)} t/m {fmtDay(addDays(week, 4))}
            </small>
          </div>
          <button className="u-nav" onClick={() => setWeek(addDays(week, 7))} aria-label="Volgende week" disabled={!canNext}>
            ›
          </button>
        </div>
        <div className="u-weekinfo">
          <span>
            <b>{hrs(wWorked)}</b> uur gewerkt{wOff ? ` · ${hrs(wOff)} uur vrij` : ''} · {doneDays} van 5 dagen compleet
          </span>
          {locked ? <span className="u-chip done">Ingediend</span> : <span className="u-chip open">Open</span>}
        </div>
        <div className="u-days" role="group" aria-label="Kies een dag">
          {dates.map((x, i) => (
            <button key={x} className="u-day" onClick={() => setDayI(i)} aria-pressed={i === dayI}>
              <span className="dn">{DS[i]}</span>
              <span className="dd">{Number(x.slice(8))}</span>
              <Mark s={stateOn(x)} filled={workedOn(x) + offOn(x)} />
            </button>
          ))}
        </div>

        <section className={'u-card' + (st === 'ok' || st === 'over' ? ' ok' : '')} aria-label={DAYS[dayI]}>
          <div className="u-dayhead">
            <div>
              <h3>{DAYS[dayI]}</h3>
              <small>{fmtDay(d)}</small>
            </div>
            {st === 'off' ? (
              <div className="u-big">Vrij</div>
            ) : (
              <div className="u-big">
                {hrs(filled)} <small>/ 8 uur</small>
              </div>
            )}
          </div>
          {st !== 'off' && (
            <div className={'u-bar' + (st === 'ok' ? ' ok' : st === 'over' ? ' over' : '')} role="progressbar" aria-valuenow={filled} aria-valuemin={0} aria-valuemax={NORM}>
              <i style={{ width: pct + '%' }} />
            </div>
          )}
          {msg}
          {lines.length > 0 || o > 0 ? (
            <div className="u-lines">
              {lines.map((l) => {
                const p = projectOf(l.projectId);
                const mats = l.materials.split('\n').map((x) => x.trim()).filter(Boolean);
                const sub = [l.note, mats.length ? 'Materiaal:\n' + mats.map((x) => '• ' + x).join('\n') : ''].filter(Boolean).join('\n');
                const inner = (
                  <>
                    <span className="u-dot" style={cssVar(l.isLoose ? LOOSE_COLOR : colorFor(p?.id))} />
                    <span className="t">
                      {l.isLoose ? 'Losse klus' : p?.name ?? 'Onbekend project'}
                      {l.isLoose && <span className="u-tag">Losse klus</span>}
                    </span>
                    <span className="h">{hrs(l.minutes)} u</span>
                    {sub && <span className="s">{sub}</span>}
                  </>
                );
                return locked ? (
                  <div className="u-line" key={l.id}>
                    {inner}
                  </div>
                ) : (
                  <button className="u-line" key={l.id} onClick={() => setSheet({ t: 'entry', id: l.id })}>
                    {inner}
                  </button>
                );
              })}
              {o > 0 &&
                (() => {
                  const inner = (
                    <>
                      <span className="u-dot" style={cssVar(OFF_COLOR)} />
                      <span className="t">
                        Vrij<span className="u-tag">{o >= NORM ? 'Hele dag' : o === 240 ? 'Halve dag' : 'Een paar uur'}</span>
                      </span>
                      <span className="h">{hrs(o)} u</span>
                    </>
                  );
                  return locked ? (
                    <div className="u-line">{inner}</div>
                  ) : (
                    <button className="u-line" onClick={() => setSheet({ t: 'off' })}>
                      {inner}
                    </button>
                  );
                })()}
            </div>
          ) : (
            <div className="u-empty">Nog geen uren op deze dag.</div>
          )}
          {!locked && o < NORM && (
            <button className="u-btn primary block" onClick={() => setSheet({ t: 'entry' })}>
              + Uren toevoegen
            </button>
          )}
          {!locked && o === 0 && worked < NORM && (
            <button className="u-btn sec block" onClick={() => setSheet({ t: 'off' })}>
              Vrij opgeven (hele dag, halve dag of een paar uur)
            </button>
          )}
        </section>
        {locked && (
          <div className="u-locked">
            <span aria-hidden="true">🔒</span>
            <span>Deze week is ingediend en kan niet meer worden aangepast. Is er iets mis? Neem contact op met kantoor, dan zetten zij de week weer open.</span>
          </div>
        )}

        {sheet?.t === 'entry' && (
          <EntrySheet
            key={sheet.id ?? 'nieuw'}
            entry={sheet.id ? h.entries.find((e) => e.id === sheet.id) : undefined}
            date={d}
            rest={rest}
            projects={h.projects}
            actions={h.actions}
            run={run}
            onClose={close}
          />
        )}
        {sheet?.t === 'off' && <OffSheet date={d} worked={worked} current={o} actions={h.actions} run={run} onClose={close} />}
        {sheet?.t === 'submit' && <SubmitSheet week={week} worked={wWorked} off={wOff} actions={h.actions} run={run} onClose={close} />}
      </>
    );
  };

  /* ---- Mijn weken ---- */
  const weeksView = () => {
    const list: string[] = [];
    for (let i = 0; i <= WEEKS_BACK; i++) list.push(addDays(thisWeek, -7 * i));
    return (
      <>
        <h2 className="u-h2">Mijn weken</h2>
        {list.map((ws) => {
          const ds = weekDates(ws);
          const sub = isLocked(ws);
          const full = ds.every((x) => isComplete(stateOn(x)));
          const worked = ds.reduce((a, x) => a + workedOn(x), 0);
          return (
            <button
              className="u-wk"
              key={ws}
              onClick={() => {
                setWeek(ws);
                setTab('uren');
              }}
            >
              <b>Week {weekNo(ws)}</b>
              {sub ? <span className="u-chip done">Ingediend</span> : full ? <span className="u-chip open">Klaar om in te dienen</span> : <span className="u-chip part">Open</span>}
              <small>
                {fmtDay(ws)} t/m {fmtDay(addDays(ws, 4))}
              </small>
              <small style={{ textAlign: 'right' }}>{hrs(worked)} uur</small>
            </button>
          );
        })}
      </>
    );
  };

  const showSubmit = h.status === 'ready' && tab === 'uren' && !locked;

  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">
            <b>Van Boven</b>
            <span>Aannemers</span>
          </div>
          <nav className="tabs" aria-label="Menu">
            <button className="tab" aria-current={tab === 'uren' ? 'page' : undefined} onClick={() => setTab('uren')}>
              Mijn uren
            </button>
            <button className="tab" aria-current={tab === 'weken' ? 'page' : undefined} onClick={() => setTab('weken')}>
              Mijn weken
            </button>
          </nav>
          <div className="userbox">
            <span>{name || session.user.email}</span>
            <button className="btn small" onClick={() => supabase.auth.signOut()}>
              Uitloggen
            </button>
          </div>
        </div>
      </header>

      <main className="wrap u-main">
        {h.status === 'loading' && <div className="center">Uren laden…</div>}
        {h.status === 'error' && (
          <div className="banner" role="alert">
            De uren konden niet worden geladen: {h.error}{' '}
            <button className="btn small" onClick={h.reload}>
              Opnieuw proberen
            </button>
          </div>
        )}
        {h.status === 'ready' && (tab === 'uren' ? hoursView() : weeksView())}
      </main>

      {showSubmit && (
        <div className="u-submit">
          <div className="in">
            <button className="u-btn primary block" disabled={missing.length > 0} onClick={() => setSheet({ t: 'submit' })}>
              {missing.length === 0 ? 'Week afsluiten en indienen' : 'Week indienen'}
            </button>
            <div className="hint">
              {missing.length === 0 ? 'Alle 5 dagen zijn compleet.' : 'Nog niet compleet: ' + missing.map((x) => DS[dayIdx(x)]).join(', ')}
            </div>
          </div>
        </div>
      )}
      {toastMsg && (
        <div className="u-toast" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </>
  );
}
