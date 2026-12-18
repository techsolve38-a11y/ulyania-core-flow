/** Installment schedule of a loan, with how much of each installment is still unpaid.
 * Payments are applied to the earliest installments first. Shared by the dashboard
 * schedule and the officer performance report so they always agree. */

export interface ScheduleLoan {
  total_due?: number | string | null;
  outstanding_principal?: number | string | null;
  outstanding_interest?: number | string | null;
  outstanding_penalty?: number | string | null;
  disbursed_at?: string | null;
  due_date?: string | null;
  status?: string | null;
}
export interface ScheduleApp {
  duration_weeks?: number | null;
  loan_type?: string | null;
}
export interface Installment {
  date: Date;
  /** As scheduled */
  scheduled: number;
  /** Still unpaid */
  remaining: number;
}

export function loanOutstandingTotal(l: ScheduleLoan) {
  return Number(l.outstanding_principal || 0) + Number(l.outstanding_interest || 0) + Number(l.outstanding_penalty || 0);
}

/** `paidSince`: principal + interest paid back after some moment. Passing it gives the
 * schedule as it stood at that moment (used to fix the week's carry-over on Monday). */
export function loanInstallments(
  l: ScheduleLoan,
  app?: ScheduleApp | null,
  opts?: { paidSince?: number },
): Installment[] {
  const closed = l.status === "closed";
  const outstanding = loanOutstandingTotal(l);
  const loanType = String(app?.loan_type ?? "");
  const isSalary = loanType.toLowerCase().includes("salary");
  const weeks = Number(app?.duration_weeks ?? 0);

  if (isSalary || !l.disbursed_at || weeks <= 0) {
    if (!l.due_date) return [];
    const paidSince = Number(opts?.paidSince || 0);
    const remaining = Math.max(0, (closed ? 0 : outstanding) + paidSince);
    const scheduled = Math.max(Number(l.total_due || 0), remaining);
    return [{ date: new Date(l.due_date), scheduled, remaining }];
  }

  const penalty = Number(l.outstanding_penalty || 0);
  const baseDue = Math.max(0, Number(l.total_due || 0) - penalty);
  const installment = baseDue / weeks;
  const baseOutstanding = Number(l.outstanding_principal || 0) + Number(l.outstanding_interest || 0);
  let paidPool = Math.max(
    0,
    (closed ? baseDue : Math.max(0, baseDue - baseOutstanding)) - Number(opts?.paidSince || 0),
  );
  const start = new Date(l.disbursed_at);
  const out: Installment[] = [];
  for (let i = 1; i <= weeks; i++) {
    const applied = Math.min(paidPool, installment);
    paidPool -= applied;
    const remaining = installment - applied;
    const d = new Date(start);
    d.setDate(d.getDate() + i * 7);
    out.push({ date: d, scheduled: installment, remaining: remaining > 0.009 ? remaining : 0 });
  }
  return out;
}
