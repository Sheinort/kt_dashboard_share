import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { UiSettings } from '../../domain/settings-types';
import type { SettingsRepository, UserThemeFile } from '../../repositories/settings-repository';

export class TauriSettingsRepository implements SettingsRepository {
  private pending: Promise<UiSettings> | undefined;

  load(): Promise<UiSettings> {
    this.pending ??= this.read().finally(() => { this.pending = undefined; });
    return this.pending;
  }

  async save(settings: UiSettings): Promise<void> {
    const { parseUiSettings } = await import('../../domain/settings-validation');
    const validated = parseUiSettings(settings);
    await invoke('write_ui_settings', { contents: JSON.stringify(validated) });
  }

  async listUserThemes(): Promise<UserThemeFile[]> {
    const [{ themeFilesSchema }, response] = await Promise.all([import('./settings-contract'), invoke<unknown>('list_ui_themes')]);
    return themeFilesSchema.parse(response);
  }

  subscribe(onChange: () => void): () => void {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen('ui-settings-changed', () => onChange()).then((stop) => {
      if (disposed) stop(); else unlisten = stop;
    }).catch(() => {
      // The provider will surface read/write errors; a failed listener is retried on focus.
    });
    return () => { disposed = true; unlisten?.(); };
  }

  private async read(): Promise<UiSettings> {
    const [{ settingsFileSchema }, response, { parseUiSettings }] = await Promise.all([
      import('./settings-contract'), invoke<unknown>('read_ui_settings'), import('../../domain/settings-validation'),
    ]);
    const file = settingsFileSchema.parse(response);
    try { return parseUiSettings(JSON.parse(file.contents) as unknown); }
    catch (error) {
      throw new Error(`${file.path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
