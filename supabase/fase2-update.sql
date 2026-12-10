-- Van Boven Aannemers - Fase 2: vrij opgeven per halve dag of per aantal uren
-- Plak dit hele bestand in Supabase > SQL Editor > New query en klik op Run.
-- Voer dit uit NADAT fase1-rollen-en-uren.sql is uitgevoerd, en VOORDAT je de nieuwe versie van de app uploadt.
-- Veilig om opnieuw uit te voeren.
--
-- Wat dit doet: een vrije dag kan nu ook een halve dag of een paar uur zijn (in kwartieren).
-- Vrije uren tellen mee voor de 8 uur van een volle dag, ook bij het indienen van een week.

-- 1. Aantal vrije minuten per dag (480 = hele dag, 240 = halve dag)
alter table public.time_days_off add column if not exists minutes int not null default 480;
alter table public.time_days_off drop constraint if exists time_days_off_minutes_check;
alter table public.time_days_off
  add constraint time_days_off_minutes_check check (minutes > 0 and minutes <= 480 and minutes % 15 = 0);

-- 2. Vrij mag ook worden aangepast (niet alleen toegevoegd of verwijderd)
drop policy if exists "vrij: wijzigen" on public.time_days_off;
create policy "vrij: wijzigen" on public.time_days_off for update to authenticated
  using (public.is_admin() or (employee_id = public.my_employee_id() and not public.week_locked(employee_id, work_date)))
  with check (public.is_admin() or (employee_id = public.my_employee_id() and not public.week_locked(employee_id, work_date)));

-- 3. Controles bij uren: alleen een HELE vrije dag blokkeert nog uren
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
    if exists (
      select 1 from public.time_days_off
      where employee_id = new.employee_id and work_date = new.work_date and minutes >= 480
    ) then
      raise exception 'Deze dag is helemaal als vrij opgegeven. Haal eerst het vrij weg.';
    end if;
  end if;
  return new;
end $$;

-- 4. Controles bij vrij: samen met de gewerkte uren niet meer dan 8 uur
create or replace function public.time_days_off_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare worked int;
begin
  select coalesce(sum(minutes), 0) into worked
    from public.time_entries where employee_id = new.employee_id and work_date = new.work_date;
  if worked + new.minutes > 480 then
    raise exception 'Samen met de al ingevulde uren is dit meer dan 8 uur. Kies minder vrije uren.';
  end if;
  return new;
end $$;
drop trigger if exists time_days_off_guard on public.time_days_off;
create trigger time_days_off_guard before insert or update on public.time_days_off
  for each row execute function public.time_days_off_guard();

-- 5. Een week indienen: elke dag moet gewerkte uren + vrije uren >= 8 uur hebben
create or replace function public.submit_week(p_week_start date) returns void
language plpgsql security definer set search_path = public as $$
declare
  emp uuid := public.my_employee_id();
  d date;
  worked int;
  offm int;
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
    select coalesce(sum(minutes), 0) into worked from public.time_entries where employee_id = emp and work_date = d;
    select coalesce(max(minutes), 0) into offm from public.time_days_off where employee_id = emp and work_date = d;
    if worked + offm < 480 then
      missing := missing || to_char(d, 'DD-MM');
    end if;
  end loop;
  if array_length(missing, 1) > 0 then
    raise exception 'Deze dagen zijn nog niet compleet: %', array_to_string(missing, ', ');
  end if;
  insert into public.time_weeks (employee_id, week_start, status, submitted_at)
  values (emp, p_week_start, 'ingediend', now())
  on conflict (employee_id, week_start) do update set status = 'ingediend', submitted_at = now();
end $$;
