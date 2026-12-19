-- The owner's answer to OPEN-1 (19 December 2026): Omari is not free. The
-- free "Pilot" plan gives way to three priced plans a new deployment starts
-- with, on the starting figures Abacus Pro uses. They are only defaults:
-- the console changes every one of them, so nothing is touched where the
-- team has already edited the plan or added its own of these names.
DO $$
DECLARE
  pilot uuid := '019a7000-0000-7000-8000-000000000001';
  fee int;
BEGIN
  SELECT "fee_basis_points" INTO fee FROM "plan"
   WHERE "id" = pilot AND "name" = 'Pilot' AND "price" = 0
     AND "max_branches" IS NULL AND "max_staff" IS NULL
     AND "max_devices" IS NULL;
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE "plan"
     SET "name" = 'Starter', "price" = 9900, "max_branches" = 1,
         "max_staff" = 3, "max_devices" = 1,
         "updated_at" = now()
   WHERE "id" = pilot;

  INSERT INTO "plan" ("id", "name", "price", "max_branches", "max_staff",
                      "max_devices", "fee_basis_points", "position")
  SELECT v.id, v.name, v.price, v.branches, v.staff, v.devices, fee, v.position
    FROM (VALUES
      ('019a7000-0000-7000-8000-000000000002'::uuid, 'Professional',
       24900, 1, 10, 3, 1),
      ('019a7000-0000-7000-8000-000000000003'::uuid, 'Business Plus',
       49900, 10, 40, 12, 2)
    ) AS v(id, name, price, branches, staff, devices, position)
   WHERE NOT EXISTS (SELECT 1 FROM "plan" WHERE "plan"."name" = v.name);
END $$;
