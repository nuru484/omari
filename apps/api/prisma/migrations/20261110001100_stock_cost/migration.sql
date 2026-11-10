-- What stock cost when it came in, and what it costs on average where it
-- sits (design 7.5), in thousandths of a pesewa a base unit. Null where no
-- cost is known.
ALTER TABLE "stock_movement" ADD COLUMN     "unit_cost" BIGINT;
ALTER TABLE "stock_position" ADD COLUMN     "average_cost" BIGINT;

ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_unit_cost_check" CHECK ("unit_cost" >= 0);
ALTER TABLE "stock_position" ADD CONSTRAINT "stock_position_average_cost_check" CHECK ("average_cost" >= 0);
