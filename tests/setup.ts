/**
 * Runs before every test file. Vitest does not read .env, and src/config/env.ts exits the process
 * when required variables are missing. These are throwaway values for unit tests only: anything
 * already present in the environment (CI, INTEGRATION=1) wins, so real services are never overridden.
 */
const defaults: Record<string, string> = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:5432/test",
  JWT_SECRET: "unit-test-jwt-secret-0123456789abcdef0123456789",
  REFRESH_TOKEN_SECRET: "unit-test-refresh-secret-0123456789abcdef0123456789",
};

for (const [key, value] of Object.entries(defaults)) {
  if (!process.env[key]) process.env[key] = value;
}
