import { useState } from "react";
import { Search, Filter, CreditCard } from "lucide-react";
import { Input } from "@/components/ui/input";
import { LoanCard } from "@/components/loans/LoanCard";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

// Mock data
const mockLoans = [
  {
    id: "L-2024-0156",
    clientName: "Mary Wanjiku Kamau",
    clientId: "C-2024-0001",
    type: "MSME" as const,
    principal: 25000,
    interestRate: 20,
    status: "active" as const,
    dueDate: "28 Jan 2024",
    paidAmount: 15000,
    totalAmount: 30000,
  },
  {
    id: "L-2024-0157",
    clientName: "John Ochieng Otieno",
    clientId: "C-2024-0002",
    type: "Salary" as const,
    principal: 50000,
    interestRate: 25,
    status: "active" as const,
    dueDate: "15 Feb 2024",
    paidAmount: 31250,
    totalAmount: 62500,
  },
  {
    id: "L-2024-0158",
    clientName: "Peter Kipchoge Ruto",
    clientId: "C-2024-0004",
    type: "MSME" as const,
    principal: 30000,
    interestRate: 27,
    status: "overdue" as const,
    dueDate: "05 Jan 2024",
    paidAmount: 19050,
    totalAmount: 38100,
  },
  {
    id: "L-2024-0159",
    clientName: "Sarah Akinyi Ouma",
    clientId: "C-2024-0005",
    type: "MSME" as const,
    principal: 40000,
    interestRate: 35,
    status: "applied" as const,
    dueDate: "TBD",
    paidAmount: 0,
    totalAmount: 54000,
  },
  {
    id: "L-2024-0160",
    clientName: "Grace Muthoni Njeri",
    clientId: "C-2024-0003",
    type: "MSME" as const,
    principal: 15000,
    interestRate: 20,
    status: "approved" as const,
    dueDate: "01 Feb 2024",
    paidAmount: 0,
    totalAmount: 18000,
  },
  {
    id: "L-2024-0155",
    clientName: "John Ochieng Otieno",
    clientId: "C-2024-0002",
    type: "MSME" as const,
    principal: 20000,
    interestRate: 20,
    status: "closed" as const,
    dueDate: "15 Dec 2023",
    paidAmount: 24000,
    totalAmount: 24000,
  },
];

export default function Loans() {
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [activeTab, setActiveTab] = useState("all");

  const filteredLoans = mockLoans.filter((loan) => {
    const matchesSearch =
      loan.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      loan.clientName.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = typeFilter === "all" || loan.type === typeFilter;
    
    let matchesTab = true;
    if (activeTab === "active") {
      matchesTab = loan.status === "active";
    } else if (activeTab === "overdue") {
      matchesTab = loan.status === "overdue";
    } else if (activeTab === "pending") {
      matchesTab = ["applied", "approved", "pending"].includes(loan.status);
    } else if (activeTab === "closed") {
      matchesTab = ["closed", "written-off"].includes(loan.status);
    }
    
    return matchesSearch && matchesType && matchesTab;
  });

  const getTabCount = (tab: string) => {
    return mockLoans.filter((loan) => {
      if (tab === "all") return true;
      if (tab === "active") return loan.status === "active";
      if (tab === "overdue") return loan.status === "overdue";
      if (tab === "pending") return ["applied", "approved", "pending"].includes(loan.status);
      if (tab === "closed") return ["closed", "written-off"].includes(loan.status);
      return true;
    }).length;
  };

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="page-header">
        <h1 className="page-title">Loans</h1>
        <p className="page-subtitle">
          View and manage all loans in the portfolio
        </p>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="all" className="gap-1.5">
            All <span className="text-xs text-muted-foreground">({getTabCount("all")})</span>
          </TabsTrigger>
          <TabsTrigger value="active" className="gap-1.5">
            Active <span className="text-xs text-muted-foreground">({getTabCount("active")})</span>
          </TabsTrigger>
          <TabsTrigger value="overdue" className="gap-1.5">
            Overdue <span className="text-xs text-muted-foreground">({getTabCount("overdue")})</span>
          </TabsTrigger>
          <TabsTrigger value="pending" className="gap-1.5">
            Pending <span className="text-xs text-muted-foreground">({getTabCount("pending")})</span>
          </TabsTrigger>
          <TabsTrigger value="closed" className="gap-1.5">
            Closed <span className="text-xs text-muted-foreground">({getTabCount("closed")})</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Search and filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search by loan ID or client name..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-full sm:w-[150px]">
            <Filter className="w-4 h-4 mr-2" />
            <SelectValue placeholder="Loan type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="MSME">MSME</SelectItem>
            <SelectItem value="Salary">Salary</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Loan grid */}
      {filteredLoans.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredLoans.map((loan) => (
            <LoanCard key={loan.id} loan={loan} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
            <CreditCard className="w-8 h-8 text-muted-foreground" />
          </div>
          <h3 className="text-lg font-medium text-foreground mb-1">
            No loans found
          </h3>
          <p className="text-sm text-muted-foreground">
            Try adjusting your search or filter criteria
          </p>
        </div>
      )}
    </div>
  );
}
