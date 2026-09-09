import { useState, useRef, useEffect } from "react";
import { Upload, Camera, FileText, Check, X, Loader2, Plus } from "lucide-react";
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
  onRemoved?: (path: string) => void;
  paths?: string[];
  slotLabels?: string[];
}

export function DocumentUploadCard({
  label,
  description,
  icon,
  accept = "image/*,application/pdf",
  folder,
  onUploaded,
  onRemoved,
  paths = [],
  slotLabels,
}: DocumentUploadCardProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const Icon = icon === "camera" ? Camera : FileText;

  useEffect(() => {
    const missing = paths.filter((p) => !previews[p]);
    if (missing.length === 0) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase.storage
        .from("loan-documents")
        .createSignedUrls(missing, 3600);
      if (cancelled || !data) return;
      setPreviews((prev) => {
        const next = { ...prev };
        data.forEach((d, i) => {
          if (d.signedUrl) next[missing[i]] = d.signedUrl;
        });
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [paths.join("|")]);

  const nextSlotHint = () => {
    if (!slotLabels || slotLabels.length === 0) return null;
    if (paths.length < slotLabels.length) return slotLabels[paths.length];
    return null;
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setIsUploading(true);
    try {
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) {
          toast.error(`${file.name} is over 10 MB and was skipped`);
          continue;
        }
        const ext = file.name.split(".").pop();
        const filePath = `${folder}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage
          .from("loan-documents")
          .upload(filePath, file, { upsert: false });
        if (error) throw error;
        onUploaded(filePath);
      }
      toast.success(
        files.length > 1 ? `${files.length} photos added to ${label}` : `${label} photo added`
      );
    } catch (err: any) {
      toast.error(err.message || "Upload failed");
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleRemove = async (path: string) => {
    try {
      await supabase.storage.from("loan-documents").remove([path]);
    } catch {
      // silent – file may already be gone
    }
    setPreviews((p) => {
      const n = { ...p };
      delete n[path];
      return n;
    });
    onRemoved?.(path);
  };

  const hasFiles = paths.length > 0;
  const hint = nextSlotHint();
  const isImage = (p: string) => !p.toLowerCase().endsWith(".pdf");

  return (
    <div
      className={`border-2 border-dashed rounded-lg p-4 transition-colors ${
        hasFiles ? "border-success/50 bg-success/5" : "border-border hover:border-primary/50"
      }`}
    >
      <div className="text-center">
        {hasFiles ? (
          <Check className="w-7 h-7 mx-auto mb-2 text-success" />
        ) : (
          <Icon className="w-7 h-7 mx-auto mb-2 text-muted-foreground" />
        )}
        <p className="text-sm font-medium text-foreground">{label}</p>
        {hasFiles ? (
          <p className="text-xs text-success mt-1">
            {paths.length} {paths.length === 1 ? "photo" : "photos"} attached
          </p>
        ) : (
          <p className="text-xs text-muted-foreground mt-1">{description}</p>
        )}
        {hint && (
          <p className="text-xs text-muted-foreground mt-1">
            Next: take the <span className="font-medium">{hint}</span>
          </p>
        )}
      </div>

      {hasFiles && (
        <div className="grid grid-cols-3 gap-2 mt-3">
          {paths.map((p, i) => (
            <div key={p} className="relative group">
              <div className="aspect-square rounded-md overflow-hidden bg-muted flex items-center justify-center">
                {isImage(p) && previews[p] ? (
                  <img
                    src={previews[p]}
                    alt={`${label} ${slotLabels?.[i] || i + 1}`}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <FileText className="w-5 h-5 text-muted-foreground" />
                )}
              </div>
              <span className="block text-[10px] text-center text-muted-foreground mt-1 truncate">
                {slotLabels?.[i] || `Photo ${i + 1}`}
              </span>
              <button
                type="button"
                aria-label={`Remove ${slotLabels?.[i] || `photo ${i + 1}`}`}
                onClick={() => handleRemove(p)}
                className="absolute -top-1.5 -right-1.5 rounded-full bg-destructive text-destructive-foreground p-0.5 shadow"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="text-center">
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          disabled={isUploading}
          onClick={() => inputRef.current?.click()}
        >
          {isUploading ? (
            <Loader2 className="w-3 h-3 mr-1 animate-spin" />
          ) : hasFiles ? (
            <Plus className="w-3 h-3 mr-1" />
          ) : (
            <Upload className="w-3 h-3 mr-1" />
          )}
          {isUploading ? "Uploading…" : hasFiles ? "Add another" : "Upload"}
        </Button>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple
        {...(icon === "camera" ? { capture: "environment" as const } : {})}
        className="hidden"
        onChange={handleFileChange}
      />
    </div>
  );
}
