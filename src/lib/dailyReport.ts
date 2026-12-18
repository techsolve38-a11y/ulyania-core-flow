/** Officer's daily report figures (morning / mid-day / evening).
 *
 * For a day D, every loan's schedule is rebuilt as it stood at the start of D (payments
 * made on or after D are taken back out). Then:
 *  - Opening arrears  = unpaid installments dated before D
 *  - Opening dues     = unpaid installments dated D
 *  - Opening prepayment = unpaid installments dated D + 1 (tomorrow)
 * Payments made on D are applied the same way the loan applies them (earliest first):
 * first to arrears, then to the day's dues, then ahead (prepayment).
 * Amounts are principal + interest; penalties are not counted. */
import { loanInstallments, type ScheduleApp, type ScheduleLoan } from "@/lib/schedule";

export interface DailyLoan extends ScheduleLoan {
  id: string;
  client_id: string;
  loan_application_id?: string | null;
}
export interface DailyPayment {
  loan_id: string;
  transaction_date: string;
  credit: number | string | null;
  fee_amount?: number | string | null;
  allocation?: any;
}
export interface DailyFigures {
  openingDues: number;
  collectedDues: number;
  openingArrears: number;
  collectedArrears: number;
  /** Tomorrow's dues as of the start of the day */
  openingPrepayment: number;
  /** Paid today ahead of today's dues */
  prepaymentCollected: number;
  /** Loans disbursed today */
  production: number;
  /** Clients with something due today, and how many of them still owe */
  clientsDue: number;
  clientsStillOwing: number;
}

const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

/** Principal + interest part of a payment */
export function paymentBase(t: DailyPayment) {
  const a = t.allocation;
  if (a && typeof a === "object" && "principal" in a) return Number(a.principal || 0) + Number(a.interest || 0);
  return Math.max(0, Number(t.credit || 0) - Number(t.fee_amount || 0));
}

export function computeDailyFigures(
  day: Date,
  loans: DailyLoan[],
  appFor: (l: DailyLoan) => ScheduleApp | null | undefined,
  /** Payments made on or after the start of `day` */
  payments: DailyPayment[],
): DailyFigures {
  const d0 = startOfDay(day), d1 = addDays(d0, 1), d2 = addDays(d0, 2);
  const sinceStart = new Map<string, number>();
  const onDay = new Map<string, number>();
  for (const t of payments) {
    const when = new Date(t.transaction_date);
    if (when < d0) continue;
    const amt = paymentBase(t);
    sinceStart.set(t.loan_id, (sinceStart.get(t.loan_id) ?? 0) + amt);
    if (when < d1) onDay.set(t.loan_id, (onDay.get(t.loan_id) ?? 0) + amt);
  }

  const f: DailyFigures = {
    openingDues: 0, collectedDues: 0, openingArrears: 0, collectedArrears: 0,
    openingPrepayment: 0, prepaymentCollected: 0, production: 0, clientsDue: 0, clientsStillOwing: 0,
  };
  const dueClients = new Map<string, boolean>(); // client -> still owes

  for (const l of loans) {
    if (l.status === "reversed") continue;
    const disb = l.disbursed_at ? new Date(l.disbursed_at) : null;
    if (disb && disb >= d0 && disb < d1) f.production++;
    if (disb && disb >= d1) continue; // not yet out at the start of the day
    if (disb && disb >= d0) continue; // disbursed today: nothing was owed at opening

    const start = loanInstallments(l, appFor(l), { paidSince: sinceStart.get(l.id) ?? 0 });
    let arrears = 0, dues = 0, ahead = 0, tomorrow = 0;
    for (const it of start) {
      if (it.date < d0) arrears += it.remaining;
      else if (it.date < d1) dues += it.remaining;
      else {
        ahead += it.remaining;
        if (it.date < d2) tomorrow += it.remaining;
      }
    }
    let paid = onDay.get(l.id) ?? 0;
    const toArrears = Math.min(paid, arrears); paid -= toArrears;
    const toDues = Math.min(paid, dues); paid -= toDues;
    const toAhead = Math.min(paid, ahead);

    f.openingArrears += arrears;
    f.collectedArrears += toArrears;
    f.openingDues += dues;
    f.collectedDues += toDues;
    f.openingPrepayment += tomorrow;
    f.prepaymentCollected += toAhead;
    if (dues > 0.5) {
      const owes = dues - toDues > 0.5;
      dueClients.set(l.client_id, (dueClients.get(l.client_id) ?? false) || owes);
    }
  }
  f.clientsDue = dueClients.size;
  f.clientsStillOwing = [...dueClients.values()].filter(Boolean).length;
  return f;
}

const n = (x: number) => String(Math.round(x));
export const reportDate = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getFullYear()).slice(-2)}`;

export const DUES_TARGET_CR = 75;
export const PREPAYMENT_TARGET_CR = 50;

export function morningText(day: Date, f: DailyFigures, targetCollection: number, targetProduction: number) {
  return [
    reportDate(day),
    `Opening dues...${n(f.openingDues)}`,
    `Target cr...${DUES_TARGET_CR}%`,
    "",
    `Opening arrears...${n(f.openingArrears)}`,
    `Target collection...${n(targetCollection)}`,
    "",
    `Opening prepayment...${n(f.openingPrepayment)}`,
    `Target cr...${PREPAYMENT_TARGET_CR}%`,
    "",
    `Production...${n(targetProduction)}`,
  ].join("\n");
}

function progressLines(f: DailyFigures) {
  return [
    `Opening dues...${n(f.openingDues)}`,
    `Current...${n(f.openingDues - f.collectedDues)}`,
    `Collected...${n(f.collectedDues)}`,
    "",
    `Opening arrears...${n(f.openingArrears)}`,
    `Current...${n(f.openingArrears - f.collectedArrears)}`,
    `Collected...${n(f.collectedArrears)}`,
  ];
}

export function middayText(day: Date, f: DailyFigures) {
  return ["Mid day report", reportDate(day), ...progressLines(f)].join("\n");
}

export function eveningText(day: Date, f: DailyFigures) {
  return [
    "Evening report",
    reportDate(day),
    ...progressLines(f),
    `Prepayment...${n(f.prepaymentCollected)}`,
    "",
    `Production...${n(f.production)}`,
  ].join("\n");
}
