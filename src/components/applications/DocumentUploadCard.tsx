import { useState, useRef } from "react";
import { Upload, Camera, FileText, Check, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface DocumentUploadCardProps {
  label: string;
  description: string;
  icon: "camera" | "file";
  accept?: string;
  folder: string;
  onUploaded: (path: string) => void;
  onRemoved?: () => void;
  uploadedPath?: string;
}

export function DocumentUploadCard({
  label,
  description,
  icon,
  accept = "image/*,application/pdf",
  folder,
  onUploaded,
  onRemoved,
  uploadedPath,
}: DocumentUploadCardProps) {
  const [isUploading, setIsUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const Icon = icon === "camera" ? Camera : FileText;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error("File must be under 10 MB");
      return;
    }

    setIsUploading(true);
    try {
      const ext = file.name.split(".").pop();
      const filePath = `${folder}/${crypto.randomUUID()}.${ext}`;

      const { error } = await supabase.storage
        .from("loan-documents")
        .upload(filePath, file, { upsert: false });

      if (error) throw error;

      onUploaded(filePath);
      toast.success(`${label} uploaded`);
    } catch (err: any) {
      toast.error(err.message || "Upload failed");
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleRemove = async () => {
    if (!uploadedPath) return;
    try {
      await supabase.storage.from("loan-documents").remove([uploadedPath]);
      onRemoved?.();
    } catch {
      // silent – file may already be gone
    }
  };

  return (
    <div
      className={`border-2 border-dashed rounded-lg p-6 text-center transition-colors ${
        uploadedPath
          ? "border-success/50 bg-success/5"
          : "border-border hover:border-primary/50"
      }`}
    >
      {uploadedPath ? (
        <>
          <Check className="w-8 h-8 mx-auto mb-2 text-success" />
          <p className="text-sm font-medium text-foreground">{label}</p>
          <p className="text-xs text-success mt-1">Uploaded ✓</p>
          <Button
            variant="ghost"
            size="sm"
            className="mt-3 text-destructive hover:text-destructive"
            onClick={handleRemove}
          >
            <X className="w-3 h-3 mr-1" />
            Remove
          </Button>
        </>
      ) : (
        <>
          <Icon className="w-8 h-8 mx-auto mb-2 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">{label}</p>
          <p className="text-xs text-muted-foreground mt-1">{description}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
          >
            {isUploading ? (
              <Loader2 className="w-3 h-3 mr-1 animate-spin" />
            ) : (
              <Upload className="w-3 h-3 mr-1" />
            )}
            {isUploading ? "Uploading…" : "Upload"}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            className="hidden"
            onChange={handleFileChange}
          />
        </>
      )}
    </div>
  );
}
