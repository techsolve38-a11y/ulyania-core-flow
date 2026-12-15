export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.4"
  }
  public: {
    Tables: {
      app_settings: {
        Row: {
          created_at: string
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          at: string
          changes: Json | null
          id: number
          record_id: string | null
          source: string
          summary: string
          table_name: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          at?: string
          changes?: Json | null
          id?: number
          record_id?: string | null
          source?: string
          summary: string
          table_name: string
          user_id?: string | null
        }
        Update: {
          action?: string
          at?: string
          changes?: Json | null
          id?: number
          record_id?: string | null
          source?: string
          summary?: string
          table_name?: string
          user_id?: string | null
        }
        Relationships: []
      }
      client_credits: {
        Row: {
          amount: number
          applied_loan_id: string | null
          client_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          reason: string | null
          source_loan_id: string | null
          source_transaction_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          applied_loan_id?: string | null
          client_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          reason?: string | null
          source_loan_id?: string | null
          source_transaction_id?: string | null
        }
        Update: {
          amount?: number
          applied_loan_id?: string | null
          client_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          reason?: string | null
          source_loan_id?: string | null
          source_transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_credits_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "client_loan_summary"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "client_credits_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          assigned_officer_id: string | null
          blocked_at: string | null
          blocked_by: string | null
          blocked_reason: string | null
          client_code: string
          created_at: string
          created_by: string | null
          email: string | null
          id: string
          id_number: string | null
          loan_limit_override: number | null
          loan_limit_override_at: string | null
          loan_limit_override_by: string | null
          loan_limit_override_reason: string | null
          location: string | null
          mpesa_phone: string | null
          name: string
          notes: string | null
          phone: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_officer_id?: string | null
          blocked_at?: string | null
          blocked_by?: string | null
          blocked_reason?: string | null
          client_code: string
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          id_number?: string | null
          loan_limit_override?: number | null
          loan_limit_override_at?: string | null
          loan_limit_override_by?: string | null
          loan_limit_override_reason?: string | null
          location?: string | null
          mpesa_phone?: string | null
          name: string
          notes?: string | null
          phone: string
          status?: string
          updated_at?: string
        }
        Update: {
          assigned_officer_id?: string | null
          blocked_at?: string | null
          blocked_by?: string | null
          blocked_reason?: string | null
          client_code?: string
          created_at?: string
          created_by?: string | null
          email?: string | null
          id?: string
          id_number?: string | null
          loan_limit_override?: number | null
          loan_limit_override_at?: string | null
          loan_limit_override_by?: string | null
          loan_limit_override_reason?: string | null
          location?: string | null
          mpesa_phone?: string | null
          name?: string
          notes?: string | null
          phone?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          created_by: string | null
          description: string
          expense_date: string
          id: string
          notes: string | null
          payment_method: string | null
          receipt_number: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          category: string
          created_at?: string
          created_by?: string | null
          description: string
          expense_date?: string
          id?: string
          notes?: string | null
          payment_method?: string | null
          receipt_number?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          expense_date?: string
          id?: string
          notes?: string | null
          payment_method?: string | null
          receipt_number?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      fee_payments: {
        Row: {
          amount: number
          client_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          loan_id: string | null
          note: string | null
          received_at: string
          reversed_at: string | null
          source_transaction_id: string | null
          via: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          client_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          loan_id?: string | null
          note?: string | null
          received_at?: string
          reversed_at?: string | null
          source_transaction_id?: string | null
          via: string
        }
        Update: {
          amount?: number
          client_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          loan_id?: string | null
          note?: string | null
          received_at?: string
          reversed_at?: string | null
          source_transaction_id?: string | null
          via?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_payments_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "client_loan_summary"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "fee_payments_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_payments_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_payments_source_transaction_id_fkey"
            columns: ["source_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_tokens: {
        Row: {
          name: string
          token: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          name: string
          token: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          name?: string
          token?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      loan_applications: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          client_code: string
          client_id: string
          created_at: string
          created_by: string | null
          disbursed_loan_id: string | null
          documents: Json | null
          duration_weeks: number
          id: string
          interest_amount: number
          interest_rate: number
          limit_override_by: string | null
          limit_override_reason: string | null
          loan_type: string
          principal: number
          processing_fee: number
          purpose: string | null
          rejection_reason: string | null
          status: string
          total_due: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          client_code: string
          client_id: string
          created_at?: string
          created_by?: string | null
          disbursed_loan_id?: string | null
          documents?: Json | null
          duration_weeks: number
          id?: string
          interest_amount: number
          interest_rate: number
          limit_override_by?: string | null
          limit_override_reason?: string | null
          loan_type: string
          principal: number
          processing_fee: number
          purpose?: string | null
          rejection_reason?: string | null
          status?: string
          total_due: number
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          client_code?: string
          client_id?: string
          created_at?: string
          created_by?: string | null
          disbursed_loan_id?: string | null
          documents?: Json | null
          duration_weeks?: number
          id?: string
          interest_amount?: number
          interest_rate?: number
          limit_override_by?: string | null
          limit_override_reason?: string | null
          loan_type?: string
          principal?: number
          processing_fee?: number
          purpose?: string | null
          rejection_reason?: string | null
          status?: string
          total_due?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "loan_applications_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "client_loan_summary"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "loan_applications_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_fees: {
        Row: {
          amount_due: number
          amount_paid: number
          client_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          loan_id: string
          paid_at: string | null
          paid_via: string | null
          source_transaction_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_due: number
          amount_paid?: number
          client_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          loan_id: string
          paid_at?: string | null
          paid_via?: string | null
          source_transaction_id?: string | null
        }
        Update: {
          amount_due?: number
          amount_paid?: number
          client_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          loan_id?: string
          paid_at?: string | null
          paid_via?: string | null
          source_transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loan_fees_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "client_loan_summary"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "loan_fees_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_fees_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_fees_source_transaction_id_fkey"
            columns: ["source_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_installments: {
        Row: {
          amount: number
          created_at: string
          due_date: string
          id: string
          loan_id: string
          restructure_id: string
          seq: number
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          due_date: string
          id?: string
          loan_id: string
          restructure_id: string
          seq: number
        }
        Update: {
          amount?: number
          created_at?: string
          due_date?: string
          id?: string
          loan_id?: string
          restructure_id?: string
          seq?: number
        }
        Relationships: [
          {
            foreignKeyName: "loan_installments_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_installments_restructure_id_fkey"
            columns: ["restructure_id"]
            isOneToOne: false
            referencedRelation: "loan_restructures"
            referencedColumns: ["id"]
          },
        ]
      }
      loan_products: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          interest_rate: number
          name: string
          repayment_type: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          interest_rate?: number
          name: string
          repayment_type?: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          interest_rate?: number
          name?: string
          repayment_type?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      loan_restructures: {
        Row: {
          after_terms: Json | null
          agreement_notes: string
          before_terms: NonNullable<Json>
          client_id: string
          id: string
          installments: Json | null
          loan_id: string
          new_due_date: string | null
          penalty_waiver: number
          proposed_at: string
          proposed_by: string | null
          restructure_fee: number
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          after_terms?: Json | null
          agreement_notes: string
          before_terms: NonNullable<Json>
          client_id: string
          id?: string
          installments?: Json | null
          loan_id: string
          new_due_date?: string | null
          penalty_waiver?: number
          proposed_at?: string
          proposed_by?: string | null
          restructure_fee?: number
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          after_terms?: Json | null
          agreement_notes?: string
          before_terms?: NonNullable<Json>
          client_id?: string
          id?: string
          installments?: Json | null
          loan_id?: string
          new_due_date?: string | null
          penalty_waiver?: number
          proposed_at?: string
          proposed_by?: string | null
          restructure_fee?: number
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "loan_restructures_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "client_loan_summary"
            referencedColumns: ["client_id"]
          },
          {
            foreignKeyName: "loan_restructures_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_restructures_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
        ]
      }
      loans: {
        Row: {
          client_code: string
          client_id: string
          created_at: string
          disbursed_at: string | null
          due_date: string | null
          duplicate_override_by: string | null
          duplicate_override_reason: string | null
          id: string
          interest_amount: number
          last_penalty_date: string | null
          loan_application_id: string | null
          outstanding_interest: number
          outstanding_penalty: number
          outstanding_principal: number
          penalty_since_restructure: number
          principal: number
          processing_fee: number
          restructure_count: number
          restructured: boolean
          reversal_reason: string | null
          reversed_at: string | null
          reversed_by: string | null
          status: string
          total_due: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_code: string
          client_id: string
          created_at?: string
          disbursed_at?: string | null
          due_date?: string | null
          duplicate_override_by?: string | null
          duplicate_override_reason?: string | null
          id?: string
          interest_amount?: number
          last_penalty_date?: string | null
          loan_application_id?: string | null
          outstanding_interest?: number
          outstanding_penalty?: number
          outstanding_principal?: number
          penalty_since_restructure?: number
          principal?: number
          processing_fee?: number
          restructure_count?: number
          restructured?: boolean
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          status?: string
          total_due?: number
          updated_at?: string
        }
        Update: {
          client_code?: string
          client_id?: string
          created_at?: string
          disbursed_at?: string | null
          due_date?: string | null
          duplicate_override_by?: string | null
          duplicate_override_reason?: string | null
          id?: string
          interest_amount?: number
          last_penalty_date?: string | null
          loan_application_id?: string | null
          outstanding_interest?: number
          outstanding_penalty?: number
          outstanding_principal?: number
          penalty_since_restructure?: number
          principal?: number
          processing_fee?: number
          restructure_count?: number
          restructured?: boolean
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          status?: string
          total_due?: number
          updated_at?: string
        }
        Relationships: []
      }
      penalty_adjustments: {
        Row: {
          adjust_date: string
          amount: number
          created_at: string
          created_by: string | null
          credited: number
          half_off: number
          id: string
          kind: string
          loan_id: string
          note: string | null
          transaction_id: string | null
          undone_at: string | null
        }
        ComputedFields: never
        Insert: {
          adjust_date: string
          amount?: number
          created_at?: string
          created_by?: string | null
          credited?: number
          half_off?: number
          id?: string
          kind: string
          loan_id: string
          note?: string | null
          transaction_id?: string | null
          undone_at?: string | null
        }
        Update: {
          adjust_date?: string
          amount?: number
          created_at?: string
          created_by?: string | null
          credited?: number
          half_off?: number
          id?: string
          kind?: string
          loan_id?: string
          note?: string | null
          transaction_id?: string | null
          undone_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "penalty_adjustments_loan_id_fkey"
            columns: ["loan_id"]
            isOneToOne: false
            referencedRelation: "loans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "penalty_adjustments_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          phone: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name?: string | null
          id?: string
          phone?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          phone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      suspense_notes: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          note: string | null
          suggested_client_ids: string[] | null
          transaction_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          suggested_client_ids?: string[] | null
          transaction_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          suggested_client_ids?: string[] | null
          transaction_id?: string
        }
        Relationships: []
      }
      transactions: {
        Row: {
          allocation: Json | null
          client_id: string | null
          created_at: string
          created_by: string | null
          credit: number | null
          debit: number | null
          description: string | null
          fee_amount: number
          id: string
          loan_id: string | null
          match_confidence: number | null
          match_reason: string | null
          match_status: string
          matched_at: string | null
          payment_channel: string | null
          payment_phone: string | null
          payment_provider: string | null
          posted_at: string | null
          posted_by: string | null
          provider_payload: Json | null
          provider_reference: string | null
          provider_status: string | null
          provider_transaction_id: string | null
          rejection_reason: string | null
          reversal_of: string | null
          reversal_reason: string | null
          reversed_at: string | null
          reversed_by: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          running_balance: number
          transaction_date: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          allocation?: Json | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          credit?: number | null
          debit?: number | null
          description?: string | null
          fee_amount?: number
          id?: string
          loan_id?: string | null
          match_confidence?: number | null
          match_reason?: string | null
          match_status?: string
          matched_at?: string | null
          payment_channel?: string | null
          payment_phone?: string | null
          payment_provider?: string | null
          posted_at?: string | null
          posted_by?: string | null
          provider_payload?: Json | null
          provider_reference?: string | null
          provider_status?: string | null
          provider_transaction_id?: string | null
          rejection_reason?: string | null
          reversal_of?: string | null
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          running_balance?: number
          transaction_date: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          allocation?: Json | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          credit?: number | null
          debit?: number | null
          description?: string | null
          fee_amount?: number
          id?: string
          loan_id?: string | null
          match_confidence?: number | null
          match_reason?: string | null
          match_status?: string
          matched_at?: string | null
          payment_channel?: string | null
          payment_phone?: string | null
          payment_provider?: string | null
          posted_at?: string | null
          posted_by?: string | null
          provider_payload?: Json | null
          provider_reference?: string | null
          provider_status?: string | null
          provider_transaction_id?: string | null
          rejection_reason?: string | null
          reversal_of?: string | null
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          running_balance?: number
          transaction_date?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transactions_reversal_of_fkey"
            columns: ["reversal_of"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      client_loan_summary: {
        Row: {
          active_loans: number | null
          client_id: string | null
          last_disbursed_at: string | null
          next_due_date: string | null
          outstanding: number | null
          overdue_loans: number | null
          pending_applications: number | null
          repaid_loans: number | null
          total_borrowed: number | null
          total_loans: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      admin_delete_loan: { Args: { _application_id: string }; Returns: string }
      admin_google_form_token: { Args: { _rotate?: boolean }; Returns: string }
      admin_sign_in_history: {
        Args: { _since?: string }
        Returns: {
          action: string
          at: string
          email: string
          ip: string
          user_id: string
        }[]
      }
      admin_staff_directory: {
        Args: Record<PropertyKey, never>
        Returns: {
          deleted: boolean
          email: string
          name: string
          role: string
          user_id: string
        }[]
      }
      apply_overdue_penalties: {
        Args: Record<PropertyKey, never>
        Returns: {
          days_charged: number
          loan_id: string
          penalty_added: number
        }[]
      }
      approve_loan_restructure: {
        Args: { _note?: string; _restructure_id: string }
        Returns: Json
      }
      audit_summary: {
        Args: { _op: string; _table: string; n: Json; o: Json }
        Returns: string
      }
      can_access_clients: { Args: { _user_id: string }; Returns: boolean }
      can_modify_transactions: { Args: { _user_id: string }; Returns: boolean }
      can_view_transactions: { Args: { _user_id: string }; Returns: boolean }
      client_fees_due_before_payout: {
        Args: { _client_id: string }
        Returns: Json
      }
      client_limit_breakdown: {
        Args: { _client_id: string }
        Returns: {
          change: number
          disbursed_at: string
          early: number
          installments: number
          late: number
          loan_id: string
          not_due: number
          on_time: number
          principal: number
          raw_change: number
          restructured: boolean
          status: string
        }[]
      }
      client_loan_limit: { Args: { _client_id: string }; Returns: Json }
      compute_client_status: {
        Args: { _client_id: string; _current?: string }
        Returns: string
      }
      disburse_approved_loan: {
        Args: {
          _application_id: string
          _disbursed_at: string
          _due_date: string
          _fees_mode?: string
          _override_reason?: string
          _payout?: Json
        }
        Returns: string
      }
      ensure_loan_fees: { Args: { _loan_id: string }; Returns: undefined }
      handle_overpayment: {
        Args: {
          _client_id: string
          _excess: number
          _loan_id: string
          _tx_id: string
        }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: { _user_id: string }; Returns: boolean }
      is_assigned_officer: {
        Args: { _client_id: string; _user_id: string }
        Returns: boolean
      }
      link_penalty_adjustments: {
        Args: { _loan_id: string; _tx_id: string }
        Returns: undefined
      }
      loan_base_paid_through: {
        Args: { _day: string; _extra?: number; _loan_id: string }
        Returns: number
      }
      loan_cash_paid_through: {
        Args: { _day: string; _loan_id: string }
        Returns: number
      }
      loan_installment_schedule: {
        Args: { _loan_id: string }
        Returns: {
          amount: number
          due_date: string
          paid: number
          seq: number
          status: string
        }[]
      }
      loan_paid_since_restructure: {
        Args: { _loan_id: string }
        Returns: number
      }
      loan_penalty_charged: { Args: { _loan_id: string }; Returns: number }
      loan_penalty_if_cleared: {
        Args: { _cleared_on: string; _loan_id: string }
        Returns: number
      }
      log_idle_sign_out: { Args: { _minutes: number }; Returns: undefined }
      match_clients_by_name: {
        Args: { _limit?: number; _query: string }
        Returns: {
          client_code: string
          id: string
          mpesa_phone: string
          name: string
          phone: string
          similarity: number
        }[]
      }
      pay_loan_fees: {
        Args: {
          _amount: number
          _loan_id: string
          _tx_id?: string
          _via: string
        }
        Returns: number
      }
      penalty_relief_for_payment: {
        Args: {
          _amount: number
          _loan_id: string
          _paid_at: string
          _tx_id?: string
        }
        Returns: Json
      }
      penalty_relief_start: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      penalty_settings: {
        Args: Record<PropertyKey, never>
        Returns: Record<string, unknown>
      }
      post_existing_payment: {
        Args: { _client_id: string; _loan_id: string; _transaction_id: string }
        Returns: Json
      }
      post_existing_payment_core: {
        Args: { _client_id: string; _loan_id: string; _transaction_id: string }
        Returns: Json
      }
      propose_loan_restructure: {
        Args: {
          _agreement_notes: string
          _installments?: Json
          _loan_id: string
          _new_due_date?: string
          _penalty_waiver?: number
          _restructure_fee?: number
        }
        Returns: string
      }
      recheck_loan_penalties: { Args: { _loan_id: string }; Returns: number }
      record_fee_payment: {
        Args: {
          _amount: number
          _client_id: string
          _description: string
          _provider_payload?: Json
          _provider_transaction_id?: string
          _transaction_date: string
        }
        Returns: string
      }
      record_manual_payment: {
        Args: {
          _amount: number
          _description: string
          _loan_id: string
          _provider_payload?: Json
          _provider_transaction_id?: string
          _transaction_date: string
        }
        Returns: string
      }
      record_manual_payment_core: {
        Args: {
          _amount: number
          _description: string
          _loan_id: string
          _provider_payload?: Json
          _provider_transaction_id?: string
          _transaction_date: string
        }
        Returns: string
      }
      reduce_loan_penalty: {
        Args: { _amount: number; _close?: boolean; _loan_id: string }
        Returns: number
      }
      reject_loan_restructure: {
        Args: { _reason: string; _restructure_id: string }
        Returns: undefined
      }
      remove_penalties_after_clearance: {
        Args: {
          _extra?: number
          _extra_day?: string
          _loan_id: string
          _tx_id?: string
        }
        Returns: number
      }
      reverse_loan: {
        Args: { _loan_id: string; _reason: string }
        Returns: string
      }
      reverse_payment: {
        Args: { _reason: string; _transaction_id: string }
        Returns: Json
      }
      reverse_payment_core: {
        Args: { _reason: string; _transaction_id: string }
        Returns: Json
      }
      set_client_blocked: {
        Args: { _blocked: boolean; _client_id: string; _reason?: string }
        Returns: string
      }
      set_client_loan_limit: {
        Args: { _client_id: string; _limit: number; _reason: string }
        Returns: Json
      }
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      undo_penalty_adjustments: { Args: { _tx_id: string }; Returns: number }
    }
    Enums: {
      app_role: "admin" | "back_office" | "field_officer" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "back_office", "field_officer", "user"],
    },
  },
} as const

