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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      action_types: {
        Row: {
          autonomy_level: number
          clean_streak: number
          company_id: string
          description: string
          key: string
          kind: Database["public"]["Enums"]["action_kind"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          autonomy_level?: number
          clean_streak?: number
          company_id: string
          description: string
          key: string
          kind: Database["public"]["Enums"]["action_kind"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          autonomy_level?: number
          clean_streak?: number
          company_id?: string
          description?: string
          key?: string
          kind?: Database["public"]["Enums"]["action_kind"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "action_types_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_kind: string
          changes: Json | null
          company_id: string
          id: number
          occurred_at: string
          row_id: string | null
          table_name: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_kind: string
          changes?: Json | null
          company_id: string
          id?: never
          occurred_at?: string
          row_id?: string | null
          table_name: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_kind?: string
          changes?: Json | null
          company_id?: string
          id?: never
          occurred_at?: string
          row_id?: string | null
          table_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_log_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_actions: {
        Row: {
          action_type_key: string
          actor_id: string | null
          actor_kind: string
          company_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          draft: Json | null
          error: string | null
          id: string
          input: Json | null
          record_refs: Json | null
          result: Json | null
          run_id: string | null
          status: Database["public"]["Enums"]["action_status"]
        }
        Insert: {
          action_type_key: string
          actor_id?: string | null
          actor_kind: string
          company_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          draft?: Json | null
          error?: string | null
          id?: string
          input?: Json | null
          record_refs?: Json | null
          result?: Json | null
          run_id?: string | null
          status: Database["public"]["Enums"]["action_status"]
        }
        Update: {
          action_type_key?: string
          actor_id?: string | null
          actor_kind?: string
          company_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          draft?: Json | null
          error?: string | null
          id?: string
          input?: Json | null
          record_refs?: Json | null
          result?: Json | null
          run_id?: string | null
          status?: Database["public"]["Enums"]["action_status"]
        }
        Relationships: [
          {
            foreignKeyName: "agent_actions_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_actions_company_id_action_type_key_fkey"
            columns: ["company_id", "action_type_key"]
            isOneToOne: false
            referencedRelation: "action_types"
            referencedColumns: ["company_id", "key"]
          },
          {
            foreignKeyName: "agent_actions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_actions_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_actions_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "agent_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_events: {
        Row: {
          company_id: string
          id: number
          job_id: string | null
          kind: string
          occurred_at: string
          org_id: string | null
          payload: Json
          processed_at: string | null
          run_id: string | null
        }
        Insert: {
          company_id: string
          id?: never
          job_id?: string | null
          kind: string
          occurred_at?: string
          org_id?: string | null
          payload?: Json
          processed_at?: string | null
          run_id?: string | null
        }
        Update: {
          company_id?: string
          id?: never
          job_id?: string | null
          kind?: string
          occurred_at?: string
          org_id?: string | null
          payload?: Json
          processed_at?: string | null
          run_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_events_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_events_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_events_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_events_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "agent_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_pauses: {
        Row: {
          action_type_key: string | null
          company_id: string
          id: string
          lifted_at: string | null
          lifted_by: string | null
          paused_at: string
          paused_by: string | null
          reason: string | null
        }
        Insert: {
          action_type_key?: string | null
          company_id: string
          id?: string
          lifted_at?: string | null
          lifted_by?: string | null
          paused_at?: string
          paused_by?: string | null
          reason?: string | null
        }
        Update: {
          action_type_key?: string | null
          company_id?: string
          id?: string
          lifted_at?: string | null
          lifted_by?: string | null
          paused_at?: string
          paused_by?: string | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_pauses_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_pauses_lifted_by_fkey"
            columns: ["lifted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_pauses_paused_by_fkey"
            columns: ["paused_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_runs: {
        Row: {
          company_id: string
          cost_usd: number
          error: string | null
          finished_at: string | null
          id: string
          input: Json | null
          input_tokens: number
          model: string | null
          output: Json | null
          output_tokens: number
          started_at: string
          status: string
          tool_calls: number
          trigger: string
        }
        Insert: {
          company_id: string
          cost_usd?: number
          error?: string | null
          finished_at?: string | null
          id?: string
          input?: Json | null
          input_tokens?: number
          model?: string | null
          output?: Json | null
          output_tokens?: number
          started_at?: string
          status?: string
          tool_calls?: number
          trigger: string
        }
        Update: {
          company_id?: string
          cost_usd?: number
          error?: string | null
          finished_at?: string | null
          id?: string
          input?: Json | null
          input_tokens?: number
          model?: string | null
          output?: Json | null
          output_tokens?: number
          started_at?: string
          status?: string
          tool_calls?: number
          trigger?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_runs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      agreement_signatures: {
        Row: {
          company_id: string
          id: string
          initials: Json
          ip_address: unknown
          job_id: string
          pdf_path: string | null
          signed_at: string
          signer_email: string
          signer_name: string
          signer_profile_id: string | null
          user_agent: string | null
          version_id: string
        }
        Insert: {
          company_id: string
          id?: string
          initials?: Json
          ip_address?: unknown
          job_id: string
          pdf_path?: string | null
          signed_at?: string
          signer_email: string
          signer_name: string
          signer_profile_id?: string | null
          user_agent?: string | null
          version_id: string
        }
        Update: {
          company_id?: string
          id?: string
          initials?: Json
          ip_address?: unknown
          job_id?: string
          pdf_path?: string | null
          signed_at?: string
          signer_email?: string
          signer_name?: string
          signer_profile_id?: string | null
          user_agent?: string | null
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agreement_signatures_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agreement_signatures_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agreement_signatures_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agreement_signatures_signer_profile_id_fkey"
            columns: ["signer_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agreement_signatures_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "agreement_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      agreement_versions: {
        Row: {
          activated_at: string | null
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          sections: Json
          status: string
          title: string
          updated_at: string
          version: number
        }
        Insert: {
          activated_at?: string | null
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          sections?: Json
          status?: string
          title: string
          updated_at?: string
          version: number
        }
        Update: {
          activated_at?: string | null
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          sections?: Json
          status?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "agreement_versions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agreement_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      camera_bodies: {
        Row: {
          active: boolean
          company_id: string
          created_at: string
          id: string
          kit_id: string | null
          letter: string | null
          model: string | null
          notes: string | null
          serial: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          company_id: string
          created_at?: string
          id?: string
          kit_id?: string | null
          letter?: string | null
          model?: string | null
          notes?: string | null
          serial: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          company_id?: string
          created_at?: string
          id?: string
          kit_id?: string | null
          letter?: string | null
          model?: string | null
          notes?: string | null
          serial?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "camera_bodies_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camera_bodies_kit_id_fkey"
            columns: ["kit_id"]
            isOneToOne: false
            referencedRelation: "kits"
            referencedColumns: ["id"]
          },
        ]
      }
      captura_galleries: {
        Row: {
          company_id: string
          first_order_on: string | null
          gallery_id: number
          last_order_on: string | null
          refreshed_at: string | null
          title: string | null
          updated_at: string
        }
        Insert: {
          company_id: string
          first_order_on?: string | null
          gallery_id: number
          last_order_on?: string | null
          refreshed_at?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          company_id?: string
          first_order_on?: string | null
          gallery_id?: number
          last_order_on?: string | null
          refreshed_at?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "captura_galleries_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      captura_order_sync: {
        Row: {
          company_id: string
          history_done: boolean
          last_counts: Json
          last_error: string | null
          last_run_at: string | null
          next_from: string | null
          next_start: number
        }
        Insert: {
          company_id: string
          history_done?: boolean
          last_counts?: Json
          last_error?: string | null
          last_run_at?: string | null
          next_from?: string | null
          next_start?: number
        }
        Update: {
          company_id?: string
          history_done?: boolean
          last_counts?: Json
          last_error?: string | null
          last_run_at?: string | null
          next_from?: string | null
          next_start?: number
        }
        Relationships: [
          {
            foreignKeyName: "captura_order_sync_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      captura_orders: {
        Row: {
          background_fee: number | null
          buyer_key: string | null
          company_id: string
          delivery: string
          discount: number | null
          fees: number | null
          fulfillment: string
          gallery_id: number | null
          handling: number | null
          lab_fees: number | null
          lab_order_ids: string[]
          net_pay: number | null
          order_date: string
          order_id: number
          order_type: string
          ordered_at: string
          pay_date: string | null
          payment_status: string | null
          refunded: number | null
          shipping: number | null
          status: string
          subject_ids: string[]
          subtotal: number | null
          synced_at: string
          tax: number | null
          total: number | null
        }
        Insert: {
          background_fee?: number | null
          buyer_key?: string | null
          company_id: string
          delivery?: string
          discount?: number | null
          fees?: number | null
          fulfillment?: string
          gallery_id?: number | null
          handling?: number | null
          lab_fees?: number | null
          lab_order_ids?: string[]
          net_pay?: number | null
          order_date: string
          order_id: number
          order_type?: string
          ordered_at: string
          pay_date?: string | null
          payment_status?: string | null
          refunded?: number | null
          shipping?: number | null
          status?: string
          subject_ids?: string[]
          subtotal?: number | null
          synced_at?: string
          tax?: number | null
          total?: number | null
        }
        Update: {
          background_fee?: number | null
          buyer_key?: string | null
          company_id?: string
          delivery?: string
          discount?: number | null
          fees?: number | null
          fulfillment?: string
          gallery_id?: number | null
          handling?: number | null
          lab_fees?: number | null
          lab_order_ids?: string[]
          net_pay?: number | null
          order_date?: string
          order_id?: number
          order_type?: string
          ordered_at?: string
          pay_date?: string | null
          payment_status?: string | null
          refunded?: number | null
          shipping?: number | null
          status?: string
          subject_ids?: string[]
          subtotal?: number | null
          synced_at?: string
          tax?: number | null
          total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "captura_orders_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      chase_replies: {
        Row: {
          candidate_job_ids: string[]
          company_id: string
          conversation_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          file_attempts: number
          file_status: string
          filed_count: number
          from_address: string
          id: string
          job_id: string | null
          message_id: string
          promised_date: string | null
          promised_quote: string | null
          read_attempts: number
          read_status: string
          received_at: string
          suggestion: string
        }
        Insert: {
          candidate_job_ids?: string[]
          company_id: string
          conversation_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          file_attempts?: number
          file_status?: string
          filed_count?: number
          from_address: string
          id?: string
          job_id?: string | null
          message_id: string
          promised_date?: string | null
          promised_quote?: string | null
          read_attempts?: number
          read_status?: string
          received_at: string
          suggestion?: string
        }
        Update: {
          candidate_job_ids?: string[]
          company_id?: string
          conversation_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          file_attempts?: number
          file_status?: string
          filed_count?: number
          from_address?: string
          id?: string
          job_id?: string | null
          message_id?: string
          promised_date?: string | null
          promised_quote?: string | null
          read_attempts?: number
          read_status?: string
          received_at?: string
          suggestion?: string
        }
        Relationships: [
          {
            foreignKeyName: "chase_replies_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chase_replies_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "support_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chase_replies_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "support_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      clock_log: {
        Row: {
          action_id: string | null
          company_id: string
          created_at: string
          id: string
          job_id: string | null
          key: string
          kind: string
          missing: string[] | null
          outcome: string
          run_on: string
        }
        Insert: {
          action_id?: string | null
          company_id: string
          created_at?: string
          id?: string
          job_id?: string | null
          key: string
          kind: string
          missing?: string[] | null
          outcome: string
          run_on: string
        }
        Update: {
          action_id?: string | null
          company_id?: string
          created_at?: string
          id?: string
          job_id?: string | null
          key?: string
          kind?: string
          missing?: string[] | null
          outcome?: string
          run_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "clock_log_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "agent_actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clock_log_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clock_log_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clock_log_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      comp_proof_items: {
        Row: {
          company_id: string
          file_name: string
          id: string
          job_id: string
          note: string | null
          path: string | null
          position: number
          proof_id: string
          roster: Json
          team_id: string | null
          team_name: string
        }
        Insert: {
          company_id: string
          file_name: string
          id?: string
          job_id: string
          note?: string | null
          path?: string | null
          position?: number
          proof_id: string
          roster?: Json
          team_id?: string | null
          team_name: string
        }
        Update: {
          company_id?: string
          file_name?: string
          id?: string
          job_id?: string
          note?: string | null
          path?: string | null
          position?: number
          proof_id?: string
          roster?: Json
          team_id?: string | null
          team_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "comp_proof_items_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comp_proof_items_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comp_proof_items_proof_id_fkey"
            columns: ["proof_id"]
            isOneToOne: false
            referencedRelation: "comp_proofs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comp_proof_items_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "job_comp_teams"
            referencedColumns: ["id"]
          },
        ]
      }
      comp_proofs: {
        Row: {
          company_id: string
          conversation_id: string | null
          decided_at: string | null
          decision: string | null
          decision_note: string | null
          emailed_test: boolean
          expires_at: string
          first_opened_at: string | null
          id: string
          job_id: string
          last_opened_at: string | null
          message: string | null
          recipient_email: string
          recipient_name: string | null
          revoked_at: string | null
          revoked_by: string | null
          sent_at: string
          sent_by: string | null
          token_hash: string
        }
        Insert: {
          company_id: string
          conversation_id?: string | null
          decided_at?: string | null
          decision?: string | null
          decision_note?: string | null
          emailed_test?: boolean
          expires_at: string
          first_opened_at?: string | null
          id?: string
          job_id: string
          last_opened_at?: string | null
          message?: string | null
          recipient_email: string
          recipient_name?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          sent_at?: string
          sent_by?: string | null
          token_hash: string
        }
        Update: {
          company_id?: string
          conversation_id?: string | null
          decided_at?: string | null
          decision?: string | null
          decision_note?: string | null
          emailed_test?: boolean
          expires_at?: string
          first_opened_at?: string | null
          id?: string
          job_id?: string
          last_opened_at?: string | null
          message?: string | null
          recipient_email?: string
          recipient_name?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          sent_at?: string
          sent_by?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "comp_proofs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comp_proofs_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "support_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comp_proofs_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comp_proofs_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comp_proofs_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          created_at: string
          id: string
          name: string
          slug: string
          time_zone: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          slug: string
          time_zone?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          slug?: string
          time_zone?: string
          updated_at?: string
        }
        Relationships: []
      }
      contacts: {
        Row: {
          active_state: string | null
          company_id: string
          created_at: string
          email: string | null
          full_name: string
          id: string
          merged_notion_page_ids: string[]
          notes: string | null
          notion_page_id: string | null
          phone: string | null
          preferred_channel: string | null
          role_title: string | null
          updated_at: string
          years_active: number[]
        }
        Insert: {
          active_state?: string | null
          company_id: string
          created_at?: string
          email?: string | null
          full_name: string
          id?: string
          merged_notion_page_ids?: string[]
          notes?: string | null
          notion_page_id?: string | null
          phone?: string | null
          preferred_channel?: string | null
          role_title?: string | null
          updated_at?: string
          years_active?: number[]
        }
        Update: {
          active_state?: string | null
          company_id?: string
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          merged_notion_page_ids?: string[]
          notes?: string | null
          notion_page_id?: string | null
          phone?: string | null
          preferred_channel?: string | null
          role_title?: string | null
          updated_at?: string
          years_active?: number[]
        }
        Relationships: [
          {
            foreignKeyName: "contacts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      copy_blocks: {
        Row: {
          body: string
          company_id: string
          created_at: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          body: string
          company_id: string
          created_at?: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          body?: string
          company_id?: string
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "copy_blocks_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      crew_members: {
        Row: {
          active: boolean
          city: string | null
          company_id: string
          created_at: string
          email: string | null
          full_name: string
          id: string
          level: number | null
          login_invite_test: boolean
          login_invited_at: string | null
          login_invited_by: string | null
          notes: string | null
          notion_page_id: string | null
          phone: string | null
          photo_path: string | null
          positions: string[]
          profile_id: string | null
          state: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          city?: string | null
          company_id: string
          created_at?: string
          email?: string | null
          full_name: string
          id?: string
          level?: number | null
          login_invite_test?: boolean
          login_invited_at?: string | null
          login_invited_by?: string | null
          notes?: string | null
          notion_page_id?: string | null
          phone?: string | null
          photo_path?: string | null
          positions?: string[]
          profile_id?: string | null
          state?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          city?: string | null
          company_id?: string
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          level?: number | null
          login_invite_test?: boolean
          login_invited_at?: string | null
          login_invited_by?: string | null
          notes?: string | null
          notion_page_id?: string | null
          phone?: string | null
          photo_path?: string | null
          positions?: string[]
          profile_id?: string | null
          state?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crew_members_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crew_members_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crew_private: {
        Row: {
          address: string | null
          company_id: string
          crew_member_id: string
          emergency_name: string | null
          emergency_phone: string | null
          self_updated_at: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          company_id: string
          crew_member_id: string
          emergency_name?: string | null
          emergency_phone?: string | null
          self_updated_at?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          company_id?: string
          crew_member_id?: string
          emergency_name?: string | null
          emergency_phone?: string | null
          self_updated_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crew_homes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crew_homes_crew_member_id_fkey"
            columns: ["crew_member_id"]
            isOneToOne: true
            referencedRelation: "crew_members"
            referencedColumns: ["id"]
          },
        ]
      }
      crew_signin_mail: {
        Row: {
          company_id: string
          created_at: string
          crew_member_id: string
          expires_at: string | null
          id: string
          kind: string
          token_hash: string | null
          used_at: string | null
          wrong_tries: number
        }
        Insert: {
          company_id: string
          created_at?: string
          crew_member_id: string
          expires_at?: string | null
          id?: string
          kind: string
          token_hash?: string | null
          used_at?: string | null
          wrong_tries?: number
        }
        Update: {
          company_id?: string
          created_at?: string
          crew_member_id?: string
          expires_at?: string | null
          id?: string
          kind?: string
          token_hash?: string | null
          used_at?: string | null
          wrong_tries?: number
        }
        Relationships: [
          {
            foreignKeyName: "crew_signin_mail_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crew_signin_mail_crew_member_id_fkey"
            columns: ["crew_member_id"]
            isOneToOne: false
            referencedRelation: "crew_members"
            referencedColumns: ["id"]
          },
        ]
      }
      date_changes: {
        Row: {
          company_id: string
          created_at: string
          decided_by: string | null
          from_date: string
          id: string
          job_id: string
          kind: string
          notice_id: string | null
          photo_day_id: string
          reason: string
          to_date: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          decided_by?: string | null
          from_date: string
          id?: string
          job_id: string
          kind: string
          notice_id?: string | null
          photo_day_id: string
          reason: string
          to_date?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          decided_by?: string | null
          from_date?: string
          id?: string
          job_id?: string
          kind?: string
          notice_id?: string | null
          photo_day_id?: string
          reason?: string
          to_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "date_changes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "date_changes_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "date_changes_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "date_changes_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "date_changes_notice_id_fkey"
            columns: ["notice_id"]
            isOneToOne: false
            referencedRelation: "agent_actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "date_changes_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: false
            referencedRelation: "photo_day_readiness"
            referencedColumns: ["photo_day_id"]
          },
          {
            foreignKeyName: "date_changes_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: false
            referencedRelation: "photo_days"
            referencedColumns: ["id"]
          },
        ]
      }
      date_holds: {
        Row: {
          company_id: string
          confirmed_at: string | null
          created_at: string
          expires_on: string
          extended_by: string | null
          held_on: string
          id: string
          job_id: string
          offer_id: string | null
          photo_day_id: string
          released_at: string | null
          released_reason: string | null
          reminder_sent_at: string | null
          status: string
          updated_at: string
        }
        Insert: {
          company_id: string
          confirmed_at?: string | null
          created_at?: string
          expires_on: string
          extended_by?: string | null
          held_on?: string
          id?: string
          job_id: string
          offer_id?: string | null
          photo_day_id: string
          released_at?: string | null
          released_reason?: string | null
          reminder_sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          confirmed_at?: string | null
          created_at?: string
          expires_on?: string
          extended_by?: string | null
          held_on?: string
          id?: string
          job_id?: string
          offer_id?: string | null
          photo_day_id?: string
          released_at?: string | null
          released_reason?: string | null
          reminder_sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "date_holds_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "date_holds_extended_by_fkey"
            columns: ["extended_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "date_holds_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "date_holds_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "date_holds_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "season_offers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "date_holds_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: true
            referencedRelation: "photo_day_readiness"
            referencedColumns: ["photo_day_id"]
          },
          {
            foreignKeyName: "date_holds_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: true
            referencedRelation: "photo_days"
            referencedColumns: ["id"]
          },
        ]
      }
      day_pages: {
        Row: {
          company_id: string
          created_at: string
          job_id: string
          note: string | null
          published: boolean
          published_at: string | null
          show_team_times: boolean
          slug: string
          updated_at: string
          updated_by: string | null
          what_to_bring: string | null
          what_to_wear: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          job_id: string
          note?: string | null
          published?: boolean
          published_at?: string | null
          show_team_times?: boolean
          slug: string
          updated_at?: string
          updated_by?: string | null
          what_to_bring?: string | null
          what_to_wear?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          job_id?: string
          note?: string | null
          published?: boolean
          published_at?: string | null
          show_team_times?: boolean
          slug?: string
          updated_at?: string
          updated_by?: string | null
          what_to_bring?: string | null
          what_to_wear?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "day_pages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "day_pages_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "day_pages_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "day_pages_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      eval_cases: {
        Row: {
          active: boolean
          company_id: string
          created_at: string
          created_by: string | null
          expected: Json
          id: string
          input: Json
          kind: string
          source_conversation_id: string | null
          tags: string[]
          title: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          company_id: string
          created_at?: string
          created_by?: string | null
          expected?: Json
          id?: string
          input: Json
          kind?: string
          source_conversation_id?: string | null
          tags?: string[]
          title: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          company_id?: string
          created_at?: string
          created_by?: string | null
          expected?: Json
          id?: string
          input?: Json
          kind?: string
          source_conversation_id?: string | null
          tags?: string[]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "eval_cases_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eval_cases_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eval_cases_source_conversation_id_fkey"
            columns: ["source_conversation_id"]
            isOneToOne: false
            referencedRelation: "support_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      eval_runs: {
        Row: {
          case_ids: string[]
          company_id: string
          cost_usd: number
          failed: number
          finished_at: string | null
          id: string
          judge_model: string
          kind: string
          model: string
          note: string | null
          passed: number
          results: Json
          started_at: string
          started_by: string | null
          status: string
        }
        Insert: {
          case_ids?: string[]
          company_id: string
          cost_usd?: number
          failed?: number
          finished_at?: string | null
          id?: string
          judge_model: string
          kind?: string
          model: string
          note?: string | null
          passed?: number
          results?: Json
          started_at?: string
          started_by?: string | null
          status?: string
        }
        Update: {
          case_ids?: string[]
          company_id?: string
          cost_usd?: number
          failed?: number
          finished_at?: string | null
          id?: string
          judge_model?: string
          kind?: string
          model?: string
          note?: string | null
          passed?: number
          results?: Json
          started_at?: string
          started_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "eval_runs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eval_runs_started_by_fkey"
            columns: ["started_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      helper_devices: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          last_report: Json | null
          last_seen_at: string | null
          last_version: string | null
          name: string
          nas_checked_at: string | null
          nas_mounted: boolean | null
          revoked_at: string | null
          token_hash: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          last_report?: Json | null
          last_seen_at?: string | null
          last_version?: string | null
          name: string
          nas_checked_at?: string | null
          nas_mounted?: boolean | null
          revoked_at?: string | null
          token_hash: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          last_report?: Json | null
          last_seen_at?: string | null
          last_version?: string | null
          name?: string
          nas_checked_at?: string | null
          nas_mounted?: boolean | null
          revoked_at?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "helper_devices_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "helper_devices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      helper_run_requests: {
        Row: {
          company_id: string
          device_id: string | null
          finished_at: string | null
          id: string
          job_id: string
          requested_at: string
          requested_by: string | null
          started_at: string | null
          state: string
          summary: string | null
        }
        Insert: {
          company_id: string
          device_id?: string | null
          finished_at?: string | null
          id?: string
          job_id: string
          requested_at?: string
          requested_by?: string | null
          started_at?: string | null
          state?: string
          summary?: string | null
        }
        Update: {
          company_id?: string
          device_id?: string | null
          finished_at?: string | null
          id?: string
          job_id?: string
          requested_at?: string
          requested_by?: string | null
          started_at?: string | null
          state?: string
          summary?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "helper_run_requests_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "helper_run_requests_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "helper_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "helper_run_requests_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "helper_run_requests_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "helper_run_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_status: {
        Row: {
          company_id: string
          details: Json | null
          enabled: boolean
          integration: string
          last_error: string | null
          last_error_at: string | null
          last_success_at: string | null
          next_run_at: string | null
          updated_at: string
        }
        Insert: {
          company_id: string
          details?: Json | null
          enabled?: boolean
          integration: string
          last_error?: string | null
          last_error_at?: string | null
          last_success_at?: string | null
          next_run_at?: string | null
          updated_at?: string
        }
        Update: {
          company_id?: string
          details?: Json | null
          enabled?: boolean
          integration?: string
          last_error?: string | null
          last_error_at?: string | null
          last_success_at?: string | null
          next_run_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "integration_status_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      job_contacts: {
        Row: {
          company_id: string
          contact_id: string
          gets_email: boolean
          is_primary: boolean
          job_id: string
          role: string
        }
        Insert: {
          company_id: string
          contact_id: string
          gets_email?: boolean
          is_primary?: boolean
          job_id: string
          role?: string
        }
        Update: {
          company_id?: string
          contact_id?: string
          gets_email?: boolean
          is_primary?: boolean
          job_id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_contacts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_contacts_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_contacts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_contacts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_coordinators: {
        Row: {
          added_at: string
          company_id: string
          job_id: string
          profile_id: string
        }
        Insert: {
          added_at?: string
          company_id: string
          job_id: string
          profile_id: string
        }
        Update: {
          added_at?: string
          company_id?: string
          job_id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_coordinators_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_coordinators_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_coordinators_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_coordinators_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_folder_evidence: {
        Row: {
          company_id: string
          device_id: string | null
          folder: string
          folder_created_at: string | null
          import_done_at: string | null
          import_exists: boolean
          import_images: number
          import_images_max: number
          import_parts: Json
          job_id: string
          nas_final_images: number | null
          nas_parts: Json | null
          nas_session_exists: boolean | null
          nas_session_images: number | null
          reported_at: string
          session_exists: boolean
          session_images: number
          session_images_max: number
          upload_done_at: string | null
          upload_exists: boolean | null
          upload_images: number | null
          upload_receipt: boolean | null
        }
        Insert: {
          company_id: string
          device_id?: string | null
          folder: string
          folder_created_at?: string | null
          import_done_at?: string | null
          import_exists?: boolean
          import_images?: number
          import_images_max?: number
          import_parts?: Json
          job_id: string
          nas_final_images?: number | null
          nas_parts?: Json | null
          nas_session_exists?: boolean | null
          nas_session_images?: number | null
          reported_at?: string
          session_exists?: boolean
          session_images?: number
          session_images_max?: number
          upload_done_at?: string | null
          upload_exists?: boolean | null
          upload_images?: number | null
          upload_receipt?: boolean | null
        }
        Update: {
          company_id?: string
          device_id?: string | null
          folder?: string
          folder_created_at?: string | null
          import_done_at?: string | null
          import_exists?: boolean
          import_images?: number
          import_images_max?: number
          import_parts?: Json
          job_id?: string
          nas_final_images?: number | null
          nas_parts?: Json | null
          nas_session_exists?: boolean | null
          nas_session_images?: number | null
          reported_at?: string
          session_exists?: boolean
          session_images?: number
          session_images_max?: number
          upload_done_at?: string | null
          upload_exists?: boolean | null
          upload_images?: number | null
          upload_receipt?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "job_folder_evidence_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_folder_evidence_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "helper_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_folder_evidence_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_folder_evidence_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_links: {
        Row: {
          captura_gallery_id: number | null
          company_id: string
          drive_folder_url: string | null
          job_id: string
          notion_page_url: string | null
          online_shop_url: string | null
          updated_at: string
        }
        Insert: {
          captura_gallery_id?: number | null
          company_id: string
          drive_folder_url?: string | null
          job_id: string
          notion_page_url?: string | null
          online_shop_url?: string | null
          updated_at?: string
        }
        Update: {
          captura_gallery_id?: number | null
          company_id?: string
          drive_folder_url?: string | null
          job_id?: string
          notion_page_url?: string | null
          online_shop_url?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_links_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_links_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_links_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_messages: {
        Row: {
          author_id: string | null
          author_kind: string
          body: string
          company_id: string
          created_at: string
          id: string
          internal: boolean
          job_id: string
        }
        Insert: {
          author_id?: string | null
          author_kind: string
          body: string
          company_id: string
          created_at?: string
          id?: string
          internal?: boolean
          job_id: string
        }
        Update: {
          author_id?: string | null
          author_kind?: string
          body?: string
          company_id?: string
          created_at?: string
          id?: string
          internal?: boolean
          job_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_messages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_messages_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_messages_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_notes: {
        Row: {
          author_id: string | null
          body: string
          company_id: string
          created_at: string
          id: string
          job_id: string
        }
        Insert: {
          author_id?: string | null
          body: string
          company_id: string
          created_at?: string
          id?: string
          job_id: string
        }
        Update: {
          author_id?: string | null
          body?: string
          company_id?: string
          created_at?: string
          id?: string
          job_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_notes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_notes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_notes_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_notes_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_obligations: {
        Row: {
          amount: number | null
          amount_edited: boolean
          basis: string | null
          closed_at: string | null
          closed_by: string | null
          closed_note: string | null
          company_id: string
          computed: Json | null
          created_at: string
          created_by: string | null
          direction: string
          due_on: string | null
          id: string
          job_id: string
          kind: string
          org_id: string | null
          owner_id: string | null
          quickbooks_ref: string | null
          status: string
          term_key: string | null
          title: string
          updated_at: string
        }
        Insert: {
          amount?: number | null
          amount_edited?: boolean
          basis?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closed_note?: string | null
          company_id: string
          computed?: Json | null
          created_at?: string
          created_by?: string | null
          direction?: string
          due_on?: string | null
          id?: string
          job_id: string
          kind: string
          org_id?: string | null
          owner_id?: string | null
          quickbooks_ref?: string | null
          status?: string
          term_key?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          amount?: number | null
          amount_edited?: boolean
          basis?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closed_note?: string | null
          company_id?: string
          computed?: Json | null
          created_at?: string
          created_by?: string | null
          direction?: string
          due_on?: string | null
          id?: string
          job_id?: string
          kind?: string
          org_id?: string | null
          owner_id?: string | null
          quickbooks_ref?: string | null
          status?: string
          term_key?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_obligations_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_obligations_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_obligations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_obligations_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_obligations_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_obligations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_obligations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_qa_findings: {
        Row: {
          company_id: string
          created_at: string
          detail: string
          id: string
          job_id: string
          kind: string
          resolved_at: string | null
          resolved_by: string | null
          severity: string
          source: string
          team: string
        }
        Insert: {
          company_id: string
          created_at?: string
          detail: string
          id?: string
          job_id: string
          kind: string
          resolved_at?: string | null
          resolved_by?: string | null
          severity: string
          source?: string
          team?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          detail?: string
          id?: string
          job_id?: string
          kind?: string
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
          source?: string
          team?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_qa_findings_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_qa_findings_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_qa_findings_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_qa_findings_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_comp_boards: {
        Row: {
          captura_at: string | null
          captura_problem: string | null
          company_id: string
          device_id: string | null
          folder: string | null
          folder_at: string | null
          job_id: string
          unmatched: Json
        }
        Insert: {
          captura_at?: string | null
          captura_problem?: string | null
          company_id: string
          device_id?: string | null
          folder?: string | null
          folder_at?: string | null
          job_id: string
          unmatched?: Json
        }
        Update: {
          captura_at?: string | null
          captura_problem?: string | null
          company_id?: string
          device_id?: string | null
          folder?: string | null
          folder_at?: string | null
          job_id?: string
          unmatched?: Json
        }
        Relationships: [
          {
            foreignKeyName: "job_comp_boards_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_comp_boards_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "helper_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_comp_boards_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_comp_images: {
        Row: {
          bytes: number
          company_id: string
          id: string
          job_id: string
          name: string
          path: string
          saved_at: string
          uploaded_at: string
        }
        Insert: {
          bytes: number
          company_id: string
          id?: string
          job_id: string
          name: string
          path: string
          saved_at: string
          uploaded_at?: string
        }
        Update: {
          bytes?: number
          company_id?: string
          id?: string
          job_id?: string
          name?: string
          path?: string
          saved_at?: string
          uploaded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_comp_images_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_comp_images_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_comp_teams: {
        Row: {
          captura_group: string | null
          coaches: number | null
          company_id: string
          created_at: string
          cutouts: number | null
          done_at: string | null
          done_by: string | null
          duplicates: Json
          expected: number | null
          files: Json
          graphic_name: string | null
          id: string
          in_captura: boolean
          job_id: string
          name: string
          no_pose: Json
          notes: string | null
          players: number | null
          sponsors: string | null
          team_id: string | null
        }
        Insert: {
          captura_group?: string | null
          coaches?: number | null
          company_id: string
          created_at?: string
          cutouts?: number | null
          done_at?: string | null
          done_by?: string | null
          duplicates?: Json
          expected?: number | null
          files?: Json
          graphic_name?: string | null
          id?: string
          in_captura?: boolean
          job_id: string
          name: string
          no_pose?: Json
          notes?: string | null
          players?: number | null
          sponsors?: string | null
          team_id?: string | null
        }
        Update: {
          captura_group?: string | null
          coaches?: number | null
          company_id?: string
          created_at?: string
          cutouts?: number | null
          done_at?: string | null
          done_by?: string | null
          duplicates?: Json
          expected?: number | null
          files?: Json
          graphic_name?: string | null
          id?: string
          in_captura?: boolean
          job_id?: string
          name?: string
          no_pose?: Json
          notes?: string | null
          players?: number | null
          sponsors?: string | null
          team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_comp_teams_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_comp_teams_done_by_fkey"
            columns: ["done_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_comp_teams_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_team_qa: {
        Row: {
          checked_at: string
          company_id: string
          cutouts: number
          device_id: string | null
          folder: string
          job_id: string
          renamed: number
          sheets: number | null
          sheets_problem: string | null
          teams: number
        }
        Insert: {
          checked_at?: string
          company_id: string
          cutouts?: number
          device_id?: string | null
          folder: string
          job_id: string
          renamed?: number
          sheets?: number | null
          sheets_problem?: string | null
          teams?: number
        }
        Update: {
          checked_at?: string
          company_id?: string
          cutouts?: number
          device_id?: string | null
          folder?: string
          job_id?: string
          renamed?: number
          sheets?: number | null
          sheets_problem?: string | null
          teams?: number
        }
        Relationships: [
          {
            foreignKeyName: "job_team_qa_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_team_qa_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "helper_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_team_qa_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_team_qa_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          chase_snoozed_at: string | null
          chase_snoozed_by: string | null
          chase_snoozed_until: string | null
          closed_out_at: string | null
          company_id: string
          coupon: string | null
          coupon_expires_on: string | null
          created_at: string
          delivered_at: string | null
          delivery_method: Database["public"]["Enums"]["delivery_method"] | null
          expected_subjects: number | null
          expected_teams: number | null
          gallery_live_at: string | null
          gallery_live_by: string | null
          id: string
          imported_planning_stage: string | null
          job_type: string
          lab: string | null
          name: string
          nas_folder: string | null
          notes: string | null
          notion_page_id: string | null
          order_deadline: string | null
          org_id: string | null
          posing_gallery_id: string | null
          posing_off: boolean
          production_stage:
            | Database["public"]["Enums"]["production_stage"]
            | null
          production_stage_since: string | null
          production_started_at: string | null
          program: string
          promo: string | null
          sale_mode: string
          sponsors: boolean | null
          sports: string[]
          status: Database["public"]["Enums"]["job_status"]
          team_photo_type: string | null
          updated_at: string
          venue: string
        }
        Insert: {
          chase_snoozed_at?: string | null
          chase_snoozed_by?: string | null
          chase_snoozed_until?: string | null
          closed_out_at?: string | null
          company_id: string
          coupon?: string | null
          coupon_expires_on?: string | null
          created_at?: string
          delivered_at?: string | null
          delivery_method?:
            | Database["public"]["Enums"]["delivery_method"]
            | null
          expected_subjects?: number | null
          expected_teams?: number | null
          gallery_live_at?: string | null
          gallery_live_by?: string | null
          id?: string
          imported_planning_stage?: string | null
          job_type?: string
          lab?: string | null
          name: string
          nas_folder?: string | null
          notes?: string | null
          notion_page_id?: string | null
          order_deadline?: string | null
          org_id?: string | null
          posing_gallery_id?: string | null
          posing_off?: boolean
          production_stage?:
            | Database["public"]["Enums"]["production_stage"]
            | null
          production_stage_since?: string | null
          production_started_at?: string | null
          program?: string
          promo?: string | null
          sale_mode?: string
          sponsors?: boolean | null
          sports?: string[]
          status?: Database["public"]["Enums"]["job_status"]
          team_photo_type?: string | null
          updated_at?: string
          venue?: string
        }
        Update: {
          chase_snoozed_at?: string | null
          chase_snoozed_by?: string | null
          chase_snoozed_until?: string | null
          closed_out_at?: string | null
          company_id?: string
          coupon?: string | null
          coupon_expires_on?: string | null
          created_at?: string
          delivered_at?: string | null
          delivery_method?:
            | Database["public"]["Enums"]["delivery_method"]
            | null
          expected_subjects?: number | null
          expected_teams?: number | null
          gallery_live_at?: string | null
          gallery_live_by?: string | null
          id?: string
          imported_planning_stage?: string | null
          job_type?: string
          lab?: string | null
          name?: string
          nas_folder?: string | null
          notes?: string | null
          notion_page_id?: string | null
          order_deadline?: string | null
          org_id?: string | null
          posing_gallery_id?: string | null
          posing_off?: boolean
          production_stage?:
            | Database["public"]["Enums"]["production_stage"]
            | null
          production_stage_since?: string | null
          production_started_at?: string | null
          program?: string
          promo?: string | null
          sale_mode?: string
          sponsors?: boolean | null
          sports?: string[]
          status?: Database["public"]["Enums"]["job_status"]
          team_photo_type?: string | null
          updated_at?: string
          venue?: string
        }
        Relationships: [
          {
            foreignKeyName: "jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_gallery_live_by_fkey"
            columns: ["gallery_live_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_posing_gallery_id_fkey"
            columns: ["posing_gallery_id"]
            isOneToOne: false
            referencedRelation: "posing_galleries"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_article_versions: {
        Row: {
          article_id: string
          body: string
          company_id: string
          edited_at: string
          edited_by: string | null
          id: string
          section: string | null
          shelf: Database["public"]["Enums"]["kb_shelf"]
          status: Database["public"]["Enums"]["kb_status"]
          title: string
          version: number
        }
        Insert: {
          article_id: string
          body: string
          company_id: string
          edited_at?: string
          edited_by?: string | null
          id?: string
          section?: string | null
          shelf: Database["public"]["Enums"]["kb_shelf"]
          status: Database["public"]["Enums"]["kb_status"]
          title: string
          version: number
        }
        Update: {
          article_id?: string
          body?: string
          company_id?: string
          edited_at?: string
          edited_by?: string | null
          id?: string
          section?: string | null
          shelf?: Database["public"]["Enums"]["kb_shelf"]
          status?: Database["public"]["Enums"]["kb_status"]
          title?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "kb_article_versions_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "kb_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_article_versions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_article_versions_edited_by_fkey"
            columns: ["edited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_articles: {
        Row: {
          body: string
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          on_help_center: boolean
          position: number
          search: unknown
          section: string | null
          shelf: Database["public"]["Enums"]["kb_shelf"]
          status: Database["public"]["Enums"]["kb_status"]
          title: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        Insert: {
          body: string
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          on_help_center?: boolean
          position?: number
          search?: unknown
          section?: string | null
          shelf?: Database["public"]["Enums"]["kb_shelf"]
          status?: Database["public"]["Enums"]["kb_status"]
          title: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          body?: string
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          on_help_center?: boolean
          position?: number
          search?: unknown
          section?: string | null
          shelf?: Database["public"]["Enums"]["kb_shelf"]
          status?: Database["public"]["Enums"]["kb_status"]
          title?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "kb_articles_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_articles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_articles_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      kit_checklist_items: {
        Row: {
          active: boolean
          company_id: string
          created_at: string
          id: string
          name: string
          outdoor_only: boolean
          position: number
          section: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          company_id: string
          created_at?: string
          id?: string
          name: string
          outdoor_only?: boolean
          position?: number
          section: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          company_id?: string
          created_at?: string
          id?: string
          name?: string
          outdoor_only?: boolean
          position?: number
          section?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "kit_checklist_items_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      kit_checkouts: {
        Row: {
          back_at: string | null
          back_by: string | null
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          issues: string | null
          job_id: string
          kit_id: string
          missing: string[]
          out_at: string | null
          out_by: string | null
          photo_day_id: string
          station: number | null
          status: string
          updated_at: string
        }
        Insert: {
          back_at?: string | null
          back_by?: string | null
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          issues?: string | null
          job_id: string
          kit_id: string
          missing?: string[]
          out_at?: string | null
          out_by?: string | null
          photo_day_id: string
          station?: number | null
          status?: string
          updated_at?: string
        }
        Update: {
          back_at?: string | null
          back_by?: string | null
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          issues?: string | null
          job_id?: string
          kit_id?: string
          missing?: string[]
          out_at?: string | null
          out_by?: string | null
          photo_day_id?: string
          station?: number | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "kit_checkouts_back_by_fkey"
            columns: ["back_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kit_checkouts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kit_checkouts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kit_checkouts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kit_checkouts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kit_checkouts_kit_id_fkey"
            columns: ["kit_id"]
            isOneToOne: false
            referencedRelation: "kits"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kit_checkouts_out_by_fkey"
            columns: ["out_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kit_checkouts_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: false
            referencedRelation: "photo_day_readiness"
            referencedColumns: ["photo_day_id"]
          },
          {
            foreignKeyName: "kit_checkouts_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: false
            referencedRelation: "photo_days"
            referencedColumns: ["id"]
          },
        ]
      }
      kits: {
        Row: {
          code: string
          company_id: string
          created_at: string
          id: string
          name: string | null
          notes: string | null
          status: string
          updated_at: string
        }
        Insert: {
          code: string
          company_id: string
          created_at?: string
          id?: string
          name?: string | null
          notes?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          code?: string
          company_id?: string
          created_at?: string
          id?: string
          name?: string | null
          notes?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "kits_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      lab_invoice_items: {
        Row: {
          company_id: string
          description: string
          each_qty: number
          extended: number
          id: string
          invoice_id: string
          order_id: string | null
          org_qty: number
          position: number
          shipping: boolean
          taxed: boolean
          unit_price: number
        }
        Insert: {
          company_id: string
          description: string
          each_qty?: number
          extended?: number
          id?: string
          invoice_id: string
          order_id?: string | null
          org_qty?: number
          position: number
          shipping?: boolean
          taxed?: boolean
          unit_price?: number
        }
        Update: {
          company_id?: string
          description?: string
          each_qty?: number
          extended?: number
          id?: string
          invoice_id?: string
          order_id?: string | null
          org_qty?: number
          position?: number
          shipping?: boolean
          taxed?: boolean
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "lab_invoice_items_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lab_invoice_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "lab_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lab_invoice_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "lab_invoice_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      lab_invoice_orders: {
        Row: {
          captura_checked_at: string | null
          captura_found: boolean | null
          captura_gallery_id: number | null
          captura_order_number: string | null
          company_id: string
          customer_name: string | null
          id: string
          invoice_id: string
          job_id: string | null
          lab_order_number: string | null
          online_order_number: string | null
          order_fees: number | null
          order_lab_fees: number | null
          order_net_pay: number | null
          order_pay_date: string | null
          order_payment_status: string | null
          order_refunded: number | null
          order_shipping: number | null
          order_tax: number | null
          order_total: number | null
          position: number
          products: number
          received_date: string | null
          reference: string | null
          shipping: number
          tax: number
          total: number
        }
        Insert: {
          captura_checked_at?: string | null
          captura_found?: boolean | null
          captura_gallery_id?: number | null
          captura_order_number?: string | null
          company_id: string
          customer_name?: string | null
          id?: string
          invoice_id: string
          job_id?: string | null
          lab_order_number?: string | null
          online_order_number?: string | null
          order_fees?: number | null
          order_lab_fees?: number | null
          order_net_pay?: number | null
          order_pay_date?: string | null
          order_payment_status?: string | null
          order_refunded?: number | null
          order_shipping?: number | null
          order_tax?: number | null
          order_total?: number | null
          position: number
          products?: number
          received_date?: string | null
          reference?: string | null
          shipping?: number
          tax?: number
          total?: number
        }
        Update: {
          captura_checked_at?: string | null
          captura_found?: boolean | null
          captura_gallery_id?: number | null
          captura_order_number?: string | null
          company_id?: string
          customer_name?: string | null
          id?: string
          invoice_id?: string
          job_id?: string | null
          lab_order_number?: string | null
          online_order_number?: string | null
          order_fees?: number | null
          order_lab_fees?: number | null
          order_net_pay?: number | null
          order_pay_date?: string | null
          order_payment_status?: string | null
          order_refunded?: number | null
          order_shipping?: number | null
          order_tax?: number | null
          order_total?: number | null
          position?: number
          products?: number
          received_date?: string | null
          reference?: string | null
          shipping?: number
          tax?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "lab_invoice_orders_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lab_invoice_orders_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "lab_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lab_invoice_orders_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lab_invoice_orders_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      lab_invoice_skips: {
        Row: {
          company_id: string
          created_at: string
          file_name: string
          gmail_message_id: string
          mailbox: string
          reason: string
        }
        Insert: {
          company_id: string
          created_at?: string
          file_name?: string
          gmail_message_id: string
          mailbox: string
          reason: string
        }
        Update: {
          company_id?: string
          created_at?: string
          file_name?: string
          gmail_message_id?: string
          mailbox?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "lab_invoice_skips_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      lab_invoice_sync_state: {
        Row: {
          company_id: string
          last_error: string | null
          last_run_at: string | null
          last_synced_at: string | null
          mailbox: string
        }
        Insert: {
          company_id: string
          last_error?: string | null
          last_run_at?: string | null
          last_synced_at?: string | null
          mailbox: string
        }
        Update: {
          company_id?: string
          last_error?: string | null
          last_run_at?: string | null
          last_synced_at?: string | null
          mailbox?: string
        }
        Relationships: [
          {
            foreignKeyName: "lab_invoice_sync_state_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      lab_invoices: {
        Row: {
          balance: number | null
          check_note: string | null
          company_id: string
          created_at: string
          drive_file_id: string | null
          drive_folder: string | null
          file_name: string | null
          gmail_message_id: string | null
          id: string
          invoice_date: string
          invoice_number: string
          lab: string
          mailbox: string | null
          needs_check: boolean
          payments: number | null
          subtotal: number
          tax: number
          total: number
        }
        Insert: {
          balance?: number | null
          check_note?: string | null
          company_id: string
          created_at?: string
          drive_file_id?: string | null
          drive_folder?: string | null
          file_name?: string | null
          gmail_message_id?: string | null
          id?: string
          invoice_date: string
          invoice_number: string
          lab: string
          mailbox?: string | null
          needs_check?: boolean
          payments?: number | null
          subtotal?: number
          tax?: number
          total?: number
        }
        Update: {
          balance?: number | null
          check_note?: string | null
          company_id?: string
          created_at?: string
          drive_file_id?: string | null
          drive_folder?: string | null
          file_name?: string | null
          gmail_message_id?: string | null
          id?: string
          invoice_date?: string
          invoice_number?: string
          lab?: string
          mailbox?: string | null
          needs_check?: boolean
          payments?: number | null
          subtotal?: number
          tax?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "lab_invoices_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          company_id: string
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          heard_from: string | null
          id: string
          notes: string | null
          org_id: string | null
          org_name: string
          participants: number | null
          preferred_dates: string | null
          source: string
          sports: string[]
          status: string
          teams: number | null
          updated_at: string
        }
        Insert: {
          company_id: string
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          heard_from?: string | null
          id?: string
          notes?: string | null
          org_id?: string | null
          org_name: string
          participants?: number | null
          preferred_dates?: string | null
          source?: string
          sports?: string[]
          status?: string
          teams?: number | null
          updated_at?: string
        }
        Update: {
          company_id?: string
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          heard_from?: string | null
          id?: string
          notes?: string | null
          org_id?: string | null
          org_name?: string
          participants?: number | null
          preferred_dates?: string | null
          source?: string
          sports?: string[]
          status?: string
          teams?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "leads_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      league_notes: {
        Row: {
          author_id: string | null
          body: string
          company_id: string
          created_at: string
          id: string
          kind: string
          org_id: string
          source: string | null
        }
        Insert: {
          author_id?: string | null
          body: string
          company_id: string
          created_at?: string
          id?: string
          kind?: string
          org_id: string
          source?: string | null
        }
        Update: {
          author_id?: string | null
          body?: string
          company_id?: string
          created_at?: string
          id?: string
          kind?: string
          org_id?: string
          source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "league_notes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "league_notes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "league_notes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      makeup_bookings: {
        Row: {
          added_to_team: boolean
          cancelled_at: string | null
          cancelled_by: string | null
          case_id: string | null
          company_id: string
          created_at: string
          created_by: string | null
          date: string
          email: string | null
          email_sent: boolean
          id: string
          imported: boolean
          job_id: string | null
          kind: string
          lab_sent: boolean
          league: string | null
          minutes: number
          online_code: string | null
          order_number: number | null
          parent_name: string | null
          parent_note: string | null
          parent_reminded_on: string | null
          phone: string | null
          player: string
          reminded_on: string | null
          reminder_token_hash: string | null
          seat: number
          source: string
          staff_note: string | null
          start_time: string
          status: string
          team: string | null
          token_hash: string | null
          updated_at: string
          updated_by: string | null
          uploaded: boolean
        }
        Insert: {
          added_to_team?: boolean
          cancelled_at?: string | null
          cancelled_by?: string | null
          case_id?: string | null
          company_id: string
          created_at?: string
          created_by?: string | null
          date: string
          email?: string | null
          email_sent?: boolean
          id?: string
          imported?: boolean
          job_id?: string | null
          kind?: string
          lab_sent?: boolean
          league?: string | null
          minutes?: number
          online_code?: string | null
          order_number?: number | null
          parent_name?: string | null
          parent_note?: string | null
          parent_reminded_on?: string | null
          phone?: string | null
          player: string
          reminded_on?: string | null
          reminder_token_hash?: string | null
          seat?: number
          source?: string
          staff_note?: string | null
          start_time: string
          status?: string
          team?: string | null
          token_hash?: string | null
          updated_at?: string
          updated_by?: string | null
          uploaded?: boolean
        }
        Update: {
          added_to_team?: boolean
          cancelled_at?: string | null
          cancelled_by?: string | null
          case_id?: string | null
          company_id?: string
          created_at?: string
          created_by?: string | null
          date?: string
          email?: string | null
          email_sent?: boolean
          id?: string
          imported?: boolean
          job_id?: string | null
          kind?: string
          lab_sent?: boolean
          league?: string | null
          minutes?: number
          online_code?: string | null
          order_number?: number | null
          parent_name?: string | null
          parent_note?: string | null
          parent_reminded_on?: string | null
          phone?: string | null
          player?: string
          reminded_on?: string | null
          reminder_token_hash?: string | null
          seat?: number
          source?: string
          staff_note?: string | null
          start_time?: string
          status?: string
          team?: string | null
          token_hash?: string | null
          updated_at?: string
          updated_by?: string | null
          uploaded?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "makeup_bookings_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "prepay_photo_cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "makeup_bookings_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "makeup_bookings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "makeup_bookings_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "makeup_bookings_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "makeup_bookings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notice_mutes: {
        Row: {
          company_id: string
          created_at: string
          kind: string
          profile_id: string
        }
        Insert: {
          company_id: string
          created_at?: string
          kind: string
          profile_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          kind?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notice_mutes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notice_mutes_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notices: {
        Row: {
          company_id: string
          created_at: string
          detail: string | null
          href: string | null
          id: string
          kind: string
          profile_id: string
          read_at: string | null
          title: string
        }
        Insert: {
          company_id: string
          created_at?: string
          detail?: string | null
          href?: string | null
          id?: string
          kind: string
          profile_id: string
          read_at?: string | null
          title: string
        }
        Update: {
          company_id?: string
          created_at?: string
          detail?: string | null
          href?: string | null
          id?: string
          kind?: string
          profile_id?: string
          read_at?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "notices_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notices_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notion_changes: {
        Row: {
          company_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          field: string
          id: string
          job_id: string | null
          new_value: string | null
          notion_page_id: string
          old_value: string | null
          photo_day_id: string | null
          status: string
        }
        Insert: {
          company_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          field: string
          id?: string
          job_id?: string | null
          new_value?: string | null
          notion_page_id: string
          old_value?: string | null
          photo_day_id?: string | null
          status?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          field?: string
          id?: string
          job_id?: string | null
          new_value?: string | null
          notion_page_id?: string
          old_value?: string | null
          photo_day_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "notion_changes_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notion_changes_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: false
            referencedRelation: "photo_days"
            referencedColumns: ["id"]
          },
        ]
      }
      notion_job_rows: {
        Row: {
          company_id: string
          first_seen_at: string
          job_id: string | null
          last_seen_at: string
          missing_since: string | null
          note: string | null
          notion_page_id: string
          photo_day_id: string | null
          seen: Json | null
        }
        Insert: {
          company_id: string
          first_seen_at?: string
          job_id?: string | null
          last_seen_at?: string
          missing_since?: string | null
          note?: string | null
          notion_page_id: string
          photo_day_id?: string | null
          seen?: Json | null
        }
        Update: {
          company_id?: string
          first_seen_at?: string
          job_id?: string | null
          last_seen_at?: string
          missing_since?: string | null
          note?: string | null
          notion_page_id?: string
          photo_day_id?: string | null
          seen?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "notion_job_rows_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notion_job_rows_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: false
            referencedRelation: "photo_days"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_contacts: {
        Row: {
          company_id: string
          contact_id: string
          created_at: string
          ended_on: string | null
          id: string
          is_primary: boolean
          org_id: string
          role: string | null
          started_on: string | null
        }
        Insert: {
          company_id: string
          contact_id: string
          created_at?: string
          ended_on?: string | null
          id?: string
          is_primary?: boolean
          org_id: string
          role?: string | null
          started_on?: string | null
        }
        Update: {
          company_id?: string
          contact_id?: string
          created_at?: string
          ended_on?: string | null
          id?: string
          is_primary?: boolean
          org_id?: string
          role?: string | null
          started_on?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_contacts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_contacts_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_contacts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_logos: {
        Row: {
          company_id: string
          confirmed_at: string | null
          confirmed_by: string | null
          file_name: string
          mime_type: string
          org_id: string
          size_bytes: number
          storage_path: string
          uploaded_at: string
          uploaded_by: string | null
        }
        Insert: {
          company_id: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          file_name: string
          mime_type: string
          org_id: string
          size_bytes: number
          storage_path: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Update: {
          company_id?: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          file_name?: string
          mime_type?: string
          org_id?: string
          size_bytes?: number
          storage_path?: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_logos_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_terms: {
        Row: {
          company_id: string
          delivery_method: Database["public"]["Enums"]["delivery_method"] | null
          org_id: string
          other_terms: string | null
          parent_discount: string | null
          rebate: string | null
          services: string[]
          sponsorship: string | null
          team_photo_types: string[]
          terms_updated_by: string | null
          updated_at: string
        }
        Insert: {
          company_id: string
          delivery_method?:
            | Database["public"]["Enums"]["delivery_method"]
            | null
          org_id: string
          other_terms?: string | null
          parent_discount?: string | null
          rebate?: string | null
          services?: string[]
          sponsorship?: string | null
          team_photo_types?: string[]
          terms_updated_by?: string | null
          updated_at?: string
        }
        Update: {
          company_id?: string
          delivery_method?:
            | Database["public"]["Enums"]["delivery_method"]
            | null
          org_id?: string
          other_terms?: string | null
          parent_discount?: string | null
          rebate?: string | null
          services?: string[]
          sponsorship?: string | null
          team_photo_types?: string[]
          terms_updated_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_terms_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_terms_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_terms_terms_updated_by_fkey"
            columns: ["terms_updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          active: boolean
          address: string | null
          company_id: string
          created_at: string
          email: string | null
          history: string | null
          id: string
          name: string
          notion_page_id: string | null
          org_type: Database["public"]["Enums"]["org_type"]
          phone: string | null
          relationship: string | null
          seasons: string[]
          short_name: string | null
          size_note: string | null
          sports: string[]
          updated_at: string
          website: string | null
        }
        Insert: {
          active?: boolean
          address?: string | null
          company_id: string
          created_at?: string
          email?: string | null
          history?: string | null
          id?: string
          name: string
          notion_page_id?: string | null
          org_type?: Database["public"]["Enums"]["org_type"]
          phone?: string | null
          relationship?: string | null
          seasons?: string[]
          short_name?: string | null
          size_note?: string | null
          sports?: string[]
          updated_at?: string
          website?: string | null
        }
        Update: {
          active?: boolean
          address?: string | null
          company_id?: string
          created_at?: string
          email?: string | null
          history?: string | null
          id?: string
          name?: string
          notion_page_id?: string | null
          org_type?: Database["public"]["Enums"]["org_type"]
          phone?: string | null
          relationship?: string | null
          seasons?: string[]
          short_name?: string | null
          size_note?: string | null
          sports?: string[]
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organizations_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      owner_briefs: {
        Row: {
          asked_by: string | null
          body: string
          brief_date: string
          company_id: string
          cost_usd: number
          created_at: string
          facts: Json
          headline: string
          id: string
          model: string | null
          run_id: string | null
          style: string
          version: number
        }
        Insert: {
          asked_by?: string | null
          body: string
          brief_date: string
          company_id: string
          cost_usd?: number
          created_at?: string
          facts?: Json
          headline: string
          id?: string
          model?: string | null
          run_id?: string | null
          style: string
          version?: number
        }
        Update: {
          asked_by?: string | null
          body?: string
          brief_date?: string
          company_id?: string
          cost_usd?: number
          created_at?: string
          facts?: Json
          headline?: string
          id?: string
          model?: string | null
          run_id?: string | null
          style?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "owner_briefs_asked_by_fkey"
            columns: ["asked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owner_briefs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "owner_briefs_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "agent_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      pay_line_changes: {
        Row: {
          changed_at: string
          changed_by: string | null
          company_id: string
          crew_member_id: string | null
          id: string
          new_value: string | null
          old_value: string | null
          pay_line_id: string | null
          reason: string | null
          what: string
          work_date: string
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          company_id: string
          crew_member_id?: string | null
          id?: string
          new_value?: string | null
          old_value?: string | null
          pay_line_id?: string | null
          reason?: string | null
          what: string
          work_date: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          company_id?: string
          crew_member_id?: string | null
          id?: string
          new_value?: string | null
          old_value?: string | null
          pay_line_id?: string | null
          reason?: string | null
          what?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "pay_line_changes_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pay_lines: {
        Row: {
          adjustment: number
          approved_at: string | null
          approved_by: string | null
          base: number
          company_id: string
          created_at: string
          created_by: string | null
          crew_member_id: string
          description: string | null
          hours: number | null
          id: string
          mileage: number
          mileage_amount: number | null
          miles: number
          note: string | null
          paid_at: string | null
          position: string | null
          rate: number | null
          shift_id: string | null
          standard_rate: number | null
          status: string
          total: number | null
          unit: string | null
          updated_at: string
          work_date: string
        }
        Insert: {
          adjustment?: number
          approved_at?: string | null
          approved_by?: string | null
          base?: number
          company_id: string
          created_at?: string
          created_by?: string | null
          crew_member_id: string
          description?: string | null
          hours?: number | null
          id?: string
          mileage?: number
          mileage_amount?: number | null
          miles?: number
          note?: string | null
          paid_at?: string | null
          position?: string | null
          rate?: number | null
          shift_id?: string | null
          standard_rate?: number | null
          status?: string
          total?: number | null
          unit?: string | null
          updated_at?: string
          work_date: string
        }
        Update: {
          adjustment?: number
          approved_at?: string | null
          approved_by?: string | null
          base?: number
          company_id?: string
          created_at?: string
          created_by?: string | null
          crew_member_id?: string
          description?: string | null
          hours?: number | null
          id?: string
          mileage?: number
          mileage_amount?: number | null
          miles?: number
          note?: string | null
          paid_at?: string | null
          position?: string | null
          rate?: number | null
          shift_id?: string | null
          standard_rate?: number | null
          status?: string
          total?: number | null
          unit?: string | null
          updated_at?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "pay_lines_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_lines_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_lines_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_lines_crew_member_id_fkey"
            columns: ["crew_member_id"]
            isOneToOne: false
            referencedRelation: "crew_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_lines_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: true
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      pay_rates: {
        Row: {
          amount: number
          company_id: string
          created_at: string
          crew_member_id: string
          id: string
          notes: string | null
          position: string
          unit: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          amount: number
          company_id: string
          created_at?: string
          crew_member_id: string
          id?: string
          notes?: string | null
          position: string
          unit?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          amount?: number
          company_id?: string
          created_at?: string
          crew_member_id?: string
          id?: string
          notes?: string | null
          position?: string
          unit?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pay_rates_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_rates_crew_member_id_fkey"
            columns: ["crew_member_id"]
            isOneToOne: false
            referencedRelation: "crew_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_rates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      photo_days: {
        Row: {
          address: string | null
          alt_indoor_location: string | null
          city: string | null
          company_id: string
          created_at: string
          date: string
          end_time: string | null
          id: string
          indoor: boolean | null
          job_id: string
          label: string | null
          location_details: string | null
          location_name: string | null
          notes: string | null
          original_date: string | null
          start_time: string | null
          state: string | null
          stations: number
          status: string
          updated_at: string
          zip: string | null
        }
        Insert: {
          address?: string | null
          alt_indoor_location?: string | null
          city?: string | null
          company_id: string
          created_at?: string
          date: string
          end_time?: string | null
          id?: string
          indoor?: boolean | null
          job_id: string
          label?: string | null
          location_details?: string | null
          location_name?: string | null
          notes?: string | null
          original_date?: string | null
          start_time?: string | null
          state?: string | null
          stations?: number
          status?: string
          updated_at?: string
          zip?: string | null
        }
        Update: {
          address?: string | null
          alt_indoor_location?: string | null
          city?: string | null
          company_id?: string
          created_at?: string
          date?: string
          end_time?: string | null
          id?: string
          indoor?: boolean | null
          job_id?: string
          label?: string | null
          location_details?: string | null
          location_name?: string | null
          notes?: string | null
          original_date?: string | null
          start_time?: string | null
          state?: string | null
          stations?: number
          status?: string
          updated_at?: string
          zip?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "photo_days_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "photo_days_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "photo_days_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      planning_forms: {
        Row: {
          answers: Json
          company_id: string
          job_id: string
          sent_at: string | null
          submitted_at: string | null
          submitted_by: string | null
          updated_at: string
        }
        Insert: {
          answers?: Json
          company_id: string
          job_id: string
          sent_at?: string | null
          submitted_at?: string | null
          submitted_by?: string | null
          updated_at?: string
        }
        Update: {
          answers?: Json
          company_id?: string
          job_id?: string
          sent_at?: string | null
          submitted_at?: string | null
          submitted_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "planning_forms_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planning_forms_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planning_forms_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planning_forms_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      playbook_steps: {
        Row: {
          active: boolean
          company_id: string
          copy_block_id: string | null
          created_at: string
          default_assignee_id: string | null
          description: string | null
          evidence_rule: Json | null
          id: string
          lab_release: boolean
          name: string
          notion_page_id: string | null
          offset_days: number | null
          offset_text: string | null
          only_delivery: Database["public"]["Enums"]["delivery_method"] | null
          owner_hint: string | null
          panel: string | null
          playbook_id: string
          position: number
          priority: string | null
          stage: string | null
          tags: string[]
          updated_at: string
        }
        Insert: {
          active?: boolean
          company_id: string
          copy_block_id?: string | null
          created_at?: string
          default_assignee_id?: string | null
          description?: string | null
          evidence_rule?: Json | null
          id?: string
          lab_release?: boolean
          name: string
          notion_page_id?: string | null
          offset_days?: number | null
          offset_text?: string | null
          only_delivery?: Database["public"]["Enums"]["delivery_method"] | null
          owner_hint?: string | null
          panel?: string | null
          playbook_id: string
          position: number
          priority?: string | null
          stage?: string | null
          tags?: string[]
          updated_at?: string
        }
        Update: {
          active?: boolean
          company_id?: string
          copy_block_id?: string | null
          created_at?: string
          default_assignee_id?: string | null
          description?: string | null
          evidence_rule?: Json | null
          id?: string
          lab_release?: boolean
          name?: string
          notion_page_id?: string | null
          offset_days?: number | null
          offset_text?: string | null
          only_delivery?: Database["public"]["Enums"]["delivery_method"] | null
          owner_hint?: string | null
          panel?: string | null
          playbook_id?: string
          position?: number
          priority?: string | null
          stage?: string | null
          tags?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "playbook_steps_copy_block_id_fkey"
            columns: ["copy_block_id"]
            isOneToOne: false
            referencedRelation: "copy_blocks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "playbook_steps_default_assignee_id_fkey"
            columns: ["default_assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "playbook_steps_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "playbook_steps_playbook_id_fkey"
            columns: ["playbook_id"]
            isOneToOne: false
            referencedRelation: "playbooks"
            referencedColumns: ["id"]
          },
        ]
      }
      playbooks: {
        Row: {
          active: boolean
          company_id: string
          created_at: string
          id: string
          key: string
          kind: string
          name: string
          notes: string | null
          updated_at: string
          version: number
        }
        Insert: {
          active?: boolean
          company_id: string
          created_at?: string
          id?: string
          key: string
          kind: string
          name: string
          notes?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          active?: boolean
          company_id?: string
          created_at?: string
          id?: string
          key?: string
          kind?: string
          name?: string
          notes?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "playbooks_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      portal_links: {
        Row: {
          company_id: string
          contact_id: string | null
          created_at: string
          created_by: string | null
          emailed_at: string | null
          emailed_test: boolean
          expires_at: string
          id: string
          job_id: string
          last_used_at: string | null
          revoked_at: string | null
          token_hash: string
        }
        Insert: {
          company_id: string
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          emailed_at?: string | null
          emailed_test?: boolean
          expires_at: string
          id?: string
          job_id: string
          last_used_at?: string | null
          revoked_at?: string | null
          token_hash: string
        }
        Update: {
          company_id?: string
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          emailed_at?: string | null
          emailed_test?: boolean
          expires_at?: string
          id?: string
          job_id?: string
          last_used_at?: string | null
          revoked_at?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "portal_links_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_links_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_links_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_links_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      posing_galleries: {
        Row: {
          active: boolean
          company_id: string
          created_at: string
          id: string
          name: string
          sports: string[]
          updated_at: string
        }
        Insert: {
          active?: boolean
          company_id: string
          created_at?: string
          id?: string
          name: string
          sports?: string[]
          updated_at?: string
        }
        Update: {
          active?: boolean
          company_id?: string
          created_at?: string
          id?: string
          name?: string
          sports?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "posing_galleries_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      posing_samples: {
        Row: {
          company_id: string
          created_at: string
          description: string | null
          gallery_id: string
          id: string
          mime_type: string | null
          position: number
          size_bytes: number | null
          storage_path: string | null
          title: string | null
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          description?: string | null
          gallery_id: string
          id?: string
          mime_type?: string | null
          position?: number
          size_bytes?: number | null
          storage_path?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          description?: string | null
          gallery_id?: string
          id?: string
          mime_type?: string | null
          position?: number
          size_bytes?: number | null
          storage_path?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "posing_samples_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "posing_samples_gallery_id_fkey"
            columns: ["gallery_id"]
            isOneToOne: false
            referencedRelation: "posing_galleries"
            referencedColumns: ["id"]
          },
        ]
      }
      prepay_photo_cases: {
        Row: {
          cleared_at: string | null
          company_id: string
          first_seen_at: string
          gallery_id: number
          id: string
          job_id: string | null
          last_checked_at: string
          note: string | null
          order_date: string | null
          order_id: number
          player: string | null
          reason: string
          status: string
          team: string | null
          total: number | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          cleared_at?: string | null
          company_id: string
          first_seen_at?: string
          gallery_id: number
          id?: string
          job_id?: string | null
          last_checked_at?: string
          note?: string | null
          order_date?: string | null
          order_id: number
          player?: string | null
          reason: string
          status?: string
          team?: string | null
          total?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          cleared_at?: string | null
          company_id?: string
          first_seen_at?: string
          gallery_id?: number
          id?: string
          job_id?: string | null
          last_checked_at?: string
          note?: string | null
          order_date?: string | null
          order_id?: number
          player?: string | null
          reason?: string
          status?: string
          team?: string | null
          total?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "prepay_photo_cases_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prepay_photo_cases_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prepay_photo_cases_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prepay_photo_cases_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_roles: {
        Row: {
          company_id: string
          granted_at: string
          granted_by: string | null
          profile_id: string
          role: Database["public"]["Enums"]["app_role"]
        }
        Insert: {
          company_id: string
          granted_at?: string
          granted_by?: string | null
          profile_id: string
          role: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          company_id?: string
          granted_at?: string
          granted_by?: string | null
          profile_id?: string
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: [
          {
            foreignKeyName: "profile_roles_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_roles_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          active: boolean
          avatar_url: string | null
          company_id: string | null
          created_at: string
          email: string
          full_name: string | null
          id: string
          signature_html: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          avatar_url?: string | null
          company_id?: string | null
          created_at?: string
          email: string
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          avatar_url?: string | null
          company_id?: string | null
          created_at?: string
          email?: string
          full_name?: string | null
          id?: string
          signature_html?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      roster_files: {
        Row: {
          source_ref: string | null
          company_id: string
          file_name: string
          id: string
          job_id: string
          mime_type: string
          size_bytes: number
          source: string
          storage_path: string
          uploaded_at: string
          uploaded_by: string | null
        }
        Insert: {
          source_ref?: string | null
          company_id: string
          file_name: string
          id?: string
          job_id: string
          mime_type: string
          size_bytes: number
          source?: string
          storage_path: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Update: {
          source_ref?: string | null
          company_id?: string
          file_name?: string
          id?: string
          job_id?: string
          mime_type?: string
          size_bytes?: number
          source?: string
          storage_path?: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "roster_files_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_files_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_files_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_files_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      roster_versions: {
        Row: {
          captura_subject_count: number | null
          company_id: string
          created_at: string
          csv_path: string | null
          diff: Json | null
          error: string | null
          file_ids: string[]
          id: string
          job_id: string
          questions: Json | null
          status: string
          subject_count: number | null
          team_count: number | null
          updated_at: string
          uploaded_to_captura_at: string | null
          version: number
        }
        Insert: {
          captura_subject_count?: number | null
          company_id: string
          created_at?: string
          csv_path?: string | null
          diff?: Json | null
          error?: string | null
          file_ids?: string[]
          id?: string
          job_id: string
          questions?: Json | null
          status?: string
          subject_count?: number | null
          team_count?: number | null
          updated_at?: string
          uploaded_to_captura_at?: string | null
          version: number
        }
        Update: {
          captura_subject_count?: number | null
          company_id?: string
          created_at?: string
          csv_path?: string | null
          diff?: Json | null
          error?: string | null
          file_ids?: string[]
          id?: string
          job_id?: string
          questions?: Json | null
          status?: string
          subject_count?: number | null
          team_count?: number | null
          updated_at?: string
          uploaded_to_captura_at?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "roster_versions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_versions_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "roster_versions_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_slots: {
        Row: {
          company_id: string
          created_at: string
          id: string
          job_id: string
          kind: string
          label: string | null
          minutes: number
          schedule_id: string
          starts_at: string
          station: number
          team_id: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          job_id: string
          kind?: string
          label?: string | null
          minutes: number
          schedule_id: string
          starts_at: string
          station: number
          team_id?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          job_id?: string
          kind?: string
          label?: string | null
          minutes?: number
          schedule_id?: string
          starts_at?: string
          station?: number
          team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "schedule_slots_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_slots_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_slots_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_slots_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_slots_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      schedules: {
        Row: {
          company_id: string
          default_block_minutes: number
          id: string
          job_id: string
          link_sent_at: string | null
          photo_day_id: string
          stations: number
          status: string
          submitted_at: string | null
          submitted_by: string | null
          updated_at: string
        }
        Insert: {
          company_id: string
          default_block_minutes?: number
          id?: string
          job_id: string
          link_sent_at?: string | null
          photo_day_id: string
          stations?: number
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          updated_at?: string
        }
        Update: {
          company_id?: string
          default_block_minutes?: number
          id?: string
          job_id?: string
          link_sent_at?: string | null
          photo_day_id?: string
          stations?: number
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedules_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedules_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedules_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedules_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: true
            referencedRelation: "photo_day_readiness"
            referencedColumns: ["photo_day_id"]
          },
          {
            foreignKeyName: "schedules_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: true
            referencedRelation: "photo_days"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedules_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      season_offers: {
        Row: {
          company_id: string
          created_at: string
          declined_reason: string | null
          id: string
          last_job_id: string | null
          notes: string | null
          offered_at: string | null
          org_id: string
          priority_basis: Json | null
          priority_rank: number | null
          responded_at: string | null
          season: string
          stage: Database["public"]["Enums"]["offer_stage"]
          tier: string
          touches: number
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          declined_reason?: string | null
          id?: string
          last_job_id?: string | null
          notes?: string | null
          offered_at?: string | null
          org_id: string
          priority_basis?: Json | null
          priority_rank?: number | null
          responded_at?: string | null
          season: string
          stage?: Database["public"]["Enums"]["offer_stage"]
          tier?: string
          touches?: number
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          declined_reason?: string | null
          id?: string
          last_job_id?: string | null
          notes?: string | null
          offered_at?: string | null
          org_id?: string
          priority_basis?: Json | null
          priority_rank?: number | null
          responded_at?: string | null
          season?: string
          stage?: Database["public"]["Enums"]["offer_stage"]
          tier?: string
          touches?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "season_offers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "season_offers_last_job_id_fkey"
            columns: ["last_job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "season_offers_last_job_id_fkey"
            columns: ["last_job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "season_offers_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      settings: {
        Row: {
          company_id: string
          key: string
          updated_at: string
          updated_by: string | null
          value: Json
        }
        Insert: {
          company_id: string
          key: string
          updated_at?: string
          updated_by?: string | null
          value: Json
        }
        Update: {
          company_id?: string
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: Json
        }
        Relationships: [
          {
            foreignKeyName: "settings_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_responses: {
        Row: {
          company_id: string
          crew_member_id: string
          responded_at: string
          response: string
          shift_id: string
        }
        Insert: {
          company_id: string
          crew_member_id: string
          responded_at?: string
          response: string
          shift_id: string
        }
        Update: {
          company_id?: string
          crew_member_id?: string
          responded_at?: string
          response?: string
          shift_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_responses_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_responses_crew_member_id_fkey"
            columns: ["crew_member_id"]
            isOneToOne: false
            referencedRelation: "crew_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_responses_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          crew_member_id: string | null
          end_time: string | null
          filled_at: string | null
          filled_by: string | null
          id: string
          job_id: string
          notes: string | null
          open_level: number | null
          photo_day_id: string
          position: string
          published_at: string | null
          start_time: string | null
          station: number | null
          status: Database["public"]["Enums"]["shift_status"]
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          crew_member_id?: string | null
          end_time?: string | null
          filled_at?: string | null
          filled_by?: string | null
          id?: string
          job_id: string
          notes?: string | null
          open_level?: number | null
          photo_day_id: string
          position: string
          published_at?: string | null
          start_time?: string | null
          station?: number | null
          status?: Database["public"]["Enums"]["shift_status"]
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          crew_member_id?: string | null
          end_time?: string | null
          filled_at?: string | null
          filled_by?: string | null
          id?: string
          job_id?: string
          notes?: string | null
          open_level?: number | null
          photo_day_id?: string
          position?: string
          published_at?: string | null
          start_time?: string | null
          station?: number | null
          status?: Database["public"]["Enums"]["shift_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shifts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_crew_member_id_fkey"
            columns: ["crew_member_id"]
            isOneToOne: false
            referencedRelation: "crew_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: false
            referencedRelation: "photo_day_readiness"
            referencedColumns: ["photo_day_id"]
          },
          {
            foreignKeyName: "shifts_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: false
            referencedRelation: "photo_days"
            referencedColumns: ["id"]
          },
        ]
      }
      sms_consents: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          crew_member_id: string
          id: string
          opted_in: boolean
          phone: string | null
          source: string
          wording_version: string
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          crew_member_id: string
          id?: string
          opted_in: boolean
          phone?: string | null
          source: string
          wording_version: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          crew_member_id?: string
          id?: string
          opted_in?: boolean
          phone?: string | null
          source?: string
          wording_version?: string
        }
        Relationships: [
          {
            foreignKeyName: "sms_consents_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_consents_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sms_consents_crew_member_id_fkey"
            columns: ["crew_member_id"]
            isOneToOne: false
            referencedRelation: "crew_members"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_invites: {
        Row: {
          company_id: string
          created_at: string
          email: string
          id: string
          invited_by: string | null
          roles: Database["public"]["Enums"]["app_role"][]
          used_at: string | null
          used_by: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          email: string
          id?: string
          invited_by?: string | null
          roles: Database["public"]["Enums"]["app_role"][]
          used_at?: string | null
          used_by?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          email?: string
          id?: string
          invited_by?: string | null
          roles?: Database["public"]["Enums"]["app_role"][]
          used_at?: string | null
          used_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_invites_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      support_blocked_senders: {
        Row: {
          blocked_at: string
          blocked_by: string | null
          company_id: string
          hidden_count: number
          id: string
          kind: string
          value: string
        }
        Insert: {
          blocked_at?: string
          blocked_by?: string | null
          company_id: string
          hidden_count?: number
          id?: string
          kind: string
          value: string
        }
        Update: {
          blocked_at?: string
          blocked_by?: string | null
          company_id?: string
          hidden_count?: number
          id?: string
          kind?: string
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_blocked_senders_blocked_by_fkey"
            columns: ["blocked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_conversations: {
        Row: {
          assignee_id: string | null
          blocked_at: string | null
          category: string | null
          category_by: string | null
          closed_at: string | null
          closed_by: string | null
          company_id: string
          created_at: string
          customer_email: string | null
          customer_name: string | null
          file_attempts: number
          file_status: string
          filed_at: string | null
          first_message_at: string | null
          first_response_at: string | null
          gmail_thread_id: string | null
          id: string
          job_id: string | null
          kind: string
          kind_set_at: string | null
          kind_set_by: string | null
          last_inbound_at: string | null
          last_message_at: string | null
          mailbox: string
          order_numbers: string[]
          organization_id: string | null
          sentiment: string | null
          status: Database["public"]["Enums"]["support_status"]
          subject: string
          updated_at: string
        }
        Insert: {
          assignee_id?: string | null
          blocked_at?: string | null
          category?: string | null
          category_by?: string | null
          closed_at?: string | null
          closed_by?: string | null
          company_id: string
          created_at?: string
          customer_email?: string | null
          customer_name?: string | null
          file_attempts?: number
          file_status?: string
          filed_at?: string | null
          first_message_at?: string | null
          first_response_at?: string | null
          gmail_thread_id?: string | null
          id?: string
          job_id?: string | null
          kind?: string
          kind_set_at?: string | null
          kind_set_by?: string | null
          last_inbound_at?: string | null
          last_message_at?: string | null
          mailbox: string
          order_numbers?: string[]
          organization_id?: string | null
          sentiment?: string | null
          status?: Database["public"]["Enums"]["support_status"]
          subject?: string
          updated_at?: string
        }
        Update: {
          assignee_id?: string | null
          blocked_at?: string | null
          category?: string | null
          category_by?: string | null
          closed_at?: string | null
          closed_by?: string | null
          company_id?: string
          created_at?: string
          customer_email?: string | null
          customer_name?: string | null
          file_attempts?: number
          file_status?: string
          filed_at?: string | null
          first_message_at?: string | null
          first_response_at?: string | null
          gmail_thread_id?: string | null
          id?: string
          job_id?: string | null
          kind?: string
          kind_set_at?: string | null
          kind_set_by?: string | null
          last_inbound_at?: string | null
          last_message_at?: string | null
          mailbox?: string
          order_numbers?: string[]
          organization_id?: string | null
          sentiment?: string | null
          status?: Database["public"]["Enums"]["support_status"]
          subject?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_conversations_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_conversations_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_conversations_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_conversations_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_conversations_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_conversations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      support_messages: {
        Row: {
          answered_at: string | null
          answered_by: string | null
          attachments: Json | null
          author_id: string | null
          body_text: string
          cc_addresses: string[]
          company_id: string
          conversation_id: string
          created_at: string
          direction: string
          for_profile_id: string | null
          from_address: string | null
          from_name: string | null
          gmail_message_id: string | null
          id: string
          sent_at: string
          task_id: string | null
          to_addresses: string[]
        }
        Insert: {
          answered_at?: string | null
          answered_by?: string | null
          attachments?: Json | null
          author_id?: string | null
          body_text?: string
          cc_addresses?: string[]
          company_id: string
          conversation_id: string
          created_at?: string
          direction: string
          for_profile_id?: string | null
          from_address?: string | null
          from_name?: string | null
          gmail_message_id?: string | null
          id?: string
          sent_at?: string
          task_id?: string | null
          to_addresses?: string[]
        }
        Update: {
          answered_at?: string | null
          answered_by?: string | null
          attachments?: Json | null
          author_id?: string | null
          body_text?: string
          cc_addresses?: string[]
          company_id?: string
          conversation_id?: string
          created_at?: string
          direction?: string
          for_profile_id?: string | null
          from_address?: string | null
          from_name?: string | null
          gmail_message_id?: string | null
          id?: string
          sent_at?: string
          task_id?: string | null
          to_addresses?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "support_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_messages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "support_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      support_saved_replies: {
        Row: {
          active: boolean
          body: string
          category: string | null
          company_id: string
          created_at: string
          created_by: string | null
          id: string
          title: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          body: string
          category?: string | null
          company_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          title: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          body?: string
          category?: string | null
          company_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_saved_replies_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_saved_replies_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_sync_state: {
        Row: {
          company_id: string
          history_id: string | null
          last_error: string | null
          last_synced_at: string | null
          mailbox: string
        }
        Insert: {
          company_id: string
          history_id?: string | null
          last_error?: string | null
          last_synced_at?: string | null
          mailbox: string
        }
        Update: {
          company_id?: string
          history_id?: string | null
          last_error?: string | null
          last_synced_at?: string | null
          mailbox?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_sync_state_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assignee_id: string | null
          company_id: string
          completed_at: string | null
          completed_by: string | null
          created_at: string
          created_by: string | null
          due_on: string | null
          due_reminded_on: string | null
          evidence: Json | null
          id: string
          job_id: string | null
          notes: string | null
          org_id: string | null
          playbook_step_id: string | null
          status: Database["public"]["Enums"]["task_status"]
          support_conversation_id: string | null
          title: string
          updated_at: string
        }
        Insert: {
          assignee_id?: string | null
          company_id: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          due_reminded_on?: string | null
          evidence?: Json | null
          id?: string
          job_id?: string | null
          notes?: string | null
          org_id?: string | null
          playbook_step_id?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          support_conversation_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          assignee_id?: string | null
          company_id?: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          due_reminded_on?: string | null
          evidence?: Json | null
          id?: string
          job_id?: string | null
          notes?: string | null
          org_id?: string | null
          playbook_step_id?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          support_conversation_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_playbook_step_id_fkey"
            columns: ["playbook_step_id"]
            isOneToOne: false
            referencedRelation: "playbook_steps"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          coach_name: string | null
          company_id: string
          created_at: string
          division: string | null
          graphic_name: string | null
          id: string
          job_id: string
          name: string
          names_locked_at: string | null
          player_count: number | null
          roster_group: string | null
          source: string
          sponsor: string | null
          sport: string | null
          tc_number: string | null
          updated_at: string
        }
        Insert: {
          coach_name?: string | null
          company_id: string
          created_at?: string
          division?: string | null
          graphic_name?: string | null
          id?: string
          job_id: string
          name: string
          names_locked_at?: string | null
          player_count?: number | null
          roster_group?: string | null
          source?: string
          sponsor?: string | null
          sport?: string | null
          tc_number?: string | null
          updated_at?: string
        }
        Update: {
          coach_name?: string | null
          company_id?: string
          created_at?: string
          division?: string | null
          graphic_name?: string | null
          id?: string
          job_id?: string
          name?: string
          names_locked_at?: string | null
          player_count?: number | null
          roster_group?: string | null
          source?: string
          sponsor?: string | null
          sport?: string | null
          tc_number?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "teams_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teams_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teams_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      text_group_members: {
        Row: {
          company_id: string
          created_at: string
          crew_member_id: string | null
          group_id: string
          id: string
          left_at: string | null
          name: string
          participant_id: string | null
          phone: string
        }
        Insert: {
          company_id: string
          created_at?: string
          crew_member_id?: string | null
          group_id: string
          id?: string
          left_at?: string | null
          name: string
          participant_id?: string | null
          phone: string
        }
        Update: {
          company_id?: string
          created_at?: string
          crew_member_id?: string | null
          group_id?: string
          id?: string
          left_at?: string | null
          name?: string
          participant_id?: string | null
          phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "text_group_members_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_group_members_crew_member_id_fkey"
            columns: ["crew_member_id"]
            isOneToOne: false
            referencedRelation: "crew_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "text_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      text_group_messages: {
        Row: {
          author_name: string | null
          body: string
          company_id: string
          created_at: string
          crew_member_id: string | null
          direction: string
          from_phone: string | null
          group_id: string
          id: string
          note: string | null
          profile_id: string | null
          provider_id: string | null
          sent_at: string | null
          status: string
        }
        Insert: {
          author_name?: string | null
          body: string
          company_id: string
          created_at?: string
          crew_member_id?: string | null
          direction: string
          from_phone?: string | null
          group_id: string
          id?: string
          note?: string | null
          profile_id?: string | null
          provider_id?: string | null
          sent_at?: string | null
          status: string
        }
        Update: {
          author_name?: string | null
          body?: string
          company_id?: string
          created_at?: string
          crew_member_id?: string | null
          direction?: string
          from_phone?: string | null
          group_id?: string
          id?: string
          note?: string | null
          profile_id?: string | null
          provider_id?: string | null
          sent_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "text_group_messages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_group_messages_crew_member_id_fkey"
            columns: ["crew_member_id"]
            isOneToOne: false
            referencedRelation: "crew_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_group_messages_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "text_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_group_messages_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      text_groups: {
        Row: {
          closed_at: string | null
          company_id: string
          created_at: string
          created_by: string | null
          first_body: string
          id: string
          note: string | null
          opened_at: string | null
          photo_day_id: string
          provider_id: string | null
          sender_phone: string | null
          sent_to: string[]
          status: string
          test: boolean
        }
        Insert: {
          closed_at?: string | null
          company_id: string
          created_at?: string
          created_by?: string | null
          first_body: string
          id?: string
          note?: string | null
          opened_at?: string | null
          photo_day_id: string
          provider_id?: string | null
          sender_phone?: string | null
          sent_to?: string[]
          status?: string
          test?: boolean
        }
        Update: {
          closed_at?: string | null
          company_id?: string
          created_at?: string
          created_by?: string | null
          first_body?: string
          id?: string
          note?: string | null
          opened_at?: string | null
          photo_day_id?: string
          provider_id?: string | null
          sender_phone?: string | null
          sent_to?: string[]
          status?: string
          test?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "text_groups_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_groups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_groups_photo_day_id_fkey"
            columns: ["photo_day_id"]
            isOneToOne: false
            referencedRelation: "photo_days"
            referencedColumns: ["id"]
          },
        ]
      }
      text_messages: {
        Row: {
          agent_action_id: string | null
          body: string
          company_id: string
          created_at: string
          crew_member_id: string | null
          id: string
          kind: string
          note: string | null
          provider_id: string | null
          ref_key: string | null
          sent_at: string | null
          status: string
          to_phone: string
        }
        Insert: {
          agent_action_id?: string | null
          body: string
          company_id: string
          created_at?: string
          crew_member_id?: string | null
          id?: string
          kind: string
          note?: string | null
          provider_id?: string | null
          ref_key?: string | null
          sent_at?: string | null
          status?: string
          to_phone: string
        }
        Update: {
          agent_action_id?: string | null
          body?: string
          company_id?: string
          created_at?: string
          crew_member_id?: string | null
          id?: string
          kind?: string
          note?: string | null
          provider_id?: string | null
          ref_key?: string | null
          sent_at?: string | null
          status?: string
          to_phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "text_messages_agent_action_id_fkey"
            columns: ["agent_action_id"]
            isOneToOne: false
            referencedRelation: "agent_actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_messages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "text_messages_crew_member_id_fkey"
            columns: ["crew_member_id"]
            isOneToOne: false
            referencedRelation: "crew_members"
            referencedColumns: ["id"]
          },
        ]
      }
      touchpoints: {
        Row: {
          actor_id: string | null
          actor_kind: string
          channel: string
          company_id: string
          contact_id: string | null
          created_at: string
          direction: string
          id: string
          job_id: string | null
          occurred_at: string
          offer_id: string | null
          org_id: string | null
          outcome: string | null
          source_ref: Json | null
          summary: string
        }
        Insert: {
          actor_id?: string | null
          actor_kind?: string
          channel: string
          company_id: string
          contact_id?: string | null
          created_at?: string
          direction: string
          id?: string
          job_id?: string | null
          occurred_at?: string
          offer_id?: string | null
          org_id?: string | null
          outcome?: string | null
          source_ref?: Json | null
          summary: string
        }
        Update: {
          actor_id?: string | null
          actor_kind?: string
          channel?: string
          company_id?: string
          contact_id?: string | null
          created_at?: string
          direction?: string
          id?: string
          job_id?: string | null
          occurred_at?: string
          offer_id?: string | null
          org_id?: string | null
          outcome?: string | null
          source_ref?: Json | null
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "touchpoints_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "touchpoints_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "touchpoints_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "touchpoints_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "touchpoints_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "touchpoints_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "season_offers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "touchpoints_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      date_capacity: {
        Row: {
          company_id: string | null
          date: string | null
          jobs: number | null
          stations_held: number | null
          stations_used: number | null
        }
        Relationships: [
          {
            foreignKeyName: "photo_days_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      job_overview: {
        Row: {
          company_id: string | null
          delivery_method: Database["public"]["Enums"]["delivery_method"] | null
          expected_teams: number | null
          first_date: string | null
          id: string | null
          lab: string | null
          last_date: string | null
          name: string | null
          org_id: string | null
          org_name: string | null
          photo_day_count: number | null
          production_stage:
            | Database["public"]["Enums"]["production_stage"]
            | null
          season: string | null
          sports: string[] | null
          status: Database["public"]["Enums"]["job_status"] | null
        }
        Relationships: [
          {
            foreignKeyName: "jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      photo_day_readiness: {
        Row: {
          agreement_signed: boolean | null
          captura_gallery: boolean | null
          company_id: string | null
          date: string | null
          job_id: string | null
          job_status: Database["public"]["Enums"]["job_status"] | null
          photo_day_id: string | null
          planning_form: string | null
          roster: string | null
          schedule: string | null
        }
        Relationships: [
          {
            foreignKeyName: "photo_days_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "photo_days_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "photo_days_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      action_send_begin: {
        Args: { p_action: string; p_company: string }
        Returns: Json
      }
      action_send_finish: {
        Args: {
          p_action: string
          p_company: string
          p_error?: string
          p_ok: boolean
          p_result?: Json
        }
        Returns: Database["public"]["Enums"]["action_status"]
      }
      add_eval_case_from_conversation: {
        Args: { p_conversation: string; p_title?: string }
        Returns: string
      }
      agent_is_paused: {
        Args: { p_company: string; p_key: string }
        Returns: boolean
      }
      ask_snap_begin: { Args: { p_question: string }; Returns: Json }
      ask_snap_finish: {
        Args: {
          p_answer: string
          p_cost_usd: number
          p_error: string
          p_input_tokens: number
          p_model: string
          p_ok: boolean
          p_output_tokens: number
          p_run_id: string
          p_tool_calls: number
        }
        Returns: undefined
      }
      ask_snap_status: { Args: never; Returns: Json }
      build_season_board: { Args: { p_season: string }; Returns: number }
      change_photo_day: {
        Args: {
          p_kind: string
          p_new_date?: string
          p_notice?: Json
          p_override?: boolean
          p_photo_day: string
          p_reason?: string
        }
        Returns: string
      }
      clock_due: { Args: { p_company: string; p_today: string }; Returns: Json }
      combine_jobs: {
        Args: { p_keep: string; p_other: string }
        Returns: undefined
      }
      create_pay_lines: {
        Args: { p_from: string; p_to: string }
        Returns: number
      }
      crew_shift_board: {
        Args: never
        Returns: {
          address: string
          city: string
          date: string
          end_time: string
          indoor: boolean
          job_name: string
          kind: string
          location_name: string
          notes: string
          photo_day_id: string
          position: string
          shift_id: string
          start_time: string
          state: string
          station: number
        }[]
      }
      decide_action: {
        Args: {
          p_action_id: string
          p_approve: boolean
          p_draft?: Json
          p_note?: string
        }
        Returns: Database["public"]["Enums"]["action_status"]
      }
      extend_hold: {
        Args: { p_days?: number; p_hold_id: string }
        Returns: string
      }
      field_view: { Args: { p_photo_day: string }; Returns: Json }
      helper_status: {
        Args: never
        Returns: {
          last_seen_at: string
          last_version: string
          nas_checked_at: string
          nas_mounted: boolean
        }[]
      }
      hold_date: {
        Args: {
          p_date: string
          p_offer_id: string
          p_override?: boolean
          p_stations?: number
        }
        Returns: string
      }
      import_standard_roster: {
        Args: {
          p_csv_path: string
          p_job_id: string
          p_subject_count: number
          p_teams: Json
        }
        Returns: Json
      }
      integration_secret: {
        Args: { p_company: string; p_integration: string }
        Returns: string
      }
      job_posing_default: { Args: { p_job_id: string }; Returns: string }
      kb_search: {
        Args: {
          p_limit?: number
          p_query: string
          p_shelves?: Database["public"]["Enums"]["kb_shelf"][]
        }
        Returns: {
          body: string
          id: string
          rank: number
          section: string
          shelf: Database["public"]["Enums"]["kb_shelf"]
          title: string
        }[]
      }
      lab_assign_reference: {
        Args: { p_job: string; p_reference: string }
        Returns: number
      }
      lab_cost_summary: {
        Args: never
        Returns: {
          fees: number
          invoices: number
          job_id: string
          job_name: string
          needs_check: number
          net_pay: number
          order_total: number
          orders: number
          priced: number
          priced_lab_total: number
          products: number
          reference: string
          season: string
          shipping: number
          tax: number
          total: number
          year: number
        }[]
      }
      lab_gallery_totals: {
        Args: never
        Returns: {
          gallery_id: number
          lab_orders: number
          lab_total: number
        }[]
      }
      lab_invoice_store: {
        Args: { p_company: string; p_invoice: Json }
        Returns: boolean
      }
      lab_invoices_link: { Args: { p_company: string }; Returns: number }
      link_gallery_to_job: {
        Args: { p_gallery: number; p_job: string }
        Returns: undefined
      }
      log_crew_text: {
        Args: {
          p_agent_action_id: string
          p_body: string
          p_crew_member_id: string
          p_kind: string
          p_ref_key?: string
        }
        Returns: string
      }
      lab_release_reminders: {
        Args: { p_company: string; p_today: string }
        Returns: number
      }
      makeup_reminders: {
        Args: { p_company: string; p_today: string }
        Returns: number
      }
      merge_contacts: {
        Args: { p_keep: string; p_other: string }
        Returns: undefined
      }
      my_crew_details: { Args: never; Returns: Json }
      my_text_consent: { Args: never; Returns: Json }
      open_schedule: { Args: { p_photo_day_id: string }; Returns: string }
      notion_add_row: {
        Args: { p_company: string; p_job?: string; p_row: Json }
        Returns: string
      }
      notion_change_decide: {
        Args: { p_accept: boolean; p_change: string }
        Returns: undefined
      }
      order_daily_totals: {
        Args: { p_from: string; p_to: string }
        Returns: {
          gross: number
          net_pay: number
          order_date: string
          orders: number
          prepay_orders: number
        }[]
      }
      order_daily_totals_for: {
        Args: { p_company: string; p_from: string; p_to: string }
        Returns: {
          gross: number
          net_pay: number
          order_date: string
          orders: number
          prepay_orders: number
        }[]
      }
      order_gallery_totals: {
        Args: { p_from?: string; p_gallery?: number; p_to?: string }
        Returns: {
          buyers: number
          first_order_on: string
          gallery_id: number
          gallery_orders: number
          gross: number
          internal_orders: number
          job_id: string
          job_name: string
          last_order_on: string
          net_pay: number
          orders: number
          prepay_orders: number
          refunded: number
          refunded_orders: number
          title: string
        }[]
      }
      owner_brief_begin: { Args: { p_date: string }; Returns: Json }
      owner_brief_begin_server: {
        Args: { p_company: string; p_date: string }
        Returns: Json
      }
      owner_brief_finish: {
        Args: {
          p_body: string
          p_cost_usd: number
          p_date: string
          p_error: string
          p_facts: Json
          p_headline: string
          p_input_tokens: number
          p_model: string
          p_ok: boolean
          p_output_tokens: number
          p_run: string
          p_style: string
        }
        Returns: string
      }
      owner_brief_finish_server: {
        Args: {
          p_body: string
          p_company: string
          p_cost_usd: number
          p_date: string
          p_error: string
          p_facts: Json
          p_headline: string
          p_input_tokens: number
          p_model: string
          p_ok: boolean
          p_output_tokens: number
          p_run: string
          p_style: string
        }
        Returns: string
      }
      planning_due: {
        Args: { p_job_id: string }
        Returns: {
          deadline_days: number
          weeks_due: number
        }[]
      }
      portal_admit: {
        Args: { p_link_id: string; p_profile_id: string }
        Returns: string
      }
      portal_link_lookup: {
        Args: { p_token_hash: string }
        Returns: {
          company_id: string
          email: string
          full_name: string
          job_id: string
          link_id: string
          profile_id: string
        }[]
      }
      public_company: { Args: { p_company_slug: string }; Returns: Json }
      public_day_page: { Args: { p_slug: string }; Returns: Json }
      public_help_articles: {
        Args: { p_company_slug: string; p_query?: string }
        Returns: {
          body: string
          id: string
          section: string
          title: string
        }[]
      }
      release_hold: {
        Args: {
          p_hold_id: string
          p_offer_stage?: Database["public"]["Enums"]["offer_stage"]
          p_reason?: string
        }
        Returns: undefined
      }
      respond_to_shift: {
        Args: { p_accept: boolean; p_shift_id: string }
        Returns: string
      }
      save_my_crew_details: {
        Args: {
          p_address: string
          p_city: string
          p_emergency_name: string
          p_emergency_phone: string
          p_phone: string
          p_state: string
        }
        Returns: undefined
      }
      save_planning_form: {
        Args: { p_answers: Json; p_job_id: string; p_submit: boolean }
        Returns: string
      }
      schedule_problems: {
        Args: { p_schedule_id: string }
        Returns: {
          detail: string
          problem: string
        }[]
      }
      season_label: { Args: { p_date: string }; Returns: string }
      close_text_group: { Args: { p_group_id: string }; Returns: undefined }
      post_text_group_message: {
        Args: { p_body: string; p_group_id: string }
        Returns: string
      }
      start_text_group: {
        Args: { p_first_body: string; p_photo_day_id: string }
        Returns: string
      }
      text_group_crew: {
        Args: { p_photo_day_id: string }
        Returns: {
          crew_member_id: string
          full_name: string
          phone: string
          reason: string
        }[]
      }
      set_my_text_consent: {
        Args: { p_opt_in: boolean; p_phone: string; p_wording_version: string }
        Returns: undefined
      }
      text_policy_links: { Args: never; Returns: Json }
      set_league_logo: {
        Args: {
          p_file_name: string
          p_job_id: string
          p_mime: string
          p_path: string
          p_size: number
        }
        Returns: string
      }
      set_league_logo_office: {
        Args: {
          p_file_name: string
          p_mime: string
          p_org_id: string
          p_path: string
          p_size: number
        }
        Returns: string
      }
      chase_replies_scan: { Args: { p_company: string; p_today: string }; Returns: number }
      chase_read_begin: { Args: { p_company: string; p_reply: string }; Returns: Json }
      chase_snooze_accept: { Args: { p_reply: string }; Returns: string }
      chase_suggestion_dismiss: { Args: { p_reply: string }; Returns: undefined }
      chase_snooze_clear: { Args: { p_job: string }; Returns: undefined }
      chase_reply_assign: { Args: { p_reply: string; p_job: string }; Returns: undefined }
      confirm_league_logo: { Args: { p_job_id: string }; Returns: undefined }
      set_schedule_status: {
        Args: { p_schedule_id: string; p_status: string }
        Returns: string
      }
      sign_agreement: {
        Args: {
          p_initials: Json
          p_ip?: unknown
          p_job_id: string
          p_signer_name: string
          p_user_agent?: string
          p_version_id: string
        }
        Returns: string
      }
      stamp_captura_galleries: {
        Args: { p_company: string; p_galleries: number[] }
        Returns: undefined
      }
      start_production: { Args: { p_job: string }; Returns: number }
      submit_schedule: { Args: { p_schedule_id: string }; Returns: string }
      support_drop_quiet: {
        Args: { p_company: string; p_senders: string[] }
        Returns: number
      }
      support_drop_quiet_rules: {
        Args: { p_company: string; p_rules: Json }
        Returns: number
      }
      support_ingest: {
        Args: {
          p_company: string
          p_customer?: string
          p_mailbox: string
          p_messages: Json
          p_subject: string
          p_thread_id: string
        }
        Returns: Json
      }
      support_reclassify: { Args: never; Returns: number }
      support_block_sender: { Args: { p_conversation: string; p_scope: string }; Returns: number }
      support_unblock_sender: { Args: { p_block: string }; Returns: number }
      support_file_begin: { Args: { p_company: string; p_conversation: string }; Returns: Json }
      support_file_finish: {
        Args: { p_company: string; p_conversation: string; p_category: string | null; p_sentiment: string | null; p_orders: string[] }
        Returns: undefined
      }
      support_note_answered: {
        Args: { p_message: string }
        Returns: undefined
      }
      support_note_for: {
        Args: { p_conversation: string; p_for: string; p_body: string; p_task?: boolean; p_due?: string }
        Returns: string
      }
      support_conversation_orders: {
        Args: { p_conversation: string }
        Returns: {
          order_id: number
          source: string
          order_date: string
          order_type: string
          status: string
          fulfillment: string
          delivery: string
          total: number | null
          refunded: number | null
          gallery_title: string | null
          job_id: string | null
          job_name: string | null
          org_id: string | null
          org_name: string | null
        }[]
      }
      support_set_attachments: {
        Args: { p_company: string; p_items: Json }
        Returns: number
      }
      support_sync_mark: {
        Args: {
          p_company: string
          p_error?: string
          p_mailbox: string
          p_through?: string
        }
        Returns: undefined
      }
      unlink_gallery_job: { Args: { p_job: string }; Returns: undefined }
    }
    Enums: {
      action_kind: "read" | "draft" | "propose" | "never"
      action_status:
        | "proposed"
        | "approved"
        | "edited"
        | "sent"
        | "executed"
        | "rejected"
        | "failed"
        | "blocked"
        | "flagged"
      app_role:
        | "owner"
        | "admin"
        | "office"
        | "support"
        | "crew"
        | "coordinator"
      delivery_method: "league_delivery" | "mailer"
      job_status:
        | "held"
        | "planning"
        | "in_production"
        | "at_lab"
        | "delivered"
        | "complete"
        | "archived"
        | "cancelled"
        | "released"
      kb_shelf: "answers" | "support" | "handbook"
      kb_status: "published" | "draft" | "retired"
      offer_stage:
        | "not_offered"
        | "offered"
        | "held"
        | "confirmed"
        | "declined"
        | "no_reply"
      org_type:
        | "league"
        | "club"
        | "swim_team"
        | "school"
        | "single_team"
        | "other"
      production_stage:
        | "import"
        | "editing"
        | "upload"
        | "composites"
        | "gallery_prep"
        | "qa_marketing"
        | "complete"
      shift_status: "draft" | "open" | "filled" | "cancelled"
      support_status:
        | "new"
        | "open"
        | "waiting_customer"
        | "waiting_lab"
        | "closed"
      task_status: "todo" | "in_progress" | "waiting" | "done" | "cancelled"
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
      action_kind: ["read", "draft", "propose", "never"],
      action_status: [
        "proposed",
        "approved",
        "edited",
        "sent",
        "executed",
        "rejected",
        "failed",
        "blocked",
        "flagged",
      ],
      app_role: ["owner", "admin", "office", "support", "crew", "coordinator"],
      delivery_method: ["league_delivery", "mailer"],
      job_status: [
        "held",
        "planning",
        "in_production",
        "at_lab",
        "delivered",
        "complete",
        "archived",
        "cancelled",
        "released",
      ],
      kb_shelf: ["answers", "support", "handbook"],
      kb_status: ["published", "draft", "retired"],
      offer_stage: [
        "not_offered",
        "offered",
        "held",
        "confirmed",
        "declined",
        "no_reply",
      ],
      org_type: [
        "league",
        "club",
        "swim_team",
        "school",
        "single_team",
        "other",
      ],
      production_stage: [
        "import",
        "editing",
        "upload",
        "composites",
        "gallery_prep",
        "qa_marketing",
        "complete",
      ],
      shift_status: ["draft", "open", "filled", "cancelled"],
      support_status: [
        "new",
        "open",
        "waiting_customer",
        "waiting_lab",
        "closed",
      ],
      task_status: ["todo", "in_progress", "waiting", "done", "cancelled"],
    },
  },
} as const
