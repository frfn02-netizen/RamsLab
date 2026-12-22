import "dotenv/config";

const DEFAULT_TEST_MONGODB_URI = "mongodb://127.0.0.1:27017";
export const TEST_DATABASE_NAME = "rams_platform_security_test";

export function getTestDatabaseConfig(
  env: Pick<
    NodeJS.ProcessEnv,
    "MEETINGS_TEST_MONGODB_URI" | "MONGODB_URI"
  > = process.env,
) {
  const explicitTestUri = env.MEETINGS_TEST_MONGODB_URI?.trim();

  return {
    mongodbUri: explicitTestUri || DEFAULT_TEST_MONGODB_URI,
    dbName: TEST_DATABASE_NAME,
  };
}

// Keep security tests isolated from the development database and from any
// credentials/configuration used by the running application.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET =
  "rams-local-security-test-secret-do-not-use-in-production";
const testDatabaseConfig = getTestDatabaseConfig();
process.env.MONGODB_URI = testDatabaseConfig.mongodbUri;
process.env.DB_NAME = testDatabaseConfig.dbName;
process.env.FRONTEND_URL = "http://localhost:3000";
// Calendar invites change which emails a meeting gets. Tests start with them
// off whatever the local .env says; a test that needs them turns them on.
process.env.MEETING_CALENDAR_INVITES_ENABLED = "false";
