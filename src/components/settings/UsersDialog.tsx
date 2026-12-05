import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Loader2, Eye, EyeOff, KeyRound, Copy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface User {
  id: string;
  name: string;
  role: string;
  initials: string;
  phone?: string;
}

interface UsersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  users: User[];
  onUsersChanged: () => void;
}

export function UsersDialog({ open, onOpenChange, users, onUsersChanged }: UsersDialogProps) {
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserPhone, setNewUserPhone] = useState("");
  const [newUserRole, setNewUserRole] = useState("field_officer");
  const [showPassword, setShowPassword] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [updatingRole, setUpdatingRole] = useState<string | null>(null);
  const [deletingUser, setDeletingUser] = useState<string | null>(null);
  const [resetFor, setResetFor] = useState<{ id: string; name: string } | null>(null);
  const [resetPw, setResetPw] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  const makePassword = () => {
    const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
    const bytes = crypto.getRandomValues(new Uint8Array(10));
    return Array.from(bytes, (b) => chars[b % chars.length]).join("");
  };
  const openReset = (id: string, name: string) => {
    setResetFor({ id, name }); setResetPw(makePassword()); setResetDone(false);
  };
  const resetPassword = async () => {
    if (!resetFor) return;
    if (resetPw.length < 8) { toast.error("Use at least 8 characters"); return; }
    setResetting(true);
    try {
      const { data, error } = await supabase.functions.invoke("manage-users", {
        body: { action: "reset_password", user_id: resetFor.id, password: resetPw },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setResetDone(true);
      toast.success(`Password changed for ${resetFor.name}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to reset password");
    } finally {
      setResetting(false);
    }
  };

  const addUser = async () => {
    if (!newUserName.trim() || !newUserEmail.trim() || !newUserPassword.trim()) {
      toast.error("Please fill in name, email and password");
      return;
    }
    if (newUserPassword.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }

    setIsCreating(true);
    try {
      const { data, error } = await supabase.functions.invoke("manage-users", {
        body: {
          action: "create",
          email: newUserEmail,
          password: newUserPassword,
          full_name: newUserName,
          phone: newUserPhone,
          role: newUserRole,
        },
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      toast.success(`User ${newUserName} created successfully`);
      setNewUserName("");
      setNewUserEmail("");
      setNewUserPassword("");
      setNewUserPhone("");
      setNewUserRole("field_officer");
      onUsersChanged();
    } catch (err: any) {
      toast.error(err.message || "Failed to create user");
    } finally {
      setIsCreating(false);
    }
  };

  const updateRole = async (userId: string, role: string) => {
    setUpdatingRole(userId);
    try {
      const { data, error } = await supabase.functions.invoke("manage-users", {
        body: { action: "update_role", user_id: userId, role },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success("Role updated");
      onUsersChanged();
    } catch (err: any) {
      toast.error(err.message || "Failed to update role");
    } finally {
      setUpdatingRole(null);
    }
  };

  const removeUser = async (userId: string, userName: string) => {
    if (!confirm(`Are you sure you want to delete user "${userName}"? This cannot be undone.`)) return;
    setDeletingUser(userId);
    try {
      const { data, error } = await supabase.functions.invoke("manage-users", {
        body: { action: "delete", user_id: userId },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success(`User ${userName} deleted`);
      onUsersChanged();
    } catch (err: any) {
      toast.error(err.message || "Failed to delete user");
    } finally {
      setDeletingUser(null);
    }
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case "admin": return "Admin";
      case "back_office": return "Back Office";
      case "field_officer": return "Field Officer";
      case "user": return "Client";
      default: return role;
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Manage Users & Roles</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          {/* Add new user */}
          <div className="space-y-3 p-3 border rounded-lg bg-muted/30">
            <Label className="text-sm font-medium">Add New User</Label>
            <Input
              placeholder="Full name"
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
            />
            <Input
              placeholder="Email address"
              type="email"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
            />
            <div className="relative">
              <Input
                placeholder="Password (min 6 characters)"
                type={showPassword ? "text" : "password"}
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-0 top-0 h-10 w-10"
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </Button>
            </div>
            <Input
              placeholder="Phone (optional)"
              value={newUserPhone}
              onChange={(e) => setNewUserPhone(e.target.value)}
            />
            <div className="flex gap-2">
              <Select value={newUserRole} onValueChange={setNewUserRole}>
                <SelectTrigger className="flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="back_office">Back Office</SelectItem>
                  <SelectItem value="field_officer">Field Officer</SelectItem>
                  <SelectItem value="user">Client</SelectItem>
                </SelectContent>
              </Select>
              <Button onClick={addUser} disabled={isCreating || !newUserName.trim() || !newUserEmail.trim() || !newUserPassword.trim()}>
                {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4 mr-1" />}
                Add
              </Button>
            </div>
          </div>

          {/* User list */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Current Users ({users.length})</Label>
            {users.length === 0 && (
              <p className="text-sm text-muted-foreground py-4 text-center">No users found</p>
            )}
            {users.map((user) => (
              <div key={user.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-xs font-medium">
                    {user.initials}
                  </div>
                  <div>
                    <p className="text-sm font-medium">{user.name}</p>
                    <p className="text-xs text-muted-foreground">{getRoleLabel(user.role)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Select
                    value={user.role}
                    onValueChange={(v) => updateRole(user.id, v)}
                    disabled={updatingRole === user.id}
                  >
                    <SelectTrigger className="w-[120px] h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="back_office">Back Office</SelectItem>
                      <SelectItem value="field_officer">Field Officer</SelectItem>
                      <SelectItem value="user">Client</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title="Reset password"
                    aria-label={`Reset password for ${user.name}`}
                    onClick={() => openReset(user.id, user.name)}
                  >
                    <KeyRound className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive"
                    onClick={() => removeUser(user.id, user.name)}
                    disabled={deletingUser === user.id}
                  >
                    {deletingUser === user.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>

      <Dialog open={!!resetFor} onOpenChange={(o) => { if (!o) setResetFor(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reset password for {resetFor?.name}</DialogTitle>
          </DialogHeader>
          {resetDone ? (
            <div className="space-y-3 text-sm">
              <p>Done. Give {resetFor?.name} this password. It works right away:</p>
              <div className="flex gap-2">
                <Input readOnly value={resetPw} className="font-mono" />
                <Button variant="outline" size="icon" aria-label="Copy password"
                  onClick={() => navigator.clipboard.writeText(resetPw).then(() => toast.success("Copied"), () => toast.error("Copy it by hand"))}>
                  <Copy className="w-4 h-4" />
                </Button>
              </div>
              <p className="text-muted-foreground text-xs">
                Share it privately (not in a group chat). This password won't be shown again, but you can reset it any time.
              </p>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                Their old password stops working. A random password is filled in; you can type your own instead (at least 8 characters).
              </p>
              <div className="flex gap-2">
                <Input value={resetPw} onChange={(e) => setResetPw(e.target.value)} className="font-mono" />
                <Button variant="outline" onClick={() => setResetPw(makePassword())}>New</Button>
              </div>
            </div>
          )}
          <DialogFooter>
            {resetDone ? (
              <Button onClick={() => setResetFor(null)}>Close</Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setResetFor(null)}>Cancel</Button>
                <Button onClick={resetPassword} disabled={resetting || resetPw.length < 8}>
                  {resetting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Set password
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
