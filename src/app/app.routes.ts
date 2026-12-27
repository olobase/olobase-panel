import { Routes } from '@angular/router';

import { ApiKeysPage } from './pages/api-keys-page';
import { AuthCallbackPage } from './pages/auth-callback-page';
import { EntityPage } from './pages/entity-page';
import { HistoryPage } from './pages/history-page';
import { ListPage } from './pages/list-page';
import { LoginPage } from './pages/login-page';
import { MembersPage } from './pages/members-page';
import { OidcProvidersPage } from './pages/oidc-providers-page';
import { RecentChangesPage } from './pages/recent-changes-page';
import { RevisionPage } from './pages/revision-page';
import { SearchPage } from './pages/search-page';
import { SettingsPage } from './pages/settings-page';

export const routes: Routes = [
  { path: '', component: RecentChangesPage, title: 'Recent changes · Olobase' },
  { path: 'items', component: ListPage, data: { kind: 'item' }, title: 'Items · Olobase' },
  { path: 'properties', component: ListPage, data: { kind: 'property' }, title: 'Properties · Olobase' },
  { path: 'schemas', component: ListPage, data: { kind: 'schema' }, title: 'Schemas · Olobase' },
  { path: 'search', component: SearchPage, title: 'Search · Olobase' },
  { path: 'query', loadComponent: () => import('./query/query-page').then((m) => m.QueryPage), data: { full: true }, title: 'Query · Olobase' },
  { path: 'login', component: LoginPage, title: 'Sign in · Olobase' },
  { path: 'login/admin', component: LoginPage, title: 'Admin sign-in · Olobase', data: { admin: true } },
  { path: 'profile', loadComponent: () => import('./pages/profile-page').then((m) => m.ProfilePage), title: 'Profile · Olobase' },
  { path: 'auth/callback', component: AuthCallbackPage, title: 'Signing in · Olobase' },
  { path: 'settings/members', component: MembersPage, title: 'Members · Olobase' },
  { path: 'settings/api-keys', component: ApiKeysPage, title: 'API keys · Olobase' },
  { path: 'settings/my-ai-keys', loadComponent: () => import('./pages/ai-keys-page').then((m) => m.AiKeysPage), title: 'My AI keys · Olobase' },
  { path: 'settings/ai-providers', loadComponent: () => import('./pages/ai-settings-page').then((m) => m.AiSettingsPage), title: 'AI providers · Olobase', data: { own: false } },
  { path: 'settings/ai-models', loadComponent: () => import('./pages/ai-settings-page').then((m) => m.AiSettingsPage), title: 'AI models · Olobase', data: { own: true } },
  { path: 'settings/sign-in-providers', component: OidcProvidersPage, title: 'Sign-in providers · Olobase' },
  { path: 'settings', component: SettingsPage, title: 'Settings · Olobase' },
  { path: 'entity/:id', component: EntityPage, title: 'Olobase' },
  { path: 'new/:kind', loadComponent: () => import('./edit/edit-page').then((m) => m.EditPage), title: 'Create · Olobase' },
  { path: 'entity/:id/edit', loadComponent: () => import('./edit/edit-page').then((m) => m.EditPage), title: 'Edit · Olobase' },
  { path: 'entity/:id/history', component: HistoryPage, title: 'History · Olobase' },
  { path: 'entity/:id/rev/:rev', component: RevisionPage, title: 'Revision · Olobase' },
  { path: '**', redirectTo: '' },
];
