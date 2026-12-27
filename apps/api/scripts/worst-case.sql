-- The worst a database could honestly hold: one shop with two years of busy
-- trade and every free text at the longest its field allows. Run by
-- worst-case.sh against a copy, as a superuser.
\set ON_ERROR_STOP on
SET synchronous_commit = off;
-- Copies of rows the triggers and keys already passed: checked once is enough.
SET session_replication_role = replica;
SET statement_timeout = 0;
SET work_mem = '256MB';
-- Tables filled a moment ago have no statistics to plan a loop by.
SET enable_nestloop = off;
SET maintenance_work_mem = '512MB';

SELECT m.business_id AS shop FROM membership m JOIN person p ON p.id = m.person_id
WHERE p.phone = '+233245001001' AND m.role = 'OWNER' \gset

-- More of everything ---------------------------------------------------------

INSERT INTO branch (business_id, id, name, location)
SELECT :'shop', uuidv7(), 'Branch ' || g, 'Accra' FROM generate_series(1, 48) g;

CREATE TEMP TABLE new_staff AS
SELECT g, uuidv7() AS person_id, uuidv7() AS id FROM generate_series(1, 200) g;
INSERT INTO person (id, phone) SELECT person_id, '+23322' || lpad((9000000 + g)::text, 7, '0') FROM new_staff;
INSERT INTO membership (business_id, id, person_id, role, all_branches, name)
SELECT :'shop', id, person_id, (ARRAY['CASHIER','MANAGER','STOCK_KEEPER']::"MemberRole"[])[1 + g % 3], true, 'Staff ' || g FROM new_staff;

INSERT INTO customer (business_id, id, name, phone, balance, consent, consent_at)
SELECT :'shop', uuidv7(), 'Customer ' || g, '+23320' || lpad(g::text, 7, '0'), 0,
  CASE WHEN g % 3 = 0 THEN 'GRANTED' ELSE 'NONE' END::"ConsentState",
  CASE WHEN g % 3 = 0 THEN now() END
FROM generate_series(1, 50000) g;

CREATE TEMP TABLE new_item AS
SELECT g, uuidv7() AS product_id, uuidv7() AS variant_id FROM generate_series(1, 5000) g;
INSERT INTO product (business_id, id, name, category_id)
SELECT :'shop', product_id, 'Product ' || g,
  (SELECT c.id FROM category c WHERE c.business_id = :'shop' ORDER BY c.id OFFSET n.g % 5 LIMIT 1)
FROM new_item n;
INSERT INTO variant (business_id, id, product_id, name)
SELECT :'shop', variant_id, product_id, NULL FROM new_item;
INSERT INTO selling_unit (business_id, id, variant_id, name, factor, price)
SELECT :'shop', uuidv7(), variant_id, 'piece', 1000, 100 + g FROM new_item;
INSERT INTO stock_position (business_id, branch_id, variant_id, on_hand, reorder_at)
SELECT :'shop', b.id, n.variant_id, 0, CASE WHEN n.g % 4 = 0 THEN 5000 END
FROM new_item n CROSS JOIN (SELECT id FROM branch WHERE business_id = :'shop' ORDER BY id LIMIT 3) b;

-- The shop's own quarter, told again for the quarters before it ---------------

CREATE TEMP TABLE sale_copy AS
SELECT s.id AS old_id, k, uuidv7(s.occurred_at - now() - k * interval '90 days') AS id
FROM sale s CROSS JOIN generate_series(1, 90) k
WHERE s.business_id = :'shop' AND s.status = 'COMPLETED'
  -- A credit sale also moves a customer's book, which is filled further down.
  AND NOT EXISTS (SELECT 1 FROM sale_tender t WHERE t.business_id = s.business_id AND t.sale_id = s.id AND t.method = 'CREDIT');
ANALYZE sale_copy;
CREATE TEMP TABLE some_customer AS
SELECT id, row_number() OVER () - 1 AS n FROM customer WHERE business_id = :'shop' AND name LIKE 'Customer %';
CREATE UNIQUE INDEX ON some_customer (n);

-- Quarter after quarter for 90 copies would be 22 years: they share eight.
INSERT INTO sale (business_id, id, branch_id, number, kind, source, status, total, device_id,
  occurred_at, received_at, business_date, completed_at, flags, created_by, customer_id, note, tax, tax_inclusive, tax_parts)
SELECT s.business_id, c.id, s.branch_id, 'W' || lpad(row_number() OVER ()::text, 7, '0'), s.kind, s.source, s.status, s.total, s.device_id,
  s.occurred_at - (1 + c.k % 8) * interval '90 days', s.received_at - (1 + c.k % 8) * interval '90 days',
  s.business_date - (1 + c.k % 8) * 90, s.completed_at - (1 + c.k % 8) * interval '90 days',
  s.flags, s.created_by, x.id, s.note, s.tax, s.tax_inclusive, s.tax_parts
FROM sale_copy c
JOIN sale s ON s.business_id = :'shop' AND s.id = c.old_id
LEFT JOIN some_customer x ON x.n = abs(hashtext(c.id::text)) % 200000;

INSERT INTO sale_line (business_id, id, sale_id, variant_id, name_snapshot, quantity, unit_price, line_total,
  cost_snapshot, count, discount, factor, selling_unit_id, recipe_version_id, tax, tax_added, tax_parts)
SELECT l.business_id, uuidv7(), c.id, l.variant_id, l.name_snapshot, l.quantity, l.unit_price, l.line_total,
  l.cost_snapshot, l.count, l.discount, l.factor, l.selling_unit_id, l.recipe_version_id, l.tax, l.tax_added, l.tax_parts
FROM sale_copy c JOIN sale_line l ON l.business_id = :'shop' AND l.sale_id = c.old_id;

INSERT INTO sale_tender (business_id, id, sale_id, method, amount, evidence_class, status, reference)
SELECT t.business_id, uuidv7(), c.id, t.method, t.amount, t.evidence_class, t.status, t.reference
FROM sale_copy c JOIN sale_tender t ON t.business_id = :'shop' AND t.sale_id = c.old_id;

ANALYZE sale;
ANALYZE sale_line;

INSERT INTO receipt (business_id, sale_id, token)
SELECT :'shop', id, left(md5(id::text), 22) FROM sale_copy;

INSERT INTO stock_movement (business_id, id, branch_id, variant_id, type, quantity, source_type, source_id, source_line_id, occurred_at, unit_cost)
SELECT :'shop', uuidv7(s.occurred_at - now()), s.branch_id, l.variant_id, 'SALE', -l.quantity, 'sale', s.id, l.id, s.occurred_at, l.cost_snapshot
FROM sale s
JOIN sale_line l ON l.business_id = s.business_id AND l.sale_id = s.id
JOIN stock_position p ON p.business_id = s.business_id AND p.branch_id = s.branch_id AND p.variant_id = l.variant_id
WHERE s.business_id = :'shop' AND s.number LIKE 'W%';

-- What came in to cover them, so the ledger still equals the positions.
INSERT INTO stock_movement (business_id, id, branch_id, variant_id, type, quantity, source_type, source_id, source_line_id, occurred_at)
SELECT p.business_id, uuidv7(interval '-3 years'), p.branch_id, p.variant_id, 'OPENING', p.on_hand - m.total, 'opening', gen_random_uuid(), gen_random_uuid(), now() - interval '3 years'
FROM stock_position p JOIN (SELECT branch_id, variant_id, sum(quantity) AS total FROM stock_movement WHERE business_id = :'shop' GROUP BY 1, 2) m
  ON m.branch_id = p.branch_id AND m.variant_id = p.variant_id
WHERE p.business_id = :'shop' AND p.on_hand <> m.total;
