import { brandOf, logoOf } from './provider-logos';
import { PRESETS } from './provider-presets';

const oidc = (issuer: string) => ({ kind: 'oidc' as const, issuer });

describe('logos of the sign-in providers', () => {
  it('knows the brand by the issuer', () => {
    expect(brandOf({ kind: 'github', issuer: 'https://github.com' })).toBe('github');
    expect(brandOf(oidc('https://login.microsoftonline.com/1234/v2.0'))).toBe('microsoft');
    expect(brandOf(oidc('https://sso.example.org/realms/staff'))).toBe('keycloak');
    expect(brandOf(oidc('https://accounts.google.com.example.org'))).toBeNull();
    expect(brandOf(oidc('https://regapp.nfdi-aai.de/oidc/realms/nfdi'))).toBeNull();
    expect(brandOf(oidc('no address'))).toBeNull();
  });

  it('has a logo for the templates with a fixed address', () => {
    const without = PRESETS.filter((p) => p.values.issuer && !logoOf({ kind: p.values.kind!, issuer: p.values.issuer }));
    expect(without.map((p) => p.id)).toEqual(['nfdi']);
  });

  it('knows Microsoft whichever accounts are chosen', () => {
    const choices = PRESETS.find((p) => p.id === 'microsoft')!.choices!.options;
    const issuers = choices.flatMap((c) => c.issuer ?? []);
    expect(issuers.length).toBe(3);
    expect(new Set(issuers.map((i) => brandOf(oidc(i))))).toEqual(new Set(['microsoft']));
    // Open to the world: an admin approves. One organisation: its own people.
    expect(choices.map((c) => [c.id, c.signup])).toEqual([
      ['all', 'approval'], ['organizations', 'approval'], ['personal', 'approval'], ['one', 'open'],
    ]);
  });
});
