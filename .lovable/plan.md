The AI paste parser already extracts `transaction_date` and `mpesa_code` (reference number). This plan makes those values explicit in the posted repayment and visible in the repayment history.

1. Edge function: strengthen the parse prompt so it reliably extracts both the M-Pesa/bank reference number and the transaction date, and returns them in the existing fields.
2. Paste payment UI: include the parsed reference number and date in the transaction description when posting, so the repayment history shows them automatically.
3. Repayment history: ensure the M-Pesa code and date columns are populated from the transaction description without extra schema changes.

Files touched: `supabase/functions/parse-payment-sms/index.ts` and `src/components/payments/PastePaymentDialog.tsx`.