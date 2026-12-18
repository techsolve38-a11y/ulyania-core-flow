import { NavLink, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  UserCheck,
  ClipboardList,
  Users,
  FileText,
  CreditCard,
  BookOpen,
  BarChart3,
  Settings,
  History,
  Building2,
  Upload,
  Receipt,
  Inbox,
  HandCoins,
  Smartphone,
  LogOut,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = { name: string; href: string; icon: LucideIcon; staffOnly?: boolean; adminOnly?: boolean };
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

const navigation: NavItem[] = [
  { name: "Dashboard", href: "/", icon: LayoutDashboard },
  { name: "Clients", href: "/clients", icon: Users },
  { name: "Loans", href: "/loans", icon: CreditCard },
  { name: "New Application", href: "/applications", icon: FileText },
  { name: "Review Applications", href: "/applications/list", icon: FileText },
  { name: "My Collections", href: "/my-collections", icon: HandCoins },
  { name: "Request Payment", href: "/request-payment", icon: Smartphone },
  { name: "Expenses", href: "/expenses", icon: Receipt },
  { name: "Ledger", href: "/ledger", icon: BookOpen },
  { name: "Transaction Review", href: "/suspense", icon: Inbox },
  { name: "Reconciliation", href: "/reconciliation", icon: HandCoins, staffOnly: true },
  { name: "Daily Report", href: "/reports/daily", icon: ClipboardList },
  { name: "Reports", href: "/reports", icon: BarChart3 },
  { name: "Officer Performance", href: "/reports/officers", icon: UserCheck, staffOnly: true },
  { name: "Import Data", href: "/import", icon: Upload },
  { name: "Activity Log", href: "/activity", icon: History, adminOnly: true },
  { name: "Settings", href: "/settings", icon: Settings, staffOnly: true },
];

export function Sidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useCurrentUser();

  const handleLogout = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) toast.error("Failed to sign out");
    else navigate("/auth");
  };

  return (
    <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-sidebar border-r border-sidebar-border">
      {/* Logo */}
      <div className="flex items-center gap-3 px-6 py-5 border-b border-sidebar-border">
        <div className="w-10 h-10 rounded-lg bg-sidebar-accent flex items-center justify-center">
          <Building2 className="w-6 h-6 text-sidebar-primary" />
        </div>
        <div>
          <h1 className="text-base font-semibold text-sidebar-primary tracking-tight">
            Ulyania
          </h1>
          <p className="text-xs text-sidebar-foreground/60">Investments Ltd</p>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navigation
          .filter((item) => !(item.staffOnly && user?.role === "field_officer") && !(item.adminOnly && user?.role !== "admin"))
          .map((item) => {
          const isActive = location.pathname === item.href;
          return (
            <NavLink
              key={item.name}
              to={item.href}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors touch-target",
                isActive
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-sidebar-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground"
              )}
            >
              <item.icon className="w-5 h-5 flex-shrink-0" />
              {item.name}
            </NavLink>
          );
        })}
      </nav>

      {/* User section */}
      <div className="p-4 border-t border-sidebar-border">
        <div className="flex items-center gap-3 px-3 py-2">
          <div className="w-9 h-9 rounded-full bg-sidebar-accent flex items-center justify-center">
            <span className="text-sm font-medium text-sidebar-accent-foreground">
              {user?.initials || "…"}
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-sidebar-primary truncate">
              {user?.name || "Loading…"}
            </p>
            <p className="text-xs text-sidebar-foreground/60">{user?.roleLabel || ""}</p>
          </div>
          <button
            onClick={handleLogout}
            title="Sign out"
            className="p-1.5 rounded-lg hover:bg-sidebar-accent transition-colors"
          >
            <LogOut className="w-4 h-4 text-sidebar-foreground" />
          </button>
        </div>
      </div>
    </aside>
  );
}
