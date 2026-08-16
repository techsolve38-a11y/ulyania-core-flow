import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface SmsTemplate {
  label: string;
  template: string;
}

interface SmsTemplatesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates: SmsTemplate[];
  onSave: (templates: SmsTemplate[]) => void;
}

export function SmsTemplatesDialog({ open, onOpenChange, templates, onSave }: SmsTemplatesDialogProps) {
  const [editedTemplates, setEditedTemplates] = useState(templates);

  useEffect(() => {
    if (open) setEditedTemplates(templates);
  }, [open, templates]);

  const updateTemplate = (index: number, newTemplate: string) => {
    const updated = [...editedTemplates];
    updated[index] = { ...updated[index], template: newTemplate };
    setEditedTemplates(updated);
  };

  const handleSave = () => {
    onSave(editedTemplates);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit SMS Templates</DialogTitle>
        </DialogHeader>
        <Tabs defaultValue="0" className="py-4">
          <TabsList className="flex flex-wrap h-auto gap-1">
            {editedTemplates.map((template, index) => (
              <TabsTrigger key={index} value={String(index)} className="text-xs">
                {template.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {editedTemplates.map((template, index) => (
            <TabsContent key={index} value={String(index)} className="space-y-3">
              <div className="space-y-2">
                <Label>{template.label}</Label>
                <Textarea
                  value={template.template}
                  onChange={(e) => updateTemplate(index, e.target.value)}
                  placeholder="Enter SMS template..."
                  rows={4}
                />
                <p className="text-xs text-muted-foreground">
                  Available variables: {"{client_name}"}, {"{loan_amount}"}, {"{due_date}"}, {"{balance}"}
                </p>
              </div>
            </TabsContent>
          ))}
        </Tabs>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave}>Save Templates</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
