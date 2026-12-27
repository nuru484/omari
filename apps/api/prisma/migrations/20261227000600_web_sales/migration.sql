-- Staff also sell in a browser, which is no phone: such a sale names the
-- member who made it. One with neither is only ever the customer's own.
ALTER TABLE "sale" DROP CONSTRAINT sale_device_check;
ALTER TABLE "sale" ADD CONSTRAINT sale_device_check
  CHECK ("device_id" IS NOT NULL OR "created_by" IS NOT NULL OR "source" = 'CUSTOMER_INITIATED');
