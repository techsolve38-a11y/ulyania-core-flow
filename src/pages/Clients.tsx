import { useState } from "react";
import { Search, Filter, Plus, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ClientCard } from "@/components/clients/ClientCard";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// Mock data
const mockClients = [
  {
    id: "C-2024-0001",
    name: "Mary Wanjiku Kamau",
    phone: "+254 712 345 678",
    location: "Nairobi, Westlands",
    status: "active" as const,
    activeLoans: 1,
    totalLoans: 3,
  },
  {
    id: "C-2024-0002",
    name: "John Ochieng Otieno",
    phone: "+254 723 456 789",
    location: "Kisumu, Milimani",
    status: "loyal" as const,
    activeLoans: 1,
    totalLoans: 5,
  },
  {
    id: "C-2024-0003",
    name: "Grace Muthoni Njeri",
    phone: "+254 734 567 890",
    location: "Nakuru, Town",
    status: "new" as const,
    activeLoans: 0,
    totalLoans: 0,
  },
  {
    id: "C-2024-0004",
    name: "Peter Kipchoge Ruto",
    phone: "+254 745 678 901",
    location: "Eldoret, Centre",
    status: "delinquent" as const,
    activeLoans: 1,
    totalLoans: 2,
  },
  {
    id: "C-2024-0005",
    name: "Sarah Akinyi Ouma",
    phone: "+254 756 789 012",
    location: "Mombasa, Nyali",
    status: "trusted" as const,
    activeLoans: 1,
    totalLoans: 4,
  },
  {
    id: "C-2024-0006",
    name: "David Mwangi Kariuki",
    phone: "+254 767 890 123",
    location: "Thika, Town",
    status: "blocked" as const,
    activeLoans: 0,
    totalLoans: 2,
  },
];

export default function Clients() {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const filteredClients = mockClients.filter((client) => {
    const matchesSearch =
      client.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      client.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      client.phone.includes(searchQuery);
    const matchesStatus =
      statusFilter === "all" || client.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="page-header">
          <h1 className="page-title">Clients</h1>
          <p className="page-subtitle">
            Manage your client portfolio • {mockClients.length} total clients
          </p>
        </div>
        <Button className="touch-target">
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
      </div>

      {/* Client grid */}
      {filteredClients.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredClients.map((client) => (
            <ClientCard key={client.id} client={client} />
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
          <p className="text-sm text-muted-foreground">
            Try adjusting your search or filter criteria
          </p>
        </div>
      )}
    </div>
  );
}
