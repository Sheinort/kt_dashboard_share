import type { UiSettings } from '../domain/settings-types';
export type UserThemeFile = { id: string; contents: string };

export interface SettingsRepository {
  load(): Promise<UiSettings>;
  save(settings: UiSettings): Promise<void>;
  listUserThemes(): Promise<UserThemeFile[]>;
  subscribe(onChange: () => void): () => void;
}
