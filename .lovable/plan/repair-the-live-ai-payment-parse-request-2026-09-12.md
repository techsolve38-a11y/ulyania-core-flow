# Repair the live AI payment parse request

## Confirmed findings

- The Netlify site contains the `parse-payment-sms` call and targets the same production backend as this project.
- The production endpoint exists and currently returns `401 Missing authorization` to an unauthenticated request, which confirms deployment and routing.
- Production function logs contain no request corresponding to the latest failed button click. The failure therefore occurs in the browser before the function receives the request.
- Connecting the repository to another service does not, by itself, deploy or change Edge Functions. The current live bundle still points to the existing backend.

## Plan

1. Reproduce the request from the Netlify site with a fresh authenticated session and capture the browser's exact network/CORS/auth failure.
2. Replace the generic function invocation path with an explicit authenticated request to the same `parse-payment-sms` endpoint, preserving the existing function, roles, parsing, matching, and confirmation-only posting rules.
3. Add precise user-facing handling for expired sessions, blocked/network requests, unauthorized roles, exhausted AI credits, and function errors instead of the generic “Failed to send” message.
4. Verify end to end on the Netlify site that:
   - clicking **Parse with AI** reaches `parse-payment-sms`;
   - extracted payment details appear;
   - no payment or balance change occurs before **Post Payment**;
   - production logs show the successful function request.

## Scope

- No database schema, allocation order, loan balance, payment-posting, or Tuma changes.
- No other Edge Functions will be deployed.
- If the browser trace identifies hosting configuration rather than frontend transport as the cause, only that confirmed configuration issue will be corrected.
