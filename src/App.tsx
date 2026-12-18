import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { AuthSync } from "@/components/auth/AuthSync";
import Dashboard from "@/pages/Dashboard";
import Clients from "@/pages/Clients";
import ClientDetail from "@/pages/ClientDetail";
import Loans from "@/pages/Loans";
import LoanDetail from "@/pages/LoanDetail";
import Applications from "@/pages/Applications";
import ApplicationsList from "@/pages/ApplicationsList";
import Expenses from "@/pages/Expenses";
import Ledger from "@/pages/Ledger";
import Reports from "@/pages/Reports";
import OfficerPerformance from "@/pages/OfficerPerformance";
import DailyReport from "@/pages/DailyReport";
import Settings from "@/pages/Settings";
import ImportData from "@/pages/ImportData";
import ActivityLog from "@/pages/ActivityLog";
import Suspense from "@/pages/Suspense";
import Reconciliation from "@/pages/Reconciliation";
import MyCollections from "@/pages/MyCollections";
import RequestPayment from "@/pages/RequestPayment";
import Auth from "@/pages/Auth";
import ResetPassword from "@/pages/ResetPassword";
import NotFound from "@/pages/NotFound";

// Show cached data instantly when returning to a page, and refresh in the
// background at most every 30 s. Realtime listeners refresh sooner on changes.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
  },
});

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthSync />
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
          <Route path="/auth" element={<Auth />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/clients" element={<Clients />} />
            <Route path="/clients/:id" element={<ClientDetail />} />
            <Route path="/loans" element={<Loans />} />
            <Route path="/loans/:id" element={<LoanDetail />} />
            <Route path="/applications" element={<Applications />} />
            <Route path="/applications/list" element={<ApplicationsList />} />
            <Route path="/expenses" element={<Expenses />} />
            <Route path="/ledger" element={<Ledger />} />
            <Route path="/suspense" element={<Suspense />} />
            <Route path="/reconciliation" element={<Reconciliation />} />
            <Route path="/my-collections" element={<MyCollections />} />
            <Route path="/request-payment" element={<RequestPayment />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/reports/officers" element={<OfficerPerformance />} />
            <Route path="/reports/daily" element={<DailyReport />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/import" element={<ImportData />} />
            <Route path="/activity" element={<ActivityLog />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
