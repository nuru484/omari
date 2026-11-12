-- The app may change a branch's named columns only (onboarding migration).
-- Its point is one more thing an owner changes.
GRANT UPDATE (latitude, longitude) ON "branch" TO omari_app;
