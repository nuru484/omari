-- A member changes the branch they sell at from the app (design 7.3); the
-- plan no longer counts phones, only people, so its old limit is cleared.
GRANT UPDATE (branch_id) ON "device" TO omari_app;

UPDATE "plan" SET "max_devices" = NULL WHERE "max_devices" IS NOT NULL;
