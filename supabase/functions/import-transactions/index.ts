import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { matchTransaction, applyMatchResult } from '../_shared/matcher.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface TransactionRow {
  date: string;
  description: string;
  debit: string;
  credit: string;
  balance: string;
}

function parseDate(dateStr: string): Date | null {
  // Format: "23-Apr-2024 21:42"
  const match = dateStr.match(/^(\d{2})-(\w{3})-(\d{4})\s+(\d{2}):(\d{2})$/);
  if (!match) return null;
  
  const [, day, monthStr, year, hour, minute] = match;
  const months: Record<string, number> = {
    'Jan': 0, 'Feb': 1, 'Mar': 2, 'Apr': 3, 'May': 4, 'Jun': 5,
    'Jul': 6, 'Aug': 7, 'Sep': 8, 'Oct': 9, 'Nov': 10, 'Dec': 11
  };
  
  const month = months[monthStr];
  if (month === undefined) return null;
  
  return new Date(parseInt(year), month, parseInt(day), parseInt(hour), parseInt(minute));
}

function parseAmount(amountStr: string): number {
  if (!amountStr || amountStr.trim() === '') return 0;
  // Remove commas and parse as float
  return parseFloat(amountStr.replace(/,/g, '')) || 0;
}

function parseCSV(csvContent: string): TransactionRow[] {
  const lines = csvContent.split('\n');
  const transactions: TransactionRow[] = [];
  
  // Skip header rows (first 3 lines: Name header, empty, column headers)
  for (let i = 3; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    
    // Parse CSV line (handling quoted fields)
    const fields: string[] = [];
    let current = '';
    let inQuotes = false;
    
    for (const char of line) {
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === ',' && !inQuotes) {
        fields.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    fields.push(current.trim());
    
    // Skip total/summary rows
    if (fields[0] === 'Total' || fields[0] === '') continue;
    
    const [date, description, debit, credit, balance] = fields;
    
    // Validate date format
    if (!date.match(/^\d{2}-\w{3}-\d{4}/)) continue;
    
    transactions.push({
      date,
      description: description || '',
      debit: debit || '',
      credit: credit || '',
      balance: balance || '0'
    });
  }
  
  return transactions;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    // Require authenticated admin/back_office caller
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const anonClient = createClient(supabaseUrl, supabaseAnonKey);
    const token = authHeader.replace('Bearer ', '');
    const { data: userData, error: userErr } = await anonClient.auth.getUser(token);
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const { data: roles } = await supabase.from('user_roles').select('role').eq('user_id', userData.user.id);
    const allowed = roles?.some((r: any) => r.role === 'admin' || r.role === 'back_office');
    if (!allowed) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }


    const body = await req.json();
    const { csvContent } = body;
    let totalParsed = 0;
    let skippedDuplicates = 0;
    let records: Record<string, unknown>[] = [];

    if (Array.isArray(body.rows)) {
      // Rows reviewed in the UI after AI statement parsing (parse-statement).
      const rows = (body.rows as any[]).slice(0, 5000).filter((r) =>
        r && !isNaN(Date.parse(r.date)) && (Number(r.money_in) > 0 || Number(r.money_out) > 0)
      );
      totalParsed = rows.length;
      if (rows.length === 0) {
        return new Response(JSON.stringify({ error: 'No rows to import' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      // Never import a receipt code that already exists.
      const refs = [...new Set(rows.map((r) => r.reference ? String(r.reference).toUpperCase() : null).filter(Boolean))] as string[];
      const known = new Set<string>();
      for (let i = 0; i < refs.length; i += 200) {
        const { data } = await supabase.from('transactions').select('provider_transaction_id')
          .in('provider_transaction_id', refs.slice(i, i + 200));
        for (const d of data || []) known.add(String(d.provider_transaction_id).toUpperCase());
      }
      const seen = new Set<string>();
      const fileName = typeof body.fileName === 'string' ? body.fileName.slice(0, 200) : null;
      for (const r of rows) {
        const ref = r.reference ? String(r.reference).toUpperCase() : null;
        if (ref && (known.has(ref) || seen.has(ref))) { skippedDuplicates++; continue; }
        if (ref) seen.add(ref);
        // Statement times are Kenyan local time (EAT, UTC+3).
        const local = String(r.date).replace(/(Z|[+-]\d{2}:?\d{2})$/, '');
        records.push({
          transaction_date: new Date(`${local}+03:00`).toISOString(),
          description: [ref ? `Ref ${ref}` : null, String(r.description || '').slice(0, 1000)].filter(Boolean).join(' • '),
          credit: Math.round(Math.abs(Number(r.money_in) || 0) * 100) / 100,
          debit: Math.round(Math.abs(Number(r.money_out) || 0) * 100) / 100,
          running_balance: r.balance == null ? 0 : Number(r.balance) || 0,
          payment_provider: 'statement_ai',
          provider_transaction_id: ref,
          provider_payload: { source: 'ai_statement_import', file: fileName, raw: r },
          created_by: userData.user.id,
        });
      }
    } else {
      if (!csvContent) {
        return new Response(
          JSON.stringify({ error: 'CSV content is required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const transactions = parseCSV(csvContent);
      totalParsed = transactions.length;

      if (transactions.length === 0) {
        return new Response(
          JSON.stringify({ error: 'No valid transactions found in CSV' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      records = transactions.map(tx => {
        const parsedDate = parseDate(tx.date);
        return {
          transaction_date: parsedDate ? parsedDate.toISOString() : new Date().toISOString(),
          description: tx.description,
          debit: parseAmount(tx.debit),
          credit: parseAmount(tx.credit),
          running_balance: parseAmount(tx.balance)
        };
      });
    }

    // Insert in batches of 500
    const batchSize = 500;
    let totalInserted = 0;
    let autoMatched = 0;
    let toSuspense = 0;
    const errors: string[] = [];

    for (let i = 0; i < records.length; i += batchSize) {
      const batch = records.slice(i, i + batchSize);
      const { data: inserted, error } = await supabase
        .from('transactions')
        .insert(batch)
        .select('id, description, credit, debit');

      if (error) {
        errors.push(`Batch ${Math.floor(i / batchSize) + 1}: ${error.message}`);
        continue;
      }
      totalInserted += inserted?.length || 0;

      for (const tx of inserted || []) {
        const result = await matchTransaction(supabase, tx);
        if (!result) continue;
        await applyMatchResult(supabase, tx.id, result);
        if (result.match_status === 'auto_matched') autoMatched++;
        else toSuspense++;
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        totalParsed,
        skippedDuplicates,
        totalInserted,
        autoMatched,
        toSuspense,
        errors: errors.length > 0 ? errors : undefined
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: unknown) {
    console.error('Import error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error occurred';
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
