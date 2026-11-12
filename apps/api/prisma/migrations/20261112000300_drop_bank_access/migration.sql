-- Bank access is taken out of this build: it comes later, after its legal
-- check, and is built again then. Its tables go, with their policies and
-- grants. The labels 'BANK_USER' ("ActorType") and 'BANK' ("Realm") stay:
-- Postgres cannot drop an enum label, and audit entries are never rewritten.
DROP TABLE "report_access_log";
DROP TABLE "data_authorization";
DROP TABLE "business_supplied_document";
DROP TABLE "bank_session";
DROP TABLE "bank_user";
DROP TABLE "bank";

DROP TYPE "BankReadKind";
DROP TYPE "BankScope";
DROP TYPE "BankUserStatus";
