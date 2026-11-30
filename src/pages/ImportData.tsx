import { useState } from "react";
import { Upload, FileText, CheckCircle, AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import AIStatementImport from "@/components/import/AIStatementImport";

interface ImportResult {
  success: boolean;
  totalParsed: number;
  totalInserted: number;
  errors?: string[];
}

export default function ImportData() {
  const [isImporting, setIsImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setIsImporting(true);
    setResult(null);

    try {
      const csvContent = await file.text();
      
      const { data, error } = await supabase.functions.invoke('import-transactions', {
        body: { csvContent }
      });

      if (error) {
        toast.error("Import failed: " + error.message);
        setResult({ success: false, totalParsed: 0, totalInserted: 0, errors: [error.message] });
      } else {
        setResult(data);
        if (data.success) {
          toast.success(`Successfully imported ${data.totalInserted} transactions`);
        } else {
          toast.error("Import completed with errors");
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast.error("Import failed: " + message);
      setResult({ success: false, totalParsed: 0, totalInserted: 0, errors: [message] });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="page-header">
        <h1 className="page-title">Import Data</h1>
        <p className="page-subtitle">
          Import transactions from statements and CSV files
        </p>
      </div>

      <AIStatementImport />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Transaction Import
          </CardTitle>
          <CardDescription>
            Upload your historical ledger CSV file. Expected format: Date, Description, Paid (debit), Received (credit), Balance
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="border-2 border-dashed border-border rounded-lg p-8 text-center">
            <input
              type="file"
              accept=".csv"
              onChange={handleFileUpload}
              className="hidden"
              id="csv-upload"
              disabled={isImporting}
            />
            <label
              htmlFor="csv-upload"
              className={`cursor-pointer flex flex-col items-center gap-3 ${isImporting ? 'opacity-50' : ''}`}
            >
              {isImporting ? (
                <Loader2 className="h-12 w-12 text-muted-foreground animate-spin" />
              ) : (
                <Upload className="h-12 w-12 text-muted-foreground" />
              )}
              <div>
                <p className="font-medium text-foreground">
                  {isImporting ? "Importing..." : "Click to upload CSV"}
                </p>
                <p className="text-sm text-muted-foreground">
                  {fileName || "Select a CSV file from your device"}
                </p>
              </div>
            </label>
          </div>

          {result && (
            <div className={`p-4 rounded-lg ${result.success ? 'bg-green-50 border border-green-200 dark:bg-green-950 dark:border-green-800' : 'bg-red-50 border border-red-200 dark:bg-red-950 dark:border-red-800'}`}>
              <div className="flex items-start gap-3">
                {result.success ? (
                  <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400 mt-0.5" />
                ) : (
                  <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400 mt-0.5" />
                )}
                <div>
                  <p className={`font-medium ${result.success ? 'text-green-800 dark:text-green-200' : 'text-red-800 dark:text-red-200'}`}>
                    {result.success ? 'Import Successful' : 'Import Failed'}
                  </p>
                  <p className={`text-sm ${result.success ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                    Parsed: {result.totalParsed} • Inserted: {result.totalInserted}
                  </p>
                  {result.errors && result.errors.length > 0 && (
                    <ul className="mt-2 text-sm text-red-600 dark:text-red-400 list-disc list-inside">
                      {result.errors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="bg-muted/50 p-4 rounded-lg">
            <h4 className="font-medium mb-2">Expected CSV Format</h4>
            <pre className="text-xs text-muted-foreground overflow-x-auto">
{`"Name :","All"
""
"Date","Description","- Paid","+ Received","Balance"
"23-Apr-2024 21:42","","100.0","","100.0"
"28-Apr-2024 21:40","Penalties","20.0","","120.0"
"18-Jul-2024 18:18","","","1,860.0","36,035.0"`}
            </pre>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
