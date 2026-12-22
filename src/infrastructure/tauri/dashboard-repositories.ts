import { createDatabaseProvider, type DatabaseProvider } from './database';
import { TauriConfigurationRepository } from './configuration-repository';
import { SqliteStartupRepository } from './sqlite-startup-repository';
import { SqliteLookupRepository } from './sqlite-lookup-repository';
import { SqliteMatchRepository } from './sqlite-match-repository';

/** Dashboard-only dependency graph. Keep calculator schemas out of this entry. */
export function createDashboardRepositories(database: DatabaseProvider = createDatabaseProvider()) {
  return {
    startup: new SqliteStartupRepository(() => database()),
    configuration: new TauriConfigurationRepository(),
    lookups: new SqliteLookupRepository(database),
    matches: new SqliteMatchRepository(database),
  };
}
