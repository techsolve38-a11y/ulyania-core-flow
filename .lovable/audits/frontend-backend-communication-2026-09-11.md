# Frontend/backend communication audit

## Fixed
- Tuma token authentication sent an unsupported `apiKey` field. It now sends only `email` and `api_key`; both Tuma functions were redeployed.
- My Collections and Request Payment history used undeclared transaction-to-client relationships. They now load clients separately and show visible failures.
- Suspense used undeclared client/profile relationships and allowed weaker direct rejection. It now resolves related records separately and rejects through the protected approval function.
- Recent Activity used undeclared loan/transaction relationships and counted unposted credits. It now resolves clients separately and shows only posted repayments.
- Dashboard, weekly collections, and due schedules counted matched-but-unposted payments. All collected figures now use posted credits only.
- Dashboard cash submissions did not explicitly refresh. They now invalidate dashboard queries after submission.
- Loans listed applications as though they were live loans. It now combines live loans with undistributed applications and gives correct status tabs.
- Client loan statistics used application statuses as loan statuses. It now combines actual loans with undisbursed applications.
- Ledger was static sample data. It now reads immutable posted transactions with real totals and filters.
- Disbursement, manual repayment, pasted-SMS posting, and suspense posting used separate writes. They now use atomic database functions.
- Tuma approval used best-effort rollback. It now calls the same atomic database posting function.
- Reports swallowed database errors, and SMS export looked functional. Report errors are surfaced and SMS export is visibly unavailable.

## Still noted
- Automated unmatched-payment sweeping exists but has no scheduler or frontend trigger.
- Legacy import statuses (`auto_matched`, `suspense`) differ from Tuma reconciliation statuses (`matched`, `unmatched`). Both remain supported to avoid changing existing records.
- The security linter still reports pre-existing project-wide GraphQL grants, public-schema extensions, and older security-definer functions. The three new financial functions introduced in this repair were changed to security-invoker, reducing the security-definer warning count from 13 to 10.
- The production bundle remains large and CSS reports an import-order warning; these are performance/presentation maintenance items, not failed backend communication.
