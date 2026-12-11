# Urenregistratie lanceren – Van Boven Aannemers

Doe de stappen in deze volgorde. Reken op ongeveer 30 minuten voor de eerste keer.

## Stap 1 – Database klaarmaken (Supabase)
Supabase > SQL Editor > New query. Plak, per bestand, de hele inhoud en klik **Run**:
1. `supabase/fase1-rollen-en-uren.sql` (alleen als je dit nog niet had gedaan). Let op: alle accounts die nu bestaan worden beheerder. Dat ben jij en je collega's van kantoor.
2. `supabase/fase2-update.sql` (vrij opgeven per halve dag of aantal uren).
Beide bestanden kun je veilig opnieuw uitvoeren. Je krijgt "Success".

## Stap 2 – Nieuwe versie van de app online zetten
1. Pak de zip uit op je computer.
2. GitHub > je planning-repository > Add file > Upload files. Sleep de **inhoud** van de uitgepakte map erin (mappen `src`, `supabase`, `public` en de losse bestanden). Bevestig met Commit changes.
3. Vercel bouwt automatisch opnieuw (1 à 2 minuten). Je omgevingsvariabelen blijven staan.
4. Log in als beheerder: de planning werkt zoals voorheen.

## Stap 3 – Medewerkersaccounts aanmaken (Supabase)
Per medewerker:
1. Zorg dat de medewerker in de planning staat (tabblad Medewerkers).
2. Supabase > Authentication > Users > Add user > Create new user.
   - E-mail: `gebruikersnaam@planning.vanboven.app`, bijvoorbeeld `jan.vandenberg@planning.vanboven.app` (kleine letters, geen spaties)
   - Wachtwoord: kies er een en geef het door aan de medewerker
   - **Auto Confirm User** aan
3. De medewerker typt bij het inloggen alleen `jan.vandenberg`, zonder het stuk achter de @.

## Stap 4 – Accounts koppelen aan de planning
1. Open `supabase/maak-medewerkeraccounts.sql`, vervang de voorbeeldregels door jouw medewerkers (gebruikersnaam en naam **precies** zoals in de planning) en klik Run.
2. Onderaan zie je twee controles: de gekoppelde medewerkers, en accounts zonder koppeling (die lijst moet leeg zijn voor mensen die klaar zijn).
Later nieuwe medewerker? Stap 3 en 4 herhalen. Je kunt de lijst gewoon aanvullen.

## Stap 5 – Testen
1. Test eerst met 1 of 2 medewerkers op hun telefoon: inloggen, uren invullen, vrij opgeven, week indienen.
2. Controle beveiliging: `supabase/controle-beveiliging.sql` (zie uitleg bovenin dat bestand).
3. Een medewerker ziet nooit de planning, ook niet via een direct adres. Dat is in de database afgedwongen.
4. Beheerder: in de planning staat nu een tab **Uren**. Daar zie je per week wie heeft ingediend en wat er is ingevuld (klik op een naam). Met **Week heropenen** kan de medewerker weer wijzigen. Dit wordt vastgelegd in de wijzigingshistorie.

## Goed om te weten
- Een volle dag is 8 uur. Vrije uren tellen mee. Een week kan pas worden ingediend als alle 5 dagen compleet zijn.
- Medewerkers kunnen 10 weken terug en 1 week vooruit.
- Alleen projecten met status "In uitvoering" zijn te kiezen.
- Wachtwoord vergeten: Supabase > Authentication > Users > de gebruiker > Reset password / nieuw wachtwoord instellen.

## Rapporten en Excel (fase 4)
Tab **Rapporten**: kies een periode (of eigen datums), eventueel een medewerker of project, en bekijk de uren per medewerker per week, per project (klik een project open voor de uren per medewerker) of alle regels. Met **Exporteer naar Excel** krijg je een bestand met vijf tabbladen: per medewerker per week, per project, project per medewerker, alle regels (met werkzaamheden en materialen) en vrije uren. Met het vinkje "Alleen ingediende weken" tel je alleen definitieve uren mee.

## Accounts aanmaken in de app (fase 5)
Tab **Accounts**: kies een medewerker uit de planning, de gebruikersnaam wordt voorgesteld, er wordt een wachtwoord bedacht, klik op Account aanmaken. Je kunt hier ook een nieuw wachtwoord instellen, een account verwijderen (de uren blijven bewaard) en een kantooraccount (beheerder) aanmaken.

**Eenmalig: de accountfunctie installeren in Supabase** (zonder dit werkt alleen de tab Accounts niet):
1. Supabase > **Edge Functions** > **Deploy a new function** > **Via Editor**.
2. Functienaam: `beheer-accounts` (precies zo).
3. Wis de voorbeeldcode, plak de inhoud van `supabase/functions/beheer-accounts/index.ts` en klik op **Deploy function**.
4. Laat de instelling "Verify JWT" **aan** staan (standaard). Je hoeft geen sleutels in te vullen, Supabase regelt die zelf.
Daarna werkt de tab Accounts. Alleen een ingelogde beheerder kan de functie gebruiken.

## Nog te bouwen (eventueel later)
Uren van een medewerker als beheerder zelf aanpassen (nu: week heropenen).
