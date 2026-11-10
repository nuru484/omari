-- CreateIndex
CREATE UNIQUE INDEX "ussd_session_business_id_id_key" ON "ussd_session"("business_id", "id");


-- A session names a business once a shop code is entered, so it is policed
-- like every table that does (design 3.6): forced row-level security, and
-- a tenant sees its own rows alone. The handler runs before any business
-- is known, as the platform role, like the outbox relay; the application
-- role has no use for the table and no grant on it.
REVOKE ALL ON "ussd_session" FROM omari_app;
GRANT SELECT, INSERT, UPDATE ON "ussd_session" TO omari_ops;
ALTER TABLE "ussd_session" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY ussd_session_tenant ON "ussd_session"
  USING (business_id = app_business_id());
