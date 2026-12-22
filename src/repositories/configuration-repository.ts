import type { AppConfiguration } from '../domain/configuration';

export interface ConfigurationRepository {
  load(): Promise<AppConfiguration>;
}
