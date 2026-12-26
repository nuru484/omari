-- What each role allows in a business, and access given to one person alone.
-- Null keeps the role's usual permissions.
ALTER TABLE "business" ADD COLUMN "role_permissions" JSONB;
GRANT UPDATE ("role_permissions") ON "business" TO omari_app;
ALTER TABLE "membership" ADD COLUMN "permissions" JSONB;
GRANT UPDATE ("permissions") ON "membership" TO omari_app;
-- A change of owner, made by the worker, clears what was chosen for either.
GRANT UPDATE ("permissions") ON "membership" TO omari_ops;
