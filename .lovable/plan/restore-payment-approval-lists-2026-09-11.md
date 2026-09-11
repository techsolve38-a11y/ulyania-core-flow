# Restore payment approval lists

The approval count is correct, but the detailed list request is rejected because it tries to load client details through a database relationship that is not defined. This affects both the Reconciliation page and the dashboard approval panel.

## Changes

- Load pending transactions directly, without the failing embedded client lookup.
- Load the referenced client names and codes separately, then combine them for display.
- Apply the same correction to the dashboard “Payments awaiting approval” panel.
- Show a clear error message if either list cannot load, instead of incorrectly showing an empty state.
- Keep the existing tabs, counts, officer names, approval flow, and penalty → interest → principal allocation unchanged.

## Verification

- Confirm “Field collections 3” displays all three corresponding payment cards.
- Confirm the dashboard panel shows the same pending payments.
- Open a payment for review and verify client/loan selection and approval controls still work.
- Confirm the browser no longer receives the failed client-relationship request.
