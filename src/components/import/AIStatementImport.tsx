import { useMemo, useState } from "react";
import { Sparkles, Upload, Loader2, AlertTriangle, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface ParsedRow {
  date: string;
  description: string;
  reference: string | null;
  money_in: number;
  money_out: number;
  balance: number | null;
  duplicate: "reference" | "amount_date" | null;
  balance_mismatch: boolean;
}

interface ParseResult {
  account_name: string | null;
  statement_period: string | null;
  transactions: ParsedRow[];
  totals: { rows: number; money_in: number; money_out: number; duplicates: number; balance_mismatches: number };
}

const MAX_BYTES = 10 * 1024 * 1024;
const kes = (n: number) => n.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function errorMessage(error: { message?: string; context?: { json?: () => Promise<{ error?: string }> } }): Promise<string> {
  try {
    const body = await error?.context?.json?.();
    if (body?.error) return body.error;
  } catch { /* ignore */ }
  return error?.message ?? "Unknown error";
}

export default function AIStatementImport() {
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [done, setDone] = useState<string | null>(null);

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error("File is larger than 10 MB. Split the statement into smaller date ranges.");
      return;
    }
    setFileName(file.name);
    setResult(null);
    setDone(null);
    setParsing(true);
    try {
      const isText = /\.(csv|txt)$/i.test(file.name) || file.type.startsWith("text/");
      const body = isText
        ? { text: await file.text() }
        : { fileBase64: await toBase64(file), mimeType: file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "") };
      const { data, error } = await supabase.functions.invoke("parse-statement", { body });
      if (error) throw new Error(await errorMessage(error));
      const parsed = data as ParseResult;
      setResult(parsed);
      setSelected(new Set(parsed.transactions.map((r, i) => (r.duplicate ? -1 : i)).filter((i) => i >= 0)));
    } catch (e) {
      toast.error("Could not read statement: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setParsing(false);
    }
  };

  const chosen = useMemo(
    () => (result ? result.transactions.filter((_, i) => selected.has(i)) : []),
    [result, selected],
  );
  const chosenIn = chosen.reduce((s, r) => s + r.money_in, 0);
  const chosenOut = chosen.reduce((s, r) => s + r.money_out, 0);

  const toggle = (i: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i); else next.add(i);
      return next;
    });

  const handleImport = async () => {
    if (chosen.length === 0) return;
    setImporting(true);
    try {
      const { data, error } = await supabase.functions.invoke("import-transactions", {
        body: { rows: chosen, fileName },
      });
      if (error) throw new Error(await errorMessage(error));
      const msg = `Imported ${data.totalInserted} transactions` +
        (data.skippedDuplicates ? `, skipped ${data.skippedDuplicates} already in the system` : "") +
        `. ${data.autoMatched} auto-matched, ${data.toSuspense} sent to suspense for review.`;
      setDone(msg);
      toast.success(msg);
      setResult(null);
      setSelected(new Set());
    } catch (e) {
      toast.error("Import failed: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setImporting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="h-5 w-5" />
          AI Statement Import
        </CardTitle>
        <CardDescription>
          Upload an M-Pesa or bank statement as a PDF, photo or CSV in any layout. The AI reads every transaction,
          you review them, then import. Payments already in the system are detected and left unticked.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="border-2 border-dashed border-border rounded-lg p-6 text-center">
          <input
            type="file"
            accept=".pdf,.csv,.txt,image/*"
            onChange={handleFile}
            className="hidden"
            id="statement-upload"
            disabled={parsing || importing}
          />
          <label
            htmlFor="statement-upload"
            className={`cursor-pointer flex flex-col items-center gap-3 ${parsing || importing ? "opacity-50" : ""}`}
          >
            {parsing ? <Loader2 className="h-10 w-10 text-muted-foreground animate-spin" /> : <Upload className="h-10 w-10 text-muted-foreground" />}
            <div>
              <p className="font-medium text-foreground">
                {parsing ? "Reading statement… this can take up to a minute" : "Click to upload a statement"}
              </p>
              <p className="text-sm text-muted-foreground">{fileName || "PDF, JPG, PNG or CSV, up to 10 MB"}</p>
            </div>
          </label>
        </div>

        {done && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-green-50 border border-green-200 dark:bg-green-950 dark:border-green-800 text-sm text-green-800 dark:text-green-200">
            <CheckCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{done} Review matches on the Reconciliation and Suspense pages before posting.</span>
          </div>
        )}

        {result && (
          <div className="space-y-3">
            <div className="text-sm text-muted-foreground">
              {[result.account_name, result.statement_period].filter(Boolean).join(" • ")}
              {(result.account_name || result.statement_period) && " — "}
              {result.totals.rows} transactions found: KES {kes(result.totals.money_in)} in, KES {kes(result.totals.money_out)} out.
            </div>

            {result.totals.duplicates > 0 && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-muted text-sm">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                <span>
                  {result.totals.duplicates} rows look like they are already in the system and are unticked.
                  Rows matched by receipt code can't be imported twice.
                </span>
              </div>
            )}
            {result.totals.balance_mismatches > 0 && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 dark:bg-amber-950 dark:border-amber-800 text-sm">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                <span>
                  {result.totals.balance_mismatches} rows don't add up with the running balance. The AI may have misread
                  them, or rows may be missing. Check these against the statement before importing.
                </span>
              </div>
            )}

            <div className="border rounded-lg max-h-[28rem] overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        checked={selected.size === result.transactions.length}
                        onCheckedChange={(v) =>
                          setSelected(v ? new Set(result.transactions.map((_, i) => i)) : new Set())
                        }
                        aria-label="Select all"
                      />
                    </TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Details</TableHead>
                    <TableHead className="text-right">In</TableHead>
                    <TableHead className="text-right">Out</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.transactions.map((r, i) => (
                    <TableRow key={i} className={r.balance_mismatch ? "bg-amber-50/60 dark:bg-amber-950/40" : undefined}>
                      <TableCell>
                        <Checkbox checked={selected.has(i)} onCheckedChange={() => toggle(i)} aria-label="Import this row" />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{r.date.replace("T", " ").slice(0, 16)}</TableCell>
                      <TableCell className="text-xs min-w-[16rem]">
                        <div>{r.description}</div>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {r.reference && <span className="font-mono text-muted-foreground">{r.reference}</span>}
                          {r.duplicate === "reference" && <Badge variant="secondary">Already recorded</Badge>}
                          {r.duplicate === "amount_date" && <Badge variant="outline">Possible duplicate</Badge>}
                          {r.balance_mismatch && <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-300">Check balance</Badge>}
                        </div>
                      </TableCell>
                      <TableCell className="text-right text-xs whitespace-nowrap">{r.money_in ? kes(r.money_in) : ""}</TableCell>
                      <TableCell className="text-right text-xs whitespace-nowrap">{r.money_out ? kes(r.money_out) : ""}</TableCell>
                      <TableCell className="text-right text-xs whitespace-nowrap text-muted-foreground">
                        {r.balance != null ? kes(r.balance) : ""}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-sm">
                {chosen.length} selected: KES {kes(chosenIn)} in, KES {kes(chosenOut)} out
              </p>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => { setResult(null); setFileName(null); }} disabled={importing}>
                  Cancel
                </Button>
                <Button onClick={handleImport} disabled={importing || chosen.length === 0}>
                  {importing && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Import {chosen.length} transactions
                </Button>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
