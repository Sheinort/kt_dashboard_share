import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installMiddleClick } from './app/middle-click';
import { isTauri } from '@tauri-apps/api/core';
import { App } from './app/App';
import { createDashboardRepositories } from './infrastructure/tauri/dashboard-repositories';
import { performanceMark } from './infrastructure/performance';
import './app/ui-colors.css';
import './app/ui-style-config.css';
import './app/base.css';
import './app/dashboard.css';

performanceMark('dashboard-entry-evaluated');
performanceMark('html-boot-shell-visible');

const root = document.getElementById('root');
if (!root) throw new Error('Application root is missing.');

const repositories = isTauri() ? createDashboardRepositories() : null;
const removeMiddleClick = installMiddleClick(document);
if (import.meta.hot) import.meta.hot.dispose(removeMiddleClick);
const reactRoot = createRoot(root);
reactRoot.render(
  <StrictMode>
    <App startupRepository={repositories?.startup ?? null} configurationRepository={repositories?.configuration ?? null} matchRepository={repositories?.matches ?? null} lookupRepository={repositories?.lookups ?? null} />
  </StrictMode>,
);

const settingsRoot = document.createElement('div');
settingsRoot.id = 'settings-root';
document.body.append(settingsRoot);
const settingsReactRoot = createRoot(settingsRoot);
void import('./app/settings/settings-runtime').then(({ SettingsProvider, createSettingsRepository }) => {
  settingsReactRoot.render(
    <StrictMode>
      <SettingsProvider repository={createSettingsRepository(isTauri())} surface="dashboard">{null}</SettingsProvider>
    </StrictMode>,
  );
}).catch((error: unknown) => {
  console.error('Unable to load application settings support.', error);
  settingsRoot.setAttribute('role', 'alert');
  settingsRoot.textContent = 'Settings could not be loaded. Restart the application to try again.';
});
