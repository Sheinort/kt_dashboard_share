import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installMiddleClick } from './app/middle-click';
import { isTauri } from '@tauri-apps/api/core';
import { CalculatorApp } from './app/CalculatorApp';
import { createCalculatorRepositories } from './infrastructure/tauri/repositories';
import { performanceMark } from './infrastructure/performance';
import './app/ui-colors.css';
import './app/ui-style-config.css';
import './app/base.css';
import './app/calculator.css';
import './app/calculator-large-screen.css';
import './app/calculator-typography.css';
import './app/calculator-stepper-preference.css';

performanceMark('calculator-entry-evaluated');

const root = document.getElementById('root');
if (!root) throw new Error('Application root is missing.');

const repository = isTauri() ? createCalculatorRepositories() : null;
const removeMiddleClick = installMiddleClick(document);
if (import.meta.hot) import.meta.hot.dispose(removeMiddleClick);
const reactRoot = createRoot(root);
reactRoot.render(
  <StrictMode>
    <CalculatorApp repository={repository} />
  </StrictMode>,
);

const settingsRoot = document.createElement('div');
settingsRoot.id = 'settings-root';
document.body.append(settingsRoot);
const settingsReactRoot = createRoot(settingsRoot);
void import('./app/settings/settings-runtime').then(({ SettingsProvider, createSettingsRepository }) => {
  settingsReactRoot.render(
    <StrictMode>
      <SettingsProvider repository={createSettingsRepository(isTauri())} surface="calculator">{null}</SettingsProvider>
    </StrictMode>,
  );
}).catch((error: unknown) => {
  console.error('Unable to load application settings support.', error);
  settingsRoot.setAttribute('role', 'alert');
  settingsRoot.textContent = 'Settings could not be loaded. Restart the application to try again.';
});
