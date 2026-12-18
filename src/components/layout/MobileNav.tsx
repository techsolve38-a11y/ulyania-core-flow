import { useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  UserCheck,
  ClipboardList,
  Users,
  CreditCard,
  FileText,
  Menu,
  BookOpen,
  BarChart3,
  Settings,
  History,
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
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useCurrentUser } from "@/hooks/useCurrentUser";

const primaryNav = [
  { name: "Home", href: "/", icon: LayoutDashboard },
  { name: "Clients", href: "/clients", icon: Users },
  { name: "Loans", href: "/loans", icon: CreditCard },
  { name: "Apply", href: "/applications", icon: FileText },
];

const moreNav: NavItem[] = [
  { name: "Record Collection", href: "/my-collections", icon: HandCoins },
  { name: "Request Payment", href: "/request-payment", icon: Smartphone },
  { name: "Review Applications", href: "/applications/list", icon: FileText },
  { name: "Expenses", href: "/expenses", icon: Receipt },
  { name: "Ledger", href: "/ledger", icon: BookOpen },
  { name: "Transaction Review", href: "/suspense", icon: Inbox },
  { name: "Reconciliation", href: "/reconciliation", icon: Inbox, staffOnly: true },
  { name: "Daily Report", href: "/reports/daily", icon: ClipboardList },
  { name: "Reports", href: "/reports", icon: BarChart3 },
  { name: "Officer Performance", href: "/reports/officers", icon: UserCheck, staffOnly: true },
  { name: "Import Data", href: "/import", icon: Upload },
  { name: "Activity Log", href: "/activity", icon: History, adminOnly: true },
  { name: "Settings", href: "/settings", icon: Settings, staffOnly: true },
];

export function MobileNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { user } = useCurrentUser();

  const handleLogout = async () => {
    setOpen(false);
    const { error } = await supabase.auth.signOut();
    if (error) toast.error("Failed to sign out");
    else navigate("/auth");
  };

  return (
    <nav className="lg:hidden fixed bottom-0 left-0 right-0 bg-card border-t border-border z-50 safe-area-pb">
      <div className="flex items-center justify-around px-2 py-2">
        {primaryNav.map((item) => {
          const isActive = location.pathname === item.href;
          return (
            <NavLink
              key={item.name}
              to={item.href}
              className={cn(
                "flex flex-col items-center gap-1 px-3 py-2 rounded-lg min-w-[60px] touch-target transition-colors",
                isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <item.icon className={cn("w-5 h-5", isActive && "stroke-[2.5]")} />
              <span className="text-xs font-medium">{item.name}</span>
            </NavLink>
          );
        })}

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <button
              className={cn(
                "flex flex-col items-center gap-1 px-3 py-2 rounded-lg min-w-[60px] touch-target transition-colors",
                "text-muted-foreground hover:text-foreground"
              )}
            >
              <Menu className="w-5 h-5" />
              <span className="text-xs font-medium">More</span>
            </button>
          </SheetTrigger>
          <SheetContent side="bottom" className="rounded-t-2xl">
            <SheetHeader>
              <SheetTitle>More</SheetTitle>
            </SheetHeader>
            <div className="grid grid-cols-2 gap-2 mt-4">
              {moreNav.filter((item) => !(item.staffOnly && user?.role === "field_officer") && !(item.adminOnly && user?.role !== "admin")).map((item) => (
                <NavLink
                  key={item.name}
                  to={item.href}
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-3 px-4 py-3 rounded-lg bg-muted/50 hover:bg-muted text-sm font-medium"
                >
                  <item.icon className="w-5 h-5 text-primary" />
                  {item.name}
                </NavLink>
              ))}
            </div>
            <button
              onClick={handleLogout}
              className="mt-4 w-full flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-border text-sm font-medium text-destructive"
            >
              <LogOut className="w-4 h-4" />
              Sign out
            </button>
          </SheetContent>
        </Sheet>
      </div>
    </nav>
  );
}
