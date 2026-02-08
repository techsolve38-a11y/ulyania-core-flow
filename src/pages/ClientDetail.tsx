import { useParams, Link } from "react-router-dom";
import { ArrowLeft, User, Phone, MapPin, CreditCard, Calendar, Mail, FileText, Edit, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ClientStatusBadge } from "@/components/clients/ClientStatusBadge";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";

// Mock data - in a real app, fetch from database
const mockClients: Record<string, {
  id: string;
  name: string;
  phone: string;
  email: string;
  idNumber: string;
  location: string;
  status: "new" | "active" | "trusted" | "loyal" | "delinquent" | "blocked";
  joinedDate: string;
  notes: string;
  loans: {
    id: string;
    type: "MSME" | "Salary";
    principal: number;
    status: "applied" | "approved" | "pending" | "active" | "overdue" | "restructured" | "closed" | "written-off";
    dueDate: string;
  }[];
  stats: {
    totalLoans: number;
    activeLoans: number;
    completedLoans: number;
    totalBorrowed: number;
    totalRepaid: number;
  };
}> = {
  "C-2024-0001": {
    id: "C-2024-0001",
    name: "Mary Wanjiku Kamau",
    phone: "+254 712 345 678",
    email: "mary.kamau@email.com",
    idNumber: "12345678",
    location: "Nairobi, Westlands",
    status: "active",
    joinedDate: "15 Nov 2023",
    notes: "Reliable client with consistent repayment history. Runs a small grocery store.",
    loans: [
      { id: "L-2024-0156", type: "MSME", principal: 25000, status: "active", dueDate: "28 Jan 2024" },
      { id: "L-2023-0089", type: "MSME", principal: 15000, status: "closed", dueDate: "15 Nov 2023" },
    ],
    stats: {
      totalLoans: 2,
      activeLoans: 1,
      completedLoans: 1,
      totalBorrowed: 40000,
      totalRepaid: 18000,
    },
  },
  "C-2024-0002": {
    id: "C-2024-0002",
    name: "John Ochieng Otieno",
    phone: "+254 723 456 789",
    email: "john.otieno@email.com",
    idNumber: "23456789",
    location: "Kisumu, Milimani",
    status: "trusted",
    joinedDate: "01 Sep 2023",
    notes: "Government employee with stable salary. Very punctual with payments.",
    loans: [
      { id: "L-2024-0157", type: "Salary", principal: 50000, status: "active", dueDate: "15 Feb 2024" },
      { id: "L-2024-0155", type: "MSME", principal: 20000, status: "closed", dueDate: "15 Dec 2023" },
      { id: "L-2023-0045", type: "Salary", principal: 30000, status: "closed", dueDate: "01 Sep 2023" },
    ],
    stats: {
      totalLoans: 3,
      activeLoans: 1,
      completedLoans: 2,
      totalBorrowed: 100000,
      totalRepaid: 60000,
    },
  },
  "C-2024-0003": {
    id: "C-2024-0003",
    name: "Grace Muthoni Njeri",
    phone: "+254 745 678 901",
    email: "grace.njeri@email.com",
    idNumber: "34567890",
    location: "Nakuru, Town Centre",
    status: "new",
    joinedDate: "10 Jan 2024",
    notes: "New client, first loan application pending approval.",
    loans: [
      { id: "L-2024-0160", type: "MSME", principal: 15000, status: "approved", dueDate: "01 Feb 2024" },
    ],
    stats: {
      totalLoans: 1,
      activeLoans: 0,
      completedLoans: 0,
      totalBorrowed: 0,
      totalRepaid: 0,
    },
  },
  "C-2024-0004": {
    id: "C-2024-0004",
    name: "Peter Kipchoge Ruto",
    phone: "+254 734 567 890",
    email: "peter.ruto@email.com",
    idNumber: "45678901",
    location: "Eldoret, Town Centre",
    status: "delinquent",
    joinedDate: "01 Oct 2023",
    notes: "Currently has overdue payments. Follow up required.",
    loans: [
      { id: "L-2024-0158", type: "MSME", principal: 30000, status: "overdue", dueDate: "05 Jan 2024" },
    ],
    stats: {
      totalLoans: 1,
      activeLoans: 1,
      completedLoans: 0,
      totalBorrowed: 30000,
      totalRepaid: 19050,
    },
  },
  "C-2024-0005": {
    id: "C-2024-0005",
    name: "Sarah Akinyi Ouma",
    phone: "+254 756 789 012",
    email: "sarah.ouma@email.com",
    idNumber: "56789012",
    location: "Mombasa, Nyali",
    status: "new",
    joinedDate: "20 Jan 2024",
    notes: "Business owner applying for first loan.",
    loans: [
      { id: "L-2024-0159", type: "MSME", principal: 40000, status: "applied", dueDate: "TBD" },
    ],
    stats: {
      totalLoans: 1,
      activeLoans: 0,
      completedLoans: 0,
      totalBorrowed: 0,
      totalRepaid: 0,
    },
  },
};

export default function ClientDetail() {
  const { id } = useParams<{ id: string }>();
  const client = id ? mockClients[id] : null;

  if (!client) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Link to="/clients">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <h1 className="text-2xl font-semibold">Client Not Found</h1>
        </div>
        <Card>
          <CardContent className="py-12 text-center">
            <User className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground">
              The client you're looking for doesn't exist or has been removed.
            </p>
            <Link to="/clients">
              <Button className="mt-4">Back to Clients</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-4">
          <Link to="/clients">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold">{client.name}</h1>
              <ClientStatusBadge status={client.status} />
            </div>
            <p className="text-muted-foreground mt-1">{client.id}</p>
          </div>
        </div>
        <Button variant="outline" className="gap-2">
          <Edit className="w-4 h-4" />
          Edit Client
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Stats Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Total Loans</p>
                <p className="text-2xl font-semibold">{client.stats.totalLoans}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Active</p>
                <p className="text-2xl font-semibold text-success">{client.stats.activeLoans}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Completed</p>
                <p className="text-2xl font-semibold">{client.stats.completedLoans}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <p className="text-sm text-muted-foreground">Total Borrowed</p>
                <p className="text-xl font-semibold">KES {client.stats.totalBorrowed.toLocaleString()}</p>
              </CardContent>
            </Card>
          </div>

          {/* Loan History */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CreditCard className="w-5 h-5" />
                Loan History
              </CardTitle>
            </CardHeader>
            <CardContent>
              {client.loans.length > 0 ? (
                <div className="space-y-3">
                  {client.loans.map((loan) => (
                    <Link
                      key={loan.id}
                      to={`/loans/${loan.id}`}
                      className="flex items-center justify-between p-4 rounded-lg bg-muted/50 hover:bg-muted transition-colors"
                    >
                      <div className="flex items-center gap-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-medium">{loan.id}</p>
                            <span className="text-xs px-2 py-0.5 rounded bg-secondary text-secondary-foreground">
                              {loan.type}
                            </span>
                          </div>
                          <p className="text-sm text-muted-foreground">
                            Principal: KES {loan.principal.toLocaleString()}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <p className="text-sm text-muted-foreground">Due: {loan.dueDate}</p>
                        </div>
                        <LoanStatusBadge status={loan.status} />
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-muted-foreground">
                  <CreditCard className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p>No loans yet</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Notes */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="w-5 h-5" />
                Notes
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground">
                {client.notes || "No notes available for this client."}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Contact Information */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <User className="w-5 h-5" />
                Contact Information
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-3">
                <Phone className="w-4 h-4 text-muted-foreground" />
                <span>{client.phone}</span>
              </div>
              <div className="flex items-center gap-3">
                <Mail className="w-4 h-4 text-muted-foreground" />
                <span>{client.email}</span>
              </div>
              <div className="flex items-center gap-3">
                <MapPin className="w-4 h-4 text-muted-foreground" />
                <span>{client.location}</span>
              </div>
              <div className="flex items-center gap-3">
                <FileText className="w-4 h-4 text-muted-foreground" />
                <span>ID: {client.idNumber}</span>
              </div>
            </CardContent>
          </Card>

          {/* Membership Info */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Calendar className="w-5 h-5" />
                Membership
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Member Since</span>
                <span className="text-sm font-medium">{client.joinedDate}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Total Repaid</span>
                <span className="text-sm font-medium">KES {client.stats.totalRepaid.toLocaleString()}</span>
              </div>
            </CardContent>
          </Card>

          {/* Quick Actions */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <TrendingUp className="w-5 h-5" />
                Quick Actions
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Button className="w-full" variant="default">
                Create New Loan
              </Button>
              <Button className="w-full" variant="outline">
                Send SMS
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
