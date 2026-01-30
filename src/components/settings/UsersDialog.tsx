import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2 } from "lucide-react";

interface User {
  id: string;
  name: string;
  role: string;
  initials: string;
  status: "active" | "inactive";
}

interface UsersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  users: User[];
  onSave: (users: User[]) => void;
}

export function UsersDialog({ open, onOpenChange, users, onSave }: UsersDialogProps) {
  const [editedUsers, setEditedUsers] = useState(users);
  const [newUserName, setNewUserName] = useState("");
  const [newUserRole, setNewUserRole] = useState("field_officer");

  const addUser = () => {
    if (!newUserName.trim()) return;
    const initials = newUserName.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);
    const newUser: User = {
      id: `user-${Date.now()}`,
      name: newUserName,
      role: newUserRole,
      initials,
      status: "active"
    };
    setEditedUsers([...editedUsers, newUser]);
    setNewUserName("");
    setNewUserRole("field_officer");
  };

  const removeUser = (id: string) => {
    setEditedUsers(editedUsers.filter(u => u.id !== id));
  };

  const updateUserStatus = (id: string, status: "active" | "inactive") => {
    setEditedUsers(editedUsers.map(u => u.id === id ? { ...u, status } : u));
  };

  const handleSave = () => {
    onSave(editedUsers);
    onOpenChange(false);
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case "admin": return "Admin";
      case "back_office": return "Back Office";
      case "field_officer": return "Field Officer";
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
            <div className="flex gap-2">
              <Input
                placeholder="Full name"
                value={newUserName}
                onChange={(e) => setNewUserName(e.target.value)}
                className="flex-1"
              />
              <Select value={newUserRole} onValueChange={setNewUserRole}>
                <SelectTrigger className="w-[140px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="back_office">Back Office</SelectItem>
                  <SelectItem value="field_officer">Field Officer</SelectItem>
                </SelectContent>
              </Select>
              <Button size="icon" onClick={addUser} disabled={!newUserName.trim()}>
                <Plus className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* User list */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Current Users</Label>
            {editedUsers.map((user) => (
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
                  <Select value={user.status} onValueChange={(v) => updateUserStatus(user.id, v as "active" | "inactive")}>
                    <SelectTrigger className="w-[100px] h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => removeUser(user.id)}>
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave}>Save Changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
