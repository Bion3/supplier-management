# CRM completion review — 2026-12-21

## Fixed

- Batch preparation now takes a lock before reading selected customer details. Repeated clicks cannot start overlapping runs.
- Completion stops before the next customer when the account, filter/page generation, or selected IDs change. An already submitted request can still complete on the server.
- Completion refreshes the customer list once. Previously `refresh: load` was followed by `render: refreshWorkspace`, issuing another list request.
- Refresh also invalidates filter facets and refreshes aggregate statistics without holding up the completion panel.
- Per-customer skip reasons returned by the server appear in progress history.

## Validation

Six runtime regression cases cover preparation locking, account changes during a request, filter changes, selection changes, preparation errors, and single-customer refresh/skip reporting. These cases run in the production build test command.

Related CRM suite: 22 passed after integrating the latest business-region filter change. Syntax checks and the production build passed.

Full-suite comparison against unmodified commit `8503dfe72a00bca664237ca010eb4868f6aff09c` reproduces nine existing failures in both versions: three in cost-matching, two in cost-unified, two in linehaul-density, one in pickup-template, and one in workspace. These are unresolved test failures; their production impact has not yet been established. One pre-existing CRM workspace integration test is skipped by the default Node invocation.

## Database observations (read-only)

Historical pg_stat_statements averages: CRM recent workspace queries about 2.94–3.22 seconds, paged queries about 1.68–2.07 seconds, facets about 5.37 seconds. These are historical aggregates, not measurements of this patch.

Database checks reported repeated per-row authentication expressions in policies, missing foreign-key indexes, and privileged RPC permissions needing function-by-function review. Some anonymous RPC access supports public quotes or worker secrets and must not be removed indiscriminately. No database schema, customer data, permissions, or email queue changes were made.

## Remaining validation

No live authenticated browser or SMTP delivery test was performed. This change does not establish that the entire mail pipeline is healthy. Review database query plans and investigate the existing failing pricing tests separately.
