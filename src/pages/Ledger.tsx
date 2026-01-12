import { BookOpen, ArrowUpRight, ArrowDownRight, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// Mock ledger entries
const ledgerEntries = [
  {
    id: "TXN-001",
    date: "2024-01-12 14:32:15",
    description: "Loan Disbursement - L-2024-0156",
    debit: "Bank",
    credit: "Loan Principal",
    amount: 25000,
    type: "disbursement",
  },
  {
    id: "TXN-002",
    date: "2024-01-12 09:15:42",
    description: "Repayment - L-2024-0145",
    debit: "Cash",
    credit: "Interest Income",
    amount: 1500,
    type: "income",
  },
  {
    id: "TXN-003",
    date: "2024-01-12 09:15:42",
    description: "Repayment - L-2024-0145",
    debit: "Cash",
    credit: "Loan Principal",
    amount: 5000,
    type: "repayment",
  },
  {
    id: "TXN-004",
    date: "2024-01-11 16:45:00",
    description: "Processing Fee - L-2024-0156",
    debit: "Cash",
    credit: "Processing Fee Income",
    amount: 500,
    type: "income",
  },
  {
    id: "TXN-005",
    date: "2024-01-11 11:20:33",
    description: "Penalty Accrual - L-2024-0132",
    debit: "Penalty Receivable",
    credit: "Penalty Income",
    amount: 60,
    type: "penalty",
  },
];

export default function Ledger() {
  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="page-header">
        <h1 className="page-title">General Ledger</h1>
        <p className="page-subtitle">
          Immutable double-entry transaction history
        </p>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="metric-card">
          <div className="flex items-center gap-2 text-success mb-2">
            <ArrowDownRight className="w-4 h-4" />
            <span className="text-xs font-medium uppercase tracking-wide">Total Inflows</span>
          </div>
          <p className="text-2xl font-semibold text-foreground">KES 7,060</p>
          <p className="text-xs text-muted-foreground mt-1">Today</p>
        </div>
        <div className="metric-card">
          <div className="flex items-center gap-2 text-destructive mb-2">
            <ArrowUpRight className="w-4 h-4" />
            <span className="text-xs font-medium uppercase tracking-wide">Total Outflows</span>
          </div>
          <p className="text-2xl font-semibold text-foreground">KES 25,000</p>
          <p className="text-xs text-muted-foreground mt-1">Today</p>
        </div>
        <div className="metric-card">
          <div className="flex items-center gap-2 text-info mb-2">
            <BookOpen className="w-4 h-4" />
            <span className="text-xs font-medium uppercase tracking-wide">Suspense Balance</span>
          </div>
          <p className="text-2xl font-semibold text-foreground">KES 0</p>
          <p className="text-xs text-muted-foreground mt-1">Unallocated funds</p>
        </div>
        <div className="metric-card">
          <div className="flex items-center gap-2 text-muted-foreground mb-2">
            <span className="text-xs font-medium uppercase tracking-wide">Entries Today</span>
          </div>
          <p className="text-2xl font-semibold text-foreground">5</p>
          <p className="text-xs text-muted-foreground mt-1">All reconciled</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <Select defaultValue="today">
          <SelectTrigger className="w-full sm:w-[150px]">
            <SelectValue placeholder="Date range" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="week">This Week</SelectItem>
            <SelectItem value="month">This Month</SelectItem>
            <SelectItem value="custom">Custom Range</SelectItem>
          </SelectContent>
        </Select>
        <Select defaultValue="all">
          <SelectTrigger className="w-full sm:w-[150px]">
            <Filter className="w-4 h-4 mr-2" />
            <SelectValue placeholder="Entry type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="disbursement">Disbursements</SelectItem>
            <SelectItem value="repayment">Repayments</SelectItem>
            <SelectItem value="income">Income</SelectItem>
            <SelectItem value="penalty">Penalties</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Ledger table */}
      <div className="bg-card rounded-lg border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead className="bg-muted/50">
              <tr>
                <th>Date & Time</th>
                <th>Reference</th>
                <th>Description</th>
                <th>Debit</th>
                <th>Credit</th>
                <th className="text-right">Amount (KES)</th>
              </tr>
            </thead>
            <tbody>
              {ledgerEntries.map((entry) => (
                <tr key={entry.id} className="animate-fade-in">
                  <td className="text-muted-foreground text-xs whitespace-nowrap">
                    {entry.date}
                  </td>
                  <td className="font-mono text-xs">{entry.id}</td>
                  <td>{entry.description}</td>
                  <td className="text-sm">{entry.debit}</td>
                  <td className="text-sm">{entry.credit}</td>
                  <td className="text-right font-medium tabular-nums">
                    {entry.amount.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-muted-foreground text-center">
        Ledger is immutable. All corrections must be made via offset entries.
      </p>
    </div>
  );
}
