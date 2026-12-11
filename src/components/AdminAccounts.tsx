import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { supabase } from '../supabase';
import type { Data } from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Profile {
  user_id: string;
  role: 'admin' | 'medewerker';
  username: string | null;
  display_name: string | null;
  employee_id: string | null;
}

async function callAccounts(body: Record<string, unknown>): Promise<void> {
  const { data, error } = await supabase.functions.invoke('beheer-accounts', { body });
  if (error) {
    const status = (error as any).context?.status;
    if (status === 404) throw new Error('De accountfunctie is nog niet geïnstalleerd in Supabase. Zie de handleiding (stap "Accountfunctie installeren").');
    throw new Error('Er is geen verbinding met de accountfunctie. Probeer het opnieuw.');
  }
  if (!data?.ok) throw new Error(data?.error ?? 'Er ging iets mis.');
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s.-]/g, '')
    .trim()
    .split(/\s+/)
    .join('.');

/** Simpel, goed leesbaar wachtwoord zonder verwarrende tekens (geen 0/O, 1/l/I). */
function makePassword(): string {
  const words = ['bakstenen', 'cement', 'mortel', 'steiger', 'dakpan', 'balk', 'beton', 'kozijn', 'hamer', 'plank'];
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  const num = 100 + (a[1] % 900);
  return words[a[0] % words.length] + '-' + num + '-' + words[(a[0] >>> 8) % words.length];
}

export function AdminAccounts({ data, toast, myId }: { data: Data; toast: (m: string) => void; myId: string }) {
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [err, setErr] = useState('');
  const [role, setRole] = useState<'medewerker' | 'admin'>('medewerker');
  const [empId, setEmpId] = useState('');
  const [adminName, setAdminName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState(makePassword);
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [created, setCreated] = useState<{ username: string; password: string } | null>(null);
  const [pwFor, setPwFor] = useState<string | null>(null);
  const [newPw, setNewPw] = useState('');
  const [armed, setArmed] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data: d, error } = await supabase.from('profiles').select('user_id, role, username, display_name, employee_id').order('role').order('display_name');
    if (error) return setErr(error.message);
    setErr('');
    setProfiles((d ?? []) as Profile[]);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const withAccount = new Set((profiles ?? []).map((p) => p.employee_id).filter(Boolean));
  const free = data.employees.filter((e) => !withAccount.has(e.id));

  const pickEmployee = (id: string) => {
    setEmpId(id);
    const e = data.employees.find((x) => x.id === id);
    if (e) setUsername(slug(e.name));
  };

  const create = async (ev: FormEvent) => {
    ev.preventDefault();
    setFormErr('');
    setBusy(true);
    try {
      await callAccounts({
        action: 'create',
        role,
        username: username.trim().toLowerCase(),
        password,
        employee_id: role === 'medewerker' ? empId : null,
        display_name: role === 'admin' ? adminName : null,
      });
      setCreated({ username: username.trim().toLowerCase(), password });
      setEmpId('');
      setUsername('');
      setAdminName('');
      setPassword(makePassword());
      load();
    } catch (e) {
      setFormErr(e instanceof Error ? e.message : 'Er ging iets mis.');
    }
    setBusy(false);
  };

  const savePw = async (userId: string) => {
    setBusy(true);
    try {
      await callAccounts({ action: 'set_password', user_id: userId, password: newPw });
      toast('Wachtwoord gewijzigd. Geef het nieuwe wachtwoord door aan de medewerker.');
      setPwFor(null);
      setNewPw('');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Er ging iets mis.');
    }
    setBusy(false);
  };

  const del = async (p: Profile) => {
    if (armed !== p.user_id) return setArmed(p.user_id);
    setBusy(true);
    try {
      await callAccounts({ action: 'delete', user_id: p.user_id });
      toast('Account verwijderd. De ingevulde uren blijven bewaard.');
      setArmed(null);
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Er ging iets mis.');
      setArmed(null);
    }
    setBusy(false);
  };

  return (
    <div className="ah">
      <h2 className="u-h2">Accounts</h2>
      {err && <div className="banner" role="alert">{err}</div>}

      <form className="ac-form" onSubmit={create}>
        <h3>Nieuw account aanmaken</h3>
        <div className="ar-row">
          <label className="f">Soort account
            <select value={role} onChange={(e) => setRole(e.target.value as 'medewerker' | 'admin')}>
              <option value="medewerker">Medewerker (uren invullen)</option>
              <option value="admin">Beheerder (kantoor, ziet alles)</option>
            </select>
          </label>
          {role === 'medewerker' ? (
            <label className="f">Medewerker uit de planning
              <select value={empId} onChange={(e) => pickEmployee(e.target.value)} required>
                <option value="">{free.length ? 'Kies een medewerker' : 'Alle medewerkers hebben al een account'}</option>
                {free.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>
          ) : (
            <label className="f">Naam
              <input value={adminName} onChange={(e) => { setAdminName(e.target.value); if (!username) setUsername(slug(e.target.value)); }} placeholder="Bijvoorbeeld: Els de Vries" required />
            </label>
          )}
          <label className="f">Gebruikersnaam
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="voornaam.achternaam" required />
          </label>
          <label className="f">Wachtwoord (minimaal 8 tekens)
            <span className="ac-pw">
              <input value={password} onChange={(e) => setPassword(e.target.value)} autoCapitalize="none" spellCheck={false} required minLength={8} />
              <button type="button" className="btn small" onClick={() => setPassword(makePassword())}>Ander</button>
            </span>
          </label>
        </div>
        {formErr && <div className="err" role="alert">{formErr}</div>}
        <div><button className="btn primary" type="submit" disabled={busy}>{busy ? 'Bezig…' : 'Account aanmaken'}</button></div>
      </form>

      {created && (
        <div className="ac-done" role="status">
          <b>Account aangemaakt.</b> Geef dit door aan de medewerker (schrijf het nu op, het wachtwoord wordt hierna niet meer getoond):
          <div className="ac-cred">
            Gebruikersnaam: <b>{created.username}</b>
            <br />
            Wachtwoord: <b>{created.password}</b>
          </div>
          <button className="btn small" onClick={() => setCreated(null)}>Gedaan, verberg dit</button>
        </div>
      )}

      <h3 style={{ margin: '22px 0 8px' }}>Bestaande accounts</h3>
      {!profiles && !err && <div className="center">Laden…</div>}
      <div className="ah-list">
        {(profiles ?? []).map((p) => (
          <section className="ah-row" key={p.user_id}>
            <div className="ac-line">
              <div>
                <b>{p.display_name || p.username || 'Naamloos'}</b>
                <span className={'u-chip ' + (p.role === 'admin' ? 'open' : 'part')} style={{ marginLeft: 8 }}>{p.role === 'admin' ? 'Beheerder' : 'Medewerker'}</span>
                <div className="muted" style={{ fontSize: 13 }}>{p.username ? `Gebruikersnaam: ${p.username}` : 'Inlog met e-mailadres'}</div>
              </div>
              {p.user_id !== myId && (
                <div className="ac-btns">
                  <button className="btn small" onClick={() => { setPwFor(pwFor === p.user_id ? null : p.user_id); setNewPw(makePassword()); }}>Nieuw wachtwoord</button>
                  <button className={'btn small danger' + (armed === p.user_id ? ' armed' : '')} disabled={busy} onClick={() => del(p)}>
                    {armed === p.user_id ? 'Zeker weten? Klik nogmaals' : 'Verwijderen'}
                  </button>
                </div>
              )}
              {p.user_id === myId && <span className="muted">Dit ben jij</span>}
            </div>
            {pwFor === p.user_id && (
              <div className="ac-pwrow">
                <input value={newPw} onChange={(e) => setNewPw(e.target.value)} spellCheck={false} autoCapitalize="none" />
                <button className="btn small primary" disabled={busy || newPw.length < 8} onClick={() => savePw(p.user_id)}>Opslaan</button>
                <button className="btn small" onClick={() => setNewPw(makePassword())}>Ander</button>
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
