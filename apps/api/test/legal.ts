/**
 * The version of the merchant terms the test database holds. The suite's
 * set-up publishes it once; no test publishes terms after it, because the
 * version in force is shared by every test file running beside it.
 */
export const TEST_TERMS = "test-1";
