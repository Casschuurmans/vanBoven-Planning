-- Koppelt een testaccount aan een medewerker uit de planning.
--
-- Voorbereiding:
--  1. Maak in de planning (tabblad Medewerkers) een medewerker "Test Medewerker".
--  2. Supabase > Authentication > Users > Add user > Create new user:
--       E-mail:    test.medewerker@planning.vanboven.app
--       Wachtwoord: kies er een (minstens 8 tekens)
--       Zet "Auto Confirm User" AAN.
--  3. Plak dit bestand in de SQL Editor en klik op Run.
--
-- Daarna log je in de app in met gebruikersnaam: test.medewerker

insert into public.profiles (user_id, role, username, display_name, employee_id)
select u.id, 'medewerker', 'test.medewerker', e.name, e.id
from auth.users u
cross join public.employees e
where u.email = 'test.medewerker@planning.vanboven.app'
  and e.name = 'Test Medewerker'
on conflict (user_id) do update
  set role = 'medewerker', username = excluded.username,
      display_name = excluded.display_name, employee_id = excluded.employee_id;

-- Controle: dit moet precies 1 regel tonen
select username, role, display_name from public.profiles where username = 'test.medewerker';
