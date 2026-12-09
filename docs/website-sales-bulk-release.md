# Bulk website sale publishing in cost calculation

The calculator now only runs comparisons. Website adoption remains on the FCL and LCL rail purchase-price tables; the old sales-page URL redirects to the purchase-price center. This UI change does not modify existing snapshots, quotes or previously published rates.

The earlier approval RPC is still available to existing integrations. Internal estimates are not published; a confirmed staff action is required to adopt eligible selling prices.

Historical setup (no migration is required for the calculator UI cleanup): verify that the production unified-publication migration is installed, then apply only `database/website_sales_bulk_publish.sql` before updating CRM. The migration does not publish any prices. No website frontend change is needed. The authenticated invoker RPC checks exact reviewed row versions and uses existing staff policies and activation constraints in one PostgreSQL transaction. If any row is stale or rejected, none of that batch is released. Do not insert fake rates in production.

## Same selling price from the rail cost table

Apply `database/website_sales_adopt_cost_table.sql` before deploying the CRM candidate. This does not modify or auto-publish existing rows. Standard FCL and LCL station-to-station prices with reusable terms can be selected in their existing “批量调整操作费” dialog and made available to the website in that same confirmation. There is also “官网采用所选卖价” for the already displayed amounts. The saved amount is recalculated from the stored markup under staff permissions and must match the preview. Existing manually published overlapping rows are not overwritten; a previously synced quote from the same source and term can be replaced. Legacy manual-only rows can still be adjusted internally but cannot be synced even if their date is valid. Minimum freight and known ticket fees stay separate for LCL and retain their existing amounts. The calculator does not create custom website prices.
