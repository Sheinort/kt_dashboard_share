import { invoke } from '@tauri-apps/api/core';
import { z } from 'zod';
import { parseConfiguration } from '../../domain/configuration';
import type { AppConfiguration } from '../../domain/configuration';
import type { ConfigurationRepository } from '../../repositories/configuration-repository';

const configFileSchema = z.object({ path: z.string().min(1), contents: z.string() });

export class TauriConfigurationRepository implements ConfigurationRepository {
  private pending: Promise<AppConfiguration> | undefined;

  constructor(private readonly readFile: () => Promise<unknown> = () => invoke('read_configuration')) {}

  load(): Promise<AppConfiguration> {
    // Coalesce concurrent startup reads, but let a later reload read edited files.
    this.pending ??= this.read().finally(() => { this.pending = undefined; });
    return this.pending;
  }

  private async read(): Promise<AppConfiguration> {
    const file = configFileSchema.parse(await this.readFile());
    try { return parseConfiguration(file.contents); }
    catch (error) {
      throw new Error(`${file.path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
