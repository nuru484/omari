-- The console's pilot measures (design 1.7) count a week of every business's
-- stocktake lines and selling days at once.
CREATE INDEX "stocktake_line_counted_at_idx" ON "stocktake_line"("counted_at");

CREATE INDEX "daily_branch_rollup_business_date_idx" ON "daily_branch_rollup"("business_date");
