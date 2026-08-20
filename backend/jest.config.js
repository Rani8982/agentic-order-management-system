/**
 * Plain JS so Jest can read it without a ts-node dependency.
 *
 * Tests are split into two folders:
 *   tests/unit         pure logic, no database
 *   tests/integration  real Postgres via Prisma
 * `npm run test:unit` runs only the first group.
 */
/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  setupFiles: ['<rootDir>/tests/setupEnv.ts'],
  globalSetup: '<rootDir>/tests/globalSetup.ts',
  clearMocks: true,
  restoreMocks: true,
  // Integration tests share one database; running them in parallel would make
  // them fight over the same rows.
  maxWorkers: 1,
  testTimeout: 20000,
  collectCoverageFrom: ['src/**/*.ts', '!src/server.ts', '!src/types/**', '!src/**/*.routes.ts'],
  coverageDirectory: 'coverage',
};
