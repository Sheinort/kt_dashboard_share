import { SettingsProvider } from './SettingsProvider';
import { TauriSettingsRepository } from '../../infrastructure/tauri/settings-repository';
import { MemorySettingsRepository } from '../../infrastructure/settings/memory-settings-repository';

export { SettingsProvider };

export function createSettingsRepository(isNative: boolean) {
  return isNative ? new TauriSettingsRepository() : new MemorySettingsRepository();
}
