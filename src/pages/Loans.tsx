import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";

export default function Loans() {
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [activeTab, setActiveTab] = useState("all");
  const queryClient = useQueryClient();

  // Refetch list when any loan row changes (penalty engine, payments, status flips)
  useEffect(() => {
    const channel = supabase
      .channel("loans-list")
      .on("postgres_changes", { event: "*", schema: "public", table: "loans" }, () => {
        queryClient.invalidateQueries({ queryKey: ["loans"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  const { data: loans = [], isLoading } = useQuery({
    queryKey: ["loans"],
    queryFn: async () => {
      const [appsRes, loansRes] = await Promise.all([
        supabase.from("loan_applications").select("*, clients(name)").in("status", ["applied", "approved", "rejected"]).order("created_at", { ascending: false }),
        supabase.from("loans").select("*").order("created_at", { ascending: false }),
      ]);
      if (appsRes.error) throw appsRes.error;
      if (loansRes.error) throw loansRes.error;
      const clientIds = [...new Set((loansRes.data || []).map((loan) => loan.client_id))];
      const { data: clients, error: clientsError } = clientIds.length
        ? await supabase.from("clients").select("id, name").in("id", clientIds)
        : { data: [], error: null };
      if (clientsError) throw clientsError;
      const clientsById = new Map((clients || []).map((client) => [client.id, client.name]));
      const appsByLoan = new Map((appsRes.data || []).filter((app) => app.disbursed_loan_id).map((app) => [app.disbursed_loan_id, app]));
      const applications = (appsRes.data || []).map((app) => ({
        id: app.id,
        clientName: (app.clients as any)?.name || app.client_code,
        clientId: app.client_id,
        type: app.loan_type.startsWith("msme") ? ("MSME" as const) : ("Salary" as const),
        principal: Number(app.principal),
        interestRate: Number(app.interest_rate) * 100,
        status: app.status as any,
        dueDate: app.status === "applied" ? "TBD" : new Date(app.created_at).toLocaleDateString(),
        paidAmount: 0,
        totalAmount: Number(app.total_due),
      }));
      const liveLoans = (loansRes.data || []).map((loan) => {
        const outstanding = Number(loan.outstanding_principal) + Number(loan.outstanding_interest) + Number(loan.outstanding_penalty);
        const app = appsByLoan.get(loan.id);
        return {
          id: loan.id,
          clientName: clientsById.get(loan.client_id) || loan.client_code,
          clientId: loan.client_id,
          type: String(app?.loan_type || "msme").toLowerCase().includes("salary") ? ("Salary" as const) : ("MSME" as const),
          principal: Number(loan.principal),
          interestRate: loan.principal ? Math.round((Number(loan.interest_amount) / Number(loan.principal)) * 100) : 0,
          status: loan.status as any,
          dueDate: loan.due_date ? new Date(loan.due_date).toLocaleDateString() : "TBD",
          paidAmount: Math.max(0, Number(loan.total_due) - outstanding),
          totalAmount: Number(loan.total_due),
          restructured: !!loan.restructured,
        };
      });
      return [...liveLoans, ...applications];
    },
  });

  const filteredLoans = loans.filter((loan) => {
    const matchesSearch =
      loan.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      loan.clientName.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = typeFilter === "all" || loan.type === typeFilter;

    let matchesTab = true;
    if (activeTab === "all") matchesTab = loan.status !== "reversed";
    else if (activeTab === "active") matchesTab = loan.status === "active";
    else if (activeTab === "overdue") matchesTab = loan.status === "overdue";
    else if (activeTab === "pending") matchesTab = ["applied", "approved", "pending"].includes(loan.status);
    else if (activeTab === "closed") matchesTab = ["closed", "written-off"].includes(loan.status);
    else if (activeTab === "reversed") matchesTab = loan.status === "reversed";

    return matchesSearch && matchesType && matchesTab;
  });

  const getTabCount = (tab: string) =>
    loans.filter((loan) => {
      if (tab === "all") return loan.status !== "reversed";
      if (tab === "active") return loan.status === "active";
      if (tab === "overdue") return loan.status === "overdue";
      if (tab === "pending") return ["applied", "approved", "pending"].includes(loan.status);
      if (tab === "closed") return ["closed", "written-off"].includes(loan.status);
      if (tab === "reversed") return loan.status === "reversed";
      return true;
    }).length;

  return (
    <div className="space-y-6">
      <div className="page-header">
        <h1 className="page-title">Loans</h1>
        <p className="page-subtitle">View and manage all loans in the portfolio</p>
      </div>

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
          <TabsTrigger value="reversed" className="gap-1.5">
            Reversed <span className="text-xs text-muted-foreground">({getTabCount("reversed")})</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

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

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading loans...</div>
      ) : filteredLoans.length > 0 ? (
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
          <h3 className="text-lg font-medium text-foreground mb-1">No loans found</h3>
          <p className="text-sm text-muted-foreground">Try adjusting your search or filter criteria</p>
        </div>
      )}
    </div>
  );
}
