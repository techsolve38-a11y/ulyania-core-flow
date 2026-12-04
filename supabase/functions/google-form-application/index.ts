// Receives a salary-loan application from a Google Form (sent by an Apps Script on the form)
// and records it as an 'applied' Salary Loan in Review Applications.
//
// POST { token, response_id, submitted_at?, respondent_email?, answers: [{question, answer}] }
// The token is the key an admin copies from Settings -> Google Form.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { readApplicant, text, type FormAnswer } from "../_shared/form_answers.ts";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const digits9 = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-9);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "Use POST" });

  let body: {
    token?: string; response_id?: string; submitted_at?: string;
    respondent_email?: string; answers?: FormAnswer[];
  };
  try { body = await req.json(); } catch { return json(400, { error: "Body must be JSON" }); }

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const { data: tok } = await db.from("integration_tokens").select("token").eq("name", "google_form").maybeSingle();
  if (!tok?.token) return json(503, { error: "The Google Form link isn't set up yet. An admin opens Settings → Google Form first." });
  if (!body.token || body.token !== tok.token) return json(401, { error: "Wrong key. Copy the current script from Settings → Google Form." });

  const responseId = String(body.response_id ?? "").trim();
  const answers = Array.isArray(body.answers)
    ? body.answers.filter((a) => a && typeof a.question === "string").slice(0, 200)
    : [];
  if (!responseId || answers.length === 0) return json(400, { error: "response_id and answers are required" });

  // Already received (the script can safely resend everything).
  const { data: existing } = await db.from("loan_applications").select("id")
    .eq("documents->>google_form_response_id", responseId).maybeSingle();
  if (existing) return json(200, { ok: true, duplicate: true, application_id: existing.id });

  const f = readApplicant(answers);
  if (!f.email && body.respondent_email) f.email = String(body.respondent_email).toLowerCase();
  const missing = [
    !f.amount && "loan amount",
    !f.phone && !f.id_number && "phone number or ID number",
  ].filter(Boolean);
  if (missing.length) {
    return json(422, { error: `Couldn't find the ${missing.join(" and ")} in this response.`, read: f });
  }

  // Find the client: ID number first, then phone.
  const { data: clients, error: cErr } = await db.from("clients")
    .select("id, client_code, name, phone, mpesa_phone, id_number, status, blocked_reason");
  if (cErr) return json(500, { error: cErr.message });
  const idKey = (s: string | null) => (s ?? "").replace(/\s+/g, "").toUpperCase();
  let client = f.id_number ? clients!.find((c) => idKey(c.id_number) === f.id_number) : undefined;
  const phone9 = digits9(f.phone);
  if (!client && phone9) {
    client = clients!.find((c) => digits9(c.phone) === phone9 || digits9(c.mpesa_phone) === phone9);
  }

  const flags: string[] = [];
  let newClient = false;
  if (client) {
    if (f.id_number && client.id_number && idKey(client.id_number) !== f.id_number) {
      flags.push(`ID number on the form (${f.id_number}) differs from the client record (${client.id_number})`);
    }
    if (phone9 && digits9(client.phone) !== phone9 && digits9(client.mpesa_phone) !== phone9) {
      flags.push(`Phone on the form (${f.phone}) differs from the client record (${client.phone})`);
    }
    if (f.name && client.name && !sameName(f.name, client.name)) {
      flags.push(`Name on the form "${f.name}" doesn't match the client record "${client.name}"`);
    }
    // Fill gaps on the client record (never overwrite what staff entered).
    const patch: Record<string, string> = {};
    if (!client.id_number && f.id_number) patch.id_number = f.id_number;
    if (Object.keys(patch).length) await db.from("clients").update(patch).eq("id", client.id);
  } else {
    if (!f.name || !f.phone) {
      return json(422, { error: "New applicant: the form needs at least their name and phone number.", read: f });
    }
    const { data: created, error } = await db.from("clients").insert({
      name: f.name,
      phone: f.phone,
      id_number: f.id_number,
      email: f.email,
      location: f.location,
      notes: `Joined through the Google Form (salary loan)${f.employer ? `. Employer: ${f.employer}` : ""}`,
    }).select("id, client_code, name, phone, mpesa_phone, id_number, status, blocked_reason").single();
    if (error) return json(500, { error: `Couldn't create the client: ${error.message}` });
    client = created;
    newClient = true;
    flags.push("New client: created from this form. Check their details and documents.");
  }

  if (client!.status === "blocked") {
    flags.push(`Client is blocked (${client!.blocked_reason ?? "no reason given"}). Unblock them before approving.`);
  }
  const { data: open } = await db.from("loans").select("principal, outstanding_principal, outstanding_interest, outstanding_penalty, status")
    .eq("client_id", client!.id).in("status", ["active", "overdue"]);
  if (open?.length) flags.push(`Already has ${open.length} unpaid loan(s): KES ${open.reduce((t, l) => t + Number(l.outstanding_principal ?? 0) + Number(l.outstanding_interest ?? 0) + Number(l.outstanding_penalty ?? 0), 0).toLocaleString("en-KE")} still owed`);
  const { count: waiting } = await db.from("loan_applications").select("id", { count: "exact", head: true })
    .eq("client_id", client!.id).in("status", ["applied", "pending", "approved"]);
  if (waiting) flags.push(`Already has ${waiting} application(s) waiting for review or payout`);
  const { data: limit } = await db.rpc("client_loan_limit", { _client_id: client!.id });
  const lim = Number((limit as { limit?: number } | null)?.limit ?? NaN);
  if (Number.isFinite(lim) && f.amount! > lim) {
    flags.push(`Asked for KES ${f.amount!.toLocaleString("en-KE")}, above their limit of KES ${lim.toLocaleString("en-KE")}`);
  }

  // Salary Loan terms from settings.
  const [{ data: product }, { data: feeRow }] = await Promise.all([
    db.from("loan_products").select("interest_rate").ilike("name", "salary%").limit(1).maybeSingle(),
    db.from("app_settings").select("value").eq("key", "fees").maybeSingle(),
  ]);
  const rate = Number(product?.interest_rate ?? 25) / 100;
  const processingFee = Number((feeRow?.value as { processingFee?: number } | null)?.processingFee ?? 500);
  const interest = Math.round(f.amount! * rate * 100) / 100;

  const fileLinks = answers.flatMap((a) =>
    (Array.isArray(a.answer) ? a.answer : [a.answer]).filter((v): v is string => typeof v === "string" && /drive\.google\.com/.test(v)));

  const { data: app, error: aErr } = await db.from("loan_applications").insert({
    client_id: client!.id,
    client_code: client!.client_code,
    loan_type: "salary",
    principal: f.amount!,
    interest_rate: rate,
    interest_amount: interest,
    processing_fee: processingFee,
    total_due: f.amount! + interest,
    duration_weeks: 4,
    purpose: f.purpose ?? (f.employer ? `Salary loan, works at ${f.employer}` : "Salary loan (Google Form)"),
    status: "applied",
    documents: {
      source: "google_form",
      google_form_response_id: responseId,
      submitted_at: body.submitted_at ?? new Date().toISOString(),
      respondent_email: body.respondent_email ?? null,
      employer: f.employer,
      net_salary: f.net_salary,
      new_client: newClient,
      flags,
      file_links: fileLinks,
      answers: answers.map((a) => ({ question: a.question.slice(0, 300), answer: text(a.answer).slice(0, 2000) })),
    },
  }).select("id").single();

  if (aErr) {
    if (newClient) await db.from("clients").delete().eq("id", client!.id);
    if (aErr.code === "23505") return json(200, { ok: true, duplicate: true });
    return json(500, { error: `Couldn't record the application: ${aErr.message}` });
  }
  return json(200, { ok: true, application_id: app.id, client_code: client!.client_code, new_client: newClient, flags });
});

function sameName(a: string, b: string) {
  const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length > 1));
  const A = words(a), B = words(b);
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared >= Math.min(2, A.size, B.size);
}
