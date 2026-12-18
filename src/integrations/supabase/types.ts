export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type AuraDashaPeriod = {
  birth_detail_id: string;
  maha_dasa: string;
  maha_start_at: string;
  maha_end_at: string;
  antar_dasa: string;
  antar_start_at: string;
  antar_end_at: string;
  pratyantar_dasa: string;
  pratyantar_start_at: string;
  pratyantar_end_at: string;
  sookshma_antar_dasa: string;
  sookshma_start_at: string;
  sookshma_end_at: string;
};

export type Database = {
  public: {
    Tables: {
      ai_prompt_templates: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          model: string;
          model_settings: NonNullable<Json>;
          output_schema: Json | null;
          prompt_code: string;
          published_at: string | null;
          system_prompt: string;
          user_prompt_template: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          model: string;
          model_settings?: NonNullable<Json>;
          output_schema?: Json | null;
          prompt_code: string;
          published_at?: string | null;
          system_prompt: string;
          user_prompt_template: string;
          version: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          model?: string;
          model_settings?: NonNullable<Json>;
          output_schema?: Json | null;
          prompt_code?: string;
          published_at?: string | null;
          system_prompt?: string;
          user_prompt_template?: string;
          version?: number;
        };
        Relationships: [];
      };
      api_usage_logs: {
        Row: {
          created_at: string;
          duration_ms: number | null;
          error_code: string | null;
          estimated_cost_usd: number | null;
          http_status: number | null;
          id: string;
          input_tokens: number | null;
          model: string | null;
          operation: string;
          output_tokens: number | null;
          provider: string;
          request_id: string | null;
          session_id: string | null;
          status: string;
          total_tokens: number | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          duration_ms?: number | null;
          error_code?: string | null;
          estimated_cost_usd?: number | null;
          http_status?: number | null;
          id?: string;
          input_tokens?: number | null;
          model?: string | null;
          operation: string;
          output_tokens?: number | null;
          provider: string;
          request_id?: string | null;
          session_id?: string | null;
          status: string;
          total_tokens?: number | null;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          duration_ms?: number | null;
          error_code?: string | null;
          estimated_cost_usd?: number | null;
          http_status?: number | null;
          id?: string;
          input_tokens?: number | null;
          model?: string | null;
          operation?: string;
          output_tokens?: number | null;
          provider?: string;
          request_id?: string | null;
          session_id?: string | null;
          status?: string;
          total_tokens?: number | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "api_usage_logs_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "user_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      moon_transit: {
        Row: { date: string; moon_zodiac: string; timestamp: string; zodiac_system: string };
        Insert: { date: string; moon_zodiac: string; timestamp: string; zodiac_system: string };
        Update: { date?: string; moon_zodiac?: string; timestamp?: string; zodiac_system?: string };
        Relationships: [];
      };
      astrology_charts: {
        Row: {
          api_provider: string;
          api_response: Json | null;
          birth_detail_id: string;
          calculation_settings: NonNullable<Json>;
          calculation_version: string;
          chart_storage_path: string | null;
          chart_type: string;
          created_at: string;
          id: string;
          placements: NonNullable<Json>;
          placements_text: string;
        };
        ComputedFields: never;
        Insert: {
          api_provider: string;
          api_response?: Json | null;
          birth_detail_id: string;
          calculation_settings?: NonNullable<Json>;
          calculation_version: string;
          chart_storage_path?: string | null;
          chart_type: string;
          created_at?: string;
          id?: string;
          placements: NonNullable<Json>;
          placements_text: string;
        };
        Update: {
          api_provider?: string;
          api_response?: Json | null;
          birth_detail_id?: string;
          calculation_settings?: NonNullable<Json>;
          calculation_version?: string;
          chart_storage_path?: string | null;
          chart_type?: string;
          created_at?: string;
          id?: string;
          placements?: NonNullable<Json>;
          placements_text?: string;
        };
        Relationships: [
          {
            foreignKeyName: "astrology_charts_birth_detail_id_fkey";
            columns: ["birth_detail_id"];
            isOneToOne: false;
            referencedRelation: "birth_details";
            referencedColumns: ["id"];
          },
        ];
      };
      aura_chat_history: {
        Row: { id: string; user_id: string; created_at: string; version: number; messages: Json };
        Insert: {
          id?: string;
          user_id: string;
          created_at?: string;
          version?: number;
          messages: Json;
        };
        Update: { version?: number; messages?: Json };
        Relationships: [];
      };
      aura_conversations: {
        Row: {
          birth_detail_id: string;
          clarification_count: number;
          completed_at: string | null;
          context_snapshot: Json | null;
          cosmic_report_id: string | null;
          created_at: string;
          daily_prediction_id: string | null;
          id: string;
          idempotency_key: string;
          quota_status: string;
          reservation_expires_at: string | null;
          reservation_renewals: number;
          source_screen: string;
          source_section: string | null;
          status: string;
          title: string | null;
          usage_period_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          birth_detail_id: string;
          clarification_count?: number;
          completed_at?: string | null;
          context_snapshot?: Json | null;
          cosmic_report_id?: string | null;
          created_at?: string;
          daily_prediction_id?: string | null;
          id?: string;
          idempotency_key: string;
          quota_status?: string;
          reservation_expires_at?: string | null;
          reservation_renewals?: number;
          source_screen: string;
          source_section?: string | null;
          status?: string;
          title?: string | null;
          usage_period_id: string;
          user_id: string;
        };
        Update: {
          birth_detail_id?: string;
          clarification_count?: number;
          completed_at?: string | null;
          context_snapshot?: Json | null;
          cosmic_report_id?: string | null;
          created_at?: string;
          daily_prediction_id?: string | null;
          id?: string;
          idempotency_key?: string;
          quota_status?: string;
          reservation_expires_at?: string | null;
          reservation_renewals?: number;
          source_screen?: string;
          source_section?: string | null;
          status?: string;
          title?: string | null;
          usage_period_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "aura_conversations_birth_detail_id_user_id_fkey";
            columns: ["birth_detail_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "birth_details";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "aura_conversations_cosmic_report_id_birth_detail_id_fkey";
            columns: ["cosmic_report_id", "birth_detail_id"];
            isOneToOne: false;
            referencedRelation: "cosmic_reports";
            referencedColumns: ["id", "birth_detail_id"];
          },
          {
            foreignKeyName: "aura_conversations_daily_prediction_id_birth_detail_id_fkey";
            columns: ["daily_prediction_id", "birth_detail_id"];
            isOneToOne: false;
            referencedRelation: "daily_predictions";
            referencedColumns: ["id", "birth_detail_id"];
          },
          {
            foreignKeyName: "aura_conversations_usage_period_id_fkey";
            columns: ["usage_period_id"];
            isOneToOne: false;
            referencedRelation: "usage_periods";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "aura_conversations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      aura_messages: {
        Row: {
          ai_model: string | null;
          content: string;
          conversation_id: string;
          created_at: string;
          id: string;
          input_tokens: number | null;
          message_type: string;
          output_tokens: number | null;
          prompt_version: number | null;
          role: string;
          sequence_number: number;
        };
        ComputedFields: never;
        Insert: {
          ai_model?: string | null;
          content: string;
          conversation_id: string;
          created_at?: string;
          id?: string;
          input_tokens?: number | null;
          message_type: string;
          output_tokens?: number | null;
          prompt_version?: number | null;
          role: string;
          sequence_number: number;
        };
        Update: {
          ai_model?: string | null;
          content?: string;
          conversation_id?: string;
          created_at?: string;
          id?: string;
          input_tokens?: number | null;
          message_type?: string;
          output_tokens?: number | null;
          prompt_version?: number | null;
          role?: string;
          sequence_number?: number;
        };
        Relationships: [
          {
            foreignKeyName: "aura_messages_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "aura_conversations";
            referencedColumns: ["id"];
          },
        ];
      };
      birth_details: {
        Row: {
          api_request: NonNullable<Json>;
          birth_city: string;
          birth_country: string;
          birth_date: string;
          birth_time: string;
          birth_time_known: boolean;
          birth_timezone: string;
          created_at: string;
          id: string;
          is_current: boolean;
          latitude: number;
          longitude: number;
          user_id: string;
          utc_offset_minutes: number;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          api_request: NonNullable<Json>;
          birth_city: string;
          birth_country: string;
          birth_date: string;
          birth_time?: string;
          birth_time_known?: boolean;
          birth_timezone: string;
          created_at?: string;
          id?: string;
          is_current?: boolean;
          latitude: number;
          longitude: number;
          user_id: string;
          utc_offset_minutes: number;
          version?: number;
        };
        Update: {
          api_request?: NonNullable<Json>;
          birth_city?: string;
          birth_country?: string;
          birth_date?: string;
          birth_time?: string;
          birth_time_known?: boolean;
          birth_timezone?: string;
          created_at?: string;
          id?: string;
          is_current?: boolean;
          latitude?: number;
          longitude?: number;
          user_id?: string;
          utc_offset_minutes?: number;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "birth_details_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      cosmic_reports: {
        Row: {
          ai_model: string;
          birth_detail_id: string;
          completed_at: string | null;
          created_at: string;
          id: string;
          locale: string;
          natal_chart_id: string;
          prompt_version: number;
          report: Json | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          ai_model: string;
          birth_detail_id: string;
          completed_at?: string | null;
          created_at?: string;
          id?: string;
          locale?: string;
          natal_chart_id: string;
          prompt_version: number;
          report?: Json | null;
          status?: string;
        };
        Update: {
          ai_model?: string;
          birth_detail_id?: string;
          completed_at?: string | null;
          created_at?: string;
          id?: string;
          locale?: string;
          natal_chart_id?: string;
          prompt_version?: number;
          report?: Json | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "cosmic_reports_birth_detail_id_fkey";
            columns: ["birth_detail_id"];
            isOneToOne: false;
            referencedRelation: "birth_details";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cosmic_reports_natal_chart_id_birth_detail_id_fkey";
            columns: ["natal_chart_id", "birth_detail_id"];
            isOneToOne: false;
            referencedRelation: "astrology_charts";
            referencedColumns: ["id", "birth_detail_id"];
          },
        ];
      };
      daily_predictions: {
        Row: {
          ai_model: string;
          birth_detail_id: string;
          completed_at: string | null;
          created_at: string;
          dasha_text: string | null;
          id: string;
          locale: string;
          natal_chart_id: string;
          prediction: Json | null;
          prediction_date: string;
          prediction_timezone: string;
          prompt_version: number;
          running_dashas: Json | null;
          status: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          ai_model: string;
          birth_detail_id: string;
          completed_at?: string | null;
          created_at?: string;
          dasha_text?: string | null;
          id?: string;
          locale?: string;
          natal_chart_id: string;
          prediction?: Json | null;
          prediction_date: string;
          prediction_timezone: string;
          prompt_version: number;
          running_dashas?: Json | null;
          status?: string;
          user_id: string;
        };
        Update: {
          ai_model?: string;
          birth_detail_id?: string;
          completed_at?: string | null;
          created_at?: string;
          dasha_text?: string | null;
          id?: string;
          locale?: string;
          natal_chart_id?: string;
          prediction?: Json | null;
          prediction_date?: string;
          prediction_timezone?: string;
          prompt_version?: number;
          running_dashas?: Json | null;
          status?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "daily_predictions_birth_detail_id_user_id_fkey";
            columns: ["birth_detail_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "birth_details";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "daily_predictions_natal_chart_id_birth_detail_id_fkey";
            columns: ["natal_chart_id", "birth_detail_id"];
            isOneToOne: false;
            referencedRelation: "astrology_charts";
            referencedColumns: ["id", "birth_detail_id"];
          },
          {
            foreignKeyName: "daily_predictions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_transactions: {
        Row: {
          amount_minor: number;
          billing_reason: string | null;
          created_at: string;
          currency: string;
          id: string;
          paid_at: string | null;
          status: string;
          stripe_invoice_id: string;
          stripe_payment_intent_id: string | null;
          subscription_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount_minor: number;
          billing_reason?: string | null;
          created_at?: string;
          currency: string;
          id?: string;
          paid_at?: string | null;
          status: string;
          stripe_invoice_id: string;
          stripe_payment_intent_id?: string | null;
          subscription_id: string;
        };
        Update: {
          amount_minor?: number;
          billing_reason?: string | null;
          created_at?: string;
          currency?: string;
          id?: string;
          paid_at?: string | null;
          status?: string;
          stripe_invoice_id?: string;
          stripe_payment_intent_id?: string | null;
          subscription_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payment_transactions_subscription_id_fkey";
            columns: ["subscription_id"];
            isOneToOne: false;
            referencedRelation: "subscriptions";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_webhook_events: {
        Row: {
          attempt_count: number;
          event_id: string;
          event_type: string;
          last_error: string | null;
          processed_at: string | null;
          processing_status: string;
          received_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempt_count?: number;
          event_id: string;
          event_type: string;
          last_error?: string | null;
          processed_at?: string | null;
          processing_status?: string;
          received_at?: string;
        };
        Update: {
          attempt_count?: number;
          event_id?: string;
          event_type?: string;
          last_error?: string | null;
          processed_at?: string | null;
          processing_status?: string;
          received_at?: string;
        };
        Relationships: [];
      };
      phase2_rate_limit_buckets: {
        Row: {
          created_at: string;
          expires_at: string;
          hit_count: number;
          operation: string;
          subject_hash: string;
          window_start: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          expires_at: string;
          hit_count?: number;
          operation: string;
          subject_hash: string;
          window_start: string;
        };
        Update: {
          created_at?: string;
          expires_at?: string;
          hit_count?: number;
          operation?: string;
          subject_hash?: string;
          window_start?: string;
        };
        Relationships: [];
      };
      plan_prices: {
        Row: {
          amount_minor: number;
          billing_interval: string;
          created_at: string;
          currency: string;
          id: string;
          is_active: boolean;
          plan_id: string;
          airwallex_price_id: string | null;
          stripe_price_id: string | null;
          trial_days: number;
        };
        ComputedFields: never;
        Insert: {
          amount_minor: number;
          billing_interval: string;
          created_at?: string;
          currency: string;
          id?: string;
          is_active?: boolean;
          plan_id: string;
          airwallex_price_id?: string | null;
          stripe_price_id?: string | null;
          trial_days?: number;
        };
        Update: {
          amount_minor?: number;
          billing_interval?: string;
          created_at?: string;
          currency?: string;
          id?: string;
          is_active?: boolean;
          plan_id?: string;
          airwallex_price_id?: string | null;
          stripe_price_id?: string | null;
          trial_days?: number;
        };
        Relationships: [
          {
            foreignKeyName: "plan_prices_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "plans";
            referencedColumns: ["id"];
          },
        ];
      };
      plans: {
        Row: {
          code: string;
          created_at: string;
          description: string | null;
          features: NonNullable<Json>;
          id: string;
          is_active: boolean;
          name: string;
          question_limit: number;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          description?: string | null;
          features?: NonNullable<Json>;
          id?: string;
          is_active?: boolean;
          name: string;
          question_limit: number;
        };
        Update: {
          code?: string;
          created_at?: string;
          description?: string | null;
          features?: NonNullable<Json>;
          id?: string;
          is_active?: boolean;
          name?: string;
          question_limit?: number;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          created_at: string;
          display_name: string | null;
          free_trial_used_at: string | null;
          id: string;
          locale: string;
          onboarding_completed_at: string | null;
          onboarding_stage: string;
          stripe_customer_id: string | null;
          timezone: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          display_name?: string | null;
          free_trial_used_at?: string | null;
          id: string;
          locale?: string;
          onboarding_completed_at?: string | null;
          onboarding_stage?: string;
          stripe_customer_id?: string | null;
          timezone?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          display_name?: string | null;
          free_trial_used_at?: string | null;
          id?: string;
          locale?: string;
          onboarding_completed_at?: string | null;
          onboarding_stage?: string;
          stripe_customer_id?: string | null;
          timezone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      security_events: {
        Row: {
          created_at: string;
          event_type: string;
          id: string;
          ip_hash: string | null;
          metadata: NonNullable<Json>;
          request_path: string | null;
          session_id: string | null;
          severity: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          event_type: string;
          id?: string;
          ip_hash?: string | null;
          metadata?: NonNullable<Json>;
          request_path?: string | null;
          session_id?: string | null;
          severity: string;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          event_type?: string;
          id?: string;
          ip_hash?: string | null;
          metadata?: NonNullable<Json>;
          request_path?: string | null;
          session_id?: string | null;
          severity?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "security_events_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "user_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean;
          cancellation_reason: string | null;
          cancellation_feedback: string | null;
          cancelled_at: string | null;
          created_at: string;
          current_period_end: string | null;
          current_period_start: string | null;
          id: string;
          plan_price_id: string;
          status: string;
          airwallex_customer_id: string | null;
          stripe_customer_id: string | null;
          airwallex_subscription_id: string | null;
          stripe_subscription_id: string | null;
          trial_end: string | null;
          trial_start: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          cancel_at_period_end?: boolean;
          cancellation_reason?: string | null;
          cancellation_feedback?: string | null;
          cancelled_at?: string | null;
          created_at?: string;
          current_period_end?: string | null;
          current_period_start?: string | null;
          id?: string;
          plan_price_id: string;
          status: string;
          airwallex_customer_id?: string | null;
          stripe_customer_id?: string | null;
          airwallex_subscription_id?: string | null;
          stripe_subscription_id?: string | null;
          trial_end?: string | null;
          trial_start?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          cancel_at_period_end?: boolean;
          cancellation_reason?: string | null;
          cancellation_feedback?: string | null;
          cancelled_at?: string | null;
          created_at?: string;
          current_period_end?: string | null;
          current_period_start?: string | null;
          id?: string;
          plan_price_id?: string;
          status?: string;
          airwallex_customer_id?: string | null;
          stripe_customer_id?: string | null;
          airwallex_subscription_id?: string | null;
          stripe_subscription_id?: string | null;
          trial_end?: string | null;
          trial_start?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subscriptions_plan_price_id_fkey";
            columns: ["plan_price_id"];
            isOneToOne: false;
            referencedRelation: "plan_prices";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "subscriptions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      palm_scan_results: {
        Row: {
          created_at: string;
          engine_version: string;
          hand_side: string;
          id: string;
          result: NonNullable<Json>;
          source_temporary_analysis_id: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          engine_version: string;
          hand_side: string;
          id?: string;
          result: NonNullable<Json>;
          source_temporary_analysis_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          engine_version?: string;
          hand_side?: string;
          id?: string;
          result?: NonNullable<Json>;
          source_temporary_analysis_id?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      temporary_palm_analyses: {
        Row: {
          analysis: NonNullable<Json>;
          analysis_hash: string;
          created_at: string;
          expires_at: string;
          id: string;
          session_token_hash: string;
        };
        ComputedFields: never;
        Insert: {
          analysis: NonNullable<Json>;
          analysis_hash: string;
          created_at?: string;
          expires_at: string;
          id?: string;
          session_token_hash: string;
        };
        Update: {
          analysis?: NonNullable<Json>;
          analysis_hash?: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          session_token_hash?: string;
        };
        Relationships: [];
      };
      usage_periods: {
        Row: {
          created_at: string;
          id: string;
          period_end: string;
          period_start: string;
          question_limit: number;
          questions_reserved: number;
          questions_used: number;
          subscription_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          period_end: string;
          period_start: string;
          question_limit?: number;
          questions_reserved?: number;
          questions_used?: number;
          subscription_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          period_end?: string;
          period_start?: string;
          question_limit?: number;
          questions_reserved?: number;
          questions_used?: number;
          subscription_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "usage_periods_subscription_id_fkey";
            columns: ["subscription_id"];
            isOneToOne: false;
            referencedRelation: "subscriptions";
            referencedColumns: ["id"];
          },
        ];
      };
      user_dashas_aura: {
        Row: AuraDashaPeriod & { id: string; created_at: string };
        ComputedFields: never;
        Insert: AuraDashaPeriod & { id?: string; created_at?: string };
        Update: Partial<AuraDashaPeriod & { id: string; created_at: string }>;
        Relationships: [
          {
            foreignKeyName: "user_dashas_aura_birth_detail_id_fkey";
            columns: ["birth_detail_id"];
            isOneToOne: false;
            referencedRelation: "birth_details";
            referencedColumns: ["id"];
          },
        ];
      };
      user_dashas: {
        Row: {
          api_provider: string;
          birth_detail_id: string;
          calculated_at: string;
          calculation_version: string;
          dasha_system: string;
          id: string;
          maha_antar_dashas: NonNullable<Json>;
          maha_dashas: NonNullable<Json>;
          running_response: Json | null;
          running_valid_from: string | null;
          running_valid_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          api_provider: string;
          birth_detail_id: string;
          calculated_at?: string;
          calculation_version: string;
          dasha_system?: string;
          id?: string;
          maha_antar_dashas: NonNullable<Json>;
          maha_dashas: NonNullable<Json>;
          running_response?: Json | null;
          running_valid_from?: string | null;
          running_valid_until?: string | null;
        };
        Update: {
          api_provider?: string;
          birth_detail_id?: string;
          calculated_at?: string;
          calculation_version?: string;
          dasha_system?: string;
          id?: string;
          maha_antar_dashas?: NonNullable<Json>;
          maha_dashas?: NonNullable<Json>;
          running_response?: Json | null;
          running_valid_from?: string | null;
          running_valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "user_dashas_birth_detail_id_fkey";
            columns: ["birth_detail_id"];
            isOneToOne: false;
            referencedRelation: "birth_details";
            referencedColumns: ["id"];
          },
        ];
      };
      user_feedback: {
        Row: {
          created_at: string;
          feedback: string | null;
          id: string;
          score: number;
          section: string;
          status: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          feedback?: string | null;
          id?: string;
          score: number;
          section: string;
          status?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          feedback?: string | null;
          id?: string;
          score?: number;
          section?: string;
          status?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_feedback_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      user_sessions: {
        Row: {
          auth_session_id: string | null;
          created_at: string;
          expires_at: string;
          id: string;
          ip_hash: string | null;
          last_activity_at: string;
          last_screen: string;
          onboarding_stage: string;
          revoked_at: string | null;
          session_token_hash: string;
          user_agent: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          auth_session_id?: string | null;
          created_at?: string;
          expires_at?: string;
          id?: string;
          ip_hash?: string | null;
          last_activity_at?: string;
          last_screen?: string;
          onboarding_stage?: string;
          revoked_at?: string | null;
          session_token_hash: string;
          user_agent?: string | null;
          user_id?: string | null;
        };
        Update: {
          auth_session_id?: string | null;
          created_at?: string;
          expires_at?: string;
          id?: string;
          ip_hash?: string | null;
          last_activity_at?: string;
          last_screen?: string;
          onboarding_stage?: string;
          revoked_at?: string | null;
          session_token_hash?: string;
          user_agent?: string | null;
          user_id?: string | null;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      activate_free_trial: {
        Args: {
          p_plan_price_id: string;
          p_stripe_customer_id: string;
          p_stripe_subscription_id: string;
          p_trial_end: string;
          p_trial_start: string;
          p_user_id: string;
        };
        Returns: string;
      };
      bind_authenticated_session: {
        Args: {
          p_auth_session_id: string;
          p_new_token_hash: string;
          p_old_token_hash: string;
          p_user_id: string;
        };
        Returns: string;
      };
      check_subscription_entitlement: {
        Args: { p_user_id: string };
        Returns: {
          eligible: boolean;
          period_end: string;
          period_start: string;
          question_limit: number;
          questions_reserved: number;
          questions_used: number;
          subscription_id: string;
        }[];
      };
      cleanup_abandoned_predictions: { Args: Record<PropertyKey, never>; Returns: number };
      cleanup_expired_reservations: { Args: Record<PropertyKey, never>; Returns: number };
      cleanup_expired_sessions: { Args: Record<PropertyKey, never>; Returns: number };
      cleanup_phase2_logs: {
        Args: Record<PropertyKey, never>;
        Returns: {
          api_usage_deleted: number;
          rate_buckets_deleted: number;
          security_events_deleted: number;
        }[];
      };
      cleanup_temporary_palm_analyses: { Args: Record<PropertyKey, never>; Returns: number };
      complete_aura_question: {
        Args: {
          p_conversation_id: string;
          p_final_answer: string;
          p_input_tokens?: number;
          p_model?: string;
          p_output_tokens?: number;
          p_user_id: string;
        };
        Returns: boolean;
      };
      complete_daily_prediction: {
        Args: {
          p_dasha_text?: string;
          p_prediction: Json;
          p_prediction_id: string;
          p_running_dashas?: Json;
          p_user_id: string;
        };
        Returns: boolean;
      };
      complete_onboarding: { Args: { p_user_id: string }; Returns: string };
      consume_rate_limit: {
        Args: {
          p_limit: number;
          p_operation: string;
          p_subject_hash: string;
          p_window_seconds: number;
        };
        Returns: {
          allowed: boolean;
          hit_count: number;
          retry_after_seconds: number;
        }[];
      };
      create_application_session: {
        Args: {
          p_auth_session_id: string;
          p_ip_hash?: string;
          p_token_hash: string;
          p_user_agent?: string;
          p_user_id: string;
        };
        Returns: string;
      };
      get_temporary_palm_analysis: {
        Args: { p_analysis_hash: string; p_analysis_id: string; p_session_token_hash: string };
        Returns: Json;
      };
      initialize_usage_period: { Args: { p_user_id: string }; Returns: string };
      is_authenticated_session_active: {
        Args: { p_auth_session_id: string; p_user_id: string };
        Returns: boolean;
      };
      log_api_usage: {
        Args: {
          p_duration_ms: number;
          p_error_code: string;
          p_estimated_cost_usd: number;
          p_http_status: number;
          p_input_tokens: number;
          p_model: string;
          p_operation: string;
          p_output_tokens: number;
          p_provider: string;
          p_request_id: string;
          p_session_id: string;
          p_status: string;
          p_user_id: string;
        };
        Returns: string;
      };
      log_security_event: {
        Args: {
          p_event_type: string;
          p_ip_hash: string;
          p_metadata?: Json;
          p_request_path: string;
          p_session_id: string;
          p_severity: string;
          p_user_id: string;
        };
        Returns: string;
      };
      record_aura_clarification: {
        Args: {
          p_assistant_message: string;
          p_conversation_id: string;
          p_user_id: string;
          p_user_message: string;
        };
        Returns: number;
      };
      release_aura_question: {
        Args: { p_conversation_id: string; p_user_id: string };
        Returns: boolean;
      };
      renew_aura_question_reservation: {
        Args: { p_conversation_id: string; p_user_id: string };
        Returns: string;
      };
      reserve_aura_question: {
        Args: {
          p_birth_detail_id: string;
          p_cosmic_report_id?: string;
          p_daily_prediction_id?: string;
          p_idempotency_key: string;
          p_source_screen: string;
          p_source_section: string;
          p_user_id: string;
          p_user_message: string;
        };
        Returns: {
          available_questions: number;
          conversation_id: string;
          quota_status: string;
          usage_period_id: string;
        }[];
      };
      reserve_daily_prediction: {
        Args: {
          p_birth_detail_id: string;
          p_locale: string;
          p_natal_chart_id: string;
          p_user_id: string;
        };
        Returns: {
          is_cached: boolean;
          prediction_id: string;
          status: string;
        }[];
      };
      revoke_application_session: { Args: { p_token_hash: string }; Returns: boolean };
      run_phase2_hourly_cleanup: { Args: Record<PropertyKey, never>; Returns: Json };
      save_birth_details: {
        Args: {
          p_birth_city: string;
          p_birth_country: string;
          p_birth_date: string;
          p_birth_time: string;
          p_birth_time_known: boolean;
          p_birth_timezone: string;
          p_latitude: number;
          p_longitude: number;
          p_user_id: string;
          p_utc_offset_minutes: number;
        };
        Returns: string;
      };
      save_temporary_palm_analysis: {
        Args: { p_analysis: Json; p_analysis_hash: string; p_session_token_hash: string };
        Returns: string;
      };
      validate_application_session: {
        Args: {
          p_expected_auth_session_id?: string;
          p_expected_user_id?: string;
          p_token_hash: string;
        };
        Returns: {
          auth_session_id: string;
          expires_at: string;
          last_screen: string;
          onboarding_stage: string;
          session_id: string;
          user_id: string;
        }[];
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
