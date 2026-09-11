# Fix Tuma payment requests

## Current finding
The payment request does not currently work. Tuma rejects authentication because the request sends both `api_key` and an unsupported `apiKey` field. Tuma accepts only `email` and `api_key`.

## Changes
1. Update the shared Tuma authentication request to send only `email` and `api_key`.
2. Deploy the updated payment function and its shared helper.
3. Test authentication and function error handling without initiating a real client charge.
4. Confirm that a real request, when submitted by staff, creates a `pending_approval` payment only after Tuma accepts the prompt; no loan balance will change before back-office approval.

## Technical details
- Keep the current role restrictions for admin, back office, and field officers.
- Preserve the existing approval-only posting workflow.
- Do not change database tables or payment allocation rules.
