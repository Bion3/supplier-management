# Bulk website sale publishing in cost calculation

The CRM cost calculation page owns the sales-price workflow at `/cost.html#sales-publish`. The old sales page is a compatibility redirect. Procurement records and internal estimated selling prices are never publication candidates. Saving a priced draft can preselect it, but nothing is released until the operator confirms the selected set.

Deployment: verify that the production unified-publication migration is installed, then apply only `database/website_sales_bulk_publish.sql` before updating CRM. The migration does not publish any prices. No website frontend change is needed. The authenticated invoker RPC checks exact reviewed row versions and uses existing staff policies and activation constraints in one PostgreSQL transaction. If any row is stale or rejected, none of that batch is released. Do not insert fake rates in production.
