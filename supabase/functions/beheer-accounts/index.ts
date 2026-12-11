// Van Boven Aannemers - accountbeheer voor beheerders.
// Draait in Supabase (Edge Functions). Alleen een ingelogde beheerder mag deze functie gebruiken.
// De "service"-sleutel die hiervoor nodig is staat veilig in Supabase zelf en komt nooit in de app of in GitHub.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const DOMAIN = 'planning.vanboven.app'; // moet gelijk zijn aan USERNAME_DOMAIN in src/lib/auth.ts

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (error: string) => reply({ ok: false, error });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization') ?? '';

    // 1. Wie belt er? Alleen een ingelogde beheerder komt verder.
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    if (whoErr || !who.user) return fail('Je bent niet ingelogd.');
    const me = who.user.id;
    const { data: myProfile } = await admin.from('profiles').select('role').eq('user_id', me).maybeSingle();
    if (myProfile?.role !== 'admin') return fail('Alleen een beheerder mag accounts beheren.');

    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? '');

    // 2. Account aanmaken
    if (action === 'create') {
      const username = String(body.username ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      const role = body.role === 'admin' ? 'admin' : 'medewerker';
      const employeeId = body.employee_id ? String(body.employee_id) : null;
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) return fail('Gebruik voor de gebruikersnaam 3 tot 30 tekens: kleine letters, cijfers, punt, streepje of underscore. Geen spaties.');
      if (password.length < 8) return fail('Het wachtwoord moet minimaal 8 tekens lang zijn.');
      let displayName = String(body.display_name ?? '').trim();
      if (role === 'medewerker') {
        if (!employeeId) return fail('Kies de medewerker uit de planning waar dit account bij hoort.');
        const { data: emp } = await admin.from('employees').select('id,name').eq('id', employeeId).maybeSingle();
        if (!emp) return fail('Deze medewerker bestaat niet in de planning.');
        const { data: taken } = await admin.from('profiles').select('user_id').eq('employee_id', employeeId).maybeSingle();
        if (taken) return fail('Deze medewerker heeft al een account.');
        displayName = emp.name;
      } else if (!displayName) {
        displayName = username;
      }
      const { data: dup } = await admin.from('profiles').select('user_id').ilike('username', username).maybeSingle();
      if (dup) return fail('Deze gebruikersnaam bestaat al.');

      const { data: created, error: cErr } = await admin.auth.admin.createUser({
        email: `${username}@${DOMAIN}`,
        password,
        email_confirm: true,
      });
      if (cErr || !created.user) {
        return fail(/already|registered|exists/i.test(cErr?.message ?? '') ? 'Deze gebruikersnaam bestaat al.' : 'Account aanmaken is niet gelukt: ' + (cErr?.message ?? 'onbekende fout'));
      }
      const { error: pErr } = await admin.from('profiles').upsert(
        { user_id: created.user.id, role, username, display_name: displayName, employee_id: role === 'medewerker' ? employeeId : null },
        { onConflict: 'user_id' },
      );
      if (pErr) {
        await admin.auth.admin.deleteUser(created.user.id); // niets half laten staan
        return fail('Koppelen is niet gelukt: ' + pErr.message);
      }
      return reply({ ok: true });
    }

    // 3. Wachtwoord opnieuw instellen
    if (action === 'set_password') {
      const userId = String(body.user_id ?? '');
      const password = String(body.password ?? '');
      if (password.length < 8) return fail('Het wachtwoord moet minimaal 8 tekens lang zijn.');
      const { error } = await admin.auth.admin.updateUserById(userId, { password });
      if (error) return fail('Wachtwoord wijzigen is niet gelukt: ' + error.message);
      return reply({ ok: true });
    }

    // 4. Account verwijderen (de ingevulde uren blijven bewaard, die horen bij de medewerker)
    if (action === 'delete') {
      const userId = String(body.user_id ?? '');
      if (userId === me) return fail('Je kunt je eigen account niet verwijderen.');
      const { data: target } = await admin.from('profiles').select('role').eq('user_id', userId).maybeSingle();
      if (target?.role === 'admin') {
        const { count } = await admin.from('profiles').select('user_id', { count: 'exact', head: true }).eq('role', 'admin');
        if ((count ?? 0) <= 1) return fail('Dit is de laatste beheerder en kan niet worden verwijderd.');
      }
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) return fail('Verwijderen is niet gelukt: ' + error.message);
      return reply({ ok: true });
    }

    return fail('Onbekende actie.');
  } catch (e) {
    return fail('Er ging iets mis: ' + (e instanceof Error ? e.message : String(e)));
  }
});
