-- The rows a platform gathers in years of use, beside worst-case.sql.
\set ON_ERROR_STOP on
SET synchronous_commit = off;
SET session_replication_role = replica;
SET statement_timeout = 0;
SET work_mem = '256MB';
-- Tables filled a moment ago have no statistics to plan a loop by.
SET enable_nestloop = off;

SELECT m.business_id AS shop FROM membership m JOIN person p ON p.id = m.person_id
WHERE p.phone = '+233245001001' AND m.role = 'OWNER' \gset

INSERT INTO audit_event (id, business_id, actor_type, actor_id, realm, action, resource_type, resource_id, occurred_at)
SELECT uuidv7(-g * interval '1 minute'), CASE WHEN g % 2 = 0 THEN :'shop'::uuid END, 'SYSTEM', NULL, 'SYSTEM', 'sale.completed', 'sale', g::text, now() - g * interval '1 minute'
FROM generate_series(1, 600000) g;
INSERT INTO outbox_event (id, business_id, type, version, aggregate_type, aggregate_id, payload, occurred_at, dispatched_at)
SELECT uuidv7(-g * interval '1 minute'), :'shop', 'sale.completed', 1, 'sale', g::text, '{}', now() - g * interval '1 minute', now() - g * interval '1 minute'
FROM generate_series(1, 400000) g;
INSERT INTO provider_event (id, provider, event_id, kind, reference, signature_valid, raw_body, received_at, processed_at)
SELECT uuidv7(-g * interval '1 minute'), 'memory', 'worst-' || g, 'charge.success', 'omr_' || g, true, repeat('x', 900), now() - g * interval '1 minute', now() - g * interval '1 minute'
FROM generate_series(1, 400000) g;
INSERT INTO sms_message (business_id, id, "to", body, kind, segments, status, created_at, sent_at)
SELECT :'shop', uuidv7(-g * interval '3 minutes'), '+233220000000', 'Thank you for buying from us.', 'RECEIPT', 1, 'DELIVERED', now() - g * interval '3 minutes', now() - g * interval '3 minutes'
FROM generate_series(1, 200000) g;
INSERT INTO notification (business_id, id, realm, kind, permission, title, body, key, link, expires_at)
SELECT :'shop', uuidv7(-g * interval '1 hour'), r, 'support.answered', CASE r WHEN 'CONSOLE' THEN 'merchant.read' ELSE 'business.view' END, 'Notice', 'Notice', 'worst-' || g, NULL, now() + interval '20 days'
FROM generate_series(1, 1500) g CROSS JOIN (VALUES ('BUSINESS'), ('CONSOLE')) v(r);

CREATE TEMP TABLE new_shop AS
SELECT g, uuidv7() AS person_id, uuidv7() AS id FROM generate_series(1, 3000) g;
INSERT INTO person (id, phone) SELECT person_id, '+23322' || lpad((8000000 + g)::text, 7, '0') FROM new_shop;
INSERT INTO business (id, name, merchant_code, status, category, verification_due_at)
SELECT id, 'Shop ' || g, 'Z' || lpad(g::text, (SELECT max(length(merchant_code)) - 1 FROM business), '0'),
  (ARRAY['APPROVED','DRAFT','SUBMITTED','IN_REVIEW']::"BusinessStatus"[])[1 + g % 4], 'RETAIL', now() + interval '3 days' FROM new_shop;
INSERT INTO membership (business_id, id, person_id, role, all_branches, name)
SELECT id, uuidv7(), person_id, 'OWNER', true, 'Owner ' || g FROM new_shop;
INSERT INTO branch (business_id, id, name) SELECT id, uuidv7(), 'Main' FROM new_shop;
INSERT INTO verification_case (business_id, submitted_at) SELECT id, now() - g * interval '1 hour' FROM new_shop WHERE g % 4 IN (2, 3);
