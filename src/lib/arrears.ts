/**
 * Shared arrears aging helpers.
 * A loan is in arrears when its due date has passed and a balance remains.
 */

export type ArrearsBucket = "current" | "under7" | "d7to30" | "over30" | "over90";

export const ARREARS_LABELS: Record<ArrearsBucket, string> = {
  current: "Not overdue",
  under7: "Below 7 days",
  d7to30: "7–30 days",
  over30: "Above 30 days",
  over90: "Above 90 days",
};

/** Buckets shown in reports/dashboards, in aging order. */
export const ARREARS_BUCKETS: ArrearsBucket[] = ["under7", "d7to30", "over30", "over90"];

export function daysOverdue(dueDate: string | Date | null | undefined, ref: Date = new Date()): number {
  if (!dueDate) return 0;
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return 0;
  const startOfDay = (d: Date) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  };
  const diff = startOfDay(ref).getTime() - startOfDay(due).getTime();
  return Math.max(0, Math.floor(diff / 86400000));
}

export function arrearsBucket(days: number): ArrearsBucket {
  if (days <= 0) return "current";
  if (days < 7) return "under7";
  if (days <= 30) return "d7to30";
  if (days <= 90) return "over30";
  return "over90";
}

export function arrearsBucketLabel(days: number): string {
  return ARREARS_LABELS[arrearsBucket(days)];
}

/** Tailwind classes for a small aging badge (semantic tokens only). */
export function arrearsBucketClass(bucket: ArrearsBucket): string {
  switch (bucket) {
    case "under7":
      return "bg-warning/10 text-warning border-warning/30";
    case "d7to30":
      return "bg-warning/15 text-warning border-warning/40";
    case "over30":
    case "over90":
      return "bg-destructive/10 text-destructive border-destructive/30";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

export interface LoanBalanceLike {
  due_date?: string | null;
  outstanding_principal?: number | string | null;
  outstanding_interest?: number | string | null;
  outstanding_penalty?: number | string | null;
  status?: string | null;
}

export function loanOutstanding(loan: LoanBalanceLike): number {
  return (
    Number(loan.outstanding_principal || 0) +
    Number(loan.outstanding_interest || 0) +
    Number(loan.outstanding_penalty || 0)
  );
}

export interface ArrearsLoanLike extends LoanBalanceLike {
  total_due?: number | string | null;
  disbursed_at?: string | null;
  duration_weeks?: number | null;
  loan_type?: string | null;
}

/**
 * Money actually in arrears: the weekly repayments that should have been paid
 * by today but haven't, plus any outstanding penalties. NOT the full balance.
 */
export function arrearsAmount(
  loan: ArrearsLoanLike,
  app?: WeeklyScheduleInfo | null,
  ref: Date = new Date(),
): number {
  const penalty = Number(loan.outstanding_penalty || 0);
  const baseOutstanding = Number(loan.outstanding_principal || 0) + Number(loan.outstanding_interest || 0);
  if (baseOutstanding <= 0) return Math.max(0, penalty);

  const weeks = Number(app?.duration_weeks ?? loan.duration_weeks ?? 0);
  const isSalary = String(app?.loan_type ?? loan.loan_type ?? "").toLowerCase().includes("salary");
  const base = Math.max(0, Number(loan.total_due || 0) - penalty);

  if (isSalary || weeks <= 0 || !loan.disbursed_at || base <= 0) {
    // Single-due-date loans: everything unpaid is in arrears once the date passes.
    return daysOverdue(loan.due_date, ref) > 0 ? baseOutstanding + penalty : penalty;
  }

  const installment = base / weeks;
  const paidBase = Math.max(0, base - baseOutstanding);
  const elapsed = Math.min(
    weeks,
    Math.floor((startOfDayMs(ref) - startOfDayMs(new Date(loan.disbursed_at))) / (7 * 86400000)),
  );
  const dueToDate = Math.max(0, elapsed) * installment;
  const missed = Math.max(0, dueToDate - paidBase);
  return missed + penalty;
}

function startOfDayMs(d: Date): number {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}

export interface PortfolioRisk {
  portfolio: number;
  par7: number;
  par30: number;
  par90: number;
  par7Amount: number;
  par30Amount: number;
  par90Amount: number;
  aging: Record<ArrearsBucket, { count: number; amount: number }>;
  /** Total missed repayments + penalties across the portfolio. */
  arrearsTotal: number;
}

/**
 * PAR N = outstanding balance of loans more than N days past due,
 * as a share of the total outstanding portfolio.
 * Aging bucket amounts show money actually in arrears (missed repayments +
 * penalties), read from `arrears_amount` when the caller supplies it.
 */
export function computePortfolioRisk(
  loans: (LoanBalanceLike & { arrears_amount?: number })[],
  ref: Date = new Date(),
): PortfolioRisk {
  const aging: PortfolioRisk["aging"] = {
    current: { count: 0, amount: 0 },
    under7: { count: 0, amount: 0 },
    d7to30: { count: 0, amount: 0 },
    over30: { count: 0, amount: 0 },
    over90: { count: 0, amount: 0 },
  };

  let portfolio = 0;
  let par7Amount = 0;
  let par30Amount = 0;
  let par90Amount = 0;
  let arrearsTotal = 0;

  loans.forEach((l) => {
    const status = String(l.status ?? "");
    if (status !== "active" && status !== "overdue") return;
    const outstanding = loanOutstanding(l);
    if (outstanding <= 0) return;

    portfolio += outstanding;
    const days = daysOverdue(l.due_date, ref);
    const bucket = arrearsBucket(days);
    const inArrears = l.arrears_amount !== undefined ? Number(l.arrears_amount) : outstanding;
    aging[bucket].count += 1;
    aging[bucket].amount += inArrears;
    if (bucket !== "current") arrearsTotal += inArrears;

    if (days > 7) par7Amount += outstanding;
    if (days > 30) par30Amount += outstanding;
    if (days > 90) par90Amount += outstanding;
  });

  const pct = (n: number) => (portfolio > 0 ? (n / portfolio) * 100 : 0);

  return {
    portfolio,
    par7Amount,
    par30Amount,
    par90Amount,
    par7: pct(par7Amount),
    par30: pct(par30Amount),
    par90: pct(par90Amount),
    aging,
    arrearsTotal,
  };
}

export interface WeeklyScheduleInfo {
  disbursed_at?: string | null;
  total_due?: number | string | null;
  duration_weeks?: number | null;
  loan_type?: string | null;
}

/**
 * The date arrears should be aged from: the oldest unpaid weekly installment
 * for weekly products, otherwise the loan's own due date.
 */
export function effectiveArrearsDueDate(
  loan: LoanBalanceLike & WeeklyScheduleInfo,
  app: WeeklyScheduleInfo | null | undefined,
  now: Date = new Date(),
): string | null {
  let effective = loan.due_date ? new Date(loan.due_date) : null;
  const weeks = Number(app?.duration_weeks ?? loan.duration_weeks ?? 0);
  const isSalary = String(app?.loan_type ?? loan.loan_type ?? "").toLowerCase().includes("salary");

  if (!isSalary && weeks > 0 && loan.disbursed_at) {
    const totalDue = Number(loan.total_due || 0);
    const installment = totalDue / weeks;
    const paid = Math.max(0, totalDue - loanOutstanding(loan));
    const covered = installment > 0 ? Math.floor(paid / installment + 1e-9) : 0;
    if (covered < weeks) {
      const next = new Date(loan.disbursed_at);
      next.setDate(next.getDate() + (covered + 1) * 7);
      if (next.getTime() < now.getTime() && (!effective || next.getTime() < effective.getTime())) {
        effective = next;
      }
    }
  }

  return effective ? effective.toISOString() : (loan.due_date ?? null);
}
