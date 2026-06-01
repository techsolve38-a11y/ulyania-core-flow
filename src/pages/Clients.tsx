import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, Filter, Plus, Users, Loader2, UserCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ClientCard } from "@/components/clients/ClientCard";
import { AddClientDialog } from "@/components/clients/AddClientDialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";

type ClientStatus = "new" | "active" | "trusted" | "loyal" | "delinquent" | "blocked";

interface OfficerOption {
  id: string;
  name: string;
  role: string;
}

export default function Clients() {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [officerFilter, setOfficerFilter] = useState("all");
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [officers, setOfficers] = useState<OfficerOption[]>([]);
  const { user } = useCurrentUser();
  const canManage = user?.role === "admin" || user?.role === "back_office";

  const { data: clients, isLoading, refetch } = useQuery({
    queryKey: ["clients"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clients")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (!canManage) return;
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke("manage-users", {
          body: { action: "list" },
        });
        if (error) throw error;
        setOfficers((data?.users || []).filter((u: OfficerOption) => u.role === "field_officer"));
      } catch (err) {
        console.error("Failed to load officers", err);
      }
    })();
  }, [canManage]);

  const officerNameById = (id: string | null | undefined) =>
    id ? officers.find((o) => o.id === id)?.name || "Unknown" : null;

  const filteredClients = clients?.filter((client) => {
    const matchesSearch =
      client.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      client.client_code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      client.phone.includes(searchQuery);
    const matchesStatus =
      statusFilter === "all" || client.status === statusFilter;
    const matchesOfficer =
      officerFilter === "all" ||
      (officerFilter === "unassigned"
        ? !client.assigned_officer_id
        : client.assigned_officer_id === officerFilter);
    return matchesSearch && matchesStatus && matchesOfficer;
  });

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="page-header">
          <h1 className="page-title">Clients</h1>
          <p className="page-subtitle">
            Manage your client portfolio • {clients?.length || 0} total clients
          </p>
        </div>
        <Button className="touch-target" onClick={() => setAddDialogOpen(true)}>
          <Plus className="w-4 h-4 mr-2" />
          Register Client
        </Button>
      </div>

      {/* Search and filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search by name, ID, or phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-[180px]">
            <Filter className="w-4 h-4 mr-2" />
            <SelectValue placeholder="Filter by status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="new">New</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="trusted">Trusted</SelectItem>
            <SelectItem value="loyal">Loyal</SelectItem>
            <SelectItem value="delinquent">Delinquent</SelectItem>
            <SelectItem value="blocked">Blocked</SelectItem>
          </SelectContent>
        </Select>
        {canManage && (
          <Select value={officerFilter} onValueChange={setOfficerFilter}>
            <SelectTrigger className="w-full sm:w-[200px]">
              <UserCheck className="w-4 h-4 mr-2" />
              <SelectValue placeholder="Filter by officer" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Officers</SelectItem>
              <SelectItem value="unassigned">Unassigned</SelectItem>
              {officers.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* Client grid */}
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
        </div>
      ) : filteredClients && filteredClients.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredClients.map((client) => (
            <ClientCard
              key={client.id}
              client={{
                id: client.client_code,
                name: client.name,
                phone: client.phone,
                location: client.location || "Not specified",
                status: client.status as ClientStatus,
                activeLoans: 0,
                totalLoans: 0,
                officerName: officerNameById((client as any).assigned_officer_id),
              }}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
            <Users className="w-8 h-8 text-muted-foreground" />
          </div>
          <h3 className="text-lg font-medium text-foreground mb-1">
            No clients found
          </h3>
          <p className="text-sm text-muted-foreground mb-4">
            {searchQuery || statusFilter !== "all" || officerFilter !== "all"
              ? "Try adjusting your search or filter criteria"
              : "Start by registering your first client"}
          </p>
          {!searchQuery && statusFilter === "all" && officerFilter === "all" && (
            <Button onClick={() => setAddDialogOpen(true)}>
              <Plus className="w-4 h-4 mr-2" />
              Register Client
            </Button>
          )}
        </div>
      )}

      <AddClientDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        onSuccess={refetch}
      />
    </div>
  );
}
