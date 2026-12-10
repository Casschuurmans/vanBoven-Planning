import type { ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../supabase';

function Frame({ who, children }: { who: string; children: ReactNode }) {
  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">
            <b>Van Boven</b>
            <span>Aannemers</span>
          </div>
          <div className="userbox">
            <span>{who}</span>
            <button className="btn small" onClick={() => supabase.auth.signOut()}>
              Uitloggen
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">{children}</main>
    </>
  );
}

/** Tijdelijk scherm voor medewerkers tot de urenregistratie (fase 2) klaar is. */
export function EmployeeHome({ name }: { session: Session; name: string | null }) {
  return (
    <Frame who={name || 'Ingelogd'}>
      <div className="page-head">
        <div>
          <h1>Mijn uren</h1>
          <p className="sub">{name ? `Welkom, ${name}.` : 'Welkom.'}</p>
        </div>
      </div>
      <div className="tbl-scroll">
        <div className="empty">De urenregistratie wordt binnenkort geactiveerd. Je kunt nu nog geen uren invullen.</div>
      </div>
    </Frame>
  );
}

/** Account bestaat, maar heeft nog geen rol gekregen (of het profiel kon niet worden geladen). */
export function NoAccess({ session, message }: { session: Session; message?: string }) {
  return (
    <Frame who={session.user.email ?? ''}>
      <div className="banner" role="alert" style={{ marginTop: 24 }}>
        Dit account is nog niet ingesteld. Neem contact op met de beheerder.
        {message ? <div style={{ marginTop: 6, fontSize: 12 }}>Technische melding: {message}</div> : null}
      </div>
    </Frame>
  );
}
