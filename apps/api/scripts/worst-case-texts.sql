-- Every free text at the longest its field allows, over what the other two made.
\set ON_ERROR_STOP on
SET synchronous_commit = off;
SET session_replication_role = replica;
SET statement_timeout = 0;
SET work_mem = '256MB';
-- Tables filled a moment ago have no statistics to plan a loop by.
SET enable_nestloop = off;

SELECT m.business_id AS shop FROM membership m JOIN person p ON p.id = m.person_id
WHERE p.phone = '+233245001001' AND m.role = 'OWNER' \gset

-- Words that fill a field, one word that never breaks, and scripts and signs
-- a keyboard can send: a row takes one of the four by its number.
CREATE FUNCTION pg_temp.fill(size int, n bigint) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE n % 4
    WHEN 0 THEN rtrim(left(repeat('Adwoa Frempomaa Boatemaa and Daughters Provisions, Cold Store and General Merchandise Enterprise ', 1 + size / 90), size - 5)) || ' ' || lpad((n % 1000)::text, 3, '0')
    WHEN 1 THEN left(repeat('Nkrabeahyɛdeɛkwanmubɔɔdenadwumayɛkuo', 1 + size / 30), size - 4) || lpad((n % 10000)::text, 4, '0')
    WHEN 2 THEN left(repeat('متجر النور للمواد الغذائية ', 1 + size / 20), size - 5) || ' ' || lpad((n % 1000)::text, 3, '0')
    ELSE left(repeat('WWWWWWWW MMMMMMMM 👩🏾‍🍳 <b>&amp;"quoted"</b> ', 1 + size / 30), size - 5) || ' ' || lpad((n % 1000)::text, 3, '0')
  END $$;

-- Every free text as long as its field allows ---------------------------------

DO $$
DECLARE one record;
BEGIN
  FOR one IN
    SELECT * FROM (VALUES
      ('business','name',120),('business','tagline',80),('business_settings','receipt_footer',160),
      ('branch','name',120),('branch','location',200),('category','name',60),
      ('product','name',120),('customer','name',120),('customer_note','text',500),
      ('membership','name',80),('expense','note',300),('expense','delete_reason',300),('expense_category','name',60),
      ('credit_entry','note',300),('batch','number',60),('stock_receipt','supplier',120),('stock_receipt','note',300),
      ('stock_transfer','note',300),('stock_transfer','cancel_reason',300),('stock_adjustment','note',300),
      ('stocktake','note',300),('stocktake','cancel_reason',300),('support_request','message',1000),('support_request','reply',1000),
      ('notification','title',160),('notification','body',300),('sale','note',160),('sale_line','name_snapshot',250),
      ('sale_return','note',300),('operator','name',80),('operator_role','name',60),('plan','name',60),('sms_credit_pack','name',60),
      ('tax_category','name',60),('tax_rule','name',40),('campaign','body',480),('campaign_recipient','body',480),
      ('settlement_account','account_name',120),('settlement_account','review_note',300),('payment_exception','note',300),
      ('payment_refund','note',300),('sms_complaint','note',500),('sender_id','reason',300),('verification_case','review_note',500),
      ('verification_check','detail',200),('invitation','name',80),('invitation','business_name',120),('device','name',60),
      ('sync_op','review_note',300),('audit_event','reason',500),('sms_credit_entry','note',300)
    ) v(t, c, size)
  LOOP
    EXECUTE format(
      'UPDATE %1$I SET %2$I = pg_temp.fill(%3$s, r.n) FROM (SELECT ctid AS at, row_number() OVER (ORDER BY ctid DESC) + 3 AS n FROM %1$I WHERE %2$I IS NOT NULL ORDER BY ctid DESC LIMIT 60000) r WHERE %1$I.ctid = r.at',
      one.t, one.c, one.size);
  END LOOP;
END $$;
UPDATE variant v SET name = pg_temp.fill(120, r.n) FROM (SELECT ctid AS at, row_number() OVER () AS n FROM variant) r WHERE v.ctid = r.at AND r.n % 3 = 0;
UPDATE selling_unit u SET name = pg_temp.fill(30, r.n), price = 99999999999 FROM (SELECT ctid AS at, row_number() OVER () AS n FROM selling_unit) r WHERE u.ctid = r.at AND r.n % 5 = 0;
UPDATE person SET email = left(repeat('adwoa.frempomaa.boatemaa.', 3), 60) || '@' || repeat('verylongsubdomain.', 8) || 'example.com' WHERE phone = '+233245001001';

-- The largest sums a till would meet: just under a thousand million cedis.
UPDATE customer SET balance = 99999999999, credit_limit = 99999999999 WHERE business_id = :'shop' AND id IN (SELECT id FROM customer WHERE business_id = :'shop' ORDER BY id DESC LIMIT 5000);
UPDATE expense SET amount = 99999999999 WHERE business_id = :'shop';
INSERT INTO credit_entry (business_id, id, customer_id, type, amount, evidence_class, occurred_at)
SELECT business_id, uuidv7(), id, 'OPENING', 99999999999 - COALESCE((SELECT sum(amount) FROM credit_entry e WHERE e.business_id = c.business_id AND e.customer_id = c.id), 0), 'MERCHANT_REPORTED', now() - interval '70 days'
FROM customer c WHERE c.business_id = :'shop' AND c.balance = 99999999999;

VACUUM ANALYZE;
