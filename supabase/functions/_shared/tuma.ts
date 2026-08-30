// Shared helpers for Tuma (api.tuma.co.ke) payment gateway integration.

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

export const TUMA_BASE_URL = "https://api.tuma.co.ke";

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ---- Tuma auth token (cached in module memory, re-auth on 401) ----
let cachedToken: { token: string; expiresAt: number } | null = null;

export async function getTumaToken(force = false): Promise<string> {
  const now = Date.now();
  if (!force && cachedToken && cachedToken.expiresAt > now + 30_000) {
    return cachedToken.token;
  }
  const email = Deno.env.get("TUMA_EMAIL");
  const apiKey = Deno.env.get("TUMA_API_KEY");
  if (!email || !apiKey) throw new Error("Tuma credentials are not configured");

  const res = await fetch(`${TUMA_BASE_URL}/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, api_key: apiKey, apiKey }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Tuma auth failed (${res.status}): ${text}`);

  let parsed: Record<string, unknown> = {};
  try { parsed = JSON.parse(text); } catch { /* ignore */ }
  const data = (parsed.data ?? parsed) as Record<string, unknown>;
  const token = (data.token ?? data.access_token ?? data.accessToken) as string | undefined;
  if (!token) throw new Error(`Tuma auth response had no token: ${text}`);

  const expiresIn = Number(data.expires_in ?? data.expiresIn ?? 3000);
  cachedToken = { token, expiresAt: now + (isFinite(expiresIn) ? expiresIn : 3000) * 1000 };
  return token;
}

// Fetch against Tuma with automatic single re-auth on 401.
export async function tumaFetch(path: string, init: RequestInit): Promise<Response> {
  let token = await getTumaToken();
  const call = (t: string) =>
    fetch(`${TUMA_BASE_URL}${path}`, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        "Content-Type": "application/json",
        Authorization: `Bearer ${t}`,
      },
    });

  let res = await call(token);
  if (res.status === 401) {
    token = await getTumaToken(true);
    res = await call(token);
  }
  return res;
}

// ---- Payload field extraction (Tuma shapes are inconsistent / undocumented for organic pay) ----
type Any = Record<string, any>;

export function pick(obj: Any, keys: string[]): any {
  for (const k of keys) {
    const v = deepGet(obj, k);
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return null;
}

function deepGet(obj: Any, key: string): any {
  if (!obj || typeof obj !== "object") return undefined;
  if (obj[key] !== undefined) return obj[key];
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") {
      const found = deepGet(v as Any, key);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

export interface ExtractedPayment {
  payerName: string | null;
  phone: string | null;
  amount: number;
  receipt: string | null;
  checkoutRequestId: string | null;
  merchantRequestId: string | null;
  providerStatus: string | null;
}

export function extractPayment(payload: Any): ExtractedPayment {
  const first = pick(payload, ["first_name", "firstName", "FirstName"]);
  const last = pick(payload, ["last_name", "lastName", "LastName"]);
  const middle = pick(payload, ["middle_name", "middleName", "MiddleName"]);
  const direct = pick(payload, [
    "payer_name", "payerName", "customer_name", "customerName",
    "sender_name", "senderName", "full_name", "fullName", "name",
  ]);
  const composed = [first, middle, last].filter(Boolean).join(" ").trim();
  const payerName = (direct || composed || null) as string | null;

  const phoneRaw = pick(payload, [
    "phone", "phone_number", "phoneNumber", "msisdn", "MSISDN",
    "payer_phone", "customer_phone", "PhoneNumber",
  ]);

  const amountRaw = pick(payload, ["amount", "Amount", "trans_amount", "TransAmount", "value"]);

  return {
    payerName: payerName ? String(payerName).trim() : null,
    phone: normalizePhone(phoneRaw ? String(phoneRaw) : null),
    amount: Number(amountRaw ?? 0) || 0,
    receipt: asString(pick(payload, [
      "mpesa_receipt_number", "mpesaReceiptNumber", "MpesaReceiptNumber",
      "receipt_number", "receipt", "trans_id", "TransID", "transaction_id",
      "transactionId", "reference",
    ])),
    checkoutRequestId: asString(pick(payload, [
      "checkout_request_id", "checkoutRequestId", "CheckoutRequestID", "CheckoutRequestId",
    ])),
    merchantRequestId: asString(pick(payload, [
      "merchant_request_id", "merchantRequestId", "MerchantRequestID", "MerchantRequestId",
    ])),
    providerStatus: asString(pick(payload, [
      "status", "result_desc", "ResultDesc", "transaction_status", "state",
    ])),
  };
}

function asString(v: any): string | null {
  return v === undefined || v === null || v === "" ? null : String(v);
}

export function normalizePhone(raw: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("254")) return digits.slice(0, 12);
  if (digits.startsWith("0") && digits.length >= 10) return "254" + digits.slice(1, 10);
  if (digits.length === 9) return "254" + digits;
  return digits;
}

// Strict Penalty -> Interest -> Principal allocation
export function allocate(
  amount: number,
  loan: { outstanding_penalty: number; outstanding_interest: number; outstanding_principal: number },
) {
  let remaining = Number(amount) || 0;
  const penalty = Math.min(remaining, Number(loan.outstanding_penalty) || 0);
  remaining -= penalty;
  const interest = Math.min(remaining, Number(loan.outstanding_interest) || 0);
  remaining -= interest;
  const principal = Math.min(remaining, Number(loan.outstanding_principal) || 0);
  remaining -= principal;
  return { penalty, interest, principal, unallocated: Math.max(0, remaining) };
}
