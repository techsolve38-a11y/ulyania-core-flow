# Request Payment page + fixing the approval queue

Two things: a new page where officers ask a client to pay by M-Pesa prompt, and making officer-submitted collections easy for back office to find and approve.

## 1. New "Request Payment" page

A page at `/request-payment` for field officers, back office and admin:

- Pick a client (search by name, code or phone), then pick the loan.
- Shows the loan's outstanding split (penalty / interest / principal) and pre-fills the amount with the amount due; the amount stays editable.
- Phone number pre-filled from the client's M-Pesa number, editable.
- "Send payment request" triggers the M-Pesa prompt on the client's phone.
- On success the page shows a receipt panel: amount, phone, the Tuma checkout reference, the time sent, and a clear "Pending approval — this does not change the loan balance yet" note.
- Below the form, a live list of that officer's recent requests with their current state (requested / paid / approved & posted / rejected), refreshing automatically so the officer sees the client's payment land.
- Added to the sidebar and mobile menu.

## 2. Officer collections not reaching back office

Officer submissions are being saved correctly (two are sitting in the queue right now, waiting). The problem is that the Reconciliation screen mixes them into a long list of old imported bank lines, so they are effectively invisible, and the page never says who submitted them.

Changes to the Reconciliation page:

- Add a **Field collections** tab that shows only officer-submitted and officer-requested payments, and make it the first tab.
- Show the submitting officer's name and the client on each card.
- Show a count badge on each tab so a waiting item is obvious at a glance.
- Keep the existing bank/paybill tabs unchanged.

Also add a small "Payments awaiting approval" panel on the admin and back-office dashboard linking straight into that tab.

Approving still works exactly as today: penalty, then interest, then principal, and the client's loan balance only moves on approval.

## Technical notes

- Page calls the existing `tuma-initiate-payment` function; no schema change. It already writes a `transactions` row with `match_status = 'pending_approval'`, `payment_provider = 'tuma'` and the checkout id in `provider_reference`.
- Reconciliation "Field collections" tab filters `match_status = 'pending_approval'` (cash collections have `payment_provider is null`, STK ones `'tuma'`); other tabs keep their current filters.
- Officer name comes from a `profiles` lookup on `created_by`; admins/back office can already read profiles.
- Recent-requests list and queue counts subscribe to realtime on `transactions`.
