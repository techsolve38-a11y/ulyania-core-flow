import { Calendar, User, ChevronRight } from "lucide-react";
import { LoanStatusBadge } from "./LoanStatusBadge";
import { Link } from "react-router-dom";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { DeleteLoanButton } from "./DeleteLoanButton";

interface LoanCardProps {
  loan: {
    id: string;
    clientName: string;
    clientId: string;
    type: "MSME" | "Salary";
    principal: number;
    interestRate: number;
    status: "applied" | "approved" | "rejected" | "pending" | "active" | "overdue" | "restructured" | "closed" | "written-off" | "reversed";
    dueDate: string;
    paidAmount: number;
    totalAmount: number;
    restructured?: boolean;
  };
}

export function LoanCard({ loan }: LoanCardProps) {
  const progress = loan.totalAmount > 0 ? (loan.paidAmount / loan.totalAmount) * 100 : 0;
  const { user } = useCurrentUser();
  const isAdmin = user?.role === "admin";

  return (
    <Link
      to={`/loans/${loan.id}`}
      className="block bg-card rounded-lg border border-border p-4 hover:shadow-md transition-shadow animate-fade-in"
    >
      <div className="flex items-start justify-between mb-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-medium text-foreground">{loan.id}</h3>
            <span className="text-xs px-2 py-0.5 rounded bg-secondary text-secondary-foreground">
              {loan.type}
            </span>
            {loan.restructured && (
              <span className="text-xs px-2 py-0.5 rounded bg-purple-500/10 text-purple-600">Restructured</span>
            )}
          </div>
          <div className="flex items-center gap-1 text-sm text-muted-foreground mt-1">
            <User className="w-3.5 h-3.5" />
            <span>{loan.clientName}</span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <LoanStatusBadge status={loan.status} />
          {isAdmin && <DeleteLoanButton applicationId={loan.id} />}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-4">
        <div>
          <p className="text-xs text-muted-foreground">Principal</p>
          <p className="font-semibold text-foreground">
            KES {loan.principal.toLocaleString()}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Interest</p>
          <p className="font-medium text-foreground">{loan.interestRate}%</p>
        </div>
      </div>

      {(loan.status === "active" || loan.status === "overdue") && (
        <div className="mb-4">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-muted-foreground">Repayment Progress</span>
            <span className="font-medium text-foreground">{Math.round(progress)}%</span>
          </div>
          <div className="h-2 bg-secondary rounded-full overflow-hidden">
            <div
              className="h-full bg-success rounded-full transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      <div className="flex items-center justify-between text-sm">
        <div className="flex items-center gap-1 text-muted-foreground">
          <Calendar className="w-4 h-4" />
          <span>Due: {loan.dueDate}</span>
        </div>
        <div className="flex items-center text-primary font-medium">
          View <ChevronRight className="w-4 h-4 ml-1" />
        </div>
      </div>
    </Link>
  );
}
