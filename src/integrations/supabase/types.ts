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
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      audit_logs: {
        Row: {
          action: string
          created_at: string
          details: NonNullable<Json>
          id: string
          organization_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          organization_id?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          organization_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      gateway_events: {
        Row: {
          created_at: string
          event_id: string
          event_type: string
          gateway: string
          id: string
          payload: NonNullable<Json>
          processed_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          event_type: string
          gateway: string
          id?: string
          payload: NonNullable<Json>
          processed_at?: string | null
        }
        Update: {
          created_at?: string
          event_id?: string
          event_type?: string
          gateway?: string
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
        }
        Relationships: []
      }
      machine_brands: {
        Row: {
          created_at: string
          id: string
          logo_path: string | null
          name: string
          organization_id: string
          post_name: string | null
          post_source: string | null
          profile_names: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          logo_path?: string | null
          name: string
          organization_id?: string
          post_name?: string | null
          post_source?: string | null
          profile_names?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          logo_path?: string | null
          name?: string
          organization_id?: string
          post_name?: string | null
          post_source?: string | null
          profile_names?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "machine_brands_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      machine_profile_sets: {
        Row: {
          created_at: string
          deleted_builtins: NonNullable<Json>
          organization_id: string
          profiles: NonNullable<Json>
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_builtins?: NonNullable<Json>
          organization_id?: string
          profiles?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          deleted_builtins?: NonNullable<Json>
          organization_id?: string
          profiles?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "machine_profile_sets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      material_textures: {
        Row: {
          aliases: string[]
          brand: string | null
          category: string
          color_hex: string
          created_at: string
          grain_direction: string
          id: string
          name: string
          organization_id: string
          texture_path: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          brand?: string | null
          category?: string
          color_hex?: string
          created_at?: string
          grain_direction?: string
          id?: string
          name: string
          organization_id?: string
          texture_path?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          aliases?: string[]
          brand?: string | null
          category?: string
          color_hex?: string
          created_at?: string
          grain_direction?: string
          id?: string
          name?: string
          organization_id?: string
          texture_path?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "material_textures_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      nesting_results: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          id: string
          organization_id: string
          project_id: string
          stale: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data: NonNullable<Json>
          id?: string
          organization_id?: string
          project_id: string
          stale?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          organization_id?: string
          project_id?: string
          stale?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nesting_results_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nesting_results_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      offcut_stock_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          offcut_id: string
          organization_id: string
          project_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          offcut_id: string
          organization_id: string
          project_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          offcut_id?: string
          organization_id?: string
          project_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "offcut_stock_events_offcut_id_fkey"
            columns: ["offcut_id"]
            isOneToOne: false
            referencedRelation: "offcuts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offcut_stock_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offcut_stock_events_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      offcuts: {
        Row: {
          consumed_at: string | null
          consumed_project_id: string | null
          created_at: string
          height: number
          id: string
          material: string
          notes: string | null
          organization_id: string
          origin_project_id: string | null
          reserved_at: string | null
          reserved_project_id: string | null
          source: string
          thickness: number
          updated_at: string
          user_id: string
          width: number
        }
        ComputedFields: never
        Insert: {
          consumed_at?: string | null
          consumed_project_id?: string | null
          created_at?: string
          height: number
          id?: string
          material: string
          notes?: string | null
          organization_id?: string
          origin_project_id?: string | null
          reserved_at?: string | null
          reserved_project_id?: string | null
          source?: string
          thickness: number
          updated_at?: string
          user_id: string
          width: number
        }
        Update: {
          consumed_at?: string | null
          consumed_project_id?: string | null
          created_at?: string
          height?: number
          id?: string
          material?: string
          notes?: string | null
          organization_id?: string
          origin_project_id?: string | null
          reserved_at?: string | null
          reserved_project_id?: string | null
          source?: string
          thickness?: number
          updated_at?: string
          user_id?: string
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "offcuts_consumed_project_id_fkey"
            columns: ["consumed_project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offcuts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offcuts_origin_project_id_fkey"
            columns: ["origin_project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offcuts_reserved_project_id_fkey"
            columns: ["reserved_project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          id: string
          organization_id: string
          role: Database["public"]["Enums"]["org_role"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          organization_id: string
          role?: Database["public"]["Enums"]["org_role"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          organization_id?: string
          role?: Database["public"]["Enums"]["org_role"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          document: string | null
          email: string | null
          expires_at: string | null
          features: NonNullable<Json>
          id: string
          limits: NonNullable<Json>
          name: string
          phone: string | null
          pix: NonNullable<Json>
          plan_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document?: string | null
          email?: string | null
          expires_at?: string | null
          features?: NonNullable<Json>
          id?: string
          limits?: NonNullable<Json>
          name: string
          phone?: string | null
          pix?: NonNullable<Json>
          plan_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          document?: string | null
          email?: string | null
          expires_at?: string | null
          features?: NonNullable<Json>
          id?: string
          limits?: NonNullable<Json>
          name?: string
          phone?: string | null
          pix?: NonNullable<Json>
          plan_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizations_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_receipts: {
        Row: {
          amount: number | null
          created_at: string
          file_path: string
          id: string
          note: string | null
          organization_id: string
          payment_id: string | null
          reject_reason: string | null
          status: string
          updated_at: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          created_at?: string
          file_path: string
          id?: string
          note?: string | null
          organization_id?: string
          payment_id?: string | null
          reject_reason?: string | null
          status?: string
          updated_at?: string
          uploaded_by?: string
        }
        Update: {
          amount?: number | null
          created_at?: string
          file_path?: string
          id?: string
          note?: string | null
          organization_id?: string
          payment_id?: string | null
          reject_reason?: string | null
          status?: string
          updated_at?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_receipts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_receipts_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number | null
          created_at: string
          currency: string | null
          gateway: string | null
          gateway_payment_id: string | null
          id: string
          method: string | null
          organization_id: string
          paid_at: string | null
          status: string
          subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          created_at?: string
          currency?: string | null
          gateway?: string | null
          gateway_payment_id?: string | null
          id?: string
          method?: string | null
          organization_id: string
          paid_at?: string | null
          status?: string
          subscription_id?: string | null
        }
        Update: {
          amount?: number | null
          created_at?: string
          currency?: string | null
          gateway?: string | null
          gateway_payment_id?: string | null
          id?: string
          method?: string | null
          organization_id?: string
          paid_at?: string | null
          status?: string
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      plans: {
        Row: {
          code: string
          created_at: string
          description: string | null
          features: NonNullable<Json>
          id: string
          limits: NonNullable<Json>
          monthly_price: number | null
          name: string
          sort_order: number
          status: string
          updated_at: string
          yearly_price: number | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          features?: NonNullable<Json>
          id?: string
          limits?: NonNullable<Json>
          monthly_price?: number | null
          name: string
          sort_order?: number
          status?: string
          updated_at?: string
          yearly_price?: number | null
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          features?: NonNullable<Json>
          id?: string
          limits?: NonNullable<Json>
          monthly_price?: number | null
          name?: string
          sort_order?: number
          status?: string
          updated_at?: string
          yearly_price?: number | null
        }
        Relationships: []
      }
      platform_admins: {
        Row: {
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      platform_settings: {
        Row: {
          cancel_policy: string
          id: number
          trial_days: number
          trial_plan_code: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cancel_policy?: string
          id?: number
          trial_days?: number
          trial_plan_code?: string
          updated_at?: string
        }
        Update: {
          cancel_policy?: string
          id?: number
          trial_days?: number
          trial_plan_code?: string
          updated_at?: string
        }
        Relationships: []
      }
      production_events: {
        Row: {
          actor_id: string | null
          created_at: string
          event_key: string
          event_type: string
          id: string
          lot_id: string
          organization_id: string
          payload: NonNullable<Json>
          piece_unit_id: string | null
          station_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          event_key: string
          event_type: string
          id?: string
          lot_id: string
          organization_id: string
          payload?: NonNullable<Json>
          piece_unit_id?: string | null
          station_id?: string | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          event_key?: string
          event_type?: string
          id?: string
          lot_id?: string
          organization_id?: string
          payload?: NonNullable<Json>
          piece_unit_id?: string | null
          station_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "production_events_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "production_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_events_piece_unit_id_fkey"
            columns: ["piece_unit_id"]
            isOneToOne: false
            referencedRelation: "production_piece_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_events_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "production_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      production_lots: {
        Row: {
          client_name: string | null
          code: string
          created_at: string
          id: string
          organization_id: string
          project_name: string
          released_at: string
          released_by: string | null
          source_project_id: string | null
          source_snapshot: NonNullable<Json>
          status: string
        }
        ComputedFields: never
        Insert: {
          client_name?: string | null
          code: string
          created_at?: string
          id?: string
          organization_id: string
          project_name: string
          released_at?: string
          released_by?: string | null
          source_project_id?: string | null
          source_snapshot: NonNullable<Json>
          status?: string
        }
        Update: {
          client_name?: string | null
          code?: string
          created_at?: string
          id?: string
          organization_id?: string
          project_name?: string
          released_at?: string
          released_by?: string | null
          source_project_id?: string | null
          source_snapshot?: NonNullable<Json>
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_lots_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_lots_source_project_id_fkey"
            columns: ["source_project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      production_members: {
        Row: {
          created_at: string
          organization_id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          organization_id: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      production_piece_units: {
        Row: {
          copy_number: number
          created_at: string
          id: string
          lot_id: string
          organization_id: string
          piece_snapshot: NonNullable<Json>
          source_piece_code: string
          source_piece_id: string
          tracking_code: string
        }
        ComputedFields: never
        Insert: {
          copy_number: number
          created_at?: string
          id?: string
          lot_id: string
          organization_id: string
          piece_snapshot: NonNullable<Json>
          source_piece_code: string
          source_piece_id: string
          tracking_code: string
        }
        Update: {
          copy_number?: number
          created_at?: string
          id?: string
          lot_id?: string
          organization_id?: string
          piece_snapshot?: NonNullable<Json>
          source_piece_code?: string
          source_piece_id?: string
          tracking_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_piece_units_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "production_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_piece_units_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      production_station_access: {
        Row: {
          organization_id: string
          station_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          organization_id: string
          station_id: string
          user_id: string
        }
        Update: {
          organization_id?: string
          station_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_station_access_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_station_access_organization_id_user_id_fkey"
            columns: ["organization_id", "user_id"]
            isOneToOne: false
            referencedRelation: "production_members"
            referencedColumns: ["organization_id", "user_id"]
          },
          {
            foreignKeyName: "production_station_access_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "production_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      production_stations: {
        Row: {
          active: boolean
          code: string
          created_at: string
          id: string
          name: string
          organization_id: string
          position: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          id?: string
          name: string
          organization_id: string
          position: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          id?: string
          name?: string
          organization_id?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "production_stations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      production_volume_items: {
        Row: {
          added_at: string
          added_by: string | null
          id: string
          lot_id: string
          module_code: string
          organization_id: string
          piece_unit_id: string
          volume_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by?: string | null
          id?: string
          lot_id: string
          module_code: string
          organization_id: string
          piece_unit_id: string
          volume_id: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          id?: string
          lot_id?: string
          module_code?: string
          organization_id?: string
          piece_unit_id?: string
          volume_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_volume_items_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "production_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_volume_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_volume_items_piece_unit_id_fkey"
            columns: ["piece_unit_id"]
            isOneToOne: true
            referencedRelation: "production_piece_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_volume_items_volume_id_organization_id_lot_id_m_fkey"
            columns: ["volume_id", "organization_id", "lot_id", "module_code"]
            isOneToOne: false
            referencedRelation: "production_volumes"
            referencedColumns: [
              "id",
              "organization_id",
              "lot_id",
              "module_code",
            ]
          },
        ]
      }
      production_volumes: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          lot_id: string
          module_code: string
          organization_id: string
          status: string
          volume_number: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          lot_id: string
          module_code: string
          organization_id: string
          status?: string
          volume_number: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          lot_id?: string
          module_code?: string
          organization_id?: string
          status?: string
          volume_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "production_volumes_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "production_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_volumes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          name: string | null
          organization_id: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          name?: string | null
          organization_id: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string | null
          name?: string | null
          organization_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      project_pieces: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          id: string
          organization_id: string
          position: number
          project_id: string
          source: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data: NonNullable<Json>
          id?: string
          organization_id?: string
          position?: number
          project_id: string
          source?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          organization_id?: string
          position?: number
          project_id?: string
          source?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_pieces_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_pieces_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          client: string | null
          created_at: string
          grain_y_axis_version: number
          id: string
          name: string
          organization_id: string
          project_data: NonNullable<Json>
          settings: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          client?: string | null
          created_at?: string
          grain_y_axis_version?: number
          id?: string
          name: string
          organization_id?: string
          project_data?: NonNullable<Json>
          settings?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          client?: string | null
          created_at?: string
          grain_y_axis_version?: number
          id?: string
          name?: string
          organization_id?: string
          project_data?: NonNullable<Json>
          settings?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_scenes: {
        Row: {
          created_at: string
          id: string
          name: string
          organization_id: string
          scene: NonNullable<Json>
          share_token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          organization_id?: string
          scene: NonNullable<Json>
          share_token?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          organization_id?: string
          scene?: NonNullable<Json>
          share_token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_scenes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          billing_cycle: string | null
          cancel_at_period_end: boolean
          created_at: string
          current_period_end: string | null
          expires_at: string | null
          gateway: string | null
          gateway_customer_id: string | null
          gateway_subscription_id: string | null
          id: string
          organization_id: string
          plan_id: string | null
          started_at: string
          status: Database["public"]["Enums"]["subscription_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          billing_cycle?: string | null
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          expires_at?: string | null
          gateway?: string | null
          gateway_customer_id?: string | null
          gateway_subscription_id?: string | null
          id?: string
          organization_id: string
          plan_id?: string | null
          started_at?: string
          status?: Database["public"]["Enums"]["subscription_status"]
          updated_at?: string
        }
        Update: {
          billing_cycle?: string | null
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          expires_at?: string | null
          gateway?: string | null
          gateway_customer_id?: string | null
          gateway_subscription_id?: string | null
          id?: string
          organization_id?: string
          plan_id?: string | null
          started_at?: string
          status?: Database["public"]["Enums"]["subscription_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      tool_presets: {
        Row: {
          created_at: string
          id: string
          name: string
          organization_id: string
          tools: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          organization_id?: string
          tools?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          organization_id?: string
          tools?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tool_presets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_production_volume_piece: {
        Args: { p_tracking_code: string; p_volume_id: string }
        Returns: string
      }
      can_write_org: { Args: { _org: string }; Returns: boolean }
      close_production_volume: {
        Args: { p_volume_id: string }
        Returns: string
      }
      consume_reserved_offcut: { Args: { p_offcut_id: string }; Returns: Json }
      create_production_volume: {
        Args: { p_lot_id: string; p_module_code: string }
        Returns: string
      }
      effective_subscription_status: {
        Args: { _org: string }
        Returns: Database["public"]["Enums"]["subscription_status"]
      }
      ensure_my_org: { Args: Record<PropertyKey, never>; Returns: string }
      get_shared_scene: { Args: { p_token: string }; Returns: Json }
      has_org_role: {
        Args: {
          _org: string
          _roles: Database["public"]["Enums"]["org_role"][]
        }
        Returns: boolean
      }
      is_platform_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      log_event: {
        Args: { _action: string; _details?: Json }
        Returns: undefined
      }
      manage_production_member: {
        Args: { p_role: string; p_user_id: string }
        Returns: undefined
      }
      manage_production_station: {
        Args: {
          p_active: boolean
          p_code: string
          p_name: string
          p_position: number
          p_station_id: string
        }
        Returns: string
      }
      manage_production_station_access: {
        Args: { p_allowed: boolean; p_station_id: string; p_user_id: string }
        Returns: undefined
      }
      org_has_access: { Args: { _org: string }; Returns: boolean }
      org_limit: { Args: { _key: string; _org: string }; Returns: number }
      org_within_limit: {
        Args: { _key: string; _org: string }
        Returns: boolean
      }
      provision_user: {
        Args: { _email: string; _org_name: string; _user: string }
        Returns: string
      }
      register_check_scan: {
        Args: { p_event_key: string; p_tracking_code: string }
        Returns: {
          event_id: string
          lot_code: string
          piece_unit_id: string
          scanned_at: string
        }[]
      }
      register_cut_scan: {
        Args: { p_event_key: string; p_tracking_code: string }
        Returns: {
          event_id: string
          lot_code: string
          piece_unit_id: string
          scanned_at: string
        }[]
      }
      register_edge_scan: {
        Args: { p_event_key: string; p_tracking_code: string }
        Returns: {
          event_id: string
          lot_code: string
          piece_unit_id: string
          scanned_at: string
        }[]
      }
      register_pack_scan: {
        Args: { p_event_key: string; p_tracking_code: string }
        Returns: {
          event_id: string
          lot_code: string
          piece_unit_id: string
          scanned_at: string
        }[]
      }
      release_production_lot: {
        Args: { p_project_id: string }
        Returns: string
      }
      release_reserved_offcut: {
        Args: { p_offcut_id: string }
        Returns: boolean
      }
      reserve_project_offcuts: {
        Args: { p_project_id: string }
        Returns: number
      }
      user_org_id: { Args: Record<PropertyKey, never>; Returns: string }
    }
    Enums: {
      org_role: "admin" | "user" | "viewer"
      subscription_status:
        | "TRIAL"
        | "ACTIVE"
        | "PAST_DUE"
        | "CANCELED"
        | "EXPIRED"
        | "SUSPENDED"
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
      org_role: ["admin", "user", "viewer"],
      subscription_status: [
        "TRIAL",
        "ACTIVE",
        "PAST_DUE",
        "CANCELED",
        "EXPIRED",
        "SUSPENDED",
      ],
    },
  },
} as const
