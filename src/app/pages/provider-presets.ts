import { OidcProviderInput } from '../core/models';

/**
 * Ready-made settings for well-known sign-in providers. Picking one fills the
 * form; the admin adds the client ID and secret from the provider's console.
 */
export interface ProviderPreset {
  id: string;
  label: string;
  values: Partial<OidcProviderInput>;
  /** Where to create the client (OAuth app) at the provider. */
  console?: { url: string; text: string };
  /** One line on what to watch out for. */
  note?: string;
  /** The issuer has a part to fill in, e.g. a tenant or realm. */
  placeholder?: { label: string; hint: string; issuer: (value: string) => string };
  /** Whose accounts: each choice has its issuer, or asks for the placeholder. */
  choices?: { label: string; options: ProviderChoice[] };
}

export interface ProviderChoice {
  id: string;
  label: string;
  /** Missing: the placeholder is asked for. */
  issuer?: string;
  signup: OidcProviderInput['signup'];
  hint: string;
}

const server = { kind: 'oidc', flow: 'server' } as const;

export const PRESETS: ProviderPreset[] = [
  {
    id: 'google',
    label: 'Google',
    values: { ...server, name: 'Google', issuer: 'https://accounts.google.com', scopes: 'openid profile email', id_claim: 'sub', name_claim: 'name', signup: 'approval' },
    console: { url: 'https://console.cloud.google.com/apis/credentials', text: 'Google Cloud console → Credentials → OAuth client ID (Web application)' },
    note: 'Anyone with a Google account can ask to join; new members wait for approval.',
  },
  {
    id: 'orcid',
    label: 'ORCID',
    values: { ...server, name: 'ORCID', issuer: 'https://orcid.org', scopes: 'openid', id_claim: 'sub', name_claim: 'name', signup: 'approval' },
    console: { url: 'https://orcid.org/developer-tools', text: 'ORCID → Developer tools (public API client)' },
    note: 'The member identity is the ORCID iD. ORCID gives no e-mail address.',
  },
  {
    id: 'github',
    label: 'GitHub',
    values: { kind: 'github', flow: 'server', name: 'GitHub', issuer: 'https://github.com', scopes: 'read:user', id_claim: 'id', name_claim: 'name', signup: 'approval' },
    console: { url: 'https://github.com/settings/developers', text: 'GitHub → Settings → Developer settings → OAuth Apps' },
  },
  {
    id: 'microsoft',
    label: 'Microsoft (Entra ID)',
    values: { ...server, name: 'Microsoft', scopes: 'openid profile email', id_claim: 'sub', name_claim: 'name', signup: 'approval' },
    console: { url: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade', text: 'Microsoft Entra admin center → App registrations' },
    choices: {
      label: 'Whose accounts',
      options: [
        {
          id: 'all',
          label: 'Every organisation, and personal accounts',
          issuer: 'https://login.microsoftonline.com/common/v2.0',
          signup: 'approval',
          hint: 'Account type of the app registration: “Any Entra ID Tenant + Personal Microsoft accounts”. Some organisations let their people use an app only after their own administrator has agreed.',
        },
        {
          id: 'organizations',
          label: 'Every organisation (work and school accounts)',
          issuer: 'https://login.microsoftonline.com/organizations/v2.0',
          signup: 'approval',
          hint: 'Account type of the app registration: “Multiple Entra ID tenants”. Some organisations let their people use an app only after their own administrator has agreed.',
        },
        {
          id: 'personal',
          label: 'Personal accounts (outlook.com, hotmail.com, …)',
          issuer: 'https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0',
          signup: 'approval',
          hint: 'Account type of the app registration: “Personal accounts only”, or the one that also includes every Entra ID tenant.',
        },
        {
          id: 'one',
          label: 'One organisation',
          signup: 'open',
          hint: 'Account type of the app registration: “Single tenant only”. New members can edit right away; change it below if needed.',
        },
      ],
    },
    placeholder: {
      label: 'Tenant ID',
      hint: 'Directory (tenant) ID of the organisation, shown on the app registration’s overview.',
      issuer: (t) => `https://login.microsoftonline.com/${t || '<tenant-id>'}/v2.0`,
    },
  },
  {
    id: 'gitlab',
    label: 'GitLab',
    values: { ...server, name: 'GitLab', issuer: 'https://gitlab.com', scopes: 'openid profile email', id_claim: 'sub', name_claim: 'name', signup: 'approval' },
    console: { url: 'https://gitlab.com/-/user_settings/applications', text: 'GitLab → Preferences → Applications (scopes: openid, profile, email)' },
    note: 'For a self-hosted GitLab, change the issuer to its address.',
  },
  {
    id: 'nfdi',
    label: 'NFDI AAI',
    values: { ...server, name: 'NFDI AAI', issuer: 'https://infraproxy.nfdi-aai.dfn.de', scopes: 'openid profile email', id_claim: 'sub', name_claim: 'name', signup: 'open' },
    console: { url: 'https://doc.nfdi-aai.de/', text: 'NFDI AAI documentation → service registration' },
    note: 'This is the NFDI Infrastructure Proxy. A consortium’s community AAI has its own issuer, e.g. RegApp: https://regapp.nfdi-aai.de/oidc/realms/nfdi.',
  },
  {
    id: 'keycloak',
    label: 'Keycloak',
    values: { ...server, name: 'Keycloak', scopes: 'openid profile email', id_claim: 'sub', name_claim: 'name', signup: 'open' },
    note: 'Usually an institution’s own single sign-on: new members are active at once. Keycloak also works in the browser.',
    placeholder: {
      label: 'Realm URL',
      hint: 'The Keycloak address and realm, e.g. https://sso.example.org/realms/staff.',
      issuer: (u) => u.trim().replace(/\/+$/, ''),
    },
  },
];
