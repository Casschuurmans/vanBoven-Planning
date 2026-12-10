-- Controleert wat het testaccount mag zien. Verandert niets in de database.
--
-- Vervang hieronder JOUW-UUID (op de regel met set_config) door het "User UID" van het
-- testaccount: Supabase > Authentication > Users > klik op test.medewerker@planning.vanboven.app > kopieer "User UID".
-- Laat de aanhalingstekens staan. Plak daarna alles in de SQL Editor en klik op Run.
--
-- Verwacht resultaat:
--   rol                      authenticated
--   projecten                0
--   medewerkers              0
--   planning                 0
--   afwezigheid              0
--   profielen (eigen)        1
--   projectenlijst voor uren 1 of meer (alleen naam, nummer en status)
-- Staat bij "rol" iets anders dan "authenticated", of zijn de nullen geen nullen? Stuur me dan de uitkomst.

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"JOUW-UUID","role":"authenticated"}', true);

select 'rol' as onderdeel, current_user::text as uitkomst
union all select 'projecten', count(*)::text from public.projects
union all select 'medewerkers', count(*)::text from public.employees
union all select 'planning', count(*)::text from public.assignments
union all select 'afwezigheid', count(*)::text from public.absences
union all select 'profielen (eigen)', count(*)::text from public.profiles
union all select 'projectenlijst voor uren', count(*)::text from public.hours_projects;
