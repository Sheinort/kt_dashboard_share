import { DEFAULT_UI_SETTINGS } from '../../domain/settings-defaults';
import type { UiSettings } from '../../domain/settings-types';
import type { SettingsRepository, UserThemeFile } from '../../repositories/settings-repository';

let current = structuredClone(DEFAULT_UI_SETTINGS);
const subscribers = new Set<() => void>();

/** Browser preview intentionally keeps preferences in memory only for this page session. */
export class MemorySettingsRepository implements SettingsRepository {
  async load(): Promise<UiSettings> {
    const { parseUiSettings } = await import('../../domain/settings-validation');
    return parseUiSettings(current);
  }

  async save(settings: UiSettings): Promise<void> {
    const { parseUiSettings } = await import('../../domain/settings-validation');
    current = parseUiSettings(settings);
    for (const subscriber of subscribers) subscriber();
  }

  async listUserThemes(): Promise<UserThemeFile[]> {
    return [];
  }

  subscribe(onChange: () => void): () => void {
    subscribers.add(onChange);
    return () => subscribers.delete(onChange);
  }
}
