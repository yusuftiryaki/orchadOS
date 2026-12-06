export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      ai_assessment_detail: {
        Row: {
          assessment_id: string;
          batch_ids: string[];
          cache_creation_input_tokens: number;
          cache_read_input_tokens: number;
          config_key: string;
          cost_usd: number;
          created_at: string;
          final_model: string;
          final_stage: number;
          flags: string[];
          input_tokens: number;
          models: string[];
          org_id: string;
          output_tokens: number;
          parcel_id: string;
          prompt_version: string;
          review_reasons: string[];
          session_id: string;
          tree_id: string;
          tree_visible: string;
        };
        ComputedFields: never;
        Insert: {
          assessment_id: string;
          batch_ids?: string[];
          cache_creation_input_tokens?: number;
          cache_read_input_tokens?: number;
          config_key: string;
          cost_usd?: number;
          created_at?: string;
          final_model: string;
          final_stage: number;
          flags?: string[];
          input_tokens?: number;
          models: string[];
          org_id: string;
          output_tokens?: number;
          parcel_id: string;
          prompt_version: string;
          review_reasons?: string[];
          session_id: string;
          tree_id: string;
          tree_visible: string;
        };
        Update: {
          assessment_id?: string;
          batch_ids?: string[];
          cache_creation_input_tokens?: number;
          cache_read_input_tokens?: number;
          config_key?: string;
          cost_usd?: number;
          created_at?: string;
          final_model?: string;
          final_stage?: number;
          flags?: string[];
          input_tokens?: number;
          models?: string[];
          org_id?: string;
          output_tokens?: number;
          parcel_id?: string;
          prompt_version?: string;
          review_reasons?: string[];
          session_id?: string;
          tree_id?: string;
          tree_visible?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_assessment_detail_assessment_id_parcel_id_org_id_fkey";
            columns: ["assessment_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "assessment";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "ai_assessment_detail_assessment_id_parcel_id_org_id_fkey";
            columns: ["assessment_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree_latest_assessment";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "ai_assessment_detail_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "ai_assessment_detail_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      application_garden: {
        Row: {
          application_id: string;
          boundary: unknown;
          created_at: string;
          customer_user_id: string;
          declared_area_m2: number;
          district: string | null;
          estimated_tree_count: number | null;
          id: string;
          irrigation: Database["public"]["Enums"]["irrigation_type"];
          name: string;
          org_id: string;
          parcel_id: string | null;
          position: unknown;
          position_uncertainty_m: number;
          province: string | null;
          sort_order: number;
          species: string;
          updated_at: string;
          verification_note: string | null;
          verified_area_m2: number | null;
          verified_at: string | null;
          verified_by: string | null;
          village: string | null;
          withdrawn_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          boundary?: unknown;
          created_at?: string;
          customer_user_id: string;
          declared_area_m2: number;
          district?: string | null;
          estimated_tree_count?: number | null;
          id?: string;
          irrigation?: Database["public"]["Enums"]["irrigation_type"];
          name: string;
          org_id: string;
          parcel_id?: string | null;
          position: unknown;
          position_uncertainty_m?: number;
          province?: string | null;
          sort_order?: number;
          species?: string;
          updated_at?: string;
          verification_note?: string | null;
          verified_area_m2?: number | null;
          verified_at?: string | null;
          verified_by?: string | null;
          village?: string | null;
          withdrawn_at?: string | null;
        };
        Update: {
          application_id?: string;
          boundary?: unknown;
          created_at?: string;
          customer_user_id?: string;
          declared_area_m2?: number;
          district?: string | null;
          estimated_tree_count?: number | null;
          id?: string;
          irrigation?: Database["public"]["Enums"]["irrigation_type"];
          name?: string;
          org_id?: string;
          parcel_id?: string | null;
          position?: unknown;
          position_uncertainty_m?: number;
          province?: string | null;
          sort_order?: number;
          species?: string;
          updated_at?: string;
          verification_note?: string | null;
          verified_area_m2?: number | null;
          verified_at?: string | null;
          verified_by?: string | null;
          village?: string | null;
          withdrawn_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "application_garden_application_id_customer_user_id_org_id_fkey";
            columns: ["application_id", "customer_user_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_application";
            referencedColumns: ["id", "customer_user_id", "org_id"];
          },
          {
            foreignKeyName: "application_garden_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "application_garden_parcel_id_fkey";
            columns: ["parcel_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "application_garden_species_fkey";
            columns: ["species"];
            isOneToOne: false;
            referencedRelation: "fruit_species";
            referencedColumns: ["code"];
          },
        ];
      };
      assessment: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          assessed_at: string;
          assessed_by: string | null;
          auto_approved: boolean;
          confidence: number | null;
          created_at: string;
          id: string;
          methodology_version: string | null;
          model_name: string | null;
          model_version: string | null;
          notes: string | null;
          org_id: string;
          overall_class: Database["public"]["Enums"]["health_class"] | null;
          parcel_id: string;
          session_id: string;
          source: Database["public"]["Enums"]["assessment_source"];
          tree_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          assessed_at?: string;
          assessed_by?: string | null;
          auto_approved?: boolean;
          confidence?: number | null;
          created_at?: string;
          id?: string;
          methodology_version?: string | null;
          model_name?: string | null;
          model_version?: string | null;
          notes?: string | null;
          org_id: string;
          overall_class?: Database["public"]["Enums"]["health_class"] | null;
          parcel_id: string;
          session_id: string;
          source: Database["public"]["Enums"]["assessment_source"];
          tree_id?: string | null;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          assessed_at?: string;
          assessed_by?: string | null;
          auto_approved?: boolean;
          confidence?: number | null;
          created_at?: string;
          id?: string;
          methodology_version?: string | null;
          model_name?: string | null;
          model_version?: string | null;
          notes?: string | null;
          org_id?: string;
          overall_class?: Database["public"]["Enums"]["health_class"] | null;
          parcel_id?: string;
          session_id?: string;
          source?: Database["public"]["Enums"]["assessment_source"];
          tree_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "assessment_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "assessment_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "assessment_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      assessment_measurement: {
        Row: {
          assessment_id: string;
          measurement_id: string;
          org_id: string;
          parcel_id: string;
        };
        ComputedFields: never;
        Insert: {
          assessment_id: string;
          measurement_id: string;
          org_id: string;
          parcel_id: string;
        };
        Update: {
          assessment_id?: string;
          measurement_id?: string;
          org_id?: string;
          parcel_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assessment_measurement_assessment_id_parcel_id_org_id_fkey";
            columns: ["assessment_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "assessment";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "assessment_measurement_assessment_id_parcel_id_org_id_fkey";
            columns: ["assessment_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree_latest_assessment";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "assessment_measurement_measurement_id_parcel_id_org_id_fkey";
            columns: ["measurement_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "measurement";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "assessment_measurement_measurement_id_parcel_id_org_id_fkey";
            columns: ["measurement_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree_latest_measurement";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      asset: {
        Row: {
          byte_size: number | null;
          content_hash: string;
          created_at: string;
          id: string;
          kind: Database["public"]["Enums"]["asset_kind"];
          mime_type: string | null;
          org_id: string;
          params_hash: string | null;
          parcel_id: string;
          pipeline: string;
          pipeline_version: string;
          pose: Json | null;
          position: unknown;
          position_uncertainty_m: number | null;
          produced_at: string;
          quality_score: number | null;
          session_id: string;
          tree_id: string | null;
          uri: string;
        };
        ComputedFields: never;
        Insert: {
          byte_size?: number | null;
          content_hash: string;
          created_at?: string;
          id?: string;
          kind: Database["public"]["Enums"]["asset_kind"];
          mime_type?: string | null;
          org_id: string;
          params_hash?: string | null;
          parcel_id: string;
          pipeline: string;
          pipeline_version: string;
          pose?: Json | null;
          position?: unknown;
          position_uncertainty_m?: number | null;
          produced_at?: string;
          quality_score?: number | null;
          session_id: string;
          tree_id?: string | null;
          uri: string;
        };
        Update: {
          byte_size?: number | null;
          content_hash?: string;
          created_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["asset_kind"];
          mime_type?: string | null;
          org_id?: string;
          params_hash?: string | null;
          parcel_id?: string;
          pipeline?: string;
          pipeline_version?: string;
          pose?: Json | null;
          position?: unknown;
          position_uncertainty_m?: number | null;
          produced_at?: string;
          quality_score?: number | null;
          session_id?: string;
          tree_id?: string | null;
          uri?: string;
        };
        Relationships: [
          {
            foreignKeyName: "asset_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "asset_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "asset_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      asset_source: {
        Row: {
          asset_id: string;
          created_at: string;
          id: string;
          org_id: string;
          parcel_id: string;
          source_asset_id: string | null;
          source_capture_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          asset_id: string;
          created_at?: string;
          id?: string;
          org_id: string;
          parcel_id: string;
          source_asset_id?: string | null;
          source_capture_id?: string | null;
        };
        Update: {
          asset_id?: string;
          created_at?: string;
          id?: string;
          org_id?: string;
          parcel_id?: string;
          source_asset_id?: string | null;
          source_capture_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "asset_source_asset_id_parcel_id_org_id_fkey";
            columns: ["asset_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "asset";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "asset_source_source_asset_id_parcel_id_org_id_fkey";
            columns: ["source_asset_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "asset";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "asset_source_source_capture_id_parcel_id_org_id_fkey";
            columns: ["source_capture_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "capture";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      attachment_model: {
        Row: {
          active: boolean;
          code: string;
          created_at: string;
          defaults: NonNullable<Json>;
          id: string;
          kind: string;
          name: string;
          short_description: string;
          tank_l: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          code: string;
          created_at?: string;
          defaults?: NonNullable<Json>;
          id?: string;
          kind: string;
          name: string;
          short_description: string;
          tank_l?: number | null;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          code?: string;
          created_at?: string;
          defaults?: NonNullable<Json>;
          id?: string;
          kind?: string;
          name?: string;
          short_description?: string;
          tank_l?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      audit_event: {
        Row: {
          action: string;
          actor_role: string;
          actor_user_id: string | null;
          created_at: string;
          details: NonNullable<Json>;
          entity_id: string | null;
          entity_type: string;
          id: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_role: string;
          actor_user_id?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          entity_id?: string | null;
          entity_type: string;
          id?: string;
          org_id: string;
        };
        Update: {
          action?: string;
          actor_role?: string;
          actor_user_id?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          entity_id?: string | null;
          entity_type?: string;
          id?: string;
          org_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audit_event_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      boundary: {
        Row: {
          area_m2: number | null;
          created_at: string;
          created_by: string | null;
          geom: unknown;
          id: string;
          org_id: string;
          owner_approved_at: string | null;
          owner_approved_by: string | null;
          parcel_id: string;
          session_id: string | null;
          source: Database["public"]["Enums"]["boundary_source"];
          surveyed_at: string | null;
          version: number;
          vertex_uncertainty_m: number | null;
        };
        ComputedFields: never;
        Insert: {
          area_m2?: never;
          created_at?: string;
          created_by?: string | null;
          geom: unknown;
          id?: string;
          org_id: string;
          owner_approved_at?: string | null;
          owner_approved_by?: string | null;
          parcel_id: string;
          session_id?: string | null;
          source: Database["public"]["Enums"]["boundary_source"];
          surveyed_at?: string | null;
          version: number;
          vertex_uncertainty_m?: number | null;
        };
        Update: {
          area_m2?: never;
          created_at?: string;
          created_by?: string | null;
          geom?: unknown;
          id?: string;
          org_id?: string;
          owner_approved_at?: string | null;
          owner_approved_by?: string | null;
          parcel_id?: string;
          session_id?: string | null;
          source?: Database["public"]["Enums"]["boundary_source"];
          surveyed_at?: string | null;
          version?: number;
          vertex_uncertainty_m?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "boundary_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "boundary_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      calibration: {
        Row: {
          chip_id: number;
          created_at: string;
          extrinsics: Json | null;
          id: string;
          intrinsics: Json | null;
          org_id: string;
          rig_id: string;
          sensor_id: string | null;
          valid_from: string;
          valid_to: string | null;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          chip_id?: never;
          created_at?: string;
          extrinsics?: Json | null;
          id?: string;
          intrinsics?: Json | null;
          org_id: string;
          rig_id: string;
          sensor_id?: string | null;
          valid_from: string;
          valid_to?: string | null;
          version: string;
        };
        Update: {
          chip_id?: never;
          created_at?: string;
          extrinsics?: Json | null;
          id?: string;
          intrinsics?: Json | null;
          org_id?: string;
          rig_id?: string;
          sensor_id?: string | null;
          valid_from?: string;
          valid_to?: string | null;
          version?: string;
        };
        Relationships: [
          {
            foreignKeyName: "calibration_rig_id_org_id_fkey";
            columns: ["rig_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "rig";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "calibration_sensor_id_org_id_fkey";
            columns: ["sensor_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "sensor";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      capture: {
        Row: {
          byte_size: number | null;
          calibration_id: string | null;
          captured_by: string | null;
          content_hash: string;
          created_at: string;
          ended_at: string | null;
          id: string;
          kind: Database["public"]["Enums"]["capture_kind"];
          metadata: NonNullable<Json>;
          mime_type: string | null;
          org_id: string;
          parcel_id: string;
          position: unknown;
          position_uncertainty_m: number | null;
          rig_id: string | null;
          sensor_id: string | null;
          session_id: string;
          started_at: string;
          tree_id: string | null;
          uri: string;
        };
        ComputedFields: never;
        Insert: {
          byte_size?: number | null;
          calibration_id?: string | null;
          captured_by?: string | null;
          content_hash: string;
          created_at?: string;
          ended_at?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["capture_kind"];
          metadata?: NonNullable<Json>;
          mime_type?: string | null;
          org_id: string;
          parcel_id: string;
          position?: unknown;
          position_uncertainty_m?: number | null;
          rig_id?: string | null;
          sensor_id?: string | null;
          session_id: string;
          started_at: string;
          tree_id?: string | null;
          uri: string;
        };
        Update: {
          byte_size?: number | null;
          calibration_id?: string | null;
          captured_by?: string | null;
          content_hash?: string;
          created_at?: string;
          ended_at?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["capture_kind"];
          metadata?: NonNullable<Json>;
          mime_type?: string | null;
          org_id?: string;
          parcel_id?: string;
          position?: unknown;
          position_uncertainty_m?: number | null;
          rig_id?: string | null;
          sensor_id?: string | null;
          session_id?: string;
          started_at?: string;
          tree_id?: string | null;
          uri?: string;
        };
        Relationships: [
          {
            foreignKeyName: "capture_calibration_id_org_id_fkey";
            columns: ["calibration_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "calibration";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "capture_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "capture_rig_id_org_id_fkey";
            columns: ["rig_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "rig";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "capture_sensor_id_org_id_fkey";
            columns: ["sensor_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "sensor";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "capture_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "capture_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      chemical_stock: {
        Row: {
          id: string;
          label_path: string;
          note: string | null;
          org_id: string;
          parcel_id: string;
          prescription_id: string;
          product_name: string;
          received_at: string;
          received_by: string | null;
          registration_no: string;
          service_request_id: string;
          station_id: string;
          unit: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          label_path: string;
          note?: string | null;
          org_id: string;
          parcel_id: string;
          prescription_id: string;
          product_name: string;
          received_at?: string;
          received_by?: string | null;
          registration_no: string;
          service_request_id: string;
          station_id: string;
          unit: string;
        };
        Update: {
          id?: string;
          label_path?: string;
          note?: string | null;
          org_id?: string;
          parcel_id?: string;
          prescription_id?: string;
          product_name?: string;
          received_at?: string;
          received_by?: string | null;
          registration_no?: string;
          service_request_id?: string;
          station_id?: string;
          unit?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chemical_stock_prescription_id_org_id_fkey";
            columns: ["prescription_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "prescription";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "chemical_stock_service_request_id_parcel_id_org_id_fkey";
            columns: ["service_request_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_request";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "chemical_stock_station_id_org_id_fkey";
            columns: ["station_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "station";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      chemical_stock_movement: {
        Row: {
          at_our_cost: boolean | null;
          created_at: string;
          created_by: string | null;
          id: string;
          kind: string;
          org_id: string;
          preparation_id: string | null;
          quantity: number;
          reason: string | null;
          stock_id: string;
        };
        ComputedFields: never;
        Insert: {
          at_our_cost?: boolean | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind: string;
          org_id: string;
          preparation_id?: string | null;
          quantity: number;
          reason?: string | null;
          stock_id: string;
        };
        Update: {
          at_our_cost?: boolean | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          org_id?: string;
          preparation_id?: string | null;
          quantity?: number;
          reason?: string | null;
          stock_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chemical_stock_movement_preparation_id_org_id_fkey";
            columns: ["preparation_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "spray_preparation";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "chemical_stock_movement_stock_id_org_id_fkey";
            columns: ["stock_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "chemical_stock";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      coverage_report: {
        Row: {
          active_trees: number;
          blind_spot_cells: NonNullable<Json>;
          blind_spots: number;
          covered_trees: number;
          created_at: string;
          created_by: string | null;
          id: string;
          missing_slot_codes: string[];
          missing_trees: number | null;
          org_id: string;
          params_hash: string;
          parcel_id: string;
          passed: boolean | null;
          pipeline: string;
          pipeline_version: string;
          ratio: number | null;
          rescan_needed: boolean | null;
          rule: NonNullable<Json>;
          session_id: string;
          threshold: number;
          waived_at: string | null;
          waived_by: string | null;
          waiver_note: string | null;
        };
        ComputedFields: never;
        Insert: {
          active_trees: number;
          blind_spot_cells?: NonNullable<Json>;
          blind_spots: number;
          covered_trees: number;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          missing_slot_codes?: string[];
          missing_trees?: never;
          org_id: string;
          params_hash: string;
          parcel_id: string;
          passed?: never;
          pipeline: string;
          pipeline_version: string;
          ratio?: never;
          rescan_needed?: never;
          rule?: NonNullable<Json>;
          session_id: string;
          threshold: number;
          waived_at?: string | null;
          waived_by?: string | null;
          waiver_note?: string | null;
        };
        Update: {
          active_trees?: number;
          blind_spot_cells?: NonNullable<Json>;
          blind_spots?: number;
          covered_trees?: number;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          missing_slot_codes?: string[];
          missing_trees?: never;
          org_id?: string;
          params_hash?: string;
          parcel_id?: string;
          passed?: never;
          pipeline?: string;
          pipeline_version?: string;
          ratio?: never;
          rescan_needed?: never;
          rule?: NonNullable<Json>;
          session_id?: string;
          threshold?: number;
          waived_at?: string | null;
          waived_by?: string | null;
          waiver_note?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "coverage_report_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "coverage_report_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      device: {
        Row: {
          created_at: string;
          firmware_version: string | null;
          id: string;
          kind: Database["public"]["Enums"]["device_kind"];
          manufacturer: string;
          model: string;
          name: string | null;
          org_id: string;
          serial_number: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          firmware_version?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["device_kind"];
          manufacturer: string;
          model: string;
          name?: string | null;
          org_id: string;
          serial_number?: string | null;
        };
        Update: {
          created_at?: string;
          firmware_version?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["device_kind"];
          manufacturer?: string;
          model?: string;
          name?: string | null;
          org_id?: string;
          serial_number?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "device_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      finding: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          assessment_id: string | null;
          created_at: string;
          created_by: string | null;
          description: string;
          id: string;
          kind: string;
          location: unknown;
          org_id: string;
          parcel_id: string;
          position_uncertainty_m: number | null;
          recommendation: string | null;
          session_id: string;
          severity: Database["public"]["Enums"]["finding_severity"];
          tree_id: string | null;
          zone_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          assessment_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          description: string;
          id?: string;
          kind: string;
          location?: unknown;
          org_id: string;
          parcel_id: string;
          position_uncertainty_m?: number | null;
          recommendation?: string | null;
          session_id: string;
          severity: Database["public"]["Enums"]["finding_severity"];
          tree_id?: string | null;
          zone_id?: string | null;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          assessment_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          id?: string;
          kind?: string;
          location?: unknown;
          org_id?: string;
          parcel_id?: string;
          position_uncertainty_m?: number | null;
          recommendation?: string | null;
          session_id?: string;
          severity?: Database["public"]["Enums"]["finding_severity"];
          tree_id?: string | null;
          zone_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "finding_assessment_id_parcel_id_org_id_fkey";
            columns: ["assessment_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "assessment";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "finding_assessment_id_parcel_id_org_id_fkey";
            columns: ["assessment_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree_latest_assessment";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "finding_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "finding_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "finding_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "finding_zone_id_parcel_id_org_id_fkey";
            columns: ["zone_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "zone";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      finding_evidence: {
        Row: {
          asset_id: string;
          created_at: string;
          finding_id: string;
          org_id: string;
          parcel_id: string;
        };
        ComputedFields: never;
        Insert: {
          asset_id: string;
          created_at?: string;
          finding_id: string;
          org_id: string;
          parcel_id: string;
        };
        Update: {
          asset_id?: string;
          created_at?: string;
          finding_id?: string;
          org_id?: string;
          parcel_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "finding_evidence_asset_id_parcel_id_org_id_fkey";
            columns: ["asset_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "asset";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "finding_evidence_finding_id_parcel_id_org_id_fkey";
            columns: ["finding_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "finding";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      fleet_planner_org: {
        Row: {
          fleet_planner_enabled: boolean;
          org_id: string;
          poke_reason: string | null;
          poked_at: string | null;
          rerun_requested: boolean;
          station_network_enabled: boolean;
          updated_at: string;
          updated_by: string | null;
          work_end_hour: number;
          work_start_hour: number;
        };
        ComputedFields: never;
        Insert: {
          fleet_planner_enabled?: boolean;
          org_id: string;
          poke_reason?: string | null;
          poked_at?: string | null;
          rerun_requested?: boolean;
          station_network_enabled?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          work_end_hour?: number;
          work_start_hour?: number;
        };
        Update: {
          fleet_planner_enabled?: boolean;
          org_id?: string;
          poke_reason?: string | null;
          poked_at?: string | null;
          rerun_requested?: boolean;
          station_network_enabled?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          work_end_hour?: number;
          work_start_hour?: number;
        };
        Relationships: [
          {
            foreignKeyName: "fleet_planner_org_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      followup_request: {
        Row: {
          coverage_report_id: string | null;
          created_at: string;
          id: string;
          kind: Database["public"]["Enums"]["followup_kind"];
          note: string | null;
          org_id: string;
          origin: Database["public"]["Enums"]["followup_origin"];
          parcel_id: string;
          requested_by: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          source_session_id: string;
          status: Database["public"]["Enums"]["followup_status"];
          target_session_id: string | null;
          tree_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          coverage_report_id?: string | null;
          created_at?: string;
          id?: string;
          kind: Database["public"]["Enums"]["followup_kind"];
          note?: string | null;
          org_id: string;
          origin?: Database["public"]["Enums"]["followup_origin"];
          parcel_id: string;
          requested_by?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          source_session_id: string;
          status?: Database["public"]["Enums"]["followup_status"];
          target_session_id?: string | null;
          tree_id?: string | null;
        };
        Update: {
          coverage_report_id?: string | null;
          created_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["followup_kind"];
          note?: string | null;
          org_id?: string;
          origin?: Database["public"]["Enums"]["followup_origin"];
          parcel_id?: string;
          requested_by?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          source_session_id?: string;
          status?: Database["public"]["Enums"]["followup_status"];
          target_session_id?: string | null;
          tree_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "followup_request_coverage_report_id_parcel_id_org_id_fkey";
            columns: ["coverage_report_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "coverage_report";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "followup_request_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "followup_request_source_session_id_parcel_id_org_id_fkey";
            columns: ["source_session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "followup_request_target_session_id_parcel_id_org_id_fkey";
            columns: ["target_session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "followup_request_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      fruit_species: {
        Row: {
          active: boolean;
          code: string;
          has_methodology: boolean;
          name: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          code: string;
          has_methodology?: boolean;
          name: string;
          sort_order?: number;
        };
        Update: {
          active?: boolean;
          code?: string;
          has_methodology?: boolean;
          name?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      garden_removal: {
        Row: {
          access_days: number;
          access_notice_sent_at: string | null;
          access_revoked_at: string | null;
          access_until: string | null;
          at_period_end: boolean;
          blocked_reason: string | null;
          calculation: Json | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          completed_at: string | null;
          created_at: string;
          customer_note: string | null;
          customer_user_id: string;
          decided_by: string | null;
          effective_on: string | null;
          garden_name: string;
          id: string;
          initiated_by: string;
          notice_channel: string | null;
          notice_received_on: string | null;
          number: string;
          ops_note: string | null;
          order_id: string | null;
          order_item_id: string | null;
          org_id: string;
          owner_consent_note: string | null;
          parcel_id: string;
          reason: Database["public"]["Enums"]["garden_removal_reason"];
          refund_kurus: number | null;
          refund_mode: string | null;
          requested_at: string;
          requested_by: string | null;
          requested_effective_on: string;
          revoke_all_access: boolean;
          scheduled_at: string | null;
          status: Database["public"]["Enums"]["garden_removal_status"];
          timing: string | null;
          updated_at: string;
          withdrawal: boolean;
        };
        ComputedFields: never;
        Insert: {
          access_days: number;
          access_notice_sent_at?: string | null;
          access_revoked_at?: string | null;
          access_until?: string | null;
          at_period_end?: boolean;
          blocked_reason?: string | null;
          calculation?: Json | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          completed_at?: string | null;
          created_at?: string;
          customer_note?: string | null;
          customer_user_id: string;
          decided_by?: string | null;
          effective_on?: string | null;
          garden_name: string;
          id?: string;
          initiated_by: string;
          notice_channel?: string | null;
          notice_received_on?: string | null;
          number: string;
          ops_note?: string | null;
          order_id?: string | null;
          order_item_id?: string | null;
          org_id: string;
          owner_consent_note?: string | null;
          parcel_id: string;
          reason: Database["public"]["Enums"]["garden_removal_reason"];
          refund_kurus?: number | null;
          refund_mode?: string | null;
          requested_at?: string;
          requested_by?: string | null;
          requested_effective_on: string;
          revoke_all_access?: boolean;
          scheduled_at?: string | null;
          status?: Database["public"]["Enums"]["garden_removal_status"];
          timing?: string | null;
          updated_at?: string;
          withdrawal?: boolean;
        };
        Update: {
          access_days?: number;
          access_notice_sent_at?: string | null;
          access_revoked_at?: string | null;
          access_until?: string | null;
          at_period_end?: boolean;
          blocked_reason?: string | null;
          calculation?: Json | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          completed_at?: string | null;
          created_at?: string;
          customer_note?: string | null;
          customer_user_id?: string;
          decided_by?: string | null;
          effective_on?: string | null;
          garden_name?: string;
          id?: string;
          initiated_by?: string;
          notice_channel?: string | null;
          notice_received_on?: string | null;
          number?: string;
          ops_note?: string | null;
          order_id?: string | null;
          order_item_id?: string | null;
          org_id?: string;
          owner_consent_note?: string | null;
          parcel_id?: string;
          reason?: Database["public"]["Enums"]["garden_removal_reason"];
          refund_kurus?: number | null;
          refund_mode?: string | null;
          requested_at?: string;
          requested_by?: string | null;
          requested_effective_on?: string;
          revoke_all_access?: boolean;
          scheduled_at?: string | null;
          status?: Database["public"]["Enums"]["garden_removal_status"];
          timing?: string | null;
          updated_at?: string;
          withdrawal?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "garden_removal_order_id_customer_user_id_org_id_fkey";
            columns: ["order_id", "customer_user_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_order";
            referencedColumns: ["id", "customer_user_id", "org_id"];
          },
          {
            foreignKeyName: "garden_removal_order_item_id_order_id_fkey";
            columns: ["order_item_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "service_order_item";
            referencedColumns: ["id", "order_id"];
          },
          {
            foreignKeyName: "garden_removal_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "garden_removal_parcel_id_fkey";
            columns: ["parcel_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id"];
          },
        ];
      };
      lidar_registration: {
        Row: {
          auto_verdict: string;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string | null;
          id: string;
          method: string;
          method_version: string;
          metrics: NonNullable<Json>;
          org_id: string;
          params_hash: string;
          parcel_id: string;
          ppk_status: string;
          reasons: string[];
          recorded_by: string | null;
          run_id: string;
          session_id: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          auto_verdict: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          id?: string;
          method: string;
          method_version: string;
          metrics?: NonNullable<Json>;
          org_id: string;
          params_hash: string;
          parcel_id: string;
          ppk_status: string;
          reasons?: string[];
          recorded_by?: string | null;
          run_id: string;
          session_id: string;
          status: string;
        };
        Update: {
          auto_verdict?: string;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          id?: string;
          method?: string;
          method_version?: string;
          metrics?: NonNullable<Json>;
          org_id?: string;
          params_hash?: string;
          parcel_id?: string;
          ppk_status?: string;
          reasons?: string[];
          recorded_by?: string | null;
          run_id?: string;
          session_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lidar_registration_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "lidar_registration_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      measurement: {
        Row: {
          confidence: number | null;
          created_at: string;
          id: string;
          measured_at: string;
          method: string;
          method_version: string;
          metric_definition_id: string;
          org_id: string;
          params_hash: string | null;
          parcel_id: string;
          recorded_by: string | null;
          registration_id: string | null;
          session_id: string;
          slot_id: string | null;
          source: Database["public"]["Enums"]["measurement_source"];
          subject: Database["public"]["Enums"]["measurement_subject"] | null;
          tree_id: string | null;
          uncertainty: number | null;
          unit: string | null;
          value_boolean: boolean | null;
          value_category: string | null;
          value_numeric: number | null;
          value_scale: number | null;
          zone_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          confidence?: number | null;
          created_at?: string;
          id?: string;
          measured_at: string;
          method: string;
          method_version: string;
          metric_definition_id: string;
          org_id: string;
          params_hash?: string | null;
          parcel_id: string;
          recorded_by?: string | null;
          registration_id?: string | null;
          session_id: string;
          slot_id?: string | null;
          source: Database["public"]["Enums"]["measurement_source"];
          subject?: never;
          tree_id?: string | null;
          uncertainty?: number | null;
          unit?: string | null;
          value_boolean?: boolean | null;
          value_category?: string | null;
          value_numeric?: number | null;
          value_scale?: number | null;
          zone_id?: string | null;
        };
        Update: {
          confidence?: number | null;
          created_at?: string;
          id?: string;
          measured_at?: string;
          method?: string;
          method_version?: string;
          metric_definition_id?: string;
          org_id?: string;
          params_hash?: string | null;
          parcel_id?: string;
          recorded_by?: string | null;
          registration_id?: string | null;
          session_id?: string;
          slot_id?: string | null;
          source?: Database["public"]["Enums"]["measurement_source"];
          subject?: never;
          tree_id?: string | null;
          uncertainty?: number | null;
          unit?: string | null;
          value_boolean?: boolean | null;
          value_category?: string | null;
          value_numeric?: number | null;
          value_scale?: number | null;
          zone_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "measurement_metric_definition_id_fkey";
            columns: ["metric_definition_id"];
            isOneToOne: false;
            referencedRelation: "metric_definition";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "measurement_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "measurement_registration_fk";
            columns: ["registration_id", "session_id"];
            isOneToOne: false;
            referencedRelation: "lidar_registration";
            referencedColumns: ["id", "session_id"];
          },
          {
            foreignKeyName: "measurement_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "measurement_slot_id_parcel_id_org_id_fkey";
            columns: ["slot_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "slot";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "measurement_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "measurement_zone_id_parcel_id_org_id_fkey";
            columns: ["zone_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "zone";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      measurement_evidence: {
        Row: {
          asset_id: string;
          created_at: string;
          measurement_id: string;
          org_id: string;
          parcel_id: string;
        };
        ComputedFields: never;
        Insert: {
          asset_id: string;
          created_at?: string;
          measurement_id: string;
          org_id: string;
          parcel_id: string;
        };
        Update: {
          asset_id?: string;
          created_at?: string;
          measurement_id?: string;
          org_id?: string;
          parcel_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "measurement_evidence_asset_id_parcel_id_org_id_fkey";
            columns: ["asset_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "asset";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "measurement_evidence_measurement_id_parcel_id_org_id_fkey";
            columns: ["measurement_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "measurement";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "measurement_evidence_measurement_id_parcel_id_org_id_fkey";
            columns: ["measurement_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree_latest_measurement";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      membership: {
        Row: {
          created_at: string;
          id: string;
          org_id: string;
          role: Database["public"]["Enums"]["org_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          org_id: string;
          role: Database["public"]["Enums"]["org_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          org_id?: string;
          role?: Database["public"]["Enums"]["org_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "membership_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      metric_definition: {
        Row: {
          card_visibility: Database["public"]["Enums"]["card_visibility"];
          categories: string[] | null;
          code: string;
          created_at: string;
          description: string | null;
          id: string;
          name: string;
          scale_max: number | null;
          scale_min: number | null;
          subject_kinds: Database["public"]["Enums"]["measurement_subject"][];
          unit: string | null;
          valid_seasons: Database["public"]["Enums"]["season"][];
          value_type: Database["public"]["Enums"]["metric_value_type"];
        };
        ComputedFields: never;
        Insert: {
          card_visibility: Database["public"]["Enums"]["card_visibility"];
          categories?: string[] | null;
          code: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          name: string;
          scale_max?: number | null;
          scale_min?: number | null;
          subject_kinds?: Database["public"]["Enums"]["measurement_subject"][];
          unit?: string | null;
          valid_seasons: Database["public"]["Enums"]["season"][];
          value_type: Database["public"]["Enums"]["metric_value_type"];
        };
        Update: {
          card_visibility?: Database["public"]["Enums"]["card_visibility"];
          categories?: string[] | null;
          code?: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          name?: string;
          scale_max?: number | null;
          scale_min?: number | null;
          subject_kinds?: Database["public"]["Enums"]["measurement_subject"][];
          unit?: string | null;
          valid_seasons?: Database["public"]["Enums"]["season"][];
          value_type?: Database["public"]["Enums"]["metric_value_type"];
        };
        Relationships: [];
      };
      notification: {
        Row: {
          attempts: number;
          channel: Database["public"]["Enums"]["notification_channel"];
          created_at: string;
          finding_id: string | null;
          id: string;
          last_error: string | null;
          locked_until: string | null;
          next_attempt_at: string;
          org_id: string;
          parcel_id: string | null;
          provider_message_id: string | null;
          recipient_user_id: string;
          ref_id: string | null;
          sent_at: string | null;
          sent_via: string | null;
          session_id: string | null;
          status: Database["public"]["Enums"]["notification_status"];
          template: Database["public"]["Enums"]["notification_template"];
          vars: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          channel: Database["public"]["Enums"]["notification_channel"];
          created_at?: string;
          finding_id?: string | null;
          id?: string;
          last_error?: string | null;
          locked_until?: string | null;
          next_attempt_at?: string;
          org_id: string;
          parcel_id?: string | null;
          provider_message_id?: string | null;
          recipient_user_id: string;
          ref_id?: string | null;
          sent_at?: string | null;
          sent_via?: string | null;
          session_id?: string | null;
          status?: Database["public"]["Enums"]["notification_status"];
          template: Database["public"]["Enums"]["notification_template"];
          vars?: NonNullable<Json>;
        };
        Update: {
          attempts?: number;
          channel?: Database["public"]["Enums"]["notification_channel"];
          created_at?: string;
          finding_id?: string | null;
          id?: string;
          last_error?: string | null;
          locked_until?: string | null;
          next_attempt_at?: string;
          org_id?: string;
          parcel_id?: string | null;
          provider_message_id?: string | null;
          recipient_user_id?: string;
          ref_id?: string | null;
          sent_at?: string | null;
          sent_via?: string | null;
          session_id?: string | null;
          status?: Database["public"]["Enums"]["notification_status"];
          template?: Database["public"]["Enums"]["notification_template"];
          vars?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "notification_finding_id_parcel_id_org_id_fkey";
            columns: ["finding_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "finding";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "notification_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "notification_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      operation: {
        Row: {
          area: unknown;
          area_m2: number | null;
          created_at: string;
          created_by: string | null;
          details: NonNullable<Json>;
          dose: number | null;
          dose_unit: string | null;
          ended_at: string | null;
          id: string;
          kind: Database["public"]["Enums"]["operation_kind"];
          notes: string | null;
          org_id: string;
          parcel_id: string;
          performed_by: string | null;
          performer: Database["public"]["Enums"]["performer_kind"];
          prescription_no: string | null;
          product_name: string | null;
          session_id: string | null;
          started_at: string;
        };
        ComputedFields: never;
        Insert: {
          area?: unknown;
          area_m2?: number | null;
          created_at?: string;
          created_by?: string | null;
          details?: NonNullable<Json>;
          dose?: number | null;
          dose_unit?: string | null;
          ended_at?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["operation_kind"];
          notes?: string | null;
          org_id: string;
          parcel_id: string;
          performed_by?: string | null;
          performer?: Database["public"]["Enums"]["performer_kind"];
          prescription_no?: string | null;
          product_name?: string | null;
          session_id?: string | null;
          started_at: string;
        };
        Update: {
          area?: unknown;
          area_m2?: number | null;
          created_at?: string;
          created_by?: string | null;
          details?: NonNullable<Json>;
          dose?: number | null;
          dose_unit?: string | null;
          ended_at?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["operation_kind"];
          notes?: string | null;
          org_id?: string;
          parcel_id?: string;
          performed_by?: string | null;
          performer?: Database["public"]["Enums"]["performer_kind"];
          prescription_no?: string | null;
          product_name?: string | null;
          session_id?: string | null;
          started_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "operation_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "operation_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      order_installment: {
        Row: {
          amount_kurus: number;
          cancel_reason: string | null;
          cancelled_at: string | null;
          cancelled_kurus: number;
          created_at: string;
          currency: string;
          customer_user_id: string;
          due_on: string;
          due_reminder_sent_at: string | null;
          id: string;
          kind: Database["public"]["Enums"]["installment_kind"];
          order_id: string;
          org_id: string;
          paid_at: string | null;
          paid_kurus: number;
          reminder_sent_at: string | null;
          seq: number;
          status: Database["public"]["Enums"]["installment_status"];
          updated_at: string;
          vat_kurus: number;
          visit_no: number | null;
          visit_override_at: string | null;
          visit_override_by: string | null;
          visit_override_note: string | null;
          window_code: string | null;
          window_end: string | null;
          window_name: string | null;
          window_start: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount_kurus: number;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_kurus?: number;
          created_at?: string;
          currency?: string;
          customer_user_id: string;
          due_on: string;
          due_reminder_sent_at?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["installment_kind"];
          order_id: string;
          org_id: string;
          paid_at?: string | null;
          paid_kurus?: number;
          reminder_sent_at?: string | null;
          seq: number;
          status?: Database["public"]["Enums"]["installment_status"];
          updated_at?: string;
          vat_kurus: number;
          visit_no?: number | null;
          visit_override_at?: string | null;
          visit_override_by?: string | null;
          visit_override_note?: string | null;
          window_code?: string | null;
          window_end?: string | null;
          window_name?: string | null;
          window_start?: string | null;
        };
        Update: {
          amount_kurus?: number;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_kurus?: number;
          created_at?: string;
          currency?: string;
          customer_user_id?: string;
          due_on?: string;
          due_reminder_sent_at?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["installment_kind"];
          order_id?: string;
          org_id?: string;
          paid_at?: string | null;
          paid_kurus?: number;
          reminder_sent_at?: string | null;
          seq?: number;
          status?: Database["public"]["Enums"]["installment_status"];
          updated_at?: string;
          vat_kurus?: number;
          visit_no?: number | null;
          visit_override_at?: string | null;
          visit_override_by?: string | null;
          visit_override_note?: string | null;
          window_code?: string | null;
          window_end?: string | null;
          window_name?: string | null;
          window_start?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_installment_order_id_customer_user_id_org_id_fkey";
            columns: ["order_id", "customer_user_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_order";
            referencedColumns: ["id", "customer_user_id", "org_id"];
          },
          {
            foreignKeyName: "order_installment_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      order_installment_item: {
        Row: {
          amount_kurus: number;
          cancelled_kurus: number;
          created_at: string;
          customer_user_id: string;
          id: string;
          installment_id: string;
          order_id: string;
          order_item_id: string;
          org_id: string;
          paid_kurus: number;
          updated_at: string;
          vat_kurus: number;
        };
        ComputedFields: never;
        Insert: {
          amount_kurus: number;
          cancelled_kurus?: number;
          created_at?: string;
          customer_user_id: string;
          id?: string;
          installment_id: string;
          order_id: string;
          order_item_id: string;
          org_id: string;
          paid_kurus?: number;
          updated_at?: string;
          vat_kurus: number;
        };
        Update: {
          amount_kurus?: number;
          cancelled_kurus?: number;
          created_at?: string;
          customer_user_id?: string;
          id?: string;
          installment_id?: string;
          order_id?: string;
          order_item_id?: string;
          org_id?: string;
          paid_kurus?: number;
          updated_at?: string;
          vat_kurus?: number;
        };
        Relationships: [
          {
            foreignKeyName: "order_installment_item_installment_id_order_id_fkey";
            columns: ["installment_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "order_installment";
            referencedColumns: ["id", "order_id"];
          },
          {
            foreignKeyName: "order_installment_item_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "service_order_item";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_installment_item_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      org: {
        Row: {
          created_at: string;
          id: string;
          kind: Database["public"]["Enums"]["org_kind"];
          name: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["org_kind"];
          name: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["org_kind"];
          name?: string;
        };
        Relationships: [];
      };
      org_billing_setting: {
        Row: {
          accepts_signups: boolean;
          addon_min_days: number;
          address: string | null;
          allow_fake_payments: boolean;
          bank_name: string | null;
          boundary_declaration_required: boolean;
          coowner_notice_flow_enabled: boolean;
          created_at: string;
          email: string | null;
          garden_changes_enabled: boolean;
          iban: string | null;
          iban_holder: string | null;
          identity_number_required: boolean;
          installment_lead_days: number;
          inventory_reuse_months: number;
          kep_address: string | null;
          kvkk_email: string | null;
          kvkk_request_form_enabled: boolean;
          legal_gate_enforced: boolean;
          legal_name: string | null;
          marketing_consent_enabled: boolean;
          mersis_number: string | null;
          org_id: string;
          payment_due_days: number;
          phone: string | null;
          quote_valid_days: number;
          removal_access_days: number;
          removal_notice_days: number;
          removal_refund_mode: string;
          renewal_notice_days: number;
          service_end_access_flow_enabled: boolean;
          services_enabled: boolean;
          site_domain: string | null;
          tax_number: string | null;
          tax_office: string | null;
          updated_at: string;
          updated_by: string | null;
          visit_notice_sms_enabled: boolean;
        };
        ComputedFields: never;
        Insert: {
          accepts_signups?: boolean;
          addon_min_days?: number;
          address?: string | null;
          allow_fake_payments?: boolean;
          bank_name?: string | null;
          boundary_declaration_required?: boolean;
          coowner_notice_flow_enabled?: boolean;
          created_at?: string;
          email?: string | null;
          garden_changes_enabled?: boolean;
          iban?: string | null;
          iban_holder?: string | null;
          identity_number_required?: boolean;
          installment_lead_days?: number;
          inventory_reuse_months?: number;
          kep_address?: string | null;
          kvkk_email?: string | null;
          kvkk_request_form_enabled?: boolean;
          legal_gate_enforced?: boolean;
          legal_name?: string | null;
          marketing_consent_enabled?: boolean;
          mersis_number?: string | null;
          org_id: string;
          payment_due_days?: number;
          phone?: string | null;
          quote_valid_days?: number;
          removal_access_days?: number;
          removal_notice_days?: number;
          removal_refund_mode?: string;
          renewal_notice_days?: number;
          service_end_access_flow_enabled?: boolean;
          services_enabled?: boolean;
          site_domain?: string | null;
          tax_number?: string | null;
          tax_office?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          visit_notice_sms_enabled?: boolean;
        };
        Update: {
          accepts_signups?: boolean;
          addon_min_days?: number;
          address?: string | null;
          allow_fake_payments?: boolean;
          bank_name?: string | null;
          boundary_declaration_required?: boolean;
          coowner_notice_flow_enabled?: boolean;
          created_at?: string;
          email?: string | null;
          garden_changes_enabled?: boolean;
          iban?: string | null;
          iban_holder?: string | null;
          identity_number_required?: boolean;
          installment_lead_days?: number;
          inventory_reuse_months?: number;
          kep_address?: string | null;
          kvkk_email?: string | null;
          kvkk_request_form_enabled?: boolean;
          legal_gate_enforced?: boolean;
          legal_name?: string | null;
          marketing_consent_enabled?: boolean;
          mersis_number?: string | null;
          org_id?: string;
          payment_due_days?: number;
          phone?: string | null;
          quote_valid_days?: number;
          removal_access_days?: number;
          removal_notice_days?: number;
          removal_refund_mode?: string;
          renewal_notice_days?: number;
          service_end_access_flow_enabled?: boolean;
          services_enabled?: boolean;
          site_domain?: string | null;
          tax_number?: string | null;
          tax_office?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          visit_notice_sms_enabled?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "org_billing_setting_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      parcel: {
        Row: {
          created_at: string;
          district: string | null;
          estimated_area_m2: number | null;
          estimated_tree_count: number | null;
          id: string;
          irrigation: Database["public"]["Enums"]["irrigation_type"];
          local_origin: unknown;
          local_origin_uncertainty_m: number | null;
          name: string;
          numbering_origin_corner: Database["public"]["Enums"]["corner"] | null;
          org_id: string;
          position: unknown;
          position_uncertainty_m: number | null;
          province: string | null;
          row_azimuth_deg: number | null;
          species: string;
          status: Database["public"]["Enums"]["parcel_status"];
          village: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          district?: string | null;
          estimated_area_m2?: number | null;
          estimated_tree_count?: number | null;
          id?: string;
          irrigation?: Database["public"]["Enums"]["irrigation_type"];
          local_origin?: unknown;
          local_origin_uncertainty_m?: number | null;
          name: string;
          numbering_origin_corner?: Database["public"]["Enums"]["corner"] | null;
          org_id: string;
          position?: unknown;
          position_uncertainty_m?: number | null;
          province?: string | null;
          row_azimuth_deg?: number | null;
          species?: string;
          status?: Database["public"]["Enums"]["parcel_status"];
          village?: string | null;
        };
        Update: {
          created_at?: string;
          district?: string | null;
          estimated_area_m2?: number | null;
          estimated_tree_count?: number | null;
          id?: string;
          irrigation?: Database["public"]["Enums"]["irrigation_type"];
          local_origin?: unknown;
          local_origin_uncertainty_m?: number | null;
          name?: string;
          numbering_origin_corner?: Database["public"]["Enums"]["corner"] | null;
          org_id?: string;
          position?: unknown;
          position_uncertainty_m?: number | null;
          province?: string | null;
          row_azimuth_deg?: number | null;
          species?: string;
          status?: Database["public"]["Enums"]["parcel_status"];
          village?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "parcel_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "parcel_species_fkey";
            columns: ["species"];
            isOneToOne: false;
            referencedRelation: "fruit_species";
            referencedColumns: ["code"];
          },
        ];
      };
      parcel_access: {
        Row: {
          created_at: string;
          granted_by: string | null;
          id: string;
          org_id: string;
          parcel_id: string;
          role: Database["public"]["Enums"]["parcel_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          granted_by?: string | null;
          id?: string;
          org_id: string;
          parcel_id: string;
          role: Database["public"]["Enums"]["parcel_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          granted_by?: string | null;
          id?: string;
          org_id?: string;
          parcel_id?: string;
          role?: Database["public"]["Enums"]["parcel_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "parcel_access_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      parcel_night_setting: {
        Row: {
          created_at: string;
          night_irrigated: boolean;
          night_spraying_blocked: boolean;
          org_id: string;
          parcel_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          night_irrigated?: boolean;
          night_spraying_blocked?: boolean;
          org_id: string;
          parcel_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          night_irrigated?: boolean;
          night_spraying_blocked?: boolean;
          org_id?: string;
          parcel_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "parcel_night_setting_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      parcel_robot_note: {
        Row: {
          created_at: string;
          lowest_branch_cm: number | null;
          note: string | null;
          org_id: string;
          parcel_id: string;
          slope: string | null;
          stoniness: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          lowest_branch_cm?: number | null;
          note?: string | null;
          org_id: string;
          parcel_id: string;
          slope?: string | null;
          stoniness?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          lowest_branch_cm?: number | null;
          note?: string | null;
          org_id?: string;
          parcel_id?: string;
          slope?: string | null;
          stoniness?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "parcel_robot_note_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      parcel_route: {
        Row: {
          basis: string;
          content_hash: string;
          created_at: string;
          created_by: string | null;
          generator: string;
          id: string;
          org_id: string;
          parcel_id: string;
          route: NonNullable<Json>;
          session_id: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          basis: string;
          content_hash: string;
          created_at?: string;
          created_by?: string | null;
          generator: string;
          id: string;
          org_id: string;
          parcel_id: string;
          route: NonNullable<Json>;
          session_id?: string | null;
          version: number;
        };
        Update: {
          basis?: string;
          content_hash?: string;
          created_at?: string;
          created_by?: string | null;
          generator?: string;
          id?: string;
          org_id?: string;
          parcel_id?: string;
          route?: NonNullable<Json>;
          session_id?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "parcel_route_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "parcel_route_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      payment: {
        Row: {
          amount_kurus: number;
          bank_reference: string | null;
          card_association: string | null;
          card_family: string | null;
          card_last4: string | null;
          created_at: string;
          currency: string;
          customer_user_id: string;
          failed_at: string | null;
          failure_code: string | null;
          fraud_status: number | null;
          id: string;
          initiated_at: string;
          installment: number;
          manual_note: string | null;
          order_id: string;
          order_installment_id: string;
          org_id: string;
          paid_kurus: number | null;
          provider: Database["public"]["Enums"]["payment_provider"];
          provider_amount_kurus: number | null;
          provider_payment_id: string | null;
          provider_token: string | null;
          receipt_number: string | null;
          recorded_by: string | null;
          refunded_kurus: number;
          return_origin: string | null;
          status: Database["public"]["Enums"]["payment_status"];
          succeeded_at: string | null;
          token_expires_at: string | null;
          updated_at: string;
          value_date: string | null;
          voided_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount_kurus: number;
          bank_reference?: string | null;
          card_association?: string | null;
          card_family?: string | null;
          card_last4?: string | null;
          created_at?: string;
          currency?: string;
          customer_user_id: string;
          failed_at?: string | null;
          failure_code?: string | null;
          fraud_status?: number | null;
          id?: string;
          initiated_at?: string;
          installment?: number;
          manual_note?: string | null;
          order_id: string;
          order_installment_id: string;
          org_id: string;
          paid_kurus?: number | null;
          provider: Database["public"]["Enums"]["payment_provider"];
          provider_amount_kurus?: number | null;
          provider_payment_id?: string | null;
          provider_token?: string | null;
          receipt_number?: string | null;
          recorded_by?: string | null;
          refunded_kurus?: number;
          return_origin?: string | null;
          status?: Database["public"]["Enums"]["payment_status"];
          succeeded_at?: string | null;
          token_expires_at?: string | null;
          updated_at?: string;
          value_date?: string | null;
          voided_at?: string | null;
        };
        Update: {
          amount_kurus?: number;
          bank_reference?: string | null;
          card_association?: string | null;
          card_family?: string | null;
          card_last4?: string | null;
          created_at?: string;
          currency?: string;
          customer_user_id?: string;
          failed_at?: string | null;
          failure_code?: string | null;
          fraud_status?: number | null;
          id?: string;
          initiated_at?: string;
          installment?: number;
          manual_note?: string | null;
          order_id?: string;
          order_installment_id?: string;
          org_id?: string;
          paid_kurus?: number | null;
          provider?: Database["public"]["Enums"]["payment_provider"];
          provider_amount_kurus?: number | null;
          provider_payment_id?: string | null;
          provider_token?: string | null;
          receipt_number?: string | null;
          recorded_by?: string | null;
          refunded_kurus?: number;
          return_origin?: string | null;
          status?: Database["public"]["Enums"]["payment_status"];
          succeeded_at?: string | null;
          token_expires_at?: string | null;
          updated_at?: string;
          value_date?: string | null;
          voided_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payment_installment_fk";
            columns: ["order_installment_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "order_installment";
            referencedColumns: ["id", "order_id"];
          },
          {
            foreignKeyName: "payment_order_id_customer_user_id_org_id_fkey";
            columns: ["order_id", "customer_user_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_order";
            referencedColumns: ["id", "customer_user_id", "org_id"];
          },
          {
            foreignKeyName: "payment_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_item: {
        Row: {
          amount_kurus: number;
          created_at: string;
          customer_user_id: string;
          id: string;
          line_no: number;
          name: string;
          order_item_id: string | null;
          org_id: string;
          payment_id: string;
          provider_item_id: string | null;
          refunded_kurus: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_kurus: number;
          created_at?: string;
          customer_user_id: string;
          id?: string;
          line_no: number;
          name: string;
          order_item_id?: string | null;
          org_id: string;
          payment_id: string;
          provider_item_id?: string | null;
          refunded_kurus?: number;
          updated_at?: string;
        };
        Update: {
          amount_kurus?: number;
          created_at?: string;
          customer_user_id?: string;
          id?: string;
          line_no?: number;
          name?: string;
          order_item_id?: string | null;
          org_id?: string;
          payment_id?: string;
          provider_item_id?: string | null;
          refunded_kurus?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payment_item_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "service_order_item";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_item_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_item_payment_id_customer_user_id_org_id_fkey";
            columns: ["payment_id", "customer_user_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "payment";
            referencedColumns: ["id", "customer_user_id", "org_id"];
          },
        ];
      };
      plan_assignment: {
        Row: {
          committed_at: string | null;
          created_at: string;
          created_by: string | null;
          day_count: number;
          end_reason: string | null;
          ended_at: string | null;
          id: string;
          locked: boolean;
          locked_at: string | null;
          locked_by: string | null;
          mission_id: string | null;
          org_id: string;
          parcel_id: string;
          postponed_from: string | null;
          reason: NonNullable<Json>;
          replaces_id: string | null;
          robot_id: string | null;
          run_id: string | null;
          seq: number | null;
          service_request_id: string;
          slots: Json | null;
          start_day: string;
          status: Database["public"]["Enums"]["plan_assignment_status"];
        };
        ComputedFields: never;
        Insert: {
          committed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          day_count?: number;
          end_reason?: string | null;
          ended_at?: string | null;
          id?: string;
          locked?: boolean;
          locked_at?: string | null;
          locked_by?: string | null;
          mission_id?: string | null;
          org_id: string;
          parcel_id: string;
          postponed_from?: string | null;
          reason?: NonNullable<Json>;
          replaces_id?: string | null;
          robot_id?: string | null;
          run_id?: string | null;
          seq?: number | null;
          service_request_id: string;
          slots?: Json | null;
          start_day: string;
          status?: Database["public"]["Enums"]["plan_assignment_status"];
        };
        Update: {
          committed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          day_count?: number;
          end_reason?: string | null;
          ended_at?: string | null;
          id?: string;
          locked?: boolean;
          locked_at?: string | null;
          locked_by?: string | null;
          mission_id?: string | null;
          org_id?: string;
          parcel_id?: string;
          postponed_from?: string | null;
          reason?: NonNullable<Json>;
          replaces_id?: string | null;
          robot_id?: string | null;
          run_id?: string | null;
          seq?: number | null;
          service_request_id?: string;
          slots?: Json | null;
          start_day?: string;
          status?: Database["public"]["Enums"]["plan_assignment_status"];
        };
        Relationships: [
          {
            foreignKeyName: "plan_assignment_mission_id_fkey";
            columns: ["mission_id"];
            isOneToOne: false;
            referencedRelation: "robot_mission";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "plan_assignment_replaces_id_fkey";
            columns: ["replaces_id"];
            isOneToOne: false;
            referencedRelation: "plan_assignment";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "plan_assignment_robot_id_org_id_fkey";
            columns: ["robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "plan_assignment_run_id_org_id_fkey";
            columns: ["run_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "plan_run";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "plan_assignment_service_request_id_parcel_id_org_id_fkey";
            columns: ["service_request_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_request";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      plan_leg: {
        Row: {
          assignment_id: string | null;
          created_at: string;
          day: string;
          edge_dirs: boolean[];
          edge_ids: string[];
          end_at: string;
          from_node: string | null;
          id: string;
          kind: string;
          mission_id: string | null;
          org_id: string;
          relocation_id: string | null;
          robot_id: string;
          run_id: string | null;
          seq: number;
          start_at: string;
          station_id: string | null;
          status: string;
          to_node: string | null;
        };
        ComputedFields: never;
        Insert: {
          assignment_id?: string | null;
          created_at?: string;
          day: string;
          edge_dirs?: boolean[];
          edge_ids?: string[];
          end_at: string;
          from_node?: string | null;
          id?: string;
          kind: string;
          mission_id?: string | null;
          org_id: string;
          relocation_id?: string | null;
          robot_id: string;
          run_id?: string | null;
          seq: number;
          start_at: string;
          station_id?: string | null;
          status?: string;
          to_node?: string | null;
        };
        Update: {
          assignment_id?: string | null;
          created_at?: string;
          day?: string;
          edge_dirs?: boolean[];
          edge_ids?: string[];
          end_at?: string;
          from_node?: string | null;
          id?: string;
          kind?: string;
          mission_id?: string | null;
          org_id?: string;
          relocation_id?: string | null;
          robot_id?: string;
          run_id?: string | null;
          seq?: number;
          start_at?: string;
          station_id?: string | null;
          status?: string;
          to_node?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "plan_leg_assignment_id_org_id_fkey";
            columns: ["assignment_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "plan_assignment";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "plan_leg_from_node_org_id_fkey";
            columns: ["from_node", "org_id"];
            isOneToOne: false;
            referencedRelation: "transit_node";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "plan_leg_from_node_org_id_fkey";
            columns: ["from_node", "org_id"];
            isOneToOne: false;
            referencedRelation: "transit_node_point";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "plan_leg_mission_id_robot_id_org_id_fkey";
            columns: ["mission_id", "robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot_mission";
            referencedColumns: ["id", "robot_id", "org_id"];
          },
          {
            foreignKeyName: "plan_leg_relocation_id_org_id_fkey";
            columns: ["relocation_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot_relocation";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "plan_leg_robot_id_org_id_fkey";
            columns: ["robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "plan_leg_run_id_org_id_fkey";
            columns: ["run_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "plan_run";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "plan_leg_station_id_org_id_fkey";
            columns: ["station_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "station";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "plan_leg_to_node_org_id_fkey";
            columns: ["to_node", "org_id"];
            isOneToOne: false;
            referencedRelation: "transit_node";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "plan_leg_to_node_org_id_fkey";
            columns: ["to_node", "org_id"];
            isOneToOne: false;
            referencedRelation: "transit_node_point";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      plan_run: {
        Row: {
          commit_day: string | null;
          error: string | null;
          finished_at: string | null;
          id: string;
          input_summary: NonNullable<Json>;
          method_version: string;
          mode: string;
          now_at: string;
          org_id: string;
          reason: string | null;
          result_summary: NonNullable<Json>;
          started_at: string;
          status: string;
          trigger: string;
          workability_version: string | null;
        };
        ComputedFields: never;
        Insert: {
          commit_day?: string | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          input_summary?: NonNullable<Json>;
          method_version?: string;
          mode: string;
          now_at: string;
          org_id: string;
          reason?: string | null;
          result_summary?: NonNullable<Json>;
          started_at?: string;
          status?: string;
          trigger: string;
          workability_version?: never;
        };
        Update: {
          commit_day?: string | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          input_summary?: NonNullable<Json>;
          method_version?: string;
          mode?: string;
          now_at?: string;
          org_id?: string;
          reason?: string | null;
          result_summary?: NonNullable<Json>;
          started_at?: string;
          status?: string;
          trigger?: string;
          workability_version?: never;
        };
        Relationships: [
          {
            foreignKeyName: "plan_run_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      plan_warning: {
        Row: {
          code: string;
          created_at: string;
          detail: NonNullable<Json>;
          id: string;
          org_id: string;
          robot_id: string | null;
          run_id: string;
          service_request_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          detail?: NonNullable<Json>;
          id?: string;
          org_id: string;
          robot_id?: string | null;
          run_id: string;
          service_request_id?: string | null;
        };
        Update: {
          code?: string;
          created_at?: string;
          detail?: NonNullable<Json>;
          id?: string;
          org_id?: string;
          robot_id?: string | null;
          run_id?: string;
          service_request_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "plan_warning_robot_id_fkey";
            columns: ["robot_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "plan_warning_run_id_org_id_fkey";
            columns: ["run_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "plan_run";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "plan_warning_service_request_id_fkey";
            columns: ["service_request_id"];
            isOneToOne: false;
            referencedRelation: "service_request";
            referencedColumns: ["id"];
          },
        ];
      };
      prescription: {
        Row: {
          document_path: string;
          dose_per_donum: number;
          dose_unit: string;
          id: string;
          org_id: string;
          parcel_id: string;
          phi_days: number;
          prescribed_on: string;
          product_name: string;
          registration_no: string;
          rei_hours: number;
          reject_reason: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          service_request_id: string;
          status: string;
          submitted_at: string;
          submitted_by: string | null;
          target_pest: string;
          valid_days: number;
          water_l_per_donum: number;
        };
        ComputedFields: never;
        Insert: {
          document_path: string;
          dose_per_donum: number;
          dose_unit: string;
          id?: string;
          org_id: string;
          parcel_id: string;
          phi_days: number;
          prescribed_on: string;
          product_name: string;
          registration_no: string;
          rei_hours: number;
          reject_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          service_request_id: string;
          status?: string;
          submitted_at?: string;
          submitted_by?: string | null;
          target_pest: string;
          valid_days: number;
          water_l_per_donum: number;
        };
        Update: {
          document_path?: string;
          dose_per_donum?: number;
          dose_unit?: string;
          id?: string;
          org_id?: string;
          parcel_id?: string;
          phi_days?: number;
          prescribed_on?: string;
          product_name?: string;
          registration_no?: string;
          rei_hours?: number;
          reject_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          service_request_id?: string;
          status?: string;
          submitted_at?: string;
          submitted_by?: string | null;
          target_pest?: string;
          valid_days?: number;
          water_l_per_donum?: number;
        };
        Relationships: [
          {
            foreignKeyName: "prescription_service_request_id_parcel_id_org_id_fkey";
            columns: ["service_request_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_request";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      price_list: {
        Row: {
          created_at: string;
          created_by: string | null;
          currency: string;
          id: string;
          note: string | null;
          org_id: string;
          published_at: string | null;
          published_by: string | null;
          status: Database["public"]["Enums"]["price_list_status"];
          updated_at: string;
          valid_from: string | null;
          vat_rate_bp: number;
          version: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          id?: string;
          note?: string | null;
          org_id: string;
          published_at?: string | null;
          published_by?: string | null;
          status?: Database["public"]["Enums"]["price_list_status"];
          updated_at?: string;
          valid_from?: string | null;
          vat_rate_bp?: number;
          version?: number | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          id?: string;
          note?: string | null;
          org_id?: string;
          published_at?: string | null;
          published_by?: string | null;
          status?: Database["public"]["Enums"]["price_list_status"];
          updated_at?: string;
          valid_from?: string | null;
          vat_rate_bp?: number;
          version?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "price_list_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      price_list_item: {
        Row: {
          created_at: string;
          id: string;
          inventory_fee_kurus: number;
          minimum_fee_kurus: number;
          org_id: string;
          package_id: string;
          price_list_id: string;
          unit_price_kurus: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          inventory_fee_kurus?: number;
          minimum_fee_kurus?: number;
          org_id: string;
          package_id: string;
          price_list_id: string;
          unit_price_kurus: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          inventory_fee_kurus?: number;
          minimum_fee_kurus?: number;
          org_id?: string;
          package_id?: string;
          price_list_id?: string;
          unit_price_kurus?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "price_list_item_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "price_list_item_package_id_org_id_fkey";
            columns: ["package_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_package";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "price_list_item_price_list_id_org_id_fkey";
            columns: ["price_list_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "price_list";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      price_list_service_item: {
        Row: {
          created_at: string;
          id: string;
          minimum_fee_kurus: number;
          org_id: string;
          price_list_id: string;
          robot_model_id: string | null;
          service_type_id: string;
          unit: string;
          unit_price_kurus: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          minimum_fee_kurus?: number;
          org_id: string;
          price_list_id: string;
          robot_model_id?: string | null;
          service_type_id: string;
          unit?: string;
          unit_price_kurus: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          minimum_fee_kurus?: number;
          org_id?: string;
          price_list_id?: string;
          robot_model_id?: string | null;
          service_type_id?: string;
          unit?: string;
          unit_price_kurus?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "price_list_service_item_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "price_list_service_item_price_list_id_org_id_fkey";
            columns: ["price_list_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "price_list";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "price_list_service_item_robot_model_id_fkey";
            columns: ["robot_model_id"];
            isOneToOne: false;
            referencedRelation: "robot_model";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "price_list_service_item_service_type_id_org_id_fkey";
            columns: ["service_type_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_type";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      question: {
        Row: {
          author_role: Database["public"]["Enums"]["question_author_role"];
          body: string;
          created_at: string;
          created_by: string | null;
          edited_at: string | null;
          finding_id: string | null;
          id: string;
          org_id: string;
          parcel_id: string;
          tree_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          author_role: Database["public"]["Enums"]["question_author_role"];
          body: string;
          created_at?: string;
          created_by?: string | null;
          edited_at?: string | null;
          finding_id?: string | null;
          id?: string;
          org_id: string;
          parcel_id: string;
          tree_id?: string | null;
        };
        Update: {
          author_role?: Database["public"]["Enums"]["question_author_role"];
          body?: string;
          created_at?: string;
          created_by?: string | null;
          edited_at?: string | null;
          finding_id?: string | null;
          id?: string;
          org_id?: string;
          parcel_id?: string;
          tree_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "question_finding_id_parcel_id_org_id_fkey";
            columns: ["finding_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "finding";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "question_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "question_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      question_reply: {
        Row: {
          author_role: Database["public"]["Enums"]["question_author_role"];
          body: string;
          created_at: string;
          created_by: string | null;
          edited_at: string | null;
          id: string;
          org_id: string;
          parcel_id: string;
          question_id: string;
        };
        ComputedFields: never;
        Insert: {
          author_role: Database["public"]["Enums"]["question_author_role"];
          body: string;
          created_at?: string;
          created_by?: string | null;
          edited_at?: string | null;
          id?: string;
          org_id: string;
          parcel_id: string;
          question_id: string;
        };
        Update: {
          author_role?: Database["public"]["Enums"]["question_author_role"];
          body?: string;
          created_at?: string;
          created_by?: string | null;
          edited_at?: string | null;
          id?: string;
          org_id?: string;
          parcel_id?: string;
          question_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "question_reply_question_id_parcel_id_org_id_fkey";
            columns: ["question_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "question";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      quote: {
        Row: {
          addon_of_order_id: string | null;
          application_id: string | null;
          base_kurus: number;
          created_at: string;
          currency: string;
          customer_user_id: string;
          decided_at: string | null;
          decided_by: string | null;
          discount_bp: number;
          discount_kurus: number;
          discount_note: string | null;
          first_year: boolean;
          id: string;
          includes_inventory: boolean;
          inputs: NonNullable<Json>;
          issued_at: string;
          issued_by: string | null;
          note_to_customer: string | null;
          number: string;
          org_id: string;
          package_code: string;
          package_id: string;
          package_name: string;
          periodic_visits_per_year: number;
          price_list_id: string;
          price_list_version: number;
          proposed_service_start: string | null;
          renewal_of_order_id: string | null;
          status: Database["public"]["Enums"]["quote_status"];
          subtotal_kurus: number;
          total_kurus: number;
          updated_at: string;
          valid_until: string;
          vat_kurus: number;
          vat_rate_bp: number;
        };
        ComputedFields: never;
        Insert: {
          addon_of_order_id?: string | null;
          application_id?: string | null;
          base_kurus: number;
          created_at?: string;
          currency?: string;
          customer_user_id: string;
          decided_at?: string | null;
          decided_by?: string | null;
          discount_bp?: number;
          discount_kurus: number;
          discount_note?: string | null;
          first_year: boolean;
          id?: string;
          includes_inventory: boolean;
          inputs: NonNullable<Json>;
          issued_at?: string;
          issued_by?: string | null;
          note_to_customer?: string | null;
          number: string;
          org_id: string;
          package_code: string;
          package_id: string;
          package_name: string;
          periodic_visits_per_year: number;
          price_list_id: string;
          price_list_version: number;
          proposed_service_start?: string | null;
          renewal_of_order_id?: string | null;
          status?: Database["public"]["Enums"]["quote_status"];
          subtotal_kurus: number;
          total_kurus: number;
          updated_at?: string;
          valid_until: string;
          vat_kurus: number;
          vat_rate_bp: number;
        };
        Update: {
          addon_of_order_id?: string | null;
          application_id?: string | null;
          base_kurus?: number;
          created_at?: string;
          currency?: string;
          customer_user_id?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          discount_bp?: number;
          discount_kurus?: number;
          discount_note?: string | null;
          first_year?: boolean;
          id?: string;
          includes_inventory?: boolean;
          inputs?: NonNullable<Json>;
          issued_at?: string;
          issued_by?: string | null;
          note_to_customer?: string | null;
          number?: string;
          org_id?: string;
          package_code?: string;
          package_id?: string;
          package_name?: string;
          periodic_visits_per_year?: number;
          price_list_id?: string;
          price_list_version?: number;
          proposed_service_start?: string | null;
          renewal_of_order_id?: string | null;
          status?: Database["public"]["Enums"]["quote_status"];
          subtotal_kurus?: number;
          total_kurus?: number;
          updated_at?: string;
          valid_until?: string;
          vat_kurus?: number;
          vat_rate_bp?: number;
        };
        Relationships: [
          {
            foreignKeyName: "quote_addon_of_order_id_fkey";
            columns: ["addon_of_order_id"];
            isOneToOne: false;
            referencedRelation: "service_order";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "quote_application_id_customer_user_id_org_id_fkey";
            columns: ["application_id", "customer_user_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_application";
            referencedColumns: ["id", "customer_user_id", "org_id"];
          },
          {
            foreignKeyName: "quote_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "quote_package_id_org_id_fkey";
            columns: ["package_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_package";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "quote_price_list_id_org_id_fkey";
            columns: ["price_list_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "price_list";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "quote_renewal_of_order_id_fkey";
            columns: ["renewal_of_order_id"];
            isOneToOne: false;
            referencedRelation: "service_order";
            referencedColumns: ["id"];
          },
        ];
      };
      quote_item: {
        Row: {
          application_garden_id: string | null;
          area_m2: number;
          billable_area_tenths: number;
          created_at: string;
          customer_user_id: string;
          garden_name: string;
          id: string;
          inventory_fee_kurus: number;
          line_base_kurus: number;
          line_discount_kurus: number;
          line_no: number;
          line_subtotal_kurus: number;
          line_total_kurus: number;
          line_vat_kurus: number;
          minimum_fee_kurus: number;
          org_id: string;
          parcel_id: string | null;
          quote_id: string;
          unit_price_kurus: number;
          visit_amount_kurus: number;
          visits: number;
        };
        ComputedFields: never;
        Insert: {
          application_garden_id?: string | null;
          area_m2: number;
          billable_area_tenths: number;
          created_at?: string;
          customer_user_id: string;
          garden_name: string;
          id?: string;
          inventory_fee_kurus: number;
          line_base_kurus: number;
          line_discount_kurus: number;
          line_no: number;
          line_subtotal_kurus: number;
          line_total_kurus: number;
          line_vat_kurus: number;
          minimum_fee_kurus: number;
          org_id: string;
          parcel_id?: string | null;
          quote_id: string;
          unit_price_kurus: number;
          visit_amount_kurus: number;
          visits: number;
        };
        Update: {
          application_garden_id?: string | null;
          area_m2?: number;
          billable_area_tenths?: number;
          created_at?: string;
          customer_user_id?: string;
          garden_name?: string;
          id?: string;
          inventory_fee_kurus?: number;
          line_base_kurus?: number;
          line_discount_kurus?: number;
          line_no?: number;
          line_subtotal_kurus?: number;
          line_total_kurus?: number;
          line_vat_kurus?: number;
          minimum_fee_kurus?: number;
          org_id?: string;
          parcel_id?: string | null;
          quote_id?: string;
          unit_price_kurus?: number;
          visit_amount_kurus?: number;
          visits?: number;
        };
        Relationships: [
          {
            foreignKeyName: "quote_item_application_garden_id_fkey";
            columns: ["application_garden_id"];
            isOneToOne: false;
            referencedRelation: "application_garden";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "quote_item_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "quote_item_parcel_id_fkey";
            columns: ["parcel_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "quote_item_quote_id_customer_user_id_org_id_fkey";
            columns: ["quote_id", "customer_user_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "quote";
            referencedColumns: ["id", "customer_user_id", "org_id"];
          },
        ];
      };
      refund: {
        Row: {
          amount_kurus: number;
          attempts: number;
          bank_reference: string | null;
          completed_on: string | null;
          created_at: string;
          currency: string;
          customer_user_id: string;
          failure_code: string | null;
          garden_removal_id: string | null;
          id: string;
          kind: Database["public"]["Enums"]["refund_kind"];
          note: string | null;
          number: string;
          order_id: string;
          org_id: string;
          payment_id: string;
          payment_item_id: string | null;
          processed_at: string | null;
          processing_since: string | null;
          provider_ref: string | null;
          reason: Database["public"]["Enums"]["refund_reason"];
          requested_at: string;
          requested_by: string | null;
          retryable: boolean | null;
          status: Database["public"]["Enums"]["refund_status"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_kurus: number;
          attempts?: number;
          bank_reference?: string | null;
          completed_on?: string | null;
          created_at?: string;
          currency?: string;
          customer_user_id: string;
          failure_code?: string | null;
          garden_removal_id?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["refund_kind"];
          note?: string | null;
          number: string;
          order_id: string;
          org_id: string;
          payment_id: string;
          payment_item_id?: string | null;
          processed_at?: string | null;
          processing_since?: string | null;
          provider_ref?: string | null;
          reason: Database["public"]["Enums"]["refund_reason"];
          requested_at?: string;
          requested_by?: string | null;
          retryable?: boolean | null;
          status?: Database["public"]["Enums"]["refund_status"];
          updated_at?: string;
        };
        Update: {
          amount_kurus?: number;
          attempts?: number;
          bank_reference?: string | null;
          completed_on?: string | null;
          created_at?: string;
          currency?: string;
          customer_user_id?: string;
          failure_code?: string | null;
          garden_removal_id?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["refund_kind"];
          note?: string | null;
          number?: string;
          order_id?: string;
          org_id?: string;
          payment_id?: string;
          payment_item_id?: string | null;
          processed_at?: string | null;
          processing_since?: string | null;
          provider_ref?: string | null;
          reason?: Database["public"]["Enums"]["refund_reason"];
          requested_at?: string;
          requested_by?: string | null;
          retryable?: boolean | null;
          status?: Database["public"]["Enums"]["refund_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "refund_garden_removal_fk";
            columns: ["garden_removal_id"];
            isOneToOne: false;
            referencedRelation: "garden_removal";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_order_id_customer_user_id_org_id_fkey";
            columns: ["order_id", "customer_user_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_order";
            referencedColumns: ["id", "customer_user_id", "org_id"];
          },
          {
            foreignKeyName: "refund_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_payment_id_customer_user_id_org_id_fkey";
            columns: ["payment_id", "customer_user_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "payment";
            referencedColumns: ["id", "customer_user_id", "org_id"];
          },
          {
            foreignKeyName: "refund_payment_id_order_id_fkey";
            columns: ["payment_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "payment";
            referencedColumns: ["id", "order_id"];
          },
          {
            foreignKeyName: "refund_payment_item_id_payment_id_fkey";
            columns: ["payment_item_id", "payment_id"];
            isOneToOne: false;
            referencedRelation: "payment_item";
            referencedColumns: ["id", "payment_id"];
          },
        ];
      };
      rig: {
        Row: {
          created_at: string;
          description: string | null;
          id: string;
          name: string;
          org_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name: string;
          org_id: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name?: string;
          org_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rig_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      rig_sensor: {
        Row: {
          created_at: string;
          mount: NonNullable<Json>;
          org_id: string;
          rig_id: string;
          sensor_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          mount?: NonNullable<Json>;
          org_id: string;
          rig_id: string;
          sensor_id: string;
        };
        Update: {
          created_at?: string;
          mount?: NonNullable<Json>;
          org_id?: string;
          rig_id?: string;
          sensor_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rig_sensor_rig_id_org_id_fkey";
            columns: ["rig_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "rig";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "rig_sensor_sensor_id_org_id_fkey";
            columns: ["sensor_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "sensor";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      robot: {
        Row: {
          active: boolean;
          auth_user_id: string;
          created_at: string;
          created_by: string | null;
          current_station_id: string | null;
          device_id: string;
          home_station_id: string | null;
          id: string;
          name: string;
          org_id: string;
          robot_model_id: string;
          transit_failed_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          auth_user_id: string;
          created_at?: string;
          created_by?: string | null;
          current_station_id?: string | null;
          device_id: string;
          home_station_id?: string | null;
          id?: string;
          name: string;
          org_id: string;
          robot_model_id: string;
          transit_failed_at?: string | null;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          auth_user_id?: string;
          created_at?: string;
          created_by?: string | null;
          current_station_id?: string | null;
          device_id?: string;
          home_station_id?: string | null;
          id?: string;
          name?: string;
          org_id?: string;
          robot_model_id?: string;
          transit_failed_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "robot_current_station_fk";
            columns: ["current_station_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "station";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "robot_device_id_org_id_fkey";
            columns: ["device_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "device";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "robot_home_station_fk";
            columns: ["home_station_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "station";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "robot_robot_model_id_fkey";
            columns: ["robot_model_id"];
            isOneToOne: false;
            referencedRelation: "robot_model";
            referencedColumns: ["id"];
          },
        ];
      };
      robot_attachment: {
        Row: {
          attachment_model_id: string;
          id: string;
          mounted_at: string;
          mounted_by: string | null;
          org_id: string;
          removed_at: string | null;
          removed_by: string | null;
          robot_id: string;
        };
        ComputedFields: never;
        Insert: {
          attachment_model_id: string;
          id?: string;
          mounted_at?: string;
          mounted_by?: string | null;
          org_id: string;
          removed_at?: string | null;
          removed_by?: string | null;
          robot_id: string;
        };
        Update: {
          attachment_model_id?: string;
          id?: string;
          mounted_at?: string;
          mounted_by?: string | null;
          org_id?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          robot_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "robot_attachment_attachment_model_id_fkey";
            columns: ["attachment_model_id"];
            isOneToOne: false;
            referencedRelation: "attachment_model";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "robot_attachment_robot_id_org_id_fkey";
            columns: ["robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      robot_camera_request: {
        Row: {
          answered_at: string | null;
          id: string;
          kind: string;
          message: string | null;
          org_id: string;
          requested_at: string;
          requested_by: string | null;
          robot_id: string;
          snapshot_id: string | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          answered_at?: string | null;
          id?: string;
          kind: string;
          message?: string | null;
          org_id: string;
          requested_at?: string;
          requested_by?: string | null;
          robot_id: string;
          snapshot_id?: string | null;
          status?: string;
        };
        Update: {
          answered_at?: string | null;
          id?: string;
          kind?: string;
          message?: string | null;
          org_id?: string;
          requested_at?: string;
          requested_by?: string | null;
          robot_id?: string;
          snapshot_id?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "robot_camera_request_robot_id_org_id_fkey";
            columns: ["robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      robot_mission: {
        Row: {
          accepted_at: string | null;
          boundary_id: string | null;
          dispatched_at: string;
          dispatched_by: string | null;
          dock: Json | null;
          finished_at: string | null;
          id: string;
          kind: string;
          last_chunk_seq: number | null;
          mission: NonNullable<Json>;
          order_update: number;
          org_id: string;
          parcel_id: string | null;
          plan_leg_id: string | null;
          ready_at: string | null;
          reason: string | null;
          result: Json | null;
          robot_id: string;
          service_request_id: string | null;
          session_id: string | null;
          site: NonNullable<Json>;
          status: Database["public"]["Enums"]["robot_mission_status"];
          work_width_m: number | null;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          boundary_id?: string | null;
          dispatched_at?: string;
          dispatched_by?: string | null;
          dock?: Json | null;
          finished_at?: string | null;
          id?: string;
          kind?: string;
          last_chunk_seq?: number | null;
          mission: NonNullable<Json>;
          order_update?: number;
          org_id: string;
          parcel_id?: string | null;
          plan_leg_id?: string | null;
          ready_at?: string | null;
          reason?: string | null;
          result?: Json | null;
          robot_id: string;
          service_request_id?: string | null;
          session_id?: string | null;
          site: NonNullable<Json>;
          status?: Database["public"]["Enums"]["robot_mission_status"];
          work_width_m?: number | null;
        };
        Update: {
          accepted_at?: string | null;
          boundary_id?: string | null;
          dispatched_at?: string;
          dispatched_by?: string | null;
          dock?: Json | null;
          finished_at?: string | null;
          id?: string;
          kind?: string;
          last_chunk_seq?: number | null;
          mission?: NonNullable<Json>;
          order_update?: number;
          org_id?: string;
          parcel_id?: string | null;
          plan_leg_id?: string | null;
          ready_at?: string | null;
          reason?: string | null;
          result?: Json | null;
          robot_id?: string;
          service_request_id?: string | null;
          session_id?: string | null;
          site?: NonNullable<Json>;
          status?: Database["public"]["Enums"]["robot_mission_status"];
          work_width_m?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "robot_mission_boundary_id_fkey";
            columns: ["boundary_id"];
            isOneToOne: false;
            referencedRelation: "boundary";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "robot_mission_plan_leg_fk";
            columns: ["plan_leg_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "plan_leg";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "robot_mission_robot_id_org_id_fkey";
            columns: ["robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "robot_mission_service_request_id_parcel_id_org_id_fkey";
            columns: ["service_request_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_request";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "robot_mission_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      robot_mission_command: {
        Row: {
          action: Database["public"]["Enums"]["robot_action"];
          id: string;
          message: string | null;
          mission_id: string;
          org_id: string;
          reason: string | null;
          requested_at: string;
          requested_by: string | null;
          resolved_at: string | null;
          robot_id: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          action: Database["public"]["Enums"]["robot_action"];
          id?: string;
          message?: string | null;
          mission_id: string;
          org_id: string;
          reason?: string | null;
          requested_at?: string;
          requested_by?: string | null;
          resolved_at?: string | null;
          robot_id: string;
          status?: string;
        };
        Update: {
          action?: Database["public"]["Enums"]["robot_action"];
          id?: string;
          message?: string | null;
          mission_id?: string;
          org_id?: string;
          reason?: string | null;
          requested_at?: string;
          requested_by?: string | null;
          resolved_at?: string | null;
          robot_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "robot_mission_command_mission_id_robot_id_org_id_fkey";
            columns: ["mission_id", "robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot_mission";
            referencedColumns: ["id", "robot_id", "org_id"];
          },
        ];
      };
      robot_mission_coverage: {
        Row: {
          computed_at: string;
          covered_area_m2: number;
          covered_geom: unknown;
          id: string;
          method_version: string;
          mission_id: string;
          mowable_area_m2: number;
          org_id: string;
          params: NonNullable<Json>;
          params_hash: string;
          ratio: number;
        };
        ComputedFields: never;
        Insert: {
          computed_at?: string;
          covered_area_m2: number;
          covered_geom: unknown;
          id?: string;
          method_version: string;
          mission_id: string;
          mowable_area_m2: number;
          org_id: string;
          params: NonNullable<Json>;
          params_hash: string;
          ratio: number;
        };
        Update: {
          computed_at?: string;
          covered_area_m2?: number;
          covered_geom?: unknown;
          id?: string;
          method_version?: string;
          mission_id?: string;
          mowable_area_m2?: number;
          org_id?: string;
          params?: NonNullable<Json>;
          params_hash?: string;
          ratio?: number;
        };
        Relationships: [
          {
            foreignKeyName: "robot_mission_coverage_mission_id_fkey";
            columns: ["mission_id"];
            isOneToOne: false;
            referencedRelation: "robot_mission";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "robot_mission_coverage_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      robot_mission_event: {
        Row: {
          created_at: string;
          id: number;
          kind: string;
          mission_id: string;
          mission_state: string | null;
          org_id: string;
          payload: NonNullable<Json>;
          robot_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: never;
          kind: string;
          mission_id: string;
          mission_state?: string | null;
          org_id: string;
          payload?: NonNullable<Json>;
          robot_id: string;
        };
        Update: {
          created_at?: string;
          id?: never;
          kind?: string;
          mission_id?: string;
          mission_state?: string | null;
          org_id?: string;
          payload?: NonNullable<Json>;
          robot_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "robot_mission_event_mission_id_robot_id_org_id_fkey";
            columns: ["mission_id", "robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot_mission";
            referencedColumns: ["id", "robot_id", "org_id"];
          },
        ];
      };
      robot_model: {
        Row: {
          active: boolean;
          battery_work_min: number | null;
          capabilities: string[];
          charge_min: number | null;
          code: string;
          created_at: string;
          id: string;
          image_path: string | null;
          mow_rate_m2_h: number | null;
          name: string;
          operator_org_id: string | null;
          range_km: number | null;
          short_description: string;
          sort_order: number;
          travel_kmh: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          battery_work_min?: number | null;
          capabilities?: string[];
          charge_min?: number | null;
          code: string;
          created_at?: string;
          id?: string;
          image_path?: string | null;
          mow_rate_m2_h?: number | null;
          name: string;
          operator_org_id?: string | null;
          range_km?: number | null;
          short_description: string;
          sort_order?: number;
          travel_kmh?: number | null;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          battery_work_min?: number | null;
          capabilities?: string[];
          charge_min?: number | null;
          code?: string;
          created_at?: string;
          id?: string;
          image_path?: string | null;
          mow_rate_m2_h?: number | null;
          name?: string;
          operator_org_id?: string | null;
          range_km?: number | null;
          short_description?: string;
          sort_order?: number;
          travel_kmh?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "robot_model_operator_org_id_fkey";
            columns: ["operator_org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      robot_relocation: {
        Row: {
          completed_at: string | null;
          decided_at: string | null;
          decided_by: string | null;
          from_station_id: string | null;
          id: string;
          mode: string;
          note: string | null;
          org_id: string;
          origin: string;
          planned_day: string | null;
          proposed_at: string;
          proposed_by: string | null;
          reason: NonNullable<Json>;
          robot_id: string;
          started_at: string | null;
          status: string;
          to_station_id: string;
        };
        ComputedFields: never;
        Insert: {
          completed_at?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          from_station_id?: string | null;
          id?: string;
          mode?: string;
          note?: string | null;
          org_id: string;
          origin: string;
          planned_day?: string | null;
          proposed_at?: string;
          proposed_by?: string | null;
          reason?: NonNullable<Json>;
          robot_id: string;
          started_at?: string | null;
          status?: string;
          to_station_id: string;
        };
        Update: {
          completed_at?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          from_station_id?: string | null;
          id?: string;
          mode?: string;
          note?: string | null;
          org_id?: string;
          origin?: string;
          planned_day?: string | null;
          proposed_at?: string;
          proposed_by?: string | null;
          reason?: NonNullable<Json>;
          robot_id?: string;
          started_at?: string | null;
          status?: string;
          to_station_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "robot_relocation_from_station_id_org_id_fkey";
            columns: ["from_station_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "station";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "robot_relocation_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "robot_relocation_robot_id_org_id_fkey";
            columns: ["robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "robot_relocation_to_station_id_org_id_fkey";
            columns: ["to_station_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "station";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      robot_snapshot: {
        Row: {
          bytes: number;
          heading_deg: number | null;
          height: number;
          id: string;
          kind: string;
          mission_id: string | null;
          org_id: string;
          position: unknown;
          reason: string;
          received_at: string;
          request_id: string | null;
          robot_id: string;
          sha256: string;
          storage_path: string;
          taken_at: string;
          width: number;
        };
        ComputedFields: never;
        Insert: {
          bytes: number;
          heading_deg?: number | null;
          height: number;
          id: string;
          kind: string;
          mission_id?: string | null;
          org_id: string;
          position?: unknown;
          reason: string;
          received_at?: string;
          request_id?: string | null;
          robot_id: string;
          sha256: string;
          storage_path: string;
          taken_at: string;
          width: number;
        };
        Update: {
          bytes?: number;
          heading_deg?: number | null;
          height?: number;
          id?: string;
          kind?: string;
          mission_id?: string | null;
          org_id?: string;
          position?: unknown;
          reason?: string;
          received_at?: string;
          request_id?: string | null;
          robot_id?: string;
          sha256?: string;
          storage_path?: string;
          taken_at?: string;
          width?: number;
        };
        Relationships: [
          {
            foreignKeyName: "robot_snapshot_mission_id_robot_id_org_id_fkey";
            columns: ["mission_id", "robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot_mission";
            referencedColumns: ["id", "robot_id", "org_id"];
          },
          {
            foreignKeyName: "robot_snapshot_request_id_robot_id_fkey";
            columns: ["request_id", "robot_id"];
            isOneToOne: false;
            referencedRelation: "robot_camera_request";
            referencedColumns: ["id", "robot_id"];
          },
          {
            foreignKeyName: "robot_snapshot_robot_id_org_id_fkey";
            columns: ["robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      robot_state: {
        Row: {
          mission_id: string | null;
          mission_state: string;
          org_id: string;
          received_at: string;
          reported_at: string;
          robot_id: string;
          seq: number;
          state: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          mission_id?: string | null;
          mission_state: string;
          org_id: string;
          received_at?: string;
          reported_at: string;
          robot_id: string;
          seq: number;
          state: NonNullable<Json>;
        };
        Update: {
          mission_id?: string | null;
          mission_state?: string;
          org_id?: string;
          received_at?: string;
          reported_at?: string;
          robot_id?: string;
          seq?: number;
          state?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "robot_state_mission_id_robot_id_org_id_fkey";
            columns: ["mission_id", "robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot_mission";
            referencedColumns: ["id", "robot_id", "org_id"];
          },
          {
            foreignKeyName: "robot_state_robot_id_org_id_fkey";
            columns: ["robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      robot_track_chunk: {
        Row: {
          chunk_seq: number;
          created_at: string;
          mission_id: string;
          org_id: string;
          points: NonNullable<Json>;
          robot_id: string;
        };
        ComputedFields: never;
        Insert: {
          chunk_seq: number;
          created_at?: string;
          mission_id: string;
          org_id: string;
          points: NonNullable<Json>;
          robot_id: string;
        };
        Update: {
          chunk_seq?: number;
          created_at?: string;
          mission_id?: string;
          org_id?: string;
          points?: NonNullable<Json>;
          robot_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "robot_track_chunk_mission_id_robot_id_org_id_fkey";
            columns: ["mission_id", "robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot_mission";
            referencedColumns: ["id", "robot_id", "org_id"];
          },
        ];
      };
      robot_video_session: {
        Row: {
          close_reason: string | null;
          closed_at: string | null;
          expires_at: string;
          id: string;
          opened_at: string;
          opened_by: string | null;
          org_id: string;
          robot_id: string;
        };
        ComputedFields: never;
        Insert: {
          close_reason?: string | null;
          closed_at?: string | null;
          expires_at: string;
          id?: string;
          opened_at?: string;
          opened_by?: string | null;
          org_id: string;
          robot_id: string;
        };
        Update: {
          close_reason?: string | null;
          closed_at?: string | null;
          expires_at?: string;
          id?: string;
          opened_at?: string;
          opened_by?: string | null;
          org_id?: string;
          robot_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "robot_video_session_robot_id_org_id_fkey";
            columns: ["robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      satellite_observation: {
        Row: {
          cell_size_m: number;
          cells: NonNullable<Json>;
          clear_fraction: number;
          created_at: string;
          fetched_at: string;
          id: string;
          method: string;
          method_version: string;
          ndvi_median: number;
          ndvi_p10: number;
          ndvi_p90: number;
          observed_at: string;
          org_id: string;
          parcel_id: string;
          pixel_count: number;
          scene_id: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          cell_size_m: number;
          cells?: NonNullable<Json>;
          clear_fraction: number;
          created_at?: string;
          fetched_at: string;
          id?: string;
          method: string;
          method_version: string;
          ndvi_median: number;
          ndvi_p10: number;
          ndvi_p90: number;
          observed_at: string;
          org_id: string;
          parcel_id: string;
          pixel_count: number;
          scene_id: string;
          source: string;
        };
        Update: {
          cell_size_m?: number;
          cells?: NonNullable<Json>;
          clear_fraction?: number;
          created_at?: string;
          fetched_at?: string;
          id?: string;
          method?: string;
          method_version?: string;
          ndvi_median?: number;
          ndvi_p10?: number;
          ndvi_p90?: number;
          observed_at?: string;
          org_id?: string;
          parcel_id?: string;
          pixel_count?: number;
          scene_id?: string;
          source?: string;
        };
        Relationships: [
          {
            foreignKeyName: "satellite_observation_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      sensor: {
        Row: {
          created_at: string;
          device_id: string;
          firmware_version: string | null;
          id: string;
          kind: Database["public"]["Enums"]["sensor_kind"];
          manufacturer: string | null;
          model: string | null;
          org_id: string;
          serial_number: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          device_id: string;
          firmware_version?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["sensor_kind"];
          manufacturer?: string | null;
          model?: string | null;
          org_id: string;
          serial_number?: string | null;
        };
        Update: {
          created_at?: string;
          device_id?: string;
          firmware_version?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["sensor_kind"];
          manufacturer?: string | null;
          model?: string | null;
          org_id?: string;
          serial_number?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "sensor_device_id_org_id_fkey";
            columns: ["device_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "device";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      service_application: {
        Row: {
          created_at: string;
          customer_note: string | null;
          customer_user_id: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          number: string | null;
          ops_note: string | null;
          org_id: string;
          package_id: string | null;
          rejection_reason: Database["public"]["Enums"]["application_rejection_reason"] | null;
          status: Database["public"]["Enums"]["application_status"];
          submitted_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          customer_note?: string | null;
          customer_user_id: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          number?: string | null;
          ops_note?: string | null;
          org_id: string;
          package_id?: string | null;
          rejection_reason?: Database["public"]["Enums"]["application_rejection_reason"] | null;
          status?: Database["public"]["Enums"]["application_status"];
          submitted_at?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          customer_note?: string | null;
          customer_user_id?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          number?: string | null;
          ops_note?: string | null;
          org_id?: string;
          package_id?: string | null;
          rejection_reason?: Database["public"]["Enums"]["application_rejection_reason"] | null;
          status?: Database["public"]["Enums"]["application_status"];
          submitted_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_application_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_application_package_id_org_id_fkey";
            columns: ["package_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_package";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      service_order: {
        Row: {
          activated_at: string | null;
          addon_of_order_id: string | null;
          cancel_reason: string | null;
          cancelled_at: string | null;
          completed_at: string | null;
          created_at: string;
          currency: string;
          customer_user_id: string;
          id: string;
          number: string;
          org_id: string;
          paid_kurus: number;
          payment_due_at: string | null;
          quote_id: string;
          refunded_kurus: number;
          reminder_sent_at: string | null;
          renewal_of_order_id: string | null;
          service_end: string | null;
          service_start: string | null;
          status: Database["public"]["Enums"]["order_status"];
          terminated_at: string | null;
          termination_note: string | null;
          total_kurus: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          activated_at?: string | null;
          addon_of_order_id?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          currency?: string;
          customer_user_id: string;
          id?: string;
          number: string;
          org_id: string;
          paid_kurus?: number;
          payment_due_at?: string | null;
          quote_id: string;
          refunded_kurus?: number;
          reminder_sent_at?: string | null;
          renewal_of_order_id?: string | null;
          service_end?: string | null;
          service_start?: string | null;
          status?: Database["public"]["Enums"]["order_status"];
          terminated_at?: string | null;
          termination_note?: string | null;
          total_kurus: number;
          updated_at?: string;
        };
        Update: {
          activated_at?: string | null;
          addon_of_order_id?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          currency?: string;
          customer_user_id?: string;
          id?: string;
          number?: string;
          org_id?: string;
          paid_kurus?: number;
          payment_due_at?: string | null;
          quote_id?: string;
          refunded_kurus?: number;
          reminder_sent_at?: string | null;
          renewal_of_order_id?: string | null;
          service_end?: string | null;
          service_start?: string | null;
          status?: Database["public"]["Enums"]["order_status"];
          terminated_at?: string | null;
          termination_note?: string | null;
          total_kurus?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_order_addon_of_order_id_fkey";
            columns: ["addon_of_order_id"];
            isOneToOne: false;
            referencedRelation: "service_order";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_order_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_order_quote_id_customer_user_id_org_id_fkey";
            columns: ["quote_id", "customer_user_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "quote";
            referencedColumns: ["id", "customer_user_id", "org_id"];
          },
          {
            foreignKeyName: "service_order_renewal_of_order_id_fkey";
            columns: ["renewal_of_order_id"];
            isOneToOne: false;
            referencedRelation: "service_order";
            referencedColumns: ["id"];
          },
        ];
      };
      service_order_item: {
        Row: {
          amount_kurus: number;
          created_at: string;
          customer_user_id: string;
          garden_name: string;
          garden_removal_id: string | null;
          id: string;
          line_no: number;
          order_id: string;
          org_id: string;
          parcel_id: string | null;
          quote_item_id: string;
          removed_on: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_kurus: number;
          created_at?: string;
          customer_user_id: string;
          garden_name: string;
          garden_removal_id?: string | null;
          id?: string;
          line_no: number;
          order_id: string;
          org_id: string;
          parcel_id?: string | null;
          quote_item_id: string;
          removed_on?: string | null;
          updated_at?: string;
        };
        Update: {
          amount_kurus?: number;
          created_at?: string;
          customer_user_id?: string;
          garden_name?: string;
          garden_removal_id?: string | null;
          id?: string;
          line_no?: number;
          order_id?: string;
          org_id?: string;
          parcel_id?: string | null;
          quote_item_id?: string;
          removed_on?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_order_item_garden_removal_fk";
            columns: ["garden_removal_id"];
            isOneToOne: false;
            referencedRelation: "garden_removal";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_order_item_order_id_customer_user_id_org_id_fkey";
            columns: ["order_id", "customer_user_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_order";
            referencedColumns: ["id", "customer_user_id", "org_id"];
          },
          {
            foreignKeyName: "service_order_item_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_order_item_parcel_id_fkey";
            columns: ["parcel_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_order_item_quote_item_id_fkey";
            columns: ["quote_item_id"];
            isOneToOne: true;
            referencedRelation: "quote_item";
            referencedColumns: ["id"];
          },
        ];
      };
      service_package: {
        Row: {
          active: boolean;
          code: string;
          created_at: string;
          description: string | null;
          id: string;
          includes_inventory: boolean;
          name: string;
          org_id: string;
          periodic_visits_per_year: number;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          code: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          includes_inventory?: boolean;
          name: string;
          org_id: string;
          periodic_visits_per_year: number;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          code?: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          includes_inventory?: boolean;
          name?: string;
          org_id?: string;
          periodic_visits_per_year?: number;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_package_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      service_request: {
        Row: {
          area_m2: number;
          area_source: string;
          cancel_reason: string | null;
          cancelled_at: string | null;
          cancelled_by_role: string | null;
          completed_on: string | null;
          created_at: string;
          customer_note: string | null;
          early_performance_requested: boolean;
          estimate_subtotal_kurus: number | null;
          estimate_total_kurus: number | null;
          estimate_vat_kurus: number | null;
          id: string;
          minimum_fee_kurus: number | null;
          number: string;
          operation_id: string | null;
          ops_note: string | null;
          org_id: string;
          owner_coverage_id: string | null;
          param_schema_version: number | null;
          params: NonNullable<Json>;
          parcel_id: string;
          payment_amount_kurus: number | null;
          payment_method: string | null;
          payment_received_on: string | null;
          payment_recorded_by: string | null;
          preferred_window: Database["public"]["Enums"]["service_window"];
          prescription_id: string | null;
          price_list_id: string | null;
          price_list_version: number | null;
          price_per_donum_kurus: number | null;
          price_unit: string;
          pricing_rule: string;
          quote_total_kurus: number | null;
          recommended_measurement_id: string | null;
          recommended_weed_height: string | null;
          rental_end: string | null;
          rental_start: string | null;
          requested_by: string | null;
          robot_model_id: string | null;
          scheduled_date: string | null;
          season_year: number;
          service_type_id: string;
          session_id: string | null;
          status: Database["public"]["Enums"]["service_request_status"];
          terms_version: string;
          updated_at: string;
          vat_rate_bp: number | null;
        };
        ComputedFields: never;
        Insert: {
          area_m2: number;
          area_source: string;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by_role?: string | null;
          completed_on?: string | null;
          created_at?: string;
          customer_note?: string | null;
          early_performance_requested?: boolean;
          estimate_subtotal_kurus?: number | null;
          estimate_total_kurus?: number | null;
          estimate_vat_kurus?: number | null;
          id?: string;
          minimum_fee_kurus?: number | null;
          number: string;
          operation_id?: string | null;
          ops_note?: string | null;
          org_id: string;
          owner_coverage_id?: string | null;
          param_schema_version?: number | null;
          params?: NonNullable<Json>;
          parcel_id: string;
          payment_amount_kurus?: number | null;
          payment_method?: string | null;
          payment_received_on?: string | null;
          payment_recorded_by?: string | null;
          preferred_window?: Database["public"]["Enums"]["service_window"];
          prescription_id?: string | null;
          price_list_id?: string | null;
          price_list_version?: number | null;
          price_per_donum_kurus?: number | null;
          price_unit?: string;
          pricing_rule?: string;
          quote_total_kurus?: number | null;
          recommended_measurement_id?: string | null;
          recommended_weed_height?: string | null;
          rental_end?: string | null;
          rental_start?: string | null;
          requested_by?: string | null;
          robot_model_id?: string | null;
          scheduled_date?: string | null;
          season_year: number;
          service_type_id: string;
          session_id?: string | null;
          status: Database["public"]["Enums"]["service_request_status"];
          terms_version: string;
          updated_at?: string;
          vat_rate_bp?: number | null;
        };
        Update: {
          area_m2?: number;
          area_source?: string;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by_role?: string | null;
          completed_on?: string | null;
          created_at?: string;
          customer_note?: string | null;
          early_performance_requested?: boolean;
          estimate_subtotal_kurus?: number | null;
          estimate_total_kurus?: number | null;
          estimate_vat_kurus?: number | null;
          id?: string;
          minimum_fee_kurus?: number | null;
          number?: string;
          operation_id?: string | null;
          ops_note?: string | null;
          org_id?: string;
          owner_coverage_id?: string | null;
          param_schema_version?: number | null;
          params?: NonNullable<Json>;
          parcel_id?: string;
          payment_amount_kurus?: number | null;
          payment_method?: string | null;
          payment_received_on?: string | null;
          payment_recorded_by?: string | null;
          preferred_window?: Database["public"]["Enums"]["service_window"];
          prescription_id?: string | null;
          price_list_id?: string | null;
          price_list_version?: number | null;
          price_per_donum_kurus?: number | null;
          price_unit?: string;
          pricing_rule?: string;
          quote_total_kurus?: number | null;
          recommended_measurement_id?: string | null;
          recommended_weed_height?: string | null;
          rental_end?: string | null;
          rental_start?: string | null;
          requested_by?: string | null;
          robot_model_id?: string | null;
          scheduled_date?: string | null;
          season_year?: number;
          service_type_id?: string;
          session_id?: string | null;
          status?: Database["public"]["Enums"]["service_request_status"];
          terms_version?: string;
          updated_at?: string;
          vat_rate_bp?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "service_request_operation_id_fkey";
            columns: ["operation_id"];
            isOneToOne: false;
            referencedRelation: "operation";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_request_owner_coverage_id_fkey";
            columns: ["owner_coverage_id"];
            isOneToOne: false;
            referencedRelation: "robot_mission_coverage";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_request_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "service_request_prescription_fk";
            columns: ["prescription_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "prescription";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "service_request_price_list_id_org_id_fkey";
            columns: ["price_list_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "price_list";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "service_request_recommended_measurement_id_fkey";
            columns: ["recommended_measurement_id"];
            isOneToOne: false;
            referencedRelation: "measurement";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_request_recommended_measurement_id_fkey";
            columns: ["recommended_measurement_id"];
            isOneToOne: false;
            referencedRelation: "tree_latest_measurement";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_request_robot_model_id_fkey";
            columns: ["robot_model_id"];
            isOneToOne: false;
            referencedRelation: "robot_model";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_request_service_type_id_org_id_fkey";
            columns: ["service_type_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_type";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "service_request_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      service_request_event: {
        Row: {
          actor_role: string;
          actor_user_id: string | null;
          created_at: string;
          from_status: Database["public"]["Enums"]["service_request_status"] | null;
          id: string;
          note: string | null;
          org_id: string;
          parcel_id: string;
          request_id: string;
          to_status: Database["public"]["Enums"]["service_request_status"];
        };
        ComputedFields: never;
        Insert: {
          actor_role: string;
          actor_user_id?: string | null;
          created_at?: string;
          from_status?: Database["public"]["Enums"]["service_request_status"] | null;
          id?: string;
          note?: string | null;
          org_id: string;
          parcel_id: string;
          request_id: string;
          to_status: Database["public"]["Enums"]["service_request_status"];
        };
        Update: {
          actor_role?: string;
          actor_user_id?: string | null;
          created_at?: string;
          from_status?: Database["public"]["Enums"]["service_request_status"] | null;
          id?: string;
          note?: string | null;
          org_id?: string;
          parcel_id?: string;
          request_id?: string;
          to_status?: Database["public"]["Enums"]["service_request_status"];
        };
        Relationships: [
          {
            foreignKeyName: "service_request_event_request_id_parcel_id_org_id_fkey";
            columns: ["request_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_request";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      service_request_photo: {
        Row: {
          asset_id: string;
          created_at: string;
          id: string;
          linked_by: string | null;
          org_id: string;
          parcel_id: string;
          phase: string;
          request_id: string;
        };
        ComputedFields: never;
        Insert: {
          asset_id: string;
          created_at?: string;
          id?: string;
          linked_by?: string | null;
          org_id: string;
          parcel_id: string;
          phase: string;
          request_id: string;
        };
        Update: {
          asset_id?: string;
          created_at?: string;
          id?: string;
          linked_by?: string | null;
          org_id?: string;
          parcel_id?: string;
          phase?: string;
          request_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_request_photo_asset_id_parcel_id_org_id_fkey";
            columns: ["asset_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "asset";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "service_request_photo_request_id_parcel_id_org_id_fkey";
            columns: ["request_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_request";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      service_type: {
        Row: {
          active: boolean;
          code: string;
          created_at: string;
          description: string | null;
          id: string;
          name: string;
          notice_name: string | null;
          observation_max_age_days: number;
          operation_kind: Database["public"]["Enums"]["operation_kind"];
          org_id: string;
          param_schema: NonNullable<Json>;
          recommend_from_weed_height: string | null;
          rental_min_minutes: number | null;
          rental_step_minutes: number | null;
          season_end_day: number;
          season_end_month: number;
          season_start_day: number;
          season_start_month: number;
          sort_order: number;
          updated_at: string;
          updated_by: string | null;
          work_mode: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          code: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          name: string;
          notice_name?: string | null;
          observation_max_age_days?: number;
          operation_kind: Database["public"]["Enums"]["operation_kind"];
          org_id: string;
          param_schema?: NonNullable<Json>;
          recommend_from_weed_height?: string | null;
          rental_min_minutes?: number | null;
          rental_step_minutes?: number | null;
          season_end_day: number;
          season_end_month: number;
          season_start_day: number;
          season_start_month: number;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
          work_mode?: string;
        };
        Update: {
          active?: boolean;
          code?: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          name?: string;
          notice_name?: string | null;
          observation_max_age_days?: number;
          operation_kind?: Database["public"]["Enums"]["operation_kind"];
          org_id?: string;
          param_schema?: NonNullable<Json>;
          recommend_from_weed_height?: string | null;
          rental_min_minutes?: number | null;
          rental_step_minutes?: number | null;
          season_end_day?: number;
          season_end_month?: number;
          season_start_day?: number;
          season_start_month?: number;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
          work_mode?: string;
        };
        Relationships: [
          {
            foreignKeyName: "service_type_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      service_type_robot_model: {
        Row: {
          area_rate_m2_h: number | null;
          attachment_model_id: string | null;
          created_at: string;
          org_id: string;
          robot_model_id: string;
          service_type_id: string;
          sort_order: number;
          tree_rate_per_h: number | null;
        };
        ComputedFields: never;
        Insert: {
          area_rate_m2_h?: number | null;
          attachment_model_id?: string | null;
          created_at?: string;
          org_id: string;
          robot_model_id: string;
          service_type_id: string;
          sort_order?: number;
          tree_rate_per_h?: number | null;
        };
        Update: {
          area_rate_m2_h?: number | null;
          attachment_model_id?: string | null;
          created_at?: string;
          org_id?: string;
          robot_model_id?: string;
          service_type_id?: string;
          sort_order?: number;
          tree_rate_per_h?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "service_type_robot_model_attachment_model_id_fkey";
            columns: ["attachment_model_id"];
            isOneToOne: false;
            referencedRelation: "attachment_model";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_type_robot_model_robot_model_id_fkey";
            columns: ["robot_model_id"];
            isOneToOne: false;
            referencedRelation: "robot_model";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "service_type_robot_model_service_type_id_org_id_fkey";
            columns: ["service_type_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_type";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      service_type_season: {
        Row: {
          org_id: string;
          season_end_day: number;
          season_end_month: number;
          season_start_day: number;
          season_start_month: number;
          service_type_id: string;
          species: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          org_id: string;
          season_end_day: number;
          season_end_month: number;
          season_start_day: number;
          season_start_month: number;
          service_type_id: string;
          species: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          org_id?: string;
          season_end_day?: number;
          season_end_month?: number;
          season_start_day?: number;
          season_start_month?: number;
          service_type_id?: string;
          species?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "service_type_season_service_type_id_org_id_fkey";
            columns: ["service_type_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_type";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "service_type_season_species_fkey";
            columns: ["species"];
            isOneToOne: false;
            referencedRelation: "fruit_species";
            referencedColumns: ["code"];
          },
        ];
      };
      session: {
        Row: {
          camera_height_m: number | null;
          created_at: string;
          created_by: string | null;
          ended_at: string | null;
          id: string;
          kind: Database["public"]["Enums"]["session_kind"];
          lead_user_id: string | null;
          methodology_version: string | null;
          notes: string | null;
          org_id: string;
          parcel_id: string;
          performer: Database["public"]["Enums"]["performer_kind"];
          planned_date: string | null;
          published_at: string | null;
          published_by: string | null;
          rig_id: string | null;
          scan_platform: string | null;
          started_at: string | null;
          status: Database["public"]["Enums"]["session_status"];
          weather: Json | null;
        };
        ComputedFields: never;
        Insert: {
          camera_height_m?: number | null;
          created_at?: string;
          created_by?: string | null;
          ended_at?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["session_kind"];
          lead_user_id?: string | null;
          methodology_version?: string | null;
          notes?: string | null;
          org_id: string;
          parcel_id: string;
          performer?: Database["public"]["Enums"]["performer_kind"];
          planned_date?: string | null;
          published_at?: string | null;
          published_by?: string | null;
          rig_id?: string | null;
          scan_platform?: string | null;
          started_at?: string | null;
          status?: Database["public"]["Enums"]["session_status"];
          weather?: Json | null;
        };
        Update: {
          camera_height_m?: number | null;
          created_at?: string;
          created_by?: string | null;
          ended_at?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["session_kind"];
          lead_user_id?: string | null;
          methodology_version?: string | null;
          notes?: string | null;
          org_id?: string;
          parcel_id?: string;
          performer?: Database["public"]["Enums"]["performer_kind"];
          planned_date?: string | null;
          published_at?: string | null;
          published_by?: string | null;
          rig_id?: string | null;
          scan_platform?: string | null;
          started_at?: string | null;
          status?: Database["public"]["Enums"]["session_status"];
          weather?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: "session_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "session_rig_id_org_id_fkey";
            columns: ["rig_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "rig";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      session_event: {
        Row: {
          created_at: string;
          data: Json | null;
          event_type: string;
          gps_time_ns: number;
          id: string;
          logger_result: string | null;
          org_id: string;
          parcel_id: string;
          payload: string;
          phone_time: string;
          recorded_by: string | null;
          session_id: string;
          time_source: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          data?: Json | null;
          event_type: string;
          gps_time_ns: number;
          id?: string;
          logger_result?: string | null;
          org_id: string;
          parcel_id: string;
          payload?: string;
          phone_time: string;
          recorded_by?: string | null;
          session_id: string;
          time_source: string;
        };
        Update: {
          created_at?: string;
          data?: Json | null;
          event_type?: string;
          gps_time_ns?: number;
          id?: string;
          logger_result?: string | null;
          org_id?: string;
          parcel_id?: string;
          payload?: string;
          phone_time?: string;
          recorded_by?: string | null;
          session_id?: string;
          time_source?: string;
        };
        Relationships: [
          {
            foreignKeyName: "session_event_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "session_event_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      slot: {
        Row: {
          code: string | null;
          created_at: string;
          id: string;
          kind: Database["public"]["Enums"]["slot_kind"];
          local_x_m: number | null;
          local_y_m: number | null;
          org_id: string;
          parcel_id: string;
          position: unknown;
          position_no: number;
          position_uncertainty_m: number | null;
          row_no: number;
          suffix: string | null;
        };
        ComputedFields: never;
        Insert: {
          code?: never;
          created_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["slot_kind"];
          local_x_m?: number | null;
          local_y_m?: number | null;
          org_id: string;
          parcel_id: string;
          position?: unknown;
          position_no: number;
          position_uncertainty_m?: number | null;
          row_no: number;
          suffix?: string | null;
        };
        Update: {
          code?: never;
          created_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["slot_kind"];
          local_x_m?: number | null;
          local_y_m?: number | null;
          org_id?: string;
          parcel_id?: string;
          position?: unknown;
          position_no?: number;
          position_uncertainty_m?: number | null;
          row_no?: number;
          suffix?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "slot_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      spray_application: {
        Row: {
          area_m2: number;
          created_at: string;
          finished_at: string;
          id: string;
          mission_id: string;
          mix_l: number;
          org_id: string;
          parcel_id: string;
          phi_days: number;
          prescription_id: string;
          product_name: string;
          product_qty: number;
          product_unit: string;
          registration_no: string;
          rei_hours: number;
          robot_id: string;
          service_request_id: string;
          started_at: string;
          weather: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          area_m2: number;
          created_at?: string;
          finished_at: string;
          id?: string;
          mission_id: string;
          mix_l: number;
          org_id: string;
          parcel_id: string;
          phi_days: number;
          prescription_id: string;
          product_name: string;
          product_qty: number;
          product_unit: string;
          registration_no: string;
          rei_hours: number;
          robot_id: string;
          service_request_id: string;
          started_at: string;
          weather?: NonNullable<Json>;
        };
        Update: {
          area_m2?: number;
          created_at?: string;
          finished_at?: string;
          id?: string;
          mission_id?: string;
          mix_l?: number;
          org_id?: string;
          parcel_id?: string;
          phi_days?: number;
          prescription_id?: string;
          product_name?: string;
          product_qty?: number;
          product_unit?: string;
          registration_no?: string;
          rei_hours?: number;
          robot_id?: string;
          service_request_id?: string;
          started_at?: string;
          weather?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "spray_application_mission_id_fkey";
            columns: ["mission_id"];
            isOneToOne: true;
            referencedRelation: "robot_mission";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "spray_application_prescription_id_org_id_fkey";
            columns: ["prescription_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "prescription";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "spray_application_robot_id_org_id_fkey";
            columns: ["robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "spray_application_service_request_id_parcel_id_org_id_fkey";
            columns: ["service_request_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_request";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      spray_preparation: {
        Row: {
          at_our_cost: boolean | null;
          day: string;
          end_reason: string | null;
          ended_at: string | null;
          id: string;
          org_id: string;
          parcel_id: string;
          prepared_at: string;
          prepared_by: string | null;
          prescription_id: string;
          product_qty: number;
          robot_id: string;
          service_request_id: string;
          station_id: string;
          status: string;
          stock_id: string;
          tank_no: number;
          tanks: number;
          water_l: number;
        };
        ComputedFields: never;
        Insert: {
          at_our_cost?: boolean | null;
          day: string;
          end_reason?: string | null;
          ended_at?: string | null;
          id?: string;
          org_id: string;
          parcel_id: string;
          prepared_at?: string;
          prepared_by?: string | null;
          prescription_id: string;
          product_qty: number;
          robot_id: string;
          service_request_id: string;
          station_id: string;
          status?: string;
          stock_id: string;
          tank_no: number;
          tanks: number;
          water_l: number;
        };
        Update: {
          at_our_cost?: boolean | null;
          day?: string;
          end_reason?: string | null;
          ended_at?: string | null;
          id?: string;
          org_id?: string;
          parcel_id?: string;
          prepared_at?: string;
          prepared_by?: string | null;
          prescription_id?: string;
          product_qty?: number;
          robot_id?: string;
          service_request_id?: string;
          station_id?: string;
          status?: string;
          stock_id?: string;
          tank_no?: number;
          tanks?: number;
          water_l?: number;
        };
        Relationships: [
          {
            foreignKeyName: "spray_preparation_prescription_id_org_id_fkey";
            columns: ["prescription_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "prescription";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "spray_preparation_robot_id_org_id_fkey";
            columns: ["robot_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "robot";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "spray_preparation_service_request_id_parcel_id_org_id_fkey";
            columns: ["service_request_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "service_request";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "spray_preparation_station_id_org_id_fkey";
            columns: ["station_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "station";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "spray_preparation_stock_id_org_id_fkey";
            columns: ["stock_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "chemical_stock";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      station: {
        Row: {
          active: boolean;
          charge_slots: number;
          chemical_storage: boolean;
          created_at: string;
          created_by: string | null;
          dock_heading_deg: number | null;
          fill_point: unknown;
          id: string;
          kind: string;
          location: unknown;
          name: string;
          org_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          charge_slots: number;
          chemical_storage?: boolean;
          created_at?: string;
          created_by?: string | null;
          dock_heading_deg?: number | null;
          fill_point?: unknown;
          id?: string;
          kind?: string;
          location: unknown;
          name: string;
          org_id: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          charge_slots?: number;
          chemical_storage?: boolean;
          created_at?: string;
          created_by?: string | null;
          dock_heading_deg?: number | null;
          fill_point?: unknown;
          id?: string;
          kind?: string;
          location?: unknown;
          name?: string;
          org_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "station_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
        ];
      };
      terrain_flow_field: {
        Row: {
          boundary_id: string;
          computed_at: string;
          created_at: string;
          field: NonNullable<Json>;
          id: string;
          method: string;
          method_version: string;
          org_id: string;
          params: NonNullable<Json>;
          parcel_id: string;
        };
        ComputedFields: never;
        Insert: {
          boundary_id: string;
          computed_at: string;
          created_at?: string;
          field: NonNullable<Json>;
          id?: string;
          method: string;
          method_version: string;
          org_id: string;
          params: NonNullable<Json>;
          parcel_id: string;
        };
        Update: {
          boundary_id?: string;
          computed_at?: string;
          created_at?: string;
          field?: NonNullable<Json>;
          id?: string;
          method?: string;
          method_version?: string;
          org_id?: string;
          params?: NonNullable<Json>;
          parcel_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "terrain_flow_field_boundary_id_fkey";
            columns: ["boundary_id"];
            isOneToOne: false;
            referencedRelation: "boundary";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "terrain_flow_field_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      terrain_summary: {
        Row: {
          boundary_id: string;
          computed_at: string;
          created_at: string;
          geometry: NonNullable<Json>;
          id: string;
          method: string;
          method_version: string;
          org_id: string;
          params: NonNullable<Json>;
          parcel_id: string;
          source: string;
          values: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          boundary_id: string;
          computed_at: string;
          created_at?: string;
          geometry: NonNullable<Json>;
          id?: string;
          method: string;
          method_version: string;
          org_id: string;
          params: NonNullable<Json>;
          parcel_id: string;
          source: string;
          values: NonNullable<Json>;
        };
        Update: {
          boundary_id?: string;
          computed_at?: string;
          created_at?: string;
          geometry?: NonNullable<Json>;
          id?: string;
          method?: string;
          method_version?: string;
          org_id?: string;
          params?: NonNullable<Json>;
          parcel_id?: string;
          source?: string;
          values?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "terrain_summary_boundary_id_fkey";
            columns: ["boundary_id"];
            isOneToOne: false;
            referencedRelation: "boundary";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "terrain_summary_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      transit_edge: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          bidirectional: boolean;
          created_at: string;
          created_by: string | null;
          from_node: string;
          id: string;
          length_m: number;
          name: string | null;
          note: string | null;
          org_id: string;
          path: unknown;
          replaces_id: string | null;
          retired_at: string | null;
          retired_by: string | null;
          source: string;
          status: string;
          to_node: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          bidirectional?: boolean;
          created_at?: string;
          created_by?: string | null;
          from_node: string;
          id?: string;
          length_m: number;
          name?: string | null;
          note?: string | null;
          org_id: string;
          path: unknown;
          replaces_id?: string | null;
          retired_at?: string | null;
          retired_by?: string | null;
          source?: string;
          status?: string;
          to_node: string;
          updated_at?: string;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          bidirectional?: boolean;
          created_at?: string;
          created_by?: string | null;
          from_node?: string;
          id?: string;
          length_m?: number;
          name?: string | null;
          note?: string | null;
          org_id?: string;
          path?: unknown;
          replaces_id?: string | null;
          retired_at?: string | null;
          retired_by?: string | null;
          source?: string;
          status?: string;
          to_node?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "transit_edge_from_node_org_id_fkey";
            columns: ["from_node", "org_id"];
            isOneToOne: false;
            referencedRelation: "transit_node";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "transit_edge_from_node_org_id_fkey";
            columns: ["from_node", "org_id"];
            isOneToOne: false;
            referencedRelation: "transit_node_point";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "transit_edge_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transit_edge_replaces_id_fkey";
            columns: ["replaces_id"];
            isOneToOne: false;
            referencedRelation: "transit_edge";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transit_edge_to_node_org_id_fkey";
            columns: ["to_node", "org_id"];
            isOneToOne: false;
            referencedRelation: "transit_node";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "transit_edge_to_node_org_id_fkey";
            columns: ["to_node", "org_id"];
            isOneToOne: false;
            referencedRelation: "transit_node_point";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      transit_node: {
        Row: {
          active: boolean;
          created_at: string;
          created_by: string | null;
          id: string;
          kind: string;
          location: unknown;
          name: string | null;
          org_id: string;
          parcel_id: string | null;
          station_id: string | null;
          updated_at: string;
          zone_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind: string;
          location?: unknown;
          name?: string | null;
          org_id: string;
          parcel_id?: string | null;
          station_id?: string | null;
          updated_at?: string;
          zone_id?: string | null;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          location?: unknown;
          name?: string | null;
          org_id?: string;
          parcel_id?: string | null;
          station_id?: string | null;
          updated_at?: string;
          zone_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "transit_node_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transit_node_station_id_org_id_fkey";
            columns: ["station_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "station";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "transit_node_zone_id_parcel_id_org_id_fkey";
            columns: ["zone_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "zone";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      tree: {
        Row: {
          age_class: Database["public"]["Enums"]["age_class"];
          created_at: string;
          cultivar: string | null;
          first_seen_at: string | null;
          first_seen_session_id: string | null;
          graft: Database["public"]["Enums"]["graft_status"];
          id: string;
          lost_at: string | null;
          org_id: string;
          parcel_id: string;
          sex: Database["public"]["Enums"]["tree_sex"];
          slot_id: string;
          species: string | null;
          status: Database["public"]["Enums"]["tree_status"];
          stem_form: Database["public"]["Enums"]["stem_form"];
        };
        ComputedFields: never;
        Insert: {
          age_class?: Database["public"]["Enums"]["age_class"];
          created_at?: string;
          cultivar?: string | null;
          first_seen_at?: string | null;
          first_seen_session_id?: string | null;
          graft?: Database["public"]["Enums"]["graft_status"];
          id?: string;
          lost_at?: string | null;
          org_id: string;
          parcel_id: string;
          sex?: Database["public"]["Enums"]["tree_sex"];
          slot_id: string;
          species?: string | null;
          status?: Database["public"]["Enums"]["tree_status"];
          stem_form?: Database["public"]["Enums"]["stem_form"];
        };
        Update: {
          age_class?: Database["public"]["Enums"]["age_class"];
          created_at?: string;
          cultivar?: string | null;
          first_seen_at?: string | null;
          first_seen_session_id?: string | null;
          graft?: Database["public"]["Enums"]["graft_status"];
          id?: string;
          lost_at?: string | null;
          org_id?: string;
          parcel_id?: string;
          sex?: Database["public"]["Enums"]["tree_sex"];
          slot_id?: string;
          species?: string | null;
          status?: Database["public"]["Enums"]["tree_status"];
          stem_form?: Database["public"]["Enums"]["stem_form"];
        };
        Relationships: [
          {
            foreignKeyName: "tree_first_seen_session_id_parcel_id_org_id_fkey";
            columns: ["first_seen_session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "tree_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "tree_slot_id_parcel_id_org_id_fkey";
            columns: ["slot_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "slot";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "tree_species_fkey";
            columns: ["species"];
            isOneToOne: false;
            referencedRelation: "fruit_species";
            referencedColumns: ["code"];
          },
        ];
      };
      trunk_label: {
        Row: {
          azimuth_deg: number;
          created_at: string;
          id: string;
          labelled_at: string;
          labelled_by: string;
          method: string;
          method_version: string | null;
          moved: boolean;
          org_id: string;
          panorama_asset_id: string | null;
          panorama_gps_time_ns: number | null;
          parcel_id: string;
          pitch_deg: number;
          session_id: string;
          slot_id: string | null;
          tree_id: string | null;
          unsure: boolean;
          yaw_deg: number;
        };
        ComputedFields: never;
        Insert: {
          azimuth_deg: number;
          created_at?: string;
          id?: string;
          labelled_at?: string;
          labelled_by?: string;
          method?: string;
          method_version?: string | null;
          moved?: boolean;
          org_id: string;
          panorama_asset_id?: string | null;
          panorama_gps_time_ns?: number | null;
          parcel_id: string;
          pitch_deg: number;
          session_id: string;
          slot_id?: string | null;
          tree_id?: string | null;
          unsure?: boolean;
          yaw_deg: number;
        };
        Update: {
          azimuth_deg?: number;
          created_at?: string;
          id?: string;
          labelled_at?: string;
          labelled_by?: string;
          method?: string;
          method_version?: string | null;
          moved?: boolean;
          org_id?: string;
          panorama_asset_id?: string | null;
          panorama_gps_time_ns?: number | null;
          parcel_id?: string;
          pitch_deg?: number;
          session_id?: string;
          slot_id?: string | null;
          tree_id?: string | null;
          unsure?: boolean;
          yaw_deg?: number;
        };
        Relationships: [
          {
            foreignKeyName: "trunk_label_panorama_asset_id_parcel_id_org_id_fkey";
            columns: ["panorama_asset_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "asset";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "trunk_label_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "trunk_label_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "trunk_label_slot_id_parcel_id_org_id_fkey";
            columns: ["slot_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "slot";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "trunk_label_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      verification_item: {
        Row: {
          checked_at: string | null;
          checked_by: string | null;
          closeup_capture_id: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          note: string | null;
          org_id: string;
          parcel_id: string;
          reasons: Database["public"]["Enums"]["verification_reason"][];
          result_note: string | null;
          session_id: string;
          slot_id: string;
          status: Database["public"]["Enums"]["verification_status"];
          tree_id: string | null;
          tree_present: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          checked_at?: string | null;
          checked_by?: string | null;
          closeup_capture_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          note?: string | null;
          org_id: string;
          parcel_id: string;
          reasons: Database["public"]["Enums"]["verification_reason"][];
          result_note?: string | null;
          session_id: string;
          slot_id: string;
          status?: Database["public"]["Enums"]["verification_status"];
          tree_id?: string | null;
          tree_present?: boolean | null;
        };
        Update: {
          checked_at?: string | null;
          checked_by?: string | null;
          closeup_capture_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          note?: string | null;
          org_id?: string;
          parcel_id?: string;
          reasons?: Database["public"]["Enums"]["verification_reason"][];
          result_note?: string | null;
          session_id?: string;
          slot_id?: string;
          status?: Database["public"]["Enums"]["verification_status"];
          tree_id?: string | null;
          tree_present?: boolean | null;
        };
        Relationships: [
          {
            foreignKeyName: "verification_item_closeup_capture_id_parcel_id_org_id_fkey";
            columns: ["closeup_capture_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "capture";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "verification_item_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "verification_item_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "verification_item_slot_id_parcel_id_org_id_fkey";
            columns: ["slot_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "slot";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "verification_item_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      weather_cell: {
        Row: {
          created_at: string;
          elevation_m: number | null;
          geom: unknown;
          grid_lat: number;
          grid_lon: number;
          id: string;
          resolution_deg: number;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          elevation_m?: number | null;
          geom: unknown;
          grid_lat: number;
          grid_lon: number;
          id?: string;
          resolution_deg: number;
          source: string;
        };
        Update: {
          created_at?: string;
          elevation_m?: number | null;
          geom?: unknown;
          grid_lat?: number;
          grid_lon?: number;
          id?: string;
          resolution_deg?: number;
          source?: string;
        };
        Relationships: [];
      };
      weather_daily: {
        Row: {
          chill_hours: number | null;
          chill_portions: number | null;
          created_at: string;
          dataset: string;
          day: string;
          et0_mm: number | null;
          fetched_at: string;
          hours_count: number;
          id: string;
          method: string;
          method_version: string;
          precip_mm: number;
          rh_mean_pct: number | null;
          solar_mj_m2: number | null;
          status: string;
          t_max_c: number;
          t_mean_c: number;
          t_min_c: number;
          weather_cell_id: string;
          wind_mean_ms: number | null;
        };
        ComputedFields: never;
        Insert: {
          chill_hours?: number | null;
          chill_portions?: number | null;
          created_at?: string;
          dataset: string;
          day: string;
          et0_mm?: number | null;
          fetched_at: string;
          hours_count: number;
          id?: string;
          method?: string;
          method_version: string;
          precip_mm: number;
          rh_mean_pct?: number | null;
          solar_mj_m2?: number | null;
          status: string;
          t_max_c: number;
          t_mean_c: number;
          t_min_c: number;
          weather_cell_id: string;
          wind_mean_ms?: number | null;
        };
        Update: {
          chill_hours?: number | null;
          chill_portions?: number | null;
          created_at?: string;
          dataset?: string;
          day?: string;
          et0_mm?: number | null;
          fetched_at?: string;
          hours_count?: number;
          id?: string;
          method?: string;
          method_version?: string;
          precip_mm?: number;
          rh_mean_pct?: number | null;
          solar_mj_m2?: number | null;
          status?: string;
          t_max_c?: number;
          t_mean_c?: number;
          t_min_c?: number;
          weather_cell_id?: string;
          wind_mean_ms?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "weather_daily_weather_cell_id_fkey";
            columns: ["weather_cell_id"];
            isOneToOne: false;
            referencedRelation: "weather_cell";
            referencedColumns: ["id"];
          },
        ];
      };
      weather_hourly: {
        Row: {
          created_at: string;
          dataset: string;
          dewpoint_c: number | null;
          fetched_at: string;
          hour_utc: string;
          id: string;
          method: string;
          method_version: string;
          precip_mm: number | null;
          status: string;
          t_c: number;
          weather_cell_id: string;
          wind_u_ms: number | null;
          wind_v_ms: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          dataset: string;
          dewpoint_c?: number | null;
          fetched_at: string;
          hour_utc: string;
          id?: string;
          method?: string;
          method_version: string;
          precip_mm?: number | null;
          status: string;
          t_c: number;
          weather_cell_id: string;
          wind_u_ms?: number | null;
          wind_v_ms?: number | null;
        };
        Update: {
          created_at?: string;
          dataset?: string;
          dewpoint_c?: number | null;
          fetched_at?: string;
          hour_utc?: string;
          id?: string;
          method?: string;
          method_version?: string;
          precip_mm?: number | null;
          status?: string;
          t_c?: number;
          weather_cell_id?: string;
          wind_u_ms?: number | null;
          wind_v_ms?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "weather_hourly_weather_cell_id_fkey";
            columns: ["weather_cell_id"];
            isOneToOne: false;
            referencedRelation: "weather_cell";
            referencedColumns: ["id"];
          },
        ];
      };
      weather_normal: {
        Row: {
          chill_hours: number | null;
          chill_portions: number | null;
          created_at: string;
          fetched_at: string;
          id: string;
          method_version: string;
          month_day: string;
          period: string;
          precip_mm: number;
          weather_cell_id: string;
        };
        ComputedFields: never;
        Insert: {
          chill_hours?: number | null;
          chill_portions?: number | null;
          created_at?: string;
          fetched_at: string;
          id?: string;
          method_version: string;
          month_day: string;
          period: string;
          precip_mm: number;
          weather_cell_id: string;
        };
        Update: {
          chill_hours?: number | null;
          chill_portions?: number | null;
          created_at?: string;
          fetched_at?: string;
          id?: string;
          method_version?: string;
          month_day?: string;
          period?: string;
          precip_mm?: number;
          weather_cell_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "weather_normal_weather_cell_id_fkey";
            columns: ["weather_cell_id"];
            isOneToOne: false;
            referencedRelation: "weather_cell";
            referencedColumns: ["id"];
          },
        ];
      };
      zone: {
        Row: {
          created_at: string;
          geom: unknown;
          id: string;
          kind: Database["public"]["Enums"]["zone_kind"];
          name: string | null;
          org_id: string;
          parcel_id: string;
          position_uncertainty_m: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          geom: unknown;
          id?: string;
          kind: Database["public"]["Enums"]["zone_kind"];
          name?: string | null;
          org_id: string;
          parcel_id: string;
          position_uncertainty_m?: number | null;
        };
        Update: {
          created_at?: string;
          geom?: unknown;
          id?: string;
          kind?: Database["public"]["Enums"]["zone_kind"];
          name?: string | null;
          org_id?: string;
          parcel_id?: string;
          position_uncertainty_m?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "zone_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
    };
    Views: {
      transit_node_point: {
        Row: {
          active: boolean | null;
          id: string | null;
          kind: string | null;
          location: unknown;
          name: string | null;
          org_id: string | null;
          parcel_id: string | null;
          station_id: string | null;
          station_kind: string | null;
          zone_id: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "transit_node_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "org";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transit_node_station_id_org_id_fkey";
            columns: ["station_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "station";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "transit_node_zone_id_parcel_id_org_id_fkey";
            columns: ["zone_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "zone";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      tree_latest_assessment: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          assessed_at: string | null;
          assessed_by: string | null;
          auto_approved: boolean | null;
          confidence: number | null;
          created_at: string | null;
          id: string | null;
          methodology_version: string | null;
          model_name: string | null;
          model_version: string | null;
          notes: string | null;
          org_id: string | null;
          overall_class: Database["public"]["Enums"]["health_class"] | null;
          parcel_id: string | null;
          session_id: string | null;
          session_time: string | null;
          source: Database["public"]["Enums"]["assessment_source"] | null;
          tree_id: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "assessment_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "assessment_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "assessment_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
      tree_latest_measurement: {
        Row: {
          confidence: number | null;
          created_at: string | null;
          id: string | null;
          measured_at: string | null;
          method: string | null;
          method_version: string | null;
          metric_definition_id: string | null;
          org_id: string | null;
          params_hash: string | null;
          parcel_id: string | null;
          recorded_by: string | null;
          session_id: string | null;
          session_time: string | null;
          slot_id: string | null;
          source: Database["public"]["Enums"]["measurement_source"] | null;
          subject: Database["public"]["Enums"]["measurement_subject"] | null;
          tree_id: string | null;
          uncertainty: number | null;
          unit: string | null;
          value_boolean: boolean | null;
          value_category: string | null;
          value_numeric: number | null;
          value_scale: number | null;
          zone_id: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "measurement_metric_definition_id_fkey";
            columns: ["metric_definition_id"];
            isOneToOne: false;
            referencedRelation: "metric_definition";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "measurement_parcel_id_org_id_fkey";
            columns: ["parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "parcel";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "measurement_session_id_parcel_id_org_id_fkey";
            columns: ["session_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "session";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "measurement_slot_id_parcel_id_org_id_fkey";
            columns: ["slot_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "slot";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "measurement_tree_id_parcel_id_org_id_fkey";
            columns: ["tree_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "tree";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
          {
            foreignKeyName: "measurement_zone_id_parcel_id_org_id_fkey";
            columns: ["zone_id", "parcel_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "zone";
            referencedColumns: ["id", "parcel_id", "org_id"];
          },
        ];
      };
    };
    Functions: {
      account_phone_change_allowed: { Args: { p_user_id: string }; Returns: boolean };
      activate_lidar_registration: {
        Args: { p_id: string };
        Returns: {
          auto_verdict: string;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string | null;
          id: string;
          method: string;
          method_version: string;
          metrics: NonNullable<Json>;
          org_id: string;
          params_hash: string;
          parcel_id: string;
          ppk_status: string;
          reasons: string[];
          recorded_by: string | null;
          run_id: string;
          session_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "lidar_registration";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      add_field_survey_boundary: {
        Args: {
          p_ring: Json;
          p_session_id: string;
          p_surveyed_at: string;
          p_vertex_uncertainty_m: number;
        };
        Returns: Json;
      };
      add_owner_declared_boundary: {
        Args: { p_parcel_id: string; p_ring: Json; p_vertex_uncertainty_m?: number };
        Returns: {
          area_m2: number | null;
          created_at: string;
          created_by: string | null;
          geom: unknown;
          id: string;
          org_id: string;
          owner_approved_at: string | null;
          owner_approved_by: string | null;
          parcel_id: string;
          session_id: string | null;
          source: Database["public"]["Enums"]["boundary_source"];
          surveyed_at: string | null;
          version: number;
          vertex_uncertainty_m: number | null;
        };
        SetofOptions: {
          from: "*";
          to: "boundary";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      approve_boundary: {
        Args: { p_boundary_id: string; p_declared?: boolean };
        Returns: {
          area_m2: number | null;
          created_at: string;
          created_by: string | null;
          geom: unknown;
          id: string;
          org_id: string;
          owner_approved_at: string | null;
          owner_approved_by: string | null;
          parcel_id: string;
          session_id: string | null;
          source: Database["public"]["Enums"]["boundary_source"];
          surveyed_at: string | null;
          version: number;
          vertex_uncertainty_m: number | null;
        };
        SetofOptions: {
          from: "*";
          to: "boundary";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      approve_finding: {
        Args: { p_finding_id: string };
        Returns: {
          approved_at: string | null;
          approved_by: string | null;
          assessment_id: string | null;
          created_at: string;
          created_by: string | null;
          description: string;
          id: string;
          kind: string;
          location: unknown;
          org_id: string;
          parcel_id: string;
          position_uncertainty_m: number | null;
          recommendation: string | null;
          session_id: string;
          severity: Database["public"]["Enums"]["finding_severity"];
          tree_id: string | null;
          zone_id: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "finding";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      approve_inventory: {
        Args: { p_session_id: string };
        Returns: {
          camera_height_m: number | null;
          created_at: string;
          created_by: string | null;
          ended_at: string | null;
          id: string;
          kind: Database["public"]["Enums"]["session_kind"];
          lead_user_id: string | null;
          methodology_version: string | null;
          notes: string | null;
          org_id: string;
          parcel_id: string;
          performer: Database["public"]["Enums"]["performer_kind"];
          planned_date: string | null;
          published_at: string | null;
          published_by: string | null;
          rig_id: string | null;
          scan_platform: string | null;
          started_at: string | null;
          status: Database["public"]["Enums"]["session_status"];
          weather: Json | null;
        };
        SetofOptions: {
          from: "*";
          to: "session";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      boundary_dispute_status: { Args: { p_parcel_id: string }; Returns: Json };
      bulk_approve_trees: {
        Args: { p_items: Json; p_method_version: string; p_session_id: string };
        Returns: number;
      };
      calibration_kit_mount_valid: { Args: { p_extrinsics: Json }; Returns: boolean };
      cancel_followup: { Args: { p_request_id: string }; Returns: undefined };
      captcha_spend: {
        Args: { p_challenge: string; p_expires_at: string; p_purpose: string };
        Returns: boolean;
      };
      close_verification_item: {
        Args: { p_item_id: string; p_note: string };
        Returns: {
          checked_at: string | null;
          checked_by: string | null;
          closeup_capture_id: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          note: string | null;
          org_id: string;
          parcel_id: string;
          reasons: Database["public"]["Enums"]["verification_reason"][];
          result_note: string | null;
          session_id: string;
          slot_id: string;
          status: Database["public"]["Enums"]["verification_status"];
          tree_id: string | null;
          tree_present: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "verification_item";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      closeup_list: {
        Args: { p_session_id: string };
        Returns: {
          position_no: number;
          reasons: string[];
          row_no: number;
          slot_code: string;
          slot_id: string;
          tree_id: string;
        }[];
      };
      contract_sweep_ticket_orders: { Args: Record<PropertyKey, never>; Returns: string[] };
      contract_visit_windows: {
        Args: Record<PropertyKey, never>;
        Returns: {
          code: string;
          end_month: number;
          name: string;
          start_month: number;
        }[];
      };
      create_pruning_link: {
        Args: { p_parcel_id: string };
        Returns: {
          expires_at: string;
          id: string;
          token: string;
        }[];
      };
      create_verification_tour: {
        Args: { p_items: Json; p_notes?: string; p_parcel_id: string; p_planned_date?: string };
        Returns: Json;
      };
      customer_accept_quote: { Args: { p_consents: Json; p_quote_id: string }; Returns: string };
      customer_addon_preview: {
        Args: { p_areas_m2: number[] };
        Returns: {
          area_m2: number;
          base_order_id: string;
          basis: string;
          billable_area_tenths: number;
          full_year_total_kurus: number;
          inventory_fee_kurus: number;
          line_base_kurus: number;
          line_discount_kurus: number;
          line_no: number;
          line_subtotal_kurus: number;
          line_total_kurus: number;
          line_vat_kurus: number;
          minimum_fee_kurus: number;
          periodic_visits_per_year: number;
          price_list_id: string;
          price_list_name: string;
          price_list_version: number;
          raw_visits: number;
          remaining_windows: Json;
          service_end: string;
          service_start: string;
          unit_price_kurus: number;
          valid_from: string;
          vat_rate_bp: number;
          visit_amount_kurus: number;
          visits: number;
        }[];
      };
      customer_application_garden_detail: {
        Args: { p_garden_id: string };
        Returns: {
          access_note: string;
          application_garden_id: string;
          authorization_basis: string;
          deed_block: string;
          deed_parcel: string;
          entry_permission_at: string;
          is_shared_deed: boolean;
          site_contact_name: string;
          site_contact_phone: string;
          updated_at: string;
          used_portion_note: string;
        }[];
      };
      customer_cancel_garden_removal: { Args: { p_removal_id: string }; Returns: undefined };
      customer_cancel_order: { Args: { p_order_id: string }; Returns: undefined };
      customer_cancel_service_request: {
        Args: { p_id: string; p_reason: string };
        Returns: undefined;
      };
      customer_create_application: { Args: { p_package_id?: string }; Returns: string };
      customer_decline_quote: {
        Args: { p_note?: string; p_quote_id: string; p_request_revision?: boolean };
        Returns: undefined;
      };
      customer_garden_removal_preview: {
        Args: { p_parcel_id: string; p_timing: string };
        Returns: {
          access_until: string;
          effective_on: string;
          line_count: number;
          order_item_id: string;
          refund_estimate_kurus: number;
          timing: string;
          visits_entitled: number;
          visits_used: number;
          withdrawal: boolean;
          withdrawal_until: string;
        }[];
      };
      customer_payment_instructions: {
        Args: { p_order_id: string };
        Returns: {
          bank_name: string;
          currency: string;
          iban: string;
          iban_holder: string;
          outstanding_kurus: number;
          payment_due_at: string;
          reference: string;
        }[];
      };
      customer_remove_application_garden: { Args: { p_garden_id: string }; Returns: undefined };
      customer_request_garden_removal: {
        Args: {
          p_cancel_order_id?: string;
          p_note?: string;
          p_parcel_id: string;
          p_reason: string;
          p_timing: string;
        };
        Returns: string;
      };
      customer_request_service: {
        Args: {
          p_early_performance?: boolean;
          p_note: string;
          p_params?: Json;
          p_parcel_id: string;
          p_robot_model_id?: string;
          p_service_type_id: string;
          p_terms_version: string;
          p_window: Database["public"]["Enums"]["service_window"];
        };
        Returns: string;
      };
      customer_request_visit_postponement: { Args: { p_session_id: string }; Returns: string };
      customer_revise_order: { Args: { p_note?: string; p_order_id: string }; Returns: string };
      customer_save_application_garden: {
        Args: { p_application_id: string; p_detail: Json; p_garden: Json; p_garden_id?: string };
        Returns: string;
      };
      customer_save_billing_profile: { Args: { p_profile: Json }; Returns: undefined };
      customer_set_application_package: {
        Args: { p_application_id: string; p_customer_note?: string; p_package_id: string };
        Returns: undefined;
      };
      customer_set_consent: {
        Args: { p_granted: boolean; p_kind: string; p_text_version: string };
        Returns: undefined;
      };
      customer_submit_application: { Args: { p_application_id: string }; Returns: string };
      customer_submit_prescription: {
        Args: { p_document_path: string; p_fields: Json; p_request_id: string };
        Returns: string;
      };
      customer_update_contact: {
        Args: { p_contact_preference: string; p_email: string; p_full_name: string };
        Returns: undefined;
      };
      customer_withdraw_application: { Args: { p_application_id: string }; Returns: undefined };
      customer_withdraw_application_garden: { Args: { p_garden_id: string }; Returns: undefined };
      decide_lidar_registration: {
        Args: { p_accept: boolean; p_id: string; p_note: string };
        Returns: {
          auto_verdict: string;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string | null;
          id: string;
          method: string;
          method_version: string;
          metrics: NonNullable<Json>;
          org_id: string;
          params_hash: string;
          parcel_id: string;
          ppk_status: string;
          reasons: string[];
          recorded_by: string | null;
          run_id: string;
          session_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "lidar_registration";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      demo_admit: { Args: { p_ip_hash: string }; Returns: Json };
      demo_end: { Args: Record<PropertyKey, never>; Returns: undefined };
      demo_expired_accounts: {
        Args: { p_exclude?: string[]; p_limit?: number };
        Returns: string[];
      };
      demo_hit: { Args: { p_kind: string }; Returns: boolean };
      demo_info: { Args: Record<PropertyKey, never>; Returns: Json };
      demo_purge_audit_log: { Args: { p_user_ids: string[] }; Returns: number };
      demo_start: { Args: { p_ip_hash: string; p_user_id: string }; Returns: Json };
      demo_undeletable_count: { Args: Record<PropertyKey, never>; Returns: number };
      fleet_planner_apply: { Args: { p_result: Json; p_run_id: string }; Returns: Json };
      fleet_planner_claim: {
        Args: { p_now?: string; p_org_id: string; p_trigger?: string };
        Returns: Json;
      };
      fleet_planner_fail: { Args: { p_error: string; p_run_id: string }; Returns: undefined };
      fleet_planner_orgs: { Args: Record<PropertyKey, never>; Returns: string[] };
      forecast_claim_targets: {
        Args: { p_limit?: number };
        Returns: {
          elevation_m: number;
          grid_lat: number;
          grid_lon: number;
          last_modified: string;
        }[];
      };
      legal_gate_status: {
        Args: { p_org_id?: string };
        Returns: {
          active: boolean;
          reasons: string[];
        }[];
      };
      message_outbox_list: {
        Args: { p_limit?: number; p_recipient: string };
        Returns: {
          body: string;
          channel: string;
          created_at: string;
          id: string;
          notification_id: string;
          purpose: string;
          recipient: string;
        }[];
      };
      message_outbox_record: {
        Args: {
          p_body: string;
          p_channel: string;
          p_notification_id?: string;
          p_purpose: string;
          p_recipient: string;
        };
        Returns: string;
      };
      my_billing_profile: {
        Args: Record<PropertyKey, never>;
        Returns: {
          address: string;
          city: string;
          company_title: string;
          country: string;
          district: string;
          email: string;
          first_name: string;
          has_profile: boolean;
          identity_number_masked: string;
          identity_number_required: boolean;
          kind: string;
          last_name: string;
          org_id: string;
          postal_code: string;
          tax_number: string;
          tax_office: string;
          updated_at: string;
        }[];
      };
      my_consents: {
        Args: Record<PropertyKey, never>;
        Returns: {
          granted: boolean;
          kind: string;
          org_id: string;
          recorded_at: string;
          source: string;
          text_version: string;
        }[];
      };
      my_contract_documents: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          id: string;
          kind: string;
          order_id: string;
          order_number: string;
          quote_id: string;
          sha256: string;
          size_bytes: number;
          storage_path: string;
          text_sha256: string;
          text_version: string;
        }[];
      };
      my_gardens: {
        Args: Record<PropertyKey, never>;
        Returns: {
          access_until: string;
          base_order_id: string;
          garden_name: string;
          in_next_period: boolean;
          is_addon: boolean;
          next_order_item_id: string;
          order_id: string;
          order_item_id: string;
          order_number: string;
          order_status: Database["public"]["Enums"]["order_status"];
          parcel_id: string;
          parcel_status: Database["public"]["Enums"]["parcel_status"];
          removal_effective_on: string;
          removal_id: string;
          removal_initiated_by: string;
          removal_number: string;
          removal_status: Database["public"]["Enums"]["garden_removal_status"];
          removed_on: string;
          service_end: string;
          service_start: string;
          state: string;
          visits_entitled: number;
          visits_used: number;
          withdrawal_until: string;
        }[];
      };
      my_kvkk_requests: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          due_at: string;
          id: string;
          request_type: string;
          settled_at: string;
          status: string;
        }[];
      };
      my_owner_profile: {
        Args: Record<PropertyKey, never>;
        Returns: {
          contact_preference: string;
          email: string;
          full_name: string;
          kvkk_consent: boolean;
          kvkk_consent_at: string;
          org_id: string;
          phone: string;
        }[];
      };
      my_parcel_visits: {
        Args: { p_parcel_id: string };
        Returns: {
          can_postpone: boolean;
          kind: Database["public"]["Enums"]["session_kind"];
          planned_date: string;
          postponed: boolean;
          session_id: string;
        }[];
      };
      my_service_period: {
        Args: Record<PropertyKey, never>;
        Returns: {
          addon_base_order_id: string;
          addon_until: string;
          base_order_id: string;
          base_order_number: string;
          garden_changes_enabled: boolean;
          garden_count: number;
          is_primary: boolean;
          next_base_order_id: string;
          next_period_end: string;
          next_period_start: string;
          org_id: string;
          package_id: string;
          package_name: string;
          period_count: number;
          period_end: string;
          period_start: string;
          periodic_visits_per_year: number;
          renewal_quote_id: string;
        }[];
      };
      notification_claim: {
        Args: { p_limit?: number };
        Returns: {
          attempts: number;
          channel: string;
          id: string;
          phone: string;
          template: string;
          vars: Json;
        }[];
      };
      notification_report: {
        Args: {
          p_error?: string;
          p_id: string;
          p_outcome: string;
          p_provider_message_id?: string;
          p_retry_at?: string;
          p_sent_via?: string;
        };
        Returns: undefined;
      };
      ops_add_service_photo: {
        Args: {
          p_byte_size: number;
          p_content_hash: string;
          p_id: string;
          p_mime_type: string;
          p_phase: string;
        };
        Returns: string;
      };
      ops_allow_unpaid_visit: {
        Args: { p_installment_id: string; p_note: string };
        Returns: undefined;
      };
      ops_application_garden_detail: {
        Args: { p_garden_id: string };
        Returns: {
          access_note: string;
          application_garden_id: string;
          authorization_basis: string;
          deed_block: string;
          deed_parcel: string;
          entry_permission_at: string;
          is_shared_deed: boolean;
          site_contact_name: string;
          site_contact_phone: string;
          updated_at: string;
          used_portion_note: string;
        }[];
      };
      ops_applications: {
        Args: { p_limit?: number; p_org_id: string; p_status?: string };
        Returns: {
          created_at: string;
          customer_name: string;
          customer_user_id: string;
          decided_at: string;
          declared_area_m2: number;
          garden_count: number;
          id: string;
          number: string;
          open_quote_id: string;
          package_id: string;
          package_name: string;
          rejection_reason: string;
          status: string;
          submitted_at: string;
          verified_garden_count: number;
        }[];
      };
      ops_approve_transit_edge: { Args: { p_edge_id: string }; Returns: undefined };
      ops_audit_events: {
        Args: {
          p_action_prefix?: string;
          p_entity_id?: string;
          p_entity_type?: string;
          p_limit?: number;
          p_org_id: string;
        };
        Returns: {
          action: string;
          actor_name: string;
          actor_role: string;
          actor_user_id: string;
          created_at: string;
          details: Json;
          entity_id: string;
          entity_type: string;
          id: string;
        }[];
      };
      ops_billing_internal: { Args: { p_entity_id: string; p_entity_type: string }; Returns: Json };
      ops_billing_profile: {
        Args: { p_org_id: string; p_reveal?: boolean; p_user_id: string };
        Returns: {
          address: string;
          city: string;
          company_title: string;
          country: string;
          district: string;
          email: string;
          first_name: string;
          identity_number: string;
          identity_number_masked: string;
          kind: string;
          last_name: string;
          postal_code: string;
          tax_number: string;
          tax_office: string;
          updated_at: string;
          user_id: string;
        }[];
      };
      ops_billing_setting: {
        Args: { p_org_id: string };
        Returns: {
          accepts_signups: boolean;
          addon_min_days: number;
          address: string | null;
          allow_fake_payments: boolean;
          bank_name: string | null;
          boundary_declaration_required: boolean;
          coowner_notice_flow_enabled: boolean;
          created_at: string;
          email: string | null;
          garden_changes_enabled: boolean;
          iban: string | null;
          iban_holder: string | null;
          identity_number_required: boolean;
          installment_lead_days: number;
          inventory_reuse_months: number;
          kep_address: string | null;
          kvkk_email: string | null;
          kvkk_request_form_enabled: boolean;
          legal_gate_enforced: boolean;
          legal_name: string | null;
          marketing_consent_enabled: boolean;
          mersis_number: string | null;
          org_id: string;
          payment_due_days: number;
          phone: string | null;
          quote_valid_days: number;
          removal_access_days: number;
          removal_notice_days: number;
          removal_refund_mode: string;
          renewal_notice_days: number;
          service_end_access_flow_enabled: boolean;
          services_enabled: boolean;
          site_domain: string | null;
          tax_number: string | null;
          tax_office: string | null;
          updated_at: string;
          updated_by: string | null;
          visit_notice_sms_enabled: boolean;
        }[];
        SetofOptions: {
          from: "*";
          to: "org_billing_setting";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      ops_billing_summary: {
        Args: { p_org_id: string };
        Returns: {
          applications_submitted: number;
          garden_removals_blocked: number;
          garden_removals_due: number;
          garden_removals_requested: number;
          installments_overdue: number;
          orders_awaiting_payment: number;
          orders_overdue: number;
          parcels_awaiting_inventory: number;
          payments_pending_review: number;
          quotes_open: number;
          refunds_failed: number;
          refunds_open: number;
          renewals_due: number;
          signup_attempts_24h: number;
        }[];
      };
      ops_can_process_refund: { Args: { p_refund_id: string }; Returns: boolean };
      ops_cancel_garden_removal: {
        Args: { p_note: string; p_removal_id: string };
        Returns: undefined;
      };
      ops_cancel_order: { Args: { p_note?: string; p_order_id: string }; Returns: undefined };
      ops_cancel_refund: { Args: { p_note?: string; p_refund_id: string }; Returns: undefined };
      ops_cancel_relocation: { Args: { p_id: string; p_note?: string }; Returns: undefined };
      ops_cancel_service_request: { Args: { p_id: string; p_reason: string }; Returns: undefined };
      ops_close_boundary_dispute: {
        Args: { p_note?: string; p_parcel_id: string };
        Returns: string;
      };
      ops_close_robot_mission: {
        Args: { p_mission_id: string; p_reason?: string };
        Returns: undefined;
      };
      ops_complete_garden_removal: { Args: { p_removal_id: string }; Returns: undefined };
      ops_complete_manual_refund: {
        Args: { p_bank_reference: string; p_completed_on: string; p_refund_id: string };
        Returns: undefined;
      };
      ops_complete_service_request: {
        Args: {
          p_done_on: string;
          p_id: string;
          p_note: string;
          p_owner_coverage_id?: string;
          p_performer?: Database["public"]["Enums"]["performer_kind"];
        };
        Returns: undefined;
      };
      ops_complete_vehicle_relocation: { Args: { p_id: string }; Returns: undefined };
      ops_contract_documents: {
        Args: { p_order_id: string };
        Returns: {
          consent_ids: string[];
          created_at: string;
          generator: string;
          id: string;
          kind: string;
          sha256: string;
          size_bytes: number;
          storage_path: string;
          text_sha256: string;
          text_version: string;
        }[];
      };
      ops_create_owner_profile: {
        Args: {
          p_contact_preference: string;
          p_email?: string;
          p_full_name: string;
          p_kvkk_consent: boolean;
          p_kvkk_consent_at?: string;
          p_kvkk_text_version?: string;
          p_org_id: string;
          p_phone?: string;
          p_user_id: string;
        };
        Returns: string;
      };
      ops_create_price_list_draft: {
        Args: { p_copy_from_id?: string; p_org_id: string };
        Returns: string;
      };
      ops_customer: {
        Args: { p_org_id: string; p_user_id: string };
        Returns: {
          application_count: number;
          created_at: string;
          email: string;
          full_name: string;
          has_billing_profile: boolean;
          open_order_count: number;
          paid_kurus: number;
          parcel_count: number;
          phone: string;
          profile_id: string;
          signup_source: string;
          user_id: string;
        }[];
      };
      ops_customer_applications: {
        Args: { p_org_id: string; p_user_id: string };
        Returns: {
          created_at: string;
          customer_name: string;
          customer_user_id: string;
          decided_at: string;
          declared_area_m2: number;
          garden_count: number;
          id: string;
          number: string;
          open_quote_id: string;
          package_id: string;
          package_name: string;
          rejection_reason: string;
          status: string;
          submitted_at: string;
          verified_garden_count: number;
        }[];
      };
      ops_customer_consents: {
        Args: { p_org_id: string; p_user_id: string };
        Returns: {
          granted: boolean;
          id: string;
          kind: string;
          order_id: string;
          quote_id: string;
          recorded_at: string;
          source: string;
          text_version: string;
        }[];
      };
      ops_customer_gardens: {
        Args: { p_org_id: string; p_user_id: string };
        Returns: {
          access_until: string;
          base_order_id: string;
          garden_name: string;
          in_next_period: boolean;
          is_addon: boolean;
          next_order_item_id: string;
          order_id: string;
          order_item_id: string;
          order_number: string;
          order_status: Database["public"]["Enums"]["order_status"];
          parcel_id: string;
          parcel_status: Database["public"]["Enums"]["parcel_status"];
          removal_effective_on: string;
          removal_id: string;
          removal_initiated_by: string;
          removal_number: string;
          removal_status: Database["public"]["Enums"]["garden_removal_status"];
          removed_on: string;
          service_end: string;
          service_start: string;
          state: string;
          visits_entitled: number;
          visits_used: number;
          withdrawal_until: string;
        }[];
      };
      ops_customer_service_period: {
        Args: { p_org_id: string; p_user_id: string };
        Returns: {
          addon_base_order_id: string;
          addon_until: string;
          base_order_id: string;
          base_order_number: string;
          garden_changes_enabled: boolean;
          garden_count: number;
          is_primary: boolean;
          next_base_order_id: string;
          next_period_end: string;
          next_period_start: string;
          org_id: string;
          package_id: string;
          package_name: string;
          period_count: number;
          period_end: string;
          period_start: string;
          periodic_visits_per_year: number;
          renewal_quote_id: string;
        }[];
      };
      ops_customers: {
        Args: { p_limit?: number; p_org_id: string; p_query?: string };
        Returns: {
          application_count: number;
          created_at: string;
          email: string;
          full_name: string;
          has_billing_profile: boolean;
          open_order_count: number;
          paid_kurus: number;
          parcel_count: number;
          phone: string;
          profile_id: string;
          signup_source: string;
          user_id: string;
        }[];
      };
      ops_decide_relocation: {
        Args: { p_approve: boolean; p_id: string; p_note?: string };
        Returns: undefined;
      };
      ops_delete_price_list_draft: { Args: { p_price_list_id: string }; Returns: undefined };
      ops_dispatch_robot_mission: {
        Args: {
          p_angle_deg?: number;
          p_request_id: string;
          p_robot_id: string;
          p_tree_radius_m?: number;
        };
        Returns: string;
      };
      ops_dispose_chemical: {
        Args: { p_at_our_cost: boolean; p_quantity: number; p_reason: string; p_stock_id: string };
        Returns: undefined;
      };
      ops_dispose_spray_mix: {
        Args: { p_at_our_cost: boolean; p_reason: string; p_request_id: string };
        Returns: number;
      };
      ops_extend_payment_due: {
        Args: { p_due_on: string; p_order_id: string };
        Returns: undefined;
      };
      ops_find_user_id: {
        Args: { p_email?: string; p_org_id: string; p_phone?: string };
        Returns: string;
      };
      ops_garden_overlaps: {
        Args: { p_garden_id: string };
        Returns: {
          distance_m: number;
          in_service: boolean;
          inside_boundary: boolean;
          parcel_id: string;
          parcel_name: string;
          parcel_status: Database["public"]["Enums"]["parcel_status"];
          same_customer: boolean;
        }[];
      };
      ops_garden_removal_preview: {
        Args: { p_effective_on?: string; p_removal_id: string };
        Returns: Json;
      };
      ops_garden_removal_terms: {
        Args: { p_removal_id: string };
        Returns: {
          notice_rule: string;
          owner_consent_note: string;
          timing: string;
        }[];
      };
      ops_garden_removals: {
        Args: { p_limit?: number; p_org_id: string; p_status?: string };
        Returns: {
          access_days: number;
          access_revoked_at: string;
          access_until: string;
          at_period_end: boolean;
          blocked_reason: string;
          cancelled_at: string;
          completed_at: string;
          customer_name: string;
          customer_note: string;
          customer_user_id: string;
          effective_on: string;
          garden_name: string;
          id: string;
          initiated_by: string;
          number: string;
          ops_note: string;
          order_id: string;
          order_item_id: string;
          order_number: string;
          parcel_id: string;
          planned_visits_after: number;
          planned_visits_before: number;
          reason: Database["public"]["Enums"]["garden_removal_reason"];
          refund_kurus: number;
          refund_mode: string;
          requested_at: string;
          requested_effective_on: string;
          revoke_all_access: boolean;
          scheduled_at: string;
          status: Database["public"]["Enums"]["garden_removal_status"];
          withdrawal: boolean;
        }[];
      };
      ops_hide_media: {
        Args: { p_id: string; p_note?: string; p_reason: string };
        Returns: string;
      };
      ops_import_transit_route: {
        Args: {
          p_bidirectional?: boolean;
          p_name?: string;
          p_note?: string;
          p_org_id: string;
          p_route: Json;
        };
        Returns: string;
      };
      ops_issue_addon_quote: {
        Args: {
          p_application_id?: string;
          p_base_order_id: string;
          p_discount_bp?: number;
          p_discount_note?: string;
          p_new_inventory?: Json;
          p_note_to_customer?: string;
          p_parcel_ids?: string[];
          p_proposed_service_start?: string;
          p_valid_days?: number;
        };
        Returns: string;
      };
      ops_issue_parcel_quote: {
        Args: {
          p_customer_user_id: string;
          p_discount_bp?: number;
          p_discount_note?: string;
          p_first_year: boolean;
          p_note_to_customer?: string;
          p_org_id: string;
          p_package_id: string;
          p_parcel_ids: string[];
          p_proposed_service_start: string;
          p_renewal_of_order_id?: string;
          p_valid_days?: number;
        };
        Returns: string;
      };
      ops_issue_quote: {
        Args: {
          p_application_id: string;
          p_discount_bp?: number;
          p_discount_note?: string;
          p_note_to_customer?: string;
          p_proposed_service_start?: string;
          p_valid_days?: number;
        };
        Returns: string;
      };
      ops_kvkk_requests: {
        Args: { p_org_id: string };
        Returns: {
          applicant_email: string;
          applicant_name: string;
          created_at: string;
          due_at: string;
          id: string;
          message: string;
          overdue: boolean;
          request_type: string;
          settled_at: string;
          status: string;
          subject_id: string;
        }[];
      };
      ops_link_application_garden_parcel: {
        Args: { p_garden_id: string; p_parcel_id: string };
        Returns: undefined;
      };
      ops_link_service_photo: {
        Args: { p_asset_id: string; p_id: string; p_phase: string };
        Returns: undefined;
      };
      ops_lock_plan_assignment: { Args: { p_id: string; p_locked: boolean }; Returns: undefined };
      ops_media_suppressions: {
        Args: { p_parcel_id?: string; p_session_id?: string };
        Returns: {
          action: string;
          actor_email: string;
          created_at: string;
          hidden_now: boolean;
          id: string;
          kind: string;
          note: string;
          org_id: string;
          parcel_id: string;
          reason: string;
          session_id: string;
          target_id: string;
          target_table: string;
          uri: string;
        }[];
      };
      ops_move_plan_assignment: {
        Args: { p_day: string; p_id: string; p_robot_id?: string };
        Returns: string;
      };
      ops_notifications: {
        Args: { p_limit?: number; p_status?: string };
        Returns: {
          attempts: number;
          channel: string;
          created_at: string;
          id: string;
          last_error: string;
          next_attempt_at: string;
          org_id: string;
          parcel_id: string;
          parcel_name: string;
          recipient_name: string;
          recipient_phone: string;
          recipient_role: string;
          recipient_user_id: string;
          ref: string;
          sent_at: string;
          sent_via: string;
          session_id: string;
          status: string;
          template: string;
        }[];
      };
      ops_open_boundary_dispute: { Args: { p_note: string; p_parcel_id: string }; Returns: string };
      ops_order_installments: {
        Args: { p_order_id: string };
        Returns: {
          amount_kurus: number;
          cancel_reason: string;
          cancelled_at: string;
          cancelled_kurus: number;
          days_overdue: number;
          due_on: string;
          due_reminder_sent_at: string;
          id: string;
          kind: string;
          open_kurus: number;
          paid_at: string;
          paid_kurus: number;
          reminder_sent_at: string;
          seq: number;
          status: string;
          vat_kurus: number;
          visit_no: number;
          visit_override_at: string;
          visit_override_by: Json;
          visit_override_note: string;
          window_code: string;
          window_end: string;
          window_name: string;
          window_start: string;
        }[];
      };
      ops_orders: {
        Args: {
          p_customer_user_id?: string;
          p_limit?: number;
          p_org_id: string;
          p_status?: string;
        };
        Returns: {
          activated_at: string;
          addon_of_order_id: string;
          application_id: string;
          cancel_reason: string;
          cancelled_at: string;
          completed_at: string;
          created_at: string;
          currency: string;
          customer_name: string;
          customer_user_id: string;
          id: string;
          live_payment: boolean;
          number: string;
          overdue: boolean;
          package_name: string;
          paid_kurus: number;
          payment_due_at: string;
          quote_id: string;
          quote_number: string;
          refunded_kurus: number;
          renewal_due: boolean;
          renewal_of_order_id: string;
          service_end: string;
          service_start: string;
          status: string;
          terminated_at: string;
          total_kurus: number;
        }[];
      };
      ops_orders_missing_contract_documents: {
        Args: Record<PropertyKey, never>;
        Returns: {
          accepted_at: string;
          activated_at: string;
          customer_user_id: string;
          missing: string[];
          order_id: string;
          order_number: string;
          org_id: string;
          status: Database["public"]["Enums"]["order_status"];
        }[];
      };
      ops_org_members: {
        Args: { p_org_id: string };
        Returns: {
          email: string;
          role: Database["public"]["Enums"]["org_role"];
          user_id: string;
        }[];
      };
      ops_overdue_installments: {
        Args: { p_limit?: number; p_min_days?: number; p_org_id: string };
        Returns: {
          customer_name: string;
          customer_user_id: string;
          days_overdue: number;
          due_on: string;
          installment_id: string;
          kind: string;
          open_kurus: number;
          order_id: string;
          order_number: string;
          order_status: string;
          seq: number;
          visit_allowed: boolean;
          visit_no: number;
          window_name: string;
        }[];
      };
      ops_owner_profiles: {
        Args: { p_profile_id?: string };
        Returns: {
          contact_preference: string;
          created_at: string;
          email: string;
          full_name: string;
          id: string;
          kvkk_consent: boolean;
          kvkk_consent_at: string;
          kvkk_text_version: string;
          org_id: string;
          phone: string;
          updated_at: string;
          user_id: string;
        }[];
      };
      ops_parcel_access: {
        Args: { p_parcel_id: string };
        Returns: {
          created_at: string;
          email: string;
          full_name: string;
          id: string;
          profile_id: string;
          role: Database["public"]["Enums"]["parcel_role"];
          user_id: string;
        }[];
      };
      ops_parcel_detail: {
        Args: { p_parcel_id: string };
        Returns: {
          access_note: string;
          authorization_basis: string;
          deed_block: string;
          deed_parcel: string;
          entry_permission_at: string;
          is_shared_deed: boolean;
          parcel_id: string;
          site_contact_name: string;
          site_contact_phone: string;
          updated_at: string;
          used_portion_note: string;
        }[];
      };
      ops_parcel_reentry: {
        Args: { p_org_id: string };
        Returns: {
          parcel_id: string;
          phi_until: string;
          rei_until: string;
        }[];
      };
      ops_payment_events: {
        Args: { p_payment_id: string };
        Returns: {
          dedup_key: string;
          event_type: string;
          http_status: number;
          id: string;
          outcome: string;
          payload: Json;
          provider: string;
          received_at: string;
          refund_id: string;
          signature_valid: boolean;
        }[];
      };
      ops_payments: {
        Args: { p_limit?: number; p_order_id?: string; p_org_id: string; p_status?: string };
        Returns: {
          amount_kurus: number;
          bank_reference: string;
          card_association: string;
          card_last4: string;
          currency: string;
          customer_name: string;
          customer_user_id: string;
          failed_at: string;
          failure_code: string;
          fraud_status: number;
          id: string;
          initiated_at: string;
          installment: number;
          order_id: string;
          order_number: string;
          paid_kurus: number;
          provider: string;
          provider_amount_kurus: number;
          receipt_number: string;
          refundable_kurus: number;
          refunded_kurus: number;
          status: string;
          succeeded_at: string;
          token_expires_at: string;
          value_date: string;
          voided_at: string;
        }[];
      };
      ops_plan_followups: {
        Args: { p_request_ids: string[]; p_session_id: string };
        Returns: number;
      };
      ops_preview_addon_quote: {
        Args: {
          p_application_id?: string;
          p_base_order_id: string;
          p_discount_bp?: number;
          p_new_inventory?: Json;
          p_parcel_ids?: string[];
          p_proposed_service_start?: string;
        };
        Returns: {
          application_garden_id: string;
          area_m2: number;
          area_source: string;
          basis: string;
          billable_area_tenths: number;
          full_year_total_kurus: number;
          garden_name: string;
          inventory: boolean;
          inventory_fee_kurus: number;
          inventory_note: string;
          inventory_reason: string;
          last_inventory_on: string;
          line_base_kurus: number;
          line_discount_kurus: number;
          line_no: number;
          line_subtotal_kurus: number;
          line_total_kurus: number;
          line_vat_kurus: number;
          minimum_fee_kurus: number;
          parcel_id: string;
          periodic_visits_per_year: number;
          price_list_id: string;
          price_list_name: string;
          price_list_version: number;
          raw_visits: number;
          remaining_windows: Json;
          service_end: string;
          service_start: string;
          unit_price_kurus: number;
          vat_rate_bp: number;
          visit_amount_kurus: number;
          visits: number;
        }[];
      };
      ops_preview_quote: {
        Args: { p_application_id: string; p_discount_bp?: number };
        Returns: {
          application_garden_id: string;
          area_m2: number;
          area_source: string;
          billable_area_tenths: number;
          garden_name: string;
          inventory_fee_kurus: number;
          line_base_kurus: number;
          line_discount_kurus: number;
          line_no: number;
          line_subtotal_kurus: number;
          line_total_kurus: number;
          line_vat_kurus: number;
          minimum_fee_kurus: number;
          price_list_id: string;
          price_list_version: number;
          unit_price_kurus: number;
          vat_rate_bp: number;
          visit_amount_kurus: number;
          visits: number;
        }[];
      };
      ops_propose_relocation: {
        Args: { p_mode?: string; p_note?: string; p_robot_id: string; p_to_station_id: string };
        Returns: string;
      };
      ops_publish_price_list: { Args: { p_price_list_id: string }; Returns: number };
      ops_receive_chemical: {
        Args: {
          p_label_path: string;
          p_note?: string;
          p_quantity: number;
          p_registration_no: string;
          p_request_id: string;
          p_station_id: string;
          p_unit: string;
        };
        Returns: string;
      };
      ops_record_manual_payment: {
        Args: {
          p_amount_kurus: number;
          p_bank_reference: string;
          p_installment_id?: string;
          p_note?: string;
          p_order_id: string;
          p_value_date: string;
        };
        Returns: string;
      };
      ops_record_missed_visit: {
        Args: {
          p_carried_to_window_start?: string;
          p_carry_over_channel?: string;
          p_customer_notified_channel?: string;
          p_customer_notified_on?: string;
          p_detail?: string;
          p_evidence_capture_ids?: string[];
          p_evidence_paths?: string[];
          p_no_date_in_window?: boolean;
          p_note?: string;
          p_occurred_on: string;
          p_outcome?: string;
          p_proposed_date?: string;
          p_reason: string;
          p_refund_id?: string;
          p_report_lost?: boolean;
          p_session_id: string;
          p_source_event_id?: string;
        };
        Returns: string;
      };
      ops_record_service_payment: {
        Args: { p_amount_kurus: number; p_id: string; p_method: string; p_received_on: string };
        Returns: undefined;
      };
      ops_record_spray_preparation: {
        Args: { p_product_qty: number; p_request_id: string; p_tank_no: number; p_water_l: number };
        Returns: string;
      };
      ops_record_visit_phone_notice: {
        Args: { p_notified_at: string; p_session_id: string };
        Returns: string;
      };
      ops_record_visit_postponement: {
        Args: { p_channel: string; p_requested_at: string; p_session_id: string };
        Returns: string;
      };
      ops_record_withdrawal: {
        Args: {
          p_channel: string;
          p_note?: string;
          p_notice_received_on: string;
          p_order_item_ids: string[];
        };
        Returns: string[];
      };
      ops_refunds: {
        Args: { p_limit?: number; p_org_id: string; p_payment_id?: string; p_status?: string };
        Returns: {
          amount_kurus: number;
          attempts: number;
          bank_reference: string;
          by_system: boolean;
          completed_on: string;
          currency: string;
          customer_name: string;
          customer_user_id: string;
          failure_code: string;
          id: string;
          kind: string;
          number: string;
          order_id: string;
          order_number: string;
          payment_id: string;
          payment_item_id: string;
          processed_at: string;
          processing_since: string;
          provider: string;
          provider_ref: string;
          reason: string;
          requested_at: string;
          retryable: boolean;
          status: string;
          uncertain: boolean;
        }[];
      };
      ops_register_robot: {
        Args: {
          p_email: string;
          p_manufacturer: string;
          p_name: string;
          p_org_id: string;
          p_robot_model_id: string;
          p_serial_number: string;
        };
        Returns: string;
      };
      ops_reject_application: {
        Args: { p_application_id: string; p_note?: string; p_reason: string };
        Returns: undefined;
      };
      ops_request_garden_removal: {
        Args: {
          p_access_days?: number;
          p_effective_on: string;
          p_note?: string;
          p_order_item_id: string;
          p_owner_consent_note?: string;
          p_reason: string;
          p_revoke_all_access?: boolean;
        };
        Returns: string;
      };
      ops_request_refund: {
        Args: {
          p_amount_kurus: number;
          p_note?: string;
          p_payment_id: string;
          p_payment_item_id?: string;
          p_reason: string;
        };
        Returns: string[];
      };
      ops_resolve_payment_review: {
        Args: {
          p_note?: string;
          p_payment_id: string;
          p_provider_ref: string;
          p_succeeded: boolean;
        };
        Returns: undefined;
      };
      ops_resolve_refund: {
        Args: {
          p_note?: string;
          p_provider_ref?: string;
          p_refund_id: string;
          p_succeeded: boolean;
        };
        Returns: undefined;
      };
      ops_resolve_viewer_invitation: {
        Args: { p_approve: boolean; p_invitation_id: string; p_user_id?: string };
        Returns: undefined;
      };
      ops_resolve_visit_reconciliation: {
        Args: { p_id: string; p_note?: string; p_refund_id?: string; p_resolution: string };
        Returns: undefined;
      };
      ops_retire_transit_edge: { Args: { p_edge_id: string }; Returns: undefined };
      ops_retry_notification: { Args: { p_id: string }; Returns: undefined };
      ops_return_chemical: {
        Args: { p_note?: string; p_quantity: number; p_stock_id: string };
        Returns: undefined;
      };
      ops_review_prescription: {
        Args: { p_approve: boolean; p_id: string; p_reason?: string };
        Returns: undefined;
      };
      ops_robot_account: { Args: { p_robot_id: string }; Returns: string };
      ops_robot_camera_request: { Args: { p_kind: string; p_robot_id: string }; Returns: string };
      ops_robot_command: {
        Args: { p_action: Database["public"]["Enums"]["robot_action"]; p_mission_id: string };
        Returns: string;
      };
      ops_robot_video_close: {
        Args: { p_reason?: string; p_session_id: string };
        Returns: undefined;
      };
      ops_robot_video_extend: { Args: { p_session_id: string }; Returns: string };
      ops_robot_video_open: { Args: { p_robot_id: string }; Returns: Json };
      ops_robot_video_signal: {
        Args: { p_payload: Json; p_session_id: string; p_type: string };
        Returns: undefined;
      };
      ops_run_fleet_planner: { Args: { p_org_id: string }; Returns: boolean };
      ops_save_billing_setting: {
        Args: { p_org_id: string; p_settings: Json };
        Returns: undefined;
      };
      ops_save_package: { Args: { p_org_id: string; p_package: Json }; Returns: string };
      ops_save_parcel_detail: {
        Args: {
          p_access_note?: string;
          p_authorization_basis?: string;
          p_deed_block?: string;
          p_deed_parcel?: string;
          p_entry_permission_at?: string;
          p_is_shared_deed?: boolean;
          p_parcel_id: string;
          p_site_contact_name?: string;
          p_site_contact_phone?: string;
          p_used_portion_note?: string;
        };
        Returns: undefined;
      };
      ops_save_price_list_draft: {
        Args: {
          p_items: Json;
          p_note: string;
          p_price_list_id: string;
          p_valid_from: string;
          p_vat_rate_bp: number;
        };
        Returns: undefined;
      };
      ops_save_price_list_service_items: {
        Args: { p_items: Json; p_price_list_id: string };
        Returns: undefined;
      };
      ops_save_service_season: {
        Args: {
          p_season_end_day: number;
          p_season_end_month: number;
          p_season_start_day: number;
          p_season_start_month: number;
          p_service_type_id: string;
          p_species: string;
        };
        Returns: undefined;
      };
      ops_save_staff_profile: {
        Args: { p_full_name: string; p_org_id: string; p_title: string; p_user_id: string };
        Returns: undefined;
      };
      ops_save_station: {
        Args: {
          p_active?: boolean;
          p_charge_slots: number;
          p_chemical_storage?: boolean;
          p_clear_dock_heading?: boolean;
          p_clear_fill_point?: boolean;
          p_dock_heading_deg?: number;
          p_fill_lat?: number;
          p_fill_lon?: number;
          p_kind?: string;
          p_lat: number;
          p_lon: number;
          p_name: string;
          p_org_id: string;
          p_station_id: string;
        };
        Returns: string;
      };
      ops_save_transit_edge: {
        Args: {
          p_bidirectional?: boolean;
          p_edge_id: string;
          p_from_node: string;
          p_name?: string;
          p_note?: string;
          p_org_id: string;
          p_path: Json;
          p_source?: string;
          p_to_node: string;
        };
        Returns: string;
      };
      ops_save_transit_node: {
        Args: {
          p_active?: boolean;
          p_kind: string;
          p_lat?: number;
          p_lon?: number;
          p_name?: string;
          p_node_id: string;
          p_org_id: string;
          p_zone_id?: string;
        };
        Returns: string;
      };
      ops_schedule_garden_removal: {
        Args: {
          p_access_days?: number;
          p_effective_on: string;
          p_note?: string;
          p_removal_id: string;
          p_revoke_all_access?: boolean;
        };
        Returns: undefined;
      };
      ops_schedule_service_request: {
        Args: {
          p_id: string;
          p_note: string;
          p_quote_total_kurus: number;
          p_scheduled_date: string;
        };
        Returns: undefined;
      };
      ops_service_coverage: {
        Args: { p_request_id: string };
        Returns: {
          can_show_owner: boolean;
          coverage_failed: boolean;
          coverage_id: string;
          coverage_retry_pending: boolean;
          covered_area_m2: number;
          covered_geojson: Json;
          mission_id: string;
          mowable_area_m2: number;
          ratio: number;
          shown_to_owner: boolean;
        }[];
      };
      ops_service_demand: {
        Args: Record<PropertyKey, never>;
        Returns: {
          cancelled: number;
          done: number;
          pre_requests: number;
          requested: number;
          scheduled: number;
          season_year: number;
          service_code: string;
          service_name: string;
          service_type_id: string;
          total: number;
        }[];
      };
      ops_service_requests: {
        Args: {
          p_season_year?: number;
          p_service_type_id?: string;
          p_status?: Database["public"]["Enums"]["service_request_status"];
        };
        Returns: {
          after_photos: number;
          area_m2: number;
          area_source: string;
          before_photos: number;
          cancel_reason: string;
          cancelled_by_role: string;
          completed_on: string;
          created_at: string;
          customer_note: string;
          district: string;
          early_performance_requested: boolean;
          estimate_total_kurus: number;
          id: string;
          number: string;
          ops_note: string;
          org_id: string;
          parcel_id: string;
          parcel_name: string;
          payment_amount_kurus: number;
          payment_method: string;
          payment_received_on: string;
          performer: string;
          preferred_window: string;
          price_list_version: number;
          quote_total_kurus: number;
          recommended_weed_height: string;
          requester_name: string;
          requester_phone: string;
          requester_user_id: string;
          robot_model_code: string;
          robot_model_id: string;
          robot_model_name: string;
          scheduled_date: string;
          season_year: number;
          service_code: string;
          service_name: string;
          service_type_id: string;
          status: string;
          village: string;
        }[];
      };
      ops_set_fleet_planner_enabled: {
        Args: { p_enabled: boolean; p_org_id: string };
        Returns: undefined;
      };
      ops_set_kvkk_request_status: {
        Args: { p_request_id: string; p_status: string };
        Returns: undefined;
      };
      ops_set_missed_visit_outcome: {
        Args: {
          p_carried_to_window_start?: string;
          p_carry_over_channel?: string;
          p_missed_visit_id: string;
          p_outcome: string;
          p_refund_id?: string;
        };
        Returns: undefined;
      };
      ops_set_parcel_passive: {
        Args: { p_parcel_id: string; p_passive: boolean };
        Returns: Database["public"]["Enums"]["parcel_status"];
      };
      ops_set_robot_active: { Args: { p_active: boolean; p_robot_id: string }; Returns: undefined };
      ops_set_robot_attachment: {
        Args: { p_attachment_model_id: string; p_robot_id: string };
        Returns: undefined;
      };
      ops_set_robot_current_station: {
        Args: { p_robot_id: string; p_station_id: string };
        Returns: undefined;
      };
      ops_set_robot_home_station: {
        Args: { p_robot_id: string; p_station_id: string };
        Returns: undefined;
      };
      ops_set_service_quote: {
        Args: { p_id: string; p_quote_total_kurus: number };
        Returns: undefined;
      };
      ops_set_station_network_enabled: {
        Args: { p_enabled: boolean; p_org_id: string };
        Returns: undefined;
      };
      ops_spray_prep_list: {
        Args: { p_day?: string; p_org_id: string };
        Returns: {
          assignment_status: string;
          dose_unit: string;
          parcel_id: string;
          parcel_name: string;
          preparation_id: string;
          prepared_at: string;
          prepared_product_qty: number;
          prepared_water_l: number;
          prescription_id: string;
          prescription_status: string;
          product_name: string;
          product_qty: number;
          registration_no: string;
          request_number: string;
          robot_id: string;
          robot_name: string;
          service_request_id: string;
          start_at: string;
          station_id: string;
          station_name: string;
          stock_balance: number;
          stock_id: string;
          tank_no: number;
          tanks: number;
          water_l: number;
        }[];
      };
      ops_staff: {
        Args: { p_org_id: string };
        Returns: {
          email: string;
          full_name: string;
          roles: string[];
          title: string;
          updated_at: string;
          user_id: string;
        }[];
      };
      ops_terminate_order: { Args: { p_note: string; p_order_id: string }; Returns: undefined };
      ops_unhide_media: { Args: { p_id: string; p_note?: string }; Returns: string };
      ops_unlink_service_photo: {
        Args: { p_asset_id: string; p_id: string; p_phase: string };
        Returns: undefined;
      };
      ops_update_owner_profile: {
        Args: {
          p_contact_preference: string;
          p_email?: string;
          p_full_name: string;
          p_kvkk_consent: boolean;
          p_kvkk_consent_at?: string;
          p_kvkk_text_version?: string;
          p_phone?: string;
          p_profile_id: string;
        };
        Returns: undefined;
      };
      ops_update_service_type: {
        Args: {
          p_active: boolean;
          p_id: string;
          p_observation_max_age_days: number;
          p_recommend_from_weed_height: string;
          p_season_end_day: number;
          p_season_end_month: number;
          p_season_start_day: number;
          p_season_start_month: number;
        };
        Returns: undefined;
      };
      ops_verify_application_garden: {
        Args: {
          p_boundary?: Json;
          p_garden_id: string;
          p_note?: string;
          p_verified_area_m2: number;
        };
        Returns: undefined;
      };
      ops_viewer_invitations: {
        Args: { p_org_id: string };
        Returns: {
          created_at: string;
          full_name: string;
          id: string;
          invited_by_name: string;
          parcel_id: string;
          parcel_name: string;
          phone: string;
        }[];
      };
      ops_visit_blocked_events: {
        Args: { p_session_id: string };
        Returns: {
          detail: string;
          event_id: string;
          note: string;
          photo_capture_ids: string[];
          reason: string;
          recorded_at: string;
        }[];
      };
      ops_visit_field_notices: {
        Args: { p_session_id: string };
        Returns: {
          event_id: string;
          event_type: string;
          payload: Json;
          recorded_at: string;
        }[];
      };
      ops_visit_notice_flags: {
        Args: { p_org_id: string };
        Returns: {
          missed_count: number;
          notice_missing: boolean;
          postponed: boolean;
          session_id: string;
        }[];
      };
      ops_visit_reconciliation_counts: {
        Args: { p_org_id: string };
        Returns: {
          open: number;
          overdue: number;
        }[];
      };
      ops_visit_reconciliations: {
        Args: { p_org_id: string; p_status?: string };
        Returns: {
          customer_name: string;
          customer_user_id: string;
          detected_on: string;
          due_on: string;
          id: string;
          order_id: string;
          order_item_id: string;
          order_number: string;
          overdue: boolean;
          parcel_id: string;
          parcel_name: string;
          refund_id: string;
          resolution: string;
          resolution_note: string;
          resolved_at: string;
          scope_end: string;
          shortfall: number;
          status: string;
          trigger: string;
          visit_fee_kurus: number;
          visits_carried: number;
          visits_entitled: number;
          visits_refunded: number;
          visits_used: number;
          window_label: string;
          windows_ahead: number;
        }[];
      };
      ops_visit_records: { Args: { p_session_id: string }; Returns: Json };
      ops_void_manual_payment: {
        Args: { p_note: string; p_payment_id: string };
        Returns: undefined;
      };
      ops_weed_signals: {
        Args: Record<PropertyKey, never>;
        Returns: {
          org_id: string;
          parcel_id: string;
          parcel_name: string;
          signal: Json;
          weed_height: string;
          weed_height_at: string;
        }[];
      };
      ops_withdraw_application_garden: {
        Args: { p_garden_id: string; p_note: string };
        Returns: undefined;
      };
      owner_cancel_viewer_invitation: { Args: { p_invitation_id: string }; Returns: undefined };
      owner_invite_viewer: {
        Args: { p_declared?: boolean; p_full_name: string; p_parcel_id: string; p_phone: string };
        Returns: string;
      };
      owner_parcel_viewers: {
        Args: { p_parcel_id: string };
        Returns: {
          created_at: string;
          full_name: string;
          id: string;
          kind: string;
          phone_last2: string;
          status: string;
          user_id: string;
        }[];
      };
      owner_service_coverage: {
        Args: { p_request_id: string };
        Returns: {
          boundary_geojson: Json;
          covered_geojson: Json;
          ratio: number;
        }[];
      };
      package_visit_windows: {
        Args: { p_year_visits: number };
        Returns: {
          code: string;
          end_day: number;
          end_month: number;
          name: string;
          start_day: number;
          start_month: number;
        }[];
      };
      parcel_flow_field: { Args: { p_parcel_id: string; p_version?: string }; Returns: Json };
      parcel_legal_flags: { Args: { p_parcel_id: string }; Returns: Json };
      parcel_service_status: {
        Args: { p_parcel_id: string };
        Returns: {
          access_until: string;
          leaving_on: string;
          removed_on: string;
          status: string;
        }[];
      };
      parcel_terrain: { Args: { p_parcel_id: string }; Returns: Json };
      parcel_weather_daily: {
        Args: { p_as_of?: string; p_from: string; p_parcel_id: string; p_to: string };
        Returns: {
          chill_hours: number;
          chill_portions: number;
          day: string;
          et0_mm: number;
          precip_mm: number;
          status: string;
          t_max_c: number;
          t_mean_c: number;
          t_min_c: number;
        }[];
      };
      parcel_weather_events: {
        Args: { p_parcel_id: string };
        Returns: {
          first_day: string;
          kind: string;
          last_day: string;
          peak_hour_utc: string;
          peak_value: number;
        }[];
      };
      parcel_weather_hourly: {
        Args: { p_from: string; p_parcel_id: string; p_to: string };
        Returns: {
          dataset: string;
          dewpoint_c: number;
          hour_utc: string;
          precip_mm: number;
          source: string;
          status: string;
          t_c: number;
          wind_u_ms: number;
          wind_v_ms: number;
        }[];
      };
      parcel_weather_summary: {
        Args: { p_as_of?: string; p_from: string; p_parcel_id: string; p_to: string };
        Returns: Json;
      };
      parcel_weed_layer: { Args: { p_parcel_id: string }; Returns: Json };
      payment_attach_token: {
        Args: {
          p_expires_at: string;
          p_identity_number_last4?: string;
          p_payment_id: string;
          p_token: string;
        };
        Returns: undefined;
      };
      payment_attempts_to_reconcile: {
        Args: { p_limit?: number };
        Returns: {
          amount_kurus: number;
          currency: string;
          id: string;
          order_id: string;
          provider: string;
          provider_token: string;
          status: string;
          token_expires_at: string;
        }[];
      };
      payment_begin: {
        Args: {
          p_order_id: string;
          p_provider: string;
          p_return_origin: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      payment_by_token: {
        Args: { p_token: string };
        Returns: {
          amount_kurus: number;
          currency: string;
          id: string;
          order_id: string;
          provider: string;
          return_origin: string;
          status: string;
          token_expires_at: string;
        }[];
      };
      payment_finalize: {
        Args: { p_outcome: string; p_payment_id: string; p_result: Json };
        Returns: string;
      };
      payment_record_event: {
        Args: {
          p_dedup_key: string;
          p_event_type: string;
          p_http_status: number;
          p_outcome: string;
          p_payload: Json;
          p_payment_id: string;
          p_provider: string;
          p_refund_id: string;
          p_signature_valid: boolean;
        };
        Returns: boolean;
      };
      payment_refund_claim: { Args: { p_refund_id: string }; Returns: Json };
      payment_refund_report: {
        Args: {
          p_failure_code?: string;
          p_kind: string;
          p_outcome: string;
          p_provider_ref?: string;
          p_refund_id: string;
          p_retryable?: boolean;
        };
        Returns: undefined;
      };
      phone_login_allowed: { Args: { p_phone: string }; Returns: boolean };
      phone_login_code_requested: { Args: { p_phone: string }; Returns: string };
      phone_login_record_failure: { Args: { p_phone: string; p_ticket?: string }; Returns: number };
      pipeline_rescan_request: { Args: { p_session_id: string }; Returns: Json };
      portal_acknowledge_kvkk_notice: { Args: { p_text_version: string }; Returns: number };
      portal_closeups: {
        Args: { p_session_ids: string[]; p_tree_id?: string };
        Returns: {
          captured_by: string;
          content_hash: string;
          id: string;
          session_id: string;
          tree_id: string;
          uri: string;
        }[];
      };
      portal_file_kvkk_request: { Args: { p_message: string; p_type: string }; Returns: string };
      portal_fleet_planner_enabled: { Args: { p_parcel_id: string }; Returns: boolean };
      portal_kvkk_form_enabled: { Args: Record<PropertyKey, never>; Returns: boolean };
      portal_notice_status: { Args: Record<PropertyKey, never>; Returns: Json };
      portal_panorama_frames: {
        Args: { p_session_ids: string[] };
        Returns: {
          full_asset_id: string;
          full_uri: string;
          heading_deg: number;
          preview_asset_id: string;
          preview_uri: string;
          session_id: string;
          viewpoint: Json;
        }[];
      };
      portal_services_enabled: { Args: Record<PropertyKey, never>; Returns: boolean };
      price_preview: {
        Args: { p_areas_m2: number[]; p_first_year?: boolean; p_package_id: string };
        Returns: {
          area_m2: number;
          billable_area_tenths: number;
          inventory_fee_kurus: number;
          line_base_kurus: number;
          line_discount_kurus: number;
          line_no: number;
          line_subtotal_kurus: number;
          line_total_kurus: number;
          line_vat_kurus: number;
          minimum_fee_kurus: number;
          price_list_id: string;
          price_list_version: number;
          unit_price_kurus: number;
          valid_from: string;
          vat_rate_bp: number;
          visit_amount_kurus: number;
          visits: number;
        }[];
      };
      pruning_link_available: { Args: { p_parcel_id: string }; Returns: boolean };
      pruning_link_from_header: {
        Args: Record<PropertyKey, never>;
        Returns: unknown;
        SetofOptions: {
          from: "*";
          to: "pruning_link";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      pruning_link_object: { Args: Record<PropertyKey, never>; Returns: string };
      pruning_link_view: { Args: Record<PropertyKey, never>; Returns: Json };
      pruning_links: {
        Args: { p_parcel_id: string };
        Returns: {
          created_at: string;
          created_by_me: boolean;
          created_role: string;
          expires_at: string;
          id: string;
        }[];
      };
      public_company_info: {
        Args: Record<PropertyKey, never>;
        Returns: {
          address: string;
          complete: boolean;
          email: string;
          kep_address: string;
          kvkk_email: string;
          legal_name: string;
          mersis_number: string;
          phone: string;
          site_domain: string;
          tax_number: string;
          tax_office: string;
        }[];
      };
      public_package_prices: {
        Args: Record<PropertyKey, never>;
        Returns: {
          code: string;
          currency: string;
          description: string;
          includes_inventory: boolean;
          inventory_fee_kurus: number;
          minimum_fee_kurus: number;
          name: string;
          package_id: string;
          periodic_visits_per_year: number;
          price_list_version: number;
          unit_price_kurus: number;
          valid_from: string;
          vat_rate_bp: number;
        }[];
      };
      publish_session: {
        Args: { p_session_id: string };
        Returns: {
          camera_height_m: number | null;
          created_at: string;
          created_by: string | null;
          ended_at: string | null;
          id: string;
          kind: Database["public"]["Enums"]["session_kind"];
          lead_user_id: string | null;
          methodology_version: string | null;
          notes: string | null;
          org_id: string;
          parcel_id: string;
          performer: Database["public"]["Enums"]["performer_kind"];
          planned_date: string | null;
          published_at: string | null;
          published_by: string | null;
          rig_id: string | null;
          scan_platform: string | null;
          started_at: string | null;
          status: Database["public"]["Enums"]["session_status"];
          weather: Json | null;
        };
        SetofOptions: {
          from: "*";
          to: "session";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      quote_installment_plan: {
        Args: { p_quote_id: string };
        Returns: {
          amount_kurus: number;
          due_on: string;
          due_rule: string;
          kind: string;
          seq: number;
          vat_kurus: number;
          visit_no: number;
          window_code: string;
          window_end: string;
          window_name: string;
          window_start: string;
        }[];
      };
      receipt_data: { Args: { p_payment_id: string }; Returns: Json };
      record_coverage_report: { Args: { p_report: Json; p_session_id: string }; Returns: Json };
      record_lidar_measurements: { Args: { p_payload: Json; p_session_id: string }; Returns: Json };
      record_lidar_registration: {
        Args: { p_payload: Json; p_session_id: string };
        Returns: string;
      };
      record_tree_presence: { Args: { p_payload: Json; p_session_id: string }; Returns: Json };
      record_verification_result: {
        Args: {
          p_closeup_capture_id?: string;
          p_item_id: string;
          p_note?: string;
          p_tree_present: boolean;
        };
        Returns: {
          checked_at: string | null;
          checked_by: string | null;
          closeup_capture_id: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          note: string | null;
          org_id: string;
          parcel_id: string;
          reasons: Database["public"]["Enums"]["verification_reason"][];
          result_note: string | null;
          session_id: string;
          slot_id: string;
          status: Database["public"]["Enums"]["verification_status"];
          tree_id: string | null;
          tree_present: boolean | null;
        };
        SetofOptions: {
          from: "*";
          to: "verification_item";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_weather_forecast: { Args: { p_payload: Json }; Returns: Json };
      register_parcel: {
        Args: {
          p_boundary?: Json;
          p_detail?: Json;
          p_org_id: string;
          p_owner_user_id?: string;
          p_parcel: Json;
        };
        Returns: string;
      };
      registered_legal_text_versions: {
        Args: Record<PropertyKey, never>;
        Returns: {
          is_current: boolean;
          is_final: boolean;
          kind: string;
          sha256: string;
          version: string;
        }[];
      };
      request_followup: {
        Args: {
          p_kind: Database["public"]["Enums"]["followup_kind"];
          p_note?: string;
          p_session_id: string;
          p_tree_id?: string;
        };
        Returns: string;
      };
      revoke_pruning_link: { Args: { p_id: string }; Returns: undefined };
      robot_ack_action: { Args: { p_result: Json }; Returns: undefined };
      robot_ack_order: { Args: { p_ack: Json }; Returns: undefined };
      robot_append_track: { Args: { p_chunk: Json }; Returns: undefined };
      robot_fetch_order: { Args: Record<PropertyKey, never>; Returns: Json };
      robot_finish_order: { Args: { p_result: Json }; Returns: undefined };
      robot_report_camera_result: { Args: { p_result: Json }; Returns: undefined };
      robot_report_snapshot: { Args: { p_snapshot: Json }; Returns: undefined };
      robot_report_state: { Args: { p_state: Json }; Returns: undefined };
      robot_snapshot_purge_done: { Args: { p_ids: string[] }; Returns: number };
      robot_snapshot_purge_due: {
        Args: { p_limit?: number };
        Returns: {
          id: string;
          remove_object: boolean;
          storage_path: string;
        }[];
      };
      robot_video_session: { Args: { p_session_id: string }; Returns: Json };
      save_ai_assessment: {
        Args: {
          p_confidence: number;
          p_detail: Json;
          p_evidence_asset_ids: string[];
          p_measurements: Json;
          p_methodology_version: string;
          p_model_name: string;
          p_model_version: string;
          p_notes: string;
          p_overall_class: Database["public"]["Enums"]["health_class"];
          p_session_id: string;
          p_tree_id: string;
        };
        Returns: string;
      };
      save_expert_assessment: {
        Args: {
          p_evidence_asset_ids: string[];
          p_measurements: Json;
          p_method_version: string;
          p_notes?: string;
          p_overall_class: Database["public"]["Enums"]["health_class"];
          p_session_id: string;
          p_tree_id: string;
        };
        Returns: string;
      };
      save_inventory: {
        Args: {
          p_corner: Database["public"]["Enums"]["corner"];
          p_method_version?: string;
          p_parcel_id: string;
          p_row_azimuth_deg: number;
          p_session_id: string;
          p_slots: Json;
        };
        Returns: Json;
      };
      save_parcel_route: {
        Args: {
          p_content_hash: string;
          p_id: string;
          p_parcel_id: string;
          p_route: Json;
          p_session_id: string;
        };
        Returns: Json;
      };
      service_job_record: { Args: { p_request_id: string }; Returns: Json };
      service_offers: {
        Args: { p_parcel_id?: string };
        Returns: {
          area_m2: number;
          area_source: string;
          estimate_subtotal_kurus: number;
          estimate_total_kurus: number;
          estimate_vat_kurus: number;
          in_season: boolean;
          measurement_id: string;
          minimum_fee_kurus: number;
          notice_name: string;
          observed_at: string;
          open_request_id: string;
          open_request_number: string;
          open_request_status: string;
          param_schema: Json;
          parcel_id: string;
          parcel_name: string;
          price_list_version: number;
          price_per_donum_kurus: number;
          price_unit: string;
          rental_min_minutes: number;
          rental_step_minutes: number;
          robot_model_code: string;
          robot_model_id: string;
          robot_model_name: string;
          season_end: string;
          season_start: string;
          service_code: string;
          service_description: string;
          service_name: string;
          service_type_id: string;
          species: string;
          state: string;
          vat_rate_bp: number;
          weed_height: string;
          work_mode: string;
        }[];
      };
      service_register_contract_document: {
        Args: {
          p_generator: string;
          p_kind: string;
          p_order_id: string;
          p_sha256: string;
          p_size_bytes: number;
          p_storage_path: string;
          p_text_sha256: string;
          p_text_version: string;
        };
        Returns: string;
      };
      service_request_plan: {
        Args: { p_request_id: string };
        Returns: {
          day: string;
          ends_at: string;
          evening: boolean;
          starts_at: string;
          sunset_at: string;
        }[];
      };
      service_robot_offers: {
        Args: { p_parcel_id: string; p_service_type_id: string };
        Returns: {
          capabilities: string[];
          code: string;
          estimate_subtotal_kurus: number;
          estimate_total_kurus: number;
          estimate_vat_kurus: number;
          image_path: string;
          is_default: boolean;
          minimum_fee_kurus: number;
          name: string;
          price_list_version: number;
          price_per_donum_kurus: number;
          robot_model_id: string;
          short_description: string;
          vat_rate_bp: number;
        }[];
      };
      signup_code_grant: { Args: { p_phone: string; p_ticket: string }; Returns: string };
      signup_code_release: { Args: { p_phone: string }; Returns: undefined };
      signup_complete: { Args: { p_code_at: string; p_user_id: string }; Returns: string };
      signup_find_account: {
        Args: { p_email: string; p_phone: string };
        Returns: {
          matched_by: string;
          phone_confirmed: boolean;
          self_signup: boolean;
          signup_completed: boolean;
          started_at: string;
          user_id: string;
        }[];
      };
      signup_owner_check: {
        Args: { p_password: boolean; p_ticket_hash: string; p_user_id: string };
        Returns: string;
      };
      signup_prepare: {
        Args: {
          p_consents: Json;
          p_contact_preference: string;
          p_email: string;
          p_full_name: string;
          p_ip_hash: string;
          p_phone: string;
          p_user_id: string;
        };
        Returns: undefined;
      };
      signup_quarantine: { Args: { p_user_id: string }; Returns: undefined };
      signup_register_attempt: {
        Args: { p_email_hash: string; p_ip_hash: string; p_phone_hash: string };
        Returns: string;
      };
      signup_review_user_ids: { Args: Record<PropertyKey, never>; Returns: string[] };
      signup_set_ticket: { Args: { p_ticket_hash: string; p_user_id: string }; Returns: undefined };
      signup_sms_allowed: { Args: { p_user_id: string }; Returns: boolean };
      signup_sms_sent: { Args: { p_user_id: string }; Returns: undefined };
      signup_ticket_users: { Args: { p_ticket_hash: string }; Returns: string[] };
      staff_boundary_pointers: {
        Args: { p_parcel_id: string };
        Returns: {
          id: string;
          name: string;
          recorded_at: string;
          role: string;
          session_id: string;
        }[];
      };
      sweep_contract_orders: {
        Args: Record<PropertyKey, never>;
        Returns: {
          accepted_at: string;
          activated_at: string;
          customer_user_id: string;
          existing: string[];
          missing: string[];
          order_id: string;
          order_number: string;
          org_id: string;
          service_end: string;
          service_start: string;
        }[];
      };
      tree_species: { Args: { p_tree_id: string }; Returns: string };
      visit_approver: { Args: { p_session_id: string }; Returns: Json };
      waive_coverage: {
        Args: { p_note: string; p_session_id: string };
        Returns: {
          active_trees: number;
          blind_spot_cells: NonNullable<Json>;
          blind_spots: number;
          covered_trees: number;
          created_at: string;
          created_by: string | null;
          id: string;
          missing_slot_codes: string[];
          missing_trees: number | null;
          org_id: string;
          params_hash: string;
          parcel_id: string;
          passed: boolean | null;
          pipeline: string;
          pipeline_version: string;
          ratio: number | null;
          rescan_needed: boolean | null;
          rule: NonNullable<Json>;
          session_id: string;
          threshold: number;
          waived_at: string | null;
          waived_by: string | null;
          waiver_note: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "coverage_report";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      work_forecast: { Args: { p_as_of?: string; p_parcel_ids: string[] }; Returns: Json };
    };
    Enums: {
      age_class: "sapling" | "young" | "productive" | "old" | "unknown";
      application_rejection_reason:
        | "out_of_service_area"
        | "area_mismatch"
        | "not_authorized"
        | "duplicate"
        | "capacity"
        | "other";
      application_status: "draft" | "submitted" | "quoted" | "accepted" | "rejected" | "withdrawn";
      assessment_source: "ai" | "model" | "expert";
      asset_kind:
        | "panorama"
        | "tree_crop"
        | "trajectory"
        | "point_cloud"
        | "tree_point_cloud"
        | "photo"
        | "other"
        | "world_cloud"
        | "pruning_advice"
        | "tree_clouds";
      billing_party_kind: "individual" | "company";
      boundary_source: "owner_declared" | "field_survey";
      capture_kind: "video_360" | "mcap" | "gnss_raw" | "photo" | "audio_note" | "other";
      card_visibility: "shown" | "hidden" | "under_evaluation";
      consent_kind:
        | "kvkk_notice"
        | "explicit_service_improvement"
        | "explicit_marketing"
        | "distance_sales"
        | "pre_information"
        | "early_performance";
      consent_source: "signup" | "portal" | "quote_acceptance" | "ops";
      corner: "ne" | "nw" | "se" | "sw";
      device_kind: "human_kit" | "robot" | "phone" | "base_station" | "other";
      finding_severity: "info" | "low" | "medium" | "high";
      followup_kind: "closeup" | "verification" | "extra_visit";
      followup_origin: "expert" | "pipeline";
      followup_status: "open" | "planned" | "done" | "cancelled";
      garden_removal_reason:
        | "sold"
        | "not_needed"
        | "dissatisfied"
        | "cost"
        | "transfer"
        | "duplicate"
        | "other"
        | "location_misdeclared"
        | "owner_breach"
        | "no_authority"
        | "third_party_objection"
        | "staff_safety"
        | "payment_default"
        | "service_withdrawn_district"
        | "by_agreement"
        | "period_ended"
        | "order_terminated"
        | "pilot_ended";
      garden_removal_status: "requested" | "scheduled" | "completed" | "cancelled";
      graft_status: "grafted" | "ungrafted" | "unknown";
      health_class: "healthy" | "attention" | "problem" | "dead" | "absent";
      installment_kind: "inventory" | "visit" | "single";
      installment_status: "pending" | "paid" | "cancelled";
      irrigation_type: "irrigated" | "rainfed" | "unknown";
      measurement_source: "staff" | "algorithm" | "ai" | "expert";
      measurement_subject: "tree" | "slot" | "zone" | "parcel";
      metric_value_type: "numeric" | "scale" | "category" | "boolean";
      notification_channel: "sms" | "whatsapp";
      notification_status: "pending" | "sent" | "failed" | "superseded";
      notification_template:
        | "report_ready"
        | "critical_finding"
        | "quote_ready"
        | "application_rejected"
        | "payment_received"
        | "refund_completed"
        | "payment_reminder"
        | "garden_removal_scheduled"
        | "garden_removal_rescheduled"
        | "garden_removal_cancelled"
        | "garden_removal_completed"
        | "garden_access_ending"
        | "contract_ready"
        | "withdrawal_received"
        | "addon_order_closed"
        | "viewer_invited"
        | "visit_scheduled"
        | "garden_transfer_reports"
        | "service_scheduled"
        | "service_completed"
        | "service_cancelled"
        | "service_postponed"
        | "service_unavailable"
        | "robot_evening_notice"
        | "robot_morning_summary";
      operation_kind:
        | "mowing"
        | "spraying"
        | "tillage"
        | "pruning"
        | "fertilizing"
        | "irrigation"
        | "harvest"
        | "other";
      order_status: "awaiting_payment" | "active" | "completed" | "cancelled" | "terminated";
      org_kind: "company" | "cooperative" | "insurer" | "service_provider" | "other";
      org_role: "field_staff" | "expert" | "ops";
      parcel_role: "owner" | "viewer";
      parcel_status:
        "registered" | "inventory_planned" | "inventory_done" | "active_monitoring" | "passive";
      payment_provider: "iyzico" | "manual" | "fake";
      payment_status:
        "initiated" | "pending_review" | "succeeded" | "failed" | "expired" | "voided";
      performer_kind: "crew" | "robot";
      plan_assignment_status: "proposed" | "committed" | "dispatched" | "done" | "failed" | "moved";
      price_list_status: "draft" | "published";
      question_author_role: "owner" | "viewer" | "expert" | "ops";
      quote_status: "issued" | "accepted" | "declined" | "superseded" | "expired" | "cancelled";
      refund_kind: "void" | "refund" | "manual";
      refund_reason:
        | "withdrawal"
        | "missed_visit"
        | "termination"
        | "overpayment"
        | "order_closed"
        | "provider_mismatch"
        | "goodwill"
        | "other";
      refund_status: "requested" | "processing" | "succeeded" | "failed" | "cancelled";
      robot_action: "pause" | "resume" | "abort";
      robot_mission_status:
        | "dispatched"
        | "accepted"
        | "rejected"
        | "running"
        | "paused"
        | "done"
        | "failed"
        | "aborted";
      season: "winter" | "spring" | "summer" | "harvest";
      sensor_kind: "camera_360" | "lidar" | "gnss" | "thermal" | "phone_camera" | "imu" | "other";
      service_request_status: "pre_request" | "requested" | "scheduled" | "done" | "cancelled";
      service_window: "asap" | "within_2_weeks" | "within_month" | "flexible";
      session_kind:
        | "inventory"
        | "periodic_scan"
        | "verification"
        | "mowing"
        | "spraying"
        | "tillage"
        | "manual_entry";
      session_status:
        "planned" | "captured" | "processed" | "in_review" | "published" | "cancelled";
      slot_kind: "row" | "interstitial";
      stem_form: "single" | "multi" | "unknown";
      tree_sex: "female" | "male" | "unknown";
      tree_status: "active" | "lost";
      verification_reason:
        | "high_uncertainty"
        | "empty_slot"
        | "unsure"
        | "multi_stem"
        | "possible_sapling"
        | "off_row"
        | "triangulation"
        | "other";
      verification_status: "open" | "checked" | "closed";
      zone_kind:
        | "cell"
        | "no_go"
        | "entry_point"
        | "irrigation_line"
        | "well"
        | "pool"
        | "fence"
        | "gate"
        | "shed"
        | "other";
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
    Enums: {
      age_class: ["sapling", "young", "productive", "old", "unknown"],
      application_rejection_reason: [
        "out_of_service_area",
        "area_mismatch",
        "not_authorized",
        "duplicate",
        "capacity",
        "other",
      ],
      application_status: ["draft", "submitted", "quoted", "accepted", "rejected", "withdrawn"],
      assessment_source: ["ai", "model", "expert"],
      asset_kind: [
        "panorama",
        "tree_crop",
        "trajectory",
        "point_cloud",
        "tree_point_cloud",
        "photo",
        "other",
        "world_cloud",
        "pruning_advice",
        "tree_clouds",
      ],
      billing_party_kind: ["individual", "company"],
      boundary_source: ["owner_declared", "field_survey"],
      capture_kind: ["video_360", "mcap", "gnss_raw", "photo", "audio_note", "other"],
      card_visibility: ["shown", "hidden", "under_evaluation"],
      consent_kind: [
        "kvkk_notice",
        "explicit_service_improvement",
        "explicit_marketing",
        "distance_sales",
        "pre_information",
        "early_performance",
      ],
      consent_source: ["signup", "portal", "quote_acceptance", "ops"],
      corner: ["ne", "nw", "se", "sw"],
      device_kind: ["human_kit", "robot", "phone", "base_station", "other"],
      finding_severity: ["info", "low", "medium", "high"],
      followup_kind: ["closeup", "verification", "extra_visit"],
      followup_origin: ["expert", "pipeline"],
      followup_status: ["open", "planned", "done", "cancelled"],
      garden_removal_reason: [
        "sold",
        "not_needed",
        "dissatisfied",
        "cost",
        "transfer",
        "duplicate",
        "other",
        "location_misdeclared",
        "owner_breach",
        "no_authority",
        "third_party_objection",
        "staff_safety",
        "payment_default",
        "service_withdrawn_district",
        "by_agreement",
        "period_ended",
        "order_terminated",
        "pilot_ended",
      ],
      garden_removal_status: ["requested", "scheduled", "completed", "cancelled"],
      graft_status: ["grafted", "ungrafted", "unknown"],
      health_class: ["healthy", "attention", "problem", "dead", "absent"],
      installment_kind: ["inventory", "visit", "single"],
      installment_status: ["pending", "paid", "cancelled"],
      irrigation_type: ["irrigated", "rainfed", "unknown"],
      measurement_source: ["staff", "algorithm", "ai", "expert"],
      measurement_subject: ["tree", "slot", "zone", "parcel"],
      metric_value_type: ["numeric", "scale", "category", "boolean"],
      notification_channel: ["sms", "whatsapp"],
      notification_status: ["pending", "sent", "failed", "superseded"],
      notification_template: [
        "report_ready",
        "critical_finding",
        "quote_ready",
        "application_rejected",
        "payment_received",
        "refund_completed",
        "payment_reminder",
        "garden_removal_scheduled",
        "garden_removal_rescheduled",
        "garden_removal_cancelled",
        "garden_removal_completed",
        "garden_access_ending",
        "contract_ready",
        "withdrawal_received",
        "addon_order_closed",
        "viewer_invited",
        "visit_scheduled",
        "garden_transfer_reports",
        "service_scheduled",
        "service_completed",
        "service_cancelled",
        "service_postponed",
        "service_unavailable",
        "robot_evening_notice",
        "robot_morning_summary",
      ],
      operation_kind: [
        "mowing",
        "spraying",
        "tillage",
        "pruning",
        "fertilizing",
        "irrigation",
        "harvest",
        "other",
      ],
      order_status: ["awaiting_payment", "active", "completed", "cancelled", "terminated"],
      org_kind: ["company", "cooperative", "insurer", "service_provider", "other"],
      org_role: ["field_staff", "expert", "ops"],
      parcel_role: ["owner", "viewer"],
      parcel_status: [
        "registered",
        "inventory_planned",
        "inventory_done",
        "active_monitoring",
        "passive",
      ],
      payment_provider: ["iyzico", "manual", "fake"],
      payment_status: ["initiated", "pending_review", "succeeded", "failed", "expired", "voided"],
      performer_kind: ["crew", "robot"],
      plan_assignment_status: ["proposed", "committed", "dispatched", "done", "failed", "moved"],
      price_list_status: ["draft", "published"],
      question_author_role: ["owner", "viewer", "expert", "ops"],
      quote_status: ["issued", "accepted", "declined", "superseded", "expired", "cancelled"],
      refund_kind: ["void", "refund", "manual"],
      refund_reason: [
        "withdrawal",
        "missed_visit",
        "termination",
        "overpayment",
        "order_closed",
        "provider_mismatch",
        "goodwill",
        "other",
      ],
      refund_status: ["requested", "processing", "succeeded", "failed", "cancelled"],
      robot_action: ["pause", "resume", "abort"],
      robot_mission_status: [
        "dispatched",
        "accepted",
        "rejected",
        "running",
        "paused",
        "done",
        "failed",
        "aborted",
      ],
      season: ["winter", "spring", "summer", "harvest"],
      sensor_kind: ["camera_360", "lidar", "gnss", "thermal", "phone_camera", "imu", "other"],
      service_request_status: ["pre_request", "requested", "scheduled", "done", "cancelled"],
      service_window: ["asap", "within_2_weeks", "within_month", "flexible"],
      session_kind: [
        "inventory",
        "periodic_scan",
        "verification",
        "mowing",
        "spraying",
        "tillage",
        "manual_entry",
      ],
      session_status: ["planned", "captured", "processed", "in_review", "published", "cancelled"],
      slot_kind: ["row", "interstitial"],
      stem_form: ["single", "multi", "unknown"],
      tree_sex: ["female", "male", "unknown"],
      tree_status: ["active", "lost"],
      verification_reason: [
        "high_uncertainty",
        "empty_slot",
        "unsure",
        "multi_stem",
        "possible_sapling",
        "off_row",
        "triangulation",
        "other",
      ],
      verification_status: ["open", "checked", "closed"],
      zone_kind: [
        "cell",
        "no_go",
        "entry_point",
        "irrigation_line",
        "well",
        "pool",
        "fence",
        "gate",
        "shed",
        "other",
      ],
    },
  },
} as const;
