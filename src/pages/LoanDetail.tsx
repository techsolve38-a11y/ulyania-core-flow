import { useParams, Link } from "react-router-dom";
import { ArrowLeft, User, Calendar, CreditCard, TrendingUp, Clock, Phone, MapPin, FileText, DollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { Progress } from "@/components/ui/progress";

// Mock data - in a real app, fetch from database
const mockLoans: Record<string, {
  id: string;
  clientName: string;
  clientId: string;
  clientPhone: string;
  clientLocation: string;
  type: "MSME" | "Salary";
  principal: number;
  interestRate: number;
  totalInterest: number;
  status: "applied" | "approved" | "pending" | "active" | "overdue" | "restructured" | "closed" | "written-off";
  dueDate: string;
  disbursementDate: string;
  paidAmount: number;
  totalAmount: number;
  term: string;
  purpose: string;
  repaymentSchedule: { date: string; amount: number; status: "paid" | "pending" | "overdue" }[];
}> = {
  "L-2024-0156": {
    id: "L-2024-0156",
    clientName: "Mary Wanjiku Kamau",
    clientId: "C-2024-0001",
    clientPhone: "+254 712 345 678",
    clientLocation: "Nairobi, Westlands",
    type: "MSME",
    principal: 25000,
    interestRate: 20,
    totalInterest: 5000,
    status: "active",
    dueDate: "28 Jan 2024",
    disbursementDate: "28 Dec 2023",
    paidAmount: 15000,
    totalAmount: 30000,
    term: "4 weeks",
    purpose: "Business stock purchase",
    repaymentSchedule: [
      { date: "04 Jan 2024", amount: 7500, status: "paid" },
      { date: "11 Jan 2024", amount: 7500, status: "paid" },
      { date: "18 Jan 2024", amount: 7500, status: "pending" },
      { date: "28 Jan 2024", amount: 7500, status: "pending" },
    ],
  },
  "L-2024-0157": {
    id: "L-2024-0157",
    clientName: "John Ochieng Otieno",
    clientId: "C-2024-0002",
    clientPhone: "+254 723 456 789",
    clientLocation: "Kisumu, Milimani",
    type: "Salary",
    principal: 50000,
    interestRate: 25,
    totalInterest: 12500,
    status: "active",
    dueDate: "15 Feb 2024",
    disbursementDate: "15 Jan 2024",
    paidAmount: 31250,
    totalAmount: 62500,
    term: "4 weeks",
    purpose: "Emergency medical expenses",
    repaymentSchedule: [
      { date: "22 Jan 2024", amount: 15625, status: "paid" },
      { date: "29 Jan 2024", amount: 15625, status: "paid" },
      { date: "05 Feb 2024", amount: 15625, status: "pending" },
      { date: "15 Feb 2024", amount: 15625, status: "pending" },
    ],
  },
  "L-2024-0158": {
    id: "L-2024-0158",
    clientName: "Peter Kipchoge Ruto",
    clientId: "C-2024-0004",
    clientPhone: "+254 734 567 890",
    clientLocation: "Eldoret, Town Centre",
    type: "MSME",
    principal: 30000,
    interestRate: 27,
    totalInterest: 8100,
    status: "overdue",
    dueDate: "05 Jan 2024",
    disbursementDate: "05 Dec 2023",
    paidAmount: 19050,
    totalAmount: 38100,
    term: "4 weeks",
    purpose: "Equipment purchase",
    repaymentSchedule: [
      { date: "12 Dec 2023", amount: 9525, status: "paid" },
      { date: "19 Dec 2023", amount: 9525, status: "paid" },
      { date: "26 Dec 2023", amount: 9525, status: "overdue" },
      { date: "05 Jan 2024", amount: 9525, status: "overdue" },
    ],
  },
};

export default function LoanDetail() {
  const { id } = useParams<{ id: string }>();
  const loan = id ? mockLoans[id] : null;

  if (!loan) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Link to="/loans">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <h1 className="text-2xl font-semibold">Loan Not Found</h1>
        </div>
        <Card>
          <CardContent className="py-12 text-center">
            <CreditCard className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground">
              The loan you're looking for doesn't exist or has been removed.
            </p>
            <Link to="/loans">
              <Button className="mt-4">Back to Loans</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const progress = (loan.paidAmount / loan.totalAmount) * 100;
  const remainingAmount = loan.totalAmount - loan.paidAmount;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-4">
          <Link to="/loans">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold">{loan.id}</h1>
              <span className="text-sm px-2 py-0.5 rounded bg-secondary text-secondary-foreground">
                {loan.type}
              </span>
              <LoanStatusBadge status={loan.status} />
            </div>
            <p className="text-muted-foreground mt-1">
              Disbursed on {loan.disbursementDate}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Info */}
        <div className="lg:col-span-2 space-y-6">
          {/* Loan Summary */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <DollarSign className="w-5 h-5" />
                Loan Summary
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Principal</p>
                  <p className="text-xl font-semibold">KES {loan.principal.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Interest ({loan.interestRate}%)</p>
                  <p className="text-xl font-semibold">KES {loan.totalInterest.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Total Amount</p>
                  <p className="text-xl font-semibold">KES {loan.totalAmount.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Term</p>
                  <p className="text-xl font-semibold">{loan.term}</p>
                </div>
              </div>

              {/* Progress */}
              <div>
                <div className="flex items-center justify-between text-sm mb-2">
                  <span className="text-muted-foreground">Repayment Progress</span>
                  <span className="font-medium">{Math.round(progress)}%</span>
                </div>
                <Progress value={progress} className="h-3" />
                <div className="flex justify-between mt-2 text-sm">
                  <span className="text-success">Paid: KES {loan.paidAmount.toLocaleString()}</span>
                  <span className="text-muted-foreground">Remaining: KES {remainingAmount.toLocaleString()}</span>
                </div>
              </div>

              {/* Purpose */}
              <div>
                <p className="text-sm text-muted-foreground mb-1">Loan Purpose</p>
                <p className="text-foreground">{loan.purpose}</p>
              </div>
            </CardContent>
          </Card>

          {/* Repayment Schedule */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Calendar className="w-5 h-5" />
                Repayment Schedule
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {loan.repaymentSchedule.map((payment, index) => (
                  <div
                    key={index}
                    className="flex items-center justify-between p-3 rounded-lg bg-muted/50"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-3 h-3 rounded-full ${
                        payment.status === "paid" 
                          ? "bg-success" 
                          : payment.status === "overdue" 
                          ? "bg-destructive" 
                          : "bg-warning"
                      }`} />
                      <div>
                        <p className="font-medium">Installment {index + 1}</p>
                        <p className="text-sm text-muted-foreground">{payment.date}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold">KES {payment.amount.toLocaleString()}</p>
                      <p className={`text-sm capitalize ${
                        payment.status === "paid" 
                          ? "text-success" 
                          : payment.status === "overdue" 
                          ? "text-destructive" 
                          : "text-warning"
                      }`}>
                        {payment.status}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Client Info */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <User className="w-5 h-5" />
                Client Information
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="font-medium text-lg">{loan.clientName}</p>
                <p className="text-sm text-muted-foreground">{loan.clientId}</p>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm">
                  <Phone className="w-4 h-4 text-muted-foreground" />
                  <span>{loan.clientPhone}</span>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <MapPin className="w-4 h-4 text-muted-foreground" />
                  <span>{loan.clientLocation}</span>
                </div>
              </div>
              <Link to={`/clients/${loan.clientId}`}>
                <Button variant="outline" className="w-full">
                  View Client Profile
                </Button>
              </Link>
            </CardContent>
          </Card>

          {/* Key Dates */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="w-5 h-5" />
                Key Dates
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Disbursement</span>
                <span className="text-sm font-medium">{loan.disbursementDate}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Due Date</span>
                <span className="text-sm font-medium">{loan.dueDate}</span>
              </div>
            </CardContent>
          </Card>

          {/* Actions */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="w-5 h-5" />
                Actions
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Button className="w-full" variant="default">
                Record Payment
              </Button>
              <Button className="w-full" variant="outline">
                Send Reminder
              </Button>
              <Button className="w-full" variant="outline">
                Print Statement
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
