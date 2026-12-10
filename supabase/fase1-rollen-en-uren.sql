-- Van Boven Aannemers - Fase 1: rollen, beveiliging en urentabellen
-- Plak dit hele bestand in Supabase > SQL Editor > New query en klik op Run.
-- Veilig om opnieuw uit te voeren. Voer dit uit VOORDAT je de nieuwe versie van de app uploadt.
--
-- Wat dit doet:
--  1. Maakt een tabel met rollen (beheerder of medewerker). Alle accounts die nu bestaan worden beheerder.
--  2. Zet de planning op slot voor iedereen behalve beheerders.
--  3. Maakt de tabellen voor de urenregistratie, met beveiliging en een vergrendeling van ingediende weken.

------------------------------------------------------------------------------
-- 1. Profielen en rollen
------------------------------------------------------------------------------
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'medewerker' check (role in ('admin','medewerker')),
  username text,
  display_name text,
  employee_id uuid unique references public.employees(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_username_idx on public.profiles (lower(username));

-- Alle bestaande accounts zijn beheerder. Dit gebeurt alleen de eerste keer.
insert into public.profiles (user_id, role)
select id, 'admin' from auth.users
where not exists (select 1 from public.profiles);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where user_id = auth.uid() and role = 'admin');
$$;

create or replace function public.my_employee_id() returns uuid
language sql stable security definer set search_path = public as $$
  select employee_id from public.profiles where user_id = auth.uid();
$$;

alter table public.profiles enable row level security;
drop policy if exists "profiel: eigen of beheerder lezen" on public.profiles;
drop policy if exists "profiel: beheerder beheert" on public.profiles;
create policy "profiel: eigen of beheerder lezen" on public.profiles
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "profiel: beheerder beheert" on public.profiles
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

------------------------------------------------------------------------------
-- 2. Planning alleen voor beheerders
------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['employees','projects','assignments','absences'] loop
    execute format('drop policy if exists "ingelogd: alles" on public.%I', t);
    execute format('drop policy if exists "beheerder: alles" on public.%I', t);
    execute format(
      'create policy "beheerder: alles" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- Medewerkers zien alleen naam, nummer en status van projecten (geen omschrijving of personeelsbehoefte).
create or replace view public.hours_projects as
  select id, name, number, status, kind, (status = 'In uitvoering') as selectable
  from public.projects;
revoke all on public.hours_projects from anon;
grant select on public.hours_projects to authenticated;

------------------------------------------------------------------------------
-- 3. Urentabellen
------------------------------------------------------------------------------
-- Een regel: uren (in minuten, per kwartier) op een project of een losse klus
create table if not exists public.time_entries (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  work_date date not null check (extract(isodow from work_date) between 1 and 5),
  minutes int not null check (minutes > 0 and minutes <= 1440 and minutes % 15 = 0),
  project_id uuid references public.projects(id) on delete restrict,
  is_loose boolean not null default false,
  note text not null default '',        -- opmerking, bij een losse klus de verplichte omschrijving
  materials text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (is_loose and project_id is null and length(trim(note)) > 0)
    or (not is_loose and project_id is not null)
  )
);
create index if not exists time_entries_emp_date_idx on public.time_entries (employee_id, work_date);
create index if not exists time_entries_project_idx on public.time_entries (project_id);

-- Een dag die de medewerker als "vrij" markeert (telt als compleet)
create table if not exists public.time_days_off (
  employee_id uuid not null references public.employees(id) on delete restrict,
  work_date date not null check (extract(isodow from work_date) between 1 and 5),
  created_at timestamptz not null default now(),
  primary key (employee_id, work_date)
);

-- Status van een week. Geen regel betekent: open.
create table if not exists public.time_weeks (
  employee_id uuid not null references public.employees(id) on delete restrict,
  week_start date not null check (extract(isodow from week_start) = 1),
  status text not null default 'open' check (status in ('open','ingediend')),
  submitted_at timestamptz,
  reopened_at timestamptz,
  reopened_by uuid references auth.users(id),
  primary key (employee_id, week_start)
);

-- Wijzigingshistorie van beheerders
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  table_name text not null,
  action text not null,
  row_old jsonb,
  row_new jsonb
);

-- Is de week van deze medewerker ingediend?
create or replace function public.week_locked(p_emp uuid, p_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.time_weeks
    where employee_id = p_emp and week_start = date_trunc('week', p_date)::date and status = 'ingediend'
  );
$$;

-- Controles die de database zelf afdwingt
create or replace function public.time_entries_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if not public.is_admin() then
    if new.project_id is not null and (tg_op = 'INSERT' or new.project_id is distinct from old.project_id) then
      if not exists (select 1 from public.projects where id = new.project_id and status = 'In uitvoering') then
        raise exception 'Dit project is niet actief en kan niet meer worden gekozen.';
      end if;
    end if;
    if exists (select 1 from public.time_days_off where employee_id = new.employee_id and work_date = new.work_date) then
      raise exception 'Deze dag is als vrij gemarkeerd. Haal eerst het vinkje weg.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists time_entries_guard on public.time_entries;
create trigger time_entries_guard before insert or update on public.time_entries
  for each row execute function public.time_entries_guard();

create or replace function public.time_days_off_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.time_entries where employee_id = new.employee_id and work_date = new.work_date) then
    raise exception 'Er zijn al uren ingevuld op deze dag. Verwijder die eerst om de dag als vrij te markeren.';
  end if;
  return new;
end $$;
drop trigger if exists time_days_off_guard on public.time_days_off;
create trigger time_days_off_guard before insert on public.time_days_off
  for each row execute function public.time_days_off_guard();

-- Wijzigingshistorie: legt alleen wijzigingen door beheerders vast
create or replace function public.audit_admin_changes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then
    insert into public.audit_log (user_id, table_name, action, row_old, row_new)
    values (
      auth.uid(), tg_table_name, tg_op,
      case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
      case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end
    );
  end if;
  return null;
end $$;
do $$
declare t text;
begin
  foreach t in array array['time_entries','time_days_off','time_weeks'] loop
    execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.audit_admin_changes()', t);
  end loop;
end $$;

------------------------------------------------------------------------------
-- 4. Beveiliging van de urentabellen (RLS)
------------------------------------------------------------------------------
alter table public.time_entries  enable row level security;
alter table public.time_days_off enable row level security;
alter table public.time_weeks    enable row level security;
alter table public.audit_log     enable row level security;

-- Uren: medewerker alleen eigen regels, en niet meer als de week is ingediend. Beheerder alles.
drop policy if exists "uren: lezen" on public.time_entries;
drop policy if exists "uren: invoegen" on public.time_entries;
drop policy if exists "uren: wijzigen" on public.time_entries;
drop policy if exists "uren: verwijderen" on public.time_entries;
create policy "uren: lezen" on public.time_entries for select to authenticated
  using (public.is_admin() or employee_id = public.my_employee_id());
create policy "uren: invoegen" on public.time_entries for insert to authenticated
  with check (public.is_admin() or (employee_id = public.my_employee_id() and not public.week_locked(employee_id, work_date)));
create policy "uren: wijzigen" on public.time_entries for update to authenticated
  using (public.is_admin() or (employee_id = public.my_employee_id() and not public.week_locked(employee_id, work_date)))
  with check (public.is_admin() or (employee_id = public.my_employee_id() and not public.week_locked(employee_id, work_date)));
create policy "uren: verwijderen" on public.time_entries for delete to authenticated
  using (public.is_admin() or (employee_id = public.my_employee_id() and not public.week_locked(employee_id, work_date)));

-- Vrije dagen: zelfde regels
drop policy if exists "vrij: lezen" on public.time_days_off;
drop policy if exists "vrij: invoegen" on public.time_days_off;
drop policy if exists "vrij: verwijderen" on public.time_days_off;
create policy "vrij: lezen" on public.time_days_off for select to authenticated
  using (public.is_admin() or employee_id = public.my_employee_id());
create policy "vrij: invoegen" on public.time_days_off for insert to authenticated
  with check (public.is_admin() or (employee_id = public.my_employee_id() and not public.week_locked(employee_id, work_date)));
create policy "vrij: verwijderen" on public.time_days_off for delete to authenticated
  using (public.is_admin() or (employee_id = public.my_employee_id() and not public.week_locked(employee_id, work_date)));

-- Weken: medewerker leest alleen de eigen status. Indienen gaat via submit_week(), niet direct.
drop policy if exists "weken: lezen" on public.time_weeks;
drop policy if exists "weken: beheerder beheert" on public.time_weeks;
create policy "weken: lezen" on public.time_weeks for select to authenticated
  using (public.is_admin() or employee_id = public.my_employee_id());
create policy "weken: beheerder beheert" on public.time_weeks for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Wijzigingshistorie: alleen beheerders lezen
drop policy if exists "historie: beheerder leest" on public.audit_log;
create policy "historie: beheerder leest" on public.audit_log for select to authenticated
  using (public.is_admin());

------------------------------------------------------------------------------
-- 5. Week indienen en heropenen
------------------------------------------------------------------------------
-- Controleert in de database of elke werkdag (ma t/m vr) 8 uur heeft of als vrij is gemarkeerd.
create or replace function public.submit_week(p_week_start date) returns void
language plpgsql security definer set search_path = public as $$
declare
  emp uuid := public.my_employee_id();
  d date;
  mins int;
  missing text[] := '{}';
  i int;
begin
  if auth.uid() is null or emp is null then
    raise exception 'Er is geen medewerker gekoppeld aan dit account.';
  end if;
  if extract(isodow from p_week_start) <> 1 then
    raise exception 'Een week begint op maandag.';
  end if;
  if exists (select 1 from public.time_weeks where employee_id = emp and week_start = p_week_start and status = 'ingediend') then
    raise exception 'Deze week is al ingediend.';
  end if;
  for i in 0..4 loop
    d := p_week_start + i;
    if not exists (select 1 from public.time_days_off where employee_id = emp and work_date = d) then
      select coalesce(sum(minutes), 0) into mins from public.time_entries where employee_id = emp and work_date = d;
      if mins < 480 then
        missing := missing || to_char(d, 'DD-MM');
      end if;
    end if;
  end loop;
  if array_length(missing, 1) > 0 then
    raise exception 'Deze dagen zijn nog niet compleet: %', array_to_string(missing, ', ');
  end if;
  insert into public.time_weeks (employee_id, week_start, status, submitted_at)
  values (emp, p_week_start, 'ingediend', now())
  on conflict (employee_id, week_start) do update set status = 'ingediend', submitted_at = now();
end $$;

create or replace function public.reopen_week(p_employee uuid, p_week_start date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Alleen een beheerder kan een week heropenen.';
  end if;
  update public.time_weeks
     set status = 'open', reopened_at = now(), reopened_by = auth.uid()
   where employee_id = p_employee and week_start = p_week_start;
end $$;

revoke execute on function public.submit_week(date) from anon;
revoke execute on function public.reopen_week(uuid, date) from anon;
grant execute on function public.submit_week(date) to authenticated;
grant execute on function public.reopen_week(uuid, date) to authenticated;

------------------------------------------------------------------------------
-- Terugdraaien (alleen als er iets misgaat en jij niet meer in de planning komt):
--   do $$ declare t text; begin
--     foreach t in array array['employees','projects','assignments','absences'] loop
--       execute format('drop policy if exists "beheerder: alles" on public.%I', t);
--       execute format('create policy "ingelogd: alles" on public.%I for all to authenticated using (true) with check (true)', t);
--     end loop; end $$;
------------------------------------------------------------------------------
