import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { usePlanningData } from './data';
import { mondayOf, todayISO } from './lib/dates';
import { Login } from './components/Login';
import { NoAccess } from './components/EmployeeHome';
import { EmployeeApp } from './components/EmployeeApp';
import { AdminHours } from './components/AdminHours';
import { AdminReports } from './components/AdminReports';
import { AdminAccounts } from './components/AdminAccounts';
import { Board } from './components/Board';
import { AbsencesView, EmployeesView, ProjectsView } from './components/Lists';
import { AbsenceModal, AssignModal, ConfirmModal, EmployeeModal, ProjectModal } from './components/Modals';
import type { AssignOpts, ConfirmOpts, Kind, UI } from './types';

const TABS: [string, string][] = [
  ['weekplanning', 'Weekplanning'],
  ['projecten', 'Projecten'],
  ['medewerkers', 'Medewerkers'],
  ['afwezigheid', 'Afwezigheid'],
  ['uren', 'Uren'],
  ['rapporten', 'Rapporten'],
  ['accounts', 'Accounts'],
];

type ModalState =
  | null
  | { t: 'assign'; o: AssignOpts }
  | { t: 'project'; id?: string; kind?: Kind }
  | { t: 'employee'; id?: string }
  | { t: 'absence'; id?: string }
  | { t: 'confirm'; c: ConfirmOpts };

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <div className="center">Laden…</div>;
  if (!session) return <Login />;
  return <RoleGate session={session} />;
}

type Profile = { role: 'admin' | 'medewerker'; display_name: string | null; employee_id: string | null };
type GateState = { s: 'loading' } | { s: 'ready'; profile: Profile | null } | { s: 'error'; message: string };

/** Bepaalt na het inloggen welk deel van de app bij het account hoort. De echte beveiliging zit in de database. */
function RoleGate({ session }: { session: Session }) {
  const [state, setState] = useState<GateState>({ s: 'loading' });
  useEffect(() => {
    let off = false;
    supabase
      .from('profiles')
      .select('role, display_name, employee_id')
      .eq('user_id', session.user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (off) return;
        if (error) setState({ s: 'error', message: error.message });
        else setState({ s: 'ready', profile: (data as Profile | null) ?? null });
      });
    return () => {
      off = true;
    };
  }, [session.user.id]);

  if (state.s === 'loading') return <div className="center">Laden…</div>;
  if (state.s === 'error') return <NoAccess session={session} message={state.message} />;
  if (state.profile?.role === 'admin') return <Shell session={session} />;
  if (state.profile?.role === 'medewerker') return <EmployeeApp session={session} name={state.profile.display_name} employeeId={state.profile.employee_id} />;
  return <NoAccess session={session} />;
}

function tabFromHash(): string {
  const h = window.location.hash.replace('#', '');
  return TABS.some((t) => t[0] === h) ? h : 'weekplanning';
}

/** Naam onder het icoon op het beginscherm. Medewerkers zien "Uren", beheerders "Planning". */
function setAppName(name: string) {
  document.title = name;
  for (const n of ['apple-mobile-web-app-title', 'application-name']) {
    document.querySelector(`meta[name="${n}"]`)?.setAttribute('content', name);
  }
}

function Shell({ session }: { session: Session }) {
  useEffect(() => {
    setAppName('Planning');
    return () => setAppName('Uren');
  }, []);
  const { data, status, error, live, actions, reload } = usePlanningData();
  const [tab, setTab] = useState(tabFromHash);
  const [week, setWeek] = useState(() => mondayOf(todayISO()));
  const [modal, setModal] = useState<ModalState>(null);
  const [toastMsg, setToastMsg] = useState('');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const f = () => setTab(tabFromHash());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastMsg(''), 3000);
  }, []);

  const ui: UI = useMemo(
    () => ({
      openAssign: (o) => {
        if (!data.employees.length || !data.projects.length) {
          toast('Voeg eerst een medewerker en een project toe.');
          return;
        }
        setModal({ t: 'assign', o });
      },
      openProject: (id, kind) => setModal({ t: 'project', id, kind }),
      openEmployee: (id) => setModal({ t: 'employee', id }),
      openAbsence: (id) => {
        if (!data.employees.length) {
          toast('Voeg eerst een medewerker toe.');
          return;
        }
        setModal({ t: 'absence', id });
      },
      confirm: (c) => setModal({ t: 'confirm', c }),
      closeModal: () => setModal(null),
      toast,
      run: async (p, ok) => {
        try {
          await p;
          if (ok) toast(ok);
          return true;
        } catch (e) {
          toast('Opslaan is niet gelukt: ' + (e instanceof Error ? e.message : 'onbekende fout'));
          return false;
        }
      },
    }),
    [data.employees.length, data.projects.length, toast],
  );

  const go = (t: string) => {
    window.location.hash = t;
    setTab(t);
    window.scrollTo(0, 0);
  };

  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">
            <b>Van Boven</b>
            <span>Aannemers</span>
          </div>
          <nav className="tabs" aria-label="Hoofdnavigatie">
            {TABS.map(([k, l]) => (
              <button key={k} className="tab" aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>
                {l}
              </button>
            ))}
          </nav>
          <div className="userbox">
            <span className={'live' + (live ? '' : ' off')} title={live ? 'Wijzigingen van collega’s verschijnen direct' : 'Verbinding wordt hersteld'}>
              <i />
              {live ? 'Live' : 'Verbinden…'}
            </span>
            <span>{session.user.email}</span>
            <button className="btn small" onClick={() => supabase.auth.signOut()}>
              Uitloggen
            </button>
          </div>
        </div>
      </header>

      <main className="wrap">
        {status === 'loading' && <div className="center">Planning laden…</div>}
        {status === 'error' && (
          <div className="banner" role="alert">
            De gegevens konden niet worden geladen: {error}{' '}
            <button className="btn small" onClick={reload}>
              Opnieuw proberen
            </button>
          </div>
        )}
        {status === 'ready' && tab === 'weekplanning' && (
          <Board data={data} week={week} setWeek={setWeek} thisWeek={mondayOf(todayISO())} actions={actions} ui={ui} />
        )}
        {status === 'ready' && tab === 'projecten' && <ProjectsView data={data} ui={ui} />}
        {status === 'ready' && tab === 'medewerkers' && <EmployeesView data={data} ui={ui} actions={actions} />}
        {status === 'ready' && tab === 'afwezigheid' && <AbsencesView data={data} ui={ui} />}
        {status === 'ready' && tab === 'uren' && <AdminHours data={data} toast={toast} />}
        {status === 'ready' && tab === 'rapporten' && <AdminReports data={data} />}
        {status === 'ready' && tab === 'accounts' && <AdminAccounts data={data} toast={toast} myId={session.user.id} />}
      </main>

      {modal?.t === 'assign' && <AssignModal opts={modal.o} data={data} actions={actions} ui={ui} />}
      {modal?.t === 'project' && <ProjectModal id={modal.id} kind={modal.kind} data={data} actions={actions} ui={ui} />}
      {modal?.t === 'employee' && <EmployeeModal id={modal.id} data={data} actions={actions} ui={ui} />}
      {modal?.t === 'absence' && <AbsenceModal id={modal.id} week={week} data={data} actions={actions} ui={ui} />}
      {modal?.t === 'confirm' && <ConfirmModal c={modal.c} onClose={ui.closeModal} />}
      {toastMsg && (
        <div className="toast" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </>
  );
}
