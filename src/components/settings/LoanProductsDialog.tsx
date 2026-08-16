import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2 } from "lucide-react";

interface LoanProduct {
  id: string;
  name: string;
  interestRate: number;
  repaymentType: string;
  enabled: boolean;
}

interface LoanProductsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: LoanProduct[];
  onSave: (products: LoanProduct[]) => void | Promise<void>;
}

export function LoanProductsDialog({ open, onOpenChange, products, onSave }: LoanProductsDialogProps) {
  const [editedProducts, setEditedProducts] = useState(products);
  const [newName, setNewName] = useState("");
  const [newRate, setNewRate] = useState(20);
  const [newRepayment, setNewRepayment] = useState("weekly");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setEditedProducts(products);
  }, [open, products]);

  const addProduct = () => {
    if (!newName.trim()) return;
    const newProduct: LoanProduct = {
      id: `product-${Date.now()}`,
      name: newName,
      interestRate: newRate,
      repaymentType: newRepayment,
      enabled: true
    };
    setEditedProducts([...editedProducts, newProduct]);
    setNewName("");
    setNewRate(20);
    setNewRepayment("weekly");
  };

  const removeProduct = (id: string) => {
    setEditedProducts(editedProducts.filter(p => p.id !== id));
  };

  const updateProduct = (id: string, field: keyof LoanProduct, value: string | number | boolean) => {
    setEditedProducts(editedProducts.map(p => 
      p.id === id ? { ...p, [field]: value } : p
    ));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(editedProducts);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Manage Loan Products</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          {/* Add new product */}
          <div className="space-y-3 p-3 border rounded-lg bg-muted/30">
            <Label className="text-sm font-medium">Add New Product</Label>
            <div className="flex gap-2 flex-wrap">
              <Input
                placeholder="Product name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="flex-1 min-w-[150px]"
              />
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  value={newRate}
                  onChange={(e) => setNewRate(Number(e.target.value))}
                  className="w-20"
                />
                <span className="text-sm text-muted-foreground">%</span>
              </div>
              <Select value={newRepayment} onValueChange={setNewRepayment}>
                <SelectTrigger className="w-[130px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="biweekly">Bi-weekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="payroll">Payroll</SelectItem>
                </SelectContent>
              </Select>
              <Button size="icon" onClick={addProduct} disabled={!newName.trim()}>
                <Plus className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Product list */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Current Products</Label>
            {editedProducts.map((product) => (
              <div key={product.id} className="flex items-center justify-between p-3 bg-muted/50 rounded-lg gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <Input
                    value={product.name}
                    onChange={(e) => updateProduct(product.id, "name", e.target.value)}
                    className="flex-1"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1">
                    <Input
                      type="number"
                      value={product.interestRate}
                      onChange={(e) => updateProduct(product.id, "interestRate", Number(e.target.value))}
                      className="w-16"
                    />
                    <span className="text-sm text-muted-foreground">%</span>
                  </div>
                  <Select value={product.repaymentType} onValueChange={(v) => updateProduct(product.id, "repaymentType", v)}>
                    <SelectTrigger className="w-[100px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="weekly">Weekly</SelectItem>
                      <SelectItem value="biweekly">Bi-weekly</SelectItem>
                      <SelectItem value="monthly">Monthly</SelectItem>
                      <SelectItem value="payroll">Payroll</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => removeProduct(product.id)}>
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
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : "Save Products"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
