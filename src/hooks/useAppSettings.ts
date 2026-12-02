import { useCallback, useEffect, useState } from "react";
import { DEFAULT_LOAN_LIMIT_RULES, type LoanLimitRules } from "@/hooks/useLoanLimit";
import { supabase } from "@/integrations/supabase/client";

export interface LoanProduct {
  id: string;
  name: string;
  interestRate: number;
  repaymentType: string;
  enabled: boolean;
}

export interface Organization {
  name: string;
  location: string;
}

export interface Fees {
  registrationFee: number; // new clients, once (first loan)
  processingFee: number;   // every loan
  penaltyRate: number;
  penaltyCap: number;
}

export interface SmsTemplate {
  label: string;
  template: string;
}

export interface SmsToggle {
  label: string;
  enabled: boolean;
}

const defaultOrganization: Organization = {
  name: "Ulyania Investments Ltd",
  location: "Nairobi, Kenya",
};

const defaultFees: Fees = {
  registrationFee: 200,
  processingFee: 500,
  penaltyRate: 20,
  penaltyCap: 75,
};

export function useAppSettings() {
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<LoanProduct[]>([]);
  const [organization, setOrganization] = useState<Organization>(defaultOrganization);
  const [fees, setFees] = useState<Fees>(defaultFees);
  const [smsTemplates, setSmsTemplates] = useState<SmsTemplate[]>([]);
  const [smsToggles, setSmsToggles] = useState<SmsToggle[]>([]);
  const [loanLimitRules, setLoanLimitRules] = useState<LoanLimitRules>(DEFAULT_LOAN_LIMIT_RULES);

  const refresh = useCallback(async () => {
    const [productsRes, settingsRes] = await Promise.all([
      supabase
        .from("loan_products")
        .select("id, name, interest_rate, repayment_type, enabled, sort_order")
        .order("sort_order", { ascending: true }),
      supabase.from("app_settings").select("key, value"),
    ]);

    if (productsRes.error) throw productsRes.error;
    if (settingsRes.error) throw settingsRes.error;

    setProducts(
      (productsRes.data ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        interestRate: Number(p.interest_rate),
        repaymentType: p.repayment_type,
        enabled: p.enabled,
      }))
    );

    const byKey = Object.fromEntries((settingsRes.data ?? []).map((r) => [r.key, r.value]));
    if (byKey.organization) setOrganization(byKey.organization as unknown as Organization);
    if (byKey.fees) setFees({ ...defaultFees, ...(byKey.fees as unknown as Partial<Fees>) });
    if (byKey.sms_templates) setSmsTemplates(byKey.sms_templates as unknown as SmsTemplate[]);
    if (byKey.sms_toggles) setSmsToggles(byKey.sms_toggles as unknown as SmsToggle[]);
    if (byKey.loan_limits) {
      setLoanLimitRules({ ...DEFAULT_LOAN_LIMIT_RULES, ...(byKey.loan_limits as unknown as Partial<LoanLimitRules>) });
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await refresh();
      } catch (err) {
        console.error("Failed to load settings:", err);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refresh]);

  const saveSetting = useCallback(
    async (key: string, value: unknown) => {
      const { error } = await supabase
        .from("app_settings")
        .upsert({ key, value: value as never }, { onConflict: "key" });
      if (error) throw error;
      await refresh();
    },
    [refresh]
  );

  const saveProducts = useCallback(
    async (next: LoanProduct[]) => {
      const existingIds = products.map((p) => p.id);
      const keptIds = next.filter((p) => existingIds.includes(p.id)).map((p) => p.id);
      const removedIds = existingIds.filter((id) => !keptIds.includes(id));

      if (removedIds.length > 0) {
        const { error } = await supabase.from("loan_products").delete().in("id", removedIds);
        if (error) throw error;
      }

      const updates = next.filter((p) => existingIds.includes(p.id));
      const inserts = next.filter((p) => !existingIds.includes(p.id));

      for (const [index, p] of updates.entries()) {
        const { error } = await supabase
          .from("loan_products")
          .update({
            name: p.name,
            interest_rate: p.interestRate,
            repayment_type: p.repaymentType,
            enabled: p.enabled,
            sort_order: next.indexOf(p) + 1,
          })
          .eq("id", p.id);
        if (error) throw error;
        void index;
      }

      if (inserts.length > 0) {
        const { error } = await supabase.from("loan_products").insert(
          inserts.map((p) => ({
            name: p.name,
            interest_rate: p.interestRate,
            repayment_type: p.repaymentType,
            enabled: p.enabled,
            sort_order: next.indexOf(p) + 1,
          }))
        );
        if (error) throw error;
      }

      await refresh();
    },
    [products, refresh]
  );

  const setProductEnabled = useCallback(
    async (id: string, enabled: boolean) => {
      setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, enabled } : p)));
      const { error } = await supabase.from("loan_products").update({ enabled }).eq("id", id);
      if (error) {
        await refresh();
        throw error;
      }
    },
    [refresh]
  );

  return {
    loading,
    products,
    organization,
    fees,
    smsTemplates,
    smsToggles,
    loanLimitRules,
    refresh,
    saveSetting,
    saveProducts,
    setProductEnabled,
  };
}
