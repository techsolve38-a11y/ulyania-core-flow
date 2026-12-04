// Reads a Google Form response (question title -> answer) into the fields a salary-loan
// application needs. Questions are matched by keywords, so the form can be worded freely.

export interface FormAnswer { question: string; answer: string | string[] | null }

export interface ApplicantFields {
  name: string | null;
  phone: string | null; // 07XXXXXXXX / 01XXXXXXXX
  id_number: string | null;
  email: string | null;
  employer: string | null;
  net_salary: number | null;
  amount: number | null;
  location: string | null;
  purpose: string | null;
}

// Questions about someone other than the applicant (next of kin, employer contact, ...).
const OTHER_PERSON = /\b(kin|referee|guarantor|employer|company|supervisor|hr\b|spouse|witness|emergency|bank|branch|manager)\b/i;

const RULES: { field: keyof ApplicantFields; test: RegExp; skip?: RegExp }[] = [
  { field: "email", test: /e-?mail/i, skip: /\b(kin|referee|guarantor|employer|company)\b/i },
  { field: "id_number", test: /\b(national\s+)?id\b|identity|\bid\s*(no|number)|passport/i, skip: /\b(employee|staff|payroll|personnel|kin|referee|guarantor|e-?mail)\b/i },
  { field: "phone", test: /phone|mobile|m-?pesa|\btel\b|contact\s*(no|number)|safaricom/i, skip: OTHER_PERSON },
  { field: "net_salary", test: /salary|income|net\s*pay|gross\s*pay|earn/i, skip: /\b(date|day|when|bank)\b/i },
  { field: "amount", test: /amount|how\s+much|loan\s+(applied|requested|required|needed)|borrow/i, skip: /salary|income|pay\b|earn/i },
  { field: "employer", test: /employer|company|organi[sz]ation|institution|place\s+of\s+work|where\s+do\s+you\s+work|work\s*place|ministry|school/i, skip: /\b(phone|e-?mail|address|contact|location)\b/i },
  { field: "name", test: /\bnames?\b/i, skip: OTHER_PERSON },
  { field: "location", test: /location|residen|address|town|county|estate|where\s+do\s+you\s+live/i, skip: /e-?mail|employer|company|work/i },
  { field: "purpose", test: /purpose|reason|what\s+.*\bfor\b|use\s+of/i },
];

export function text(a: FormAnswer["answer"]): string {
  if (a == null) return "";
  return (Array.isArray(a) ? a.join(", ") : String(a)).trim();
}

export function toLocalPhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  const nine = d.length >= 9 ? d.slice(-9) : "";
  return /^[17]\d{8}$/.test(nine) ? "0" + nine : null;
}

export function toAmount(raw: string): number | null {
  const t = raw.toLowerCase().replace(/kes|ksh?s?\.?|\/=|shillings?/g, "").trim();
  const m = t.match(/(\d[\d,]*(?:\.\d+)?)\s*(k|thousand)?\b/);
  if (!m) return null;
  let n = Number(m[1].replace(/,/g, ""));
  if (m[2]) n *= 1000;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

export function readApplicant(answers: FormAnswer[]): ApplicantFields {
  const out: ApplicantFields = {
    name: null, phone: null, id_number: null, email: null, employer: null,
    net_salary: null, amount: null, location: null, purpose: null,
  };
  for (const { question, answer } of answers) {
    const value = text(answer);
    if (!value) continue;
    for (const r of RULES) {
      if (!r.test.test(question) || (r.skip && r.skip.test(question))) continue;
      if (out[r.field] !== null) break; // first matching question wins
      switch (r.field) {
        case "phone": out.phone = toLocalPhone(value); break;
        case "amount": out.amount = toAmount(value); break;
        case "net_salary": out.net_salary = toAmount(value); break;
        case "id_number": out.id_number = value.replace(/\s+/g, "").toUpperCase(); break;
        case "email": out.email = value.toLowerCase(); break;
        case "name": out.name = value.replace(/\s+/g, " "); break;
        default: (out as Record<string, unknown>)[r.field] = value;
      }
      break;
    }
  }
  return out;
}
