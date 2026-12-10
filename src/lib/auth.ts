/**
 * Medewerkers loggen in met een gebruikersnaam. Supabase werkt met e-mailadressen, dus daar wordt
 * achter de schermen een verzonnen adres van gemaakt. Er wordt nooit een e-mail naartoe gestuurd.
 * Dit domein moet overeenkomen met de accounts in Supabase.
 */
export const USERNAME_DOMAIN = 'planning.vanboven.app';

export function toLoginEmail(input: string): string {
  const v = input.trim();
  if (v.includes('@')) return v;
  return v.toLowerCase().replace(/\s+/g, '') + '@' + USERNAME_DOMAIN;
}
