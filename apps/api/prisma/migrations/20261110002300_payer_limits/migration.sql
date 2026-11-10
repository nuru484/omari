-- What the payment page's limits count by (design 7.13), and the customer's
-- own choice to hear from the business (design 7.18).

-- AlterTable
ALTER TABLE "payment_attempt" ADD COLUMN     "client_ip" VARCHAR(45),
ADD COLUMN     "marketing_opt_in" BOOLEAN NOT NULL DEFAULT false;


-- Prompts sent to one number, from one address, in the last minutes.
CREATE INDEX payment_attempt_payer_recent ON "payment_attempt" ("payer_msisdn", "initiated_at");
CREATE INDEX payment_attempt_ip_recent ON "payment_attempt" ("client_ip", "initiated_at")
  WHERE "client_ip" IS NOT NULL;
