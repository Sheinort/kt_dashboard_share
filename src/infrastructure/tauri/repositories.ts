import { createDatabaseProvider, type DatabaseProvider } from './database';
import { createDashboardRepositories } from './dashboard-repositories';
import { createSqliteCalculatorRepository } from './sqlite-calculator-repository';

export { createDashboardRepositories } from './dashboard-repositories';

export function createDesktopRepositories(database: DatabaseProvider = createDatabaseProvider()) {
  const dashboard = createDashboardRepositories(database);
  return { ...dashboard, calculator: createSqliteCalculatorRepository(database) };
}

export function createCalculatorRepositories() {
  return createSqliteCalculatorRepository(createDatabaseProvider());
}
