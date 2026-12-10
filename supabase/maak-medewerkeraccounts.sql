-- Koppelt medewerkersaccounts aan de medewerkers uit de planning. Werkt voor meerdere medewerkers tegelijk.
--
-- Voorbereiding, per medewerker:
--  1. Zorg dat de medewerker bestaat in de planning (tabblad Medewerkers).
--  2. Supabase > Authentication > Users > Add user > Create new user:
--       E-mail:     gebruikersnaam@planning.vanboven.app   (bijvoorbeeld jan.vandenberg@planning.vanboven.app)
--       Wachtwoord: kies een wachtwoord en geef dat aan de medewerker
--       Zet "Auto Confirm User" AAN.
--     De gebruikersnaam in het e-mailadres is wat de medewerker straks intypt, zonder het stuk achter de @.
--     Gebruik kleine letters, zonder spaties.
--  3. Vul hieronder de lijst in (per regel: gebruikersnaam en de naam EXACT zoals in de planning) en klik op Run.
--
-- Veilig om opnieuw uit te voeren, ook als je later medewerkers toevoegt aan de lijst.

insert into public.profiles (user_id, role, username, display_name, employee_id)
select u.id, 'medewerker', v.username, e.name, e.id
from (values
  ('jan.vandenberg', 'Jan van den Berg'),
  ('piet.hendriks',  'Piet Hendriks')
  -- voeg hier regels toe, met een komma achter elke regel behalve de laatste
) as v(username, planning_naam)
join auth.users u on u.email = lower(v.username) || '@planning.vanboven.app'
join public.employees e on e.name = v.planning_naam
on conflict (user_id) do update
  set role = 'medewerker', username = excluded.username,
      display_name = excluded.display_name, employee_id = excluded.employee_id
  where public.profiles.role = 'medewerker';   -- een beheerdersaccount wordt nooit overschreven

-- Controle 1: gekoppelde medewerkers (dit zijn er zoveel als je hierboven hebt ingevuld)
select p.username, p.display_name as medewerker, p.role
from public.profiles p where p.role = 'medewerker' order by p.username;

-- Controle 2: accounts die nog GEEN koppeling hebben (hier hoort niemand te staan die al klaar zou zijn)
select u.email as account_zonder_koppeling
from auth.users u
where not exists (select 1 from public.profiles p where p.user_id = u.id)
order by u.email;
