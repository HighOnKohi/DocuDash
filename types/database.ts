/**
 * Shared TypeScript types mirroring the PostgreSQL schema in
 * `supabase/migrations/001_schema.sql` through `011_barangay_custom_forms.sql`.
 *
 * Compatible with `@supabase/supabase-js` v2 generics (`createClient<Database>`).
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type UserRole = 'resident' | 'staff' | 'admin';

export type RequestStatus = 'pending' | 'reviewing' | 'ready' | 'completed' | 'rejected';

export type PaymentMethod = 'cash' | 'gcash';

export type PaymentTiming = 'pay_now' | 'pay_on_pickup';

export type PaymentStatus = 'unpaid' | 'submitted' | 'verified' | 'rejected' | 'waived';

/** Kind of requirement attached to a document type. */
export type RequirementKind = 'attachment' | 'note' | 'custom_form';

/** One required item entry inside `document_types.required_docs`. */
export interface RequiredDocSpec {
  key: string;
  label: string;
  description: string;
  /** Defaults to `'attachment'` when omitted (backward compatible). */
  kind?: RequirementKind;
  /** References `barangay_custom_forms.id` when `kind === 'custom_form'`. */
  customFormId?: string | null;
}

/** How a barangay-exclusive custom form attaches into the resident request flow. */
export type CustomFormPlacementMode =
  | 'via_requirement'
  | 'extra_step'
  | 'before_submit'
  | 'replace_form'
  | 'after_document';

/** Where a `via_requirement` or `extra_step` custom form appears in the request wizard. */
export type CustomFormStepPosition =
  | 'inline_requirements'
  | 'after_document'
  | 'after_purpose'
  | 'after_requirements'
  | 'before_review';

/** Resident profile attributes that a barangay custom form can automatically fetch. */
export type ResidentProfileFieldKey =
  | 'full_name'
  | 'contact_number'
  | 'email'
  | 'address'
  | 'barangay_name'
  | 'city_municipality'
  | 'province'
  | 'region';

/** Supported elderly-friendly form field types inside a barangay custom form. */
export type CustomFormFieldType =
  | 'resident_info'
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'date'
  | 'phone'
  | 'single_choice'
  | 'multi_choice'
  | 'dropdown'
  | 'yes_no'
  | 'section_header';

/** One draggable/editable element inside `barangay_custom_forms.fields`. */
export interface CustomFormField {
  id: string;
  type: CustomFormFieldType;
  label: string;
  helpText?: string;
  placeholder?: string;
  required: boolean;
  options?: string[];
  /** When set, automatically fetches this attribute from the signed-in resident's profile. */
  autoFillSource?: ResidentProfileFieldKey | null;
  /** When true, displays the fetched resident info as read-only (auto-unlocks if missing on profile). */
  autoFillReadOnly?: boolean;
}

/** Single submitted answer stored inside `requests.custom_form_responses`. */
export interface CustomFormFieldAnswer {
  fieldId: string;
  label: string;
  type: CustomFormFieldType;
  value: string | string[] | boolean | null;
}

/** Immutable submitted form snapshot stored on `requests.custom_form_responses`. */
export interface CustomFormSubmission {
  formId: string;
  formTitle: string;
  placementMode: CustomFormPlacementMode;
  answers: CustomFormFieldAnswer[];
}

/** Allowed audit action identifiers written to `public.audit_logs`. */
export type AuditAction =
  | 'request_created'
  | 'request_reviewing'
  | 'request_approved'
  | 'request_rejected'
  | 'slot_booked'
  | 'slot_rebooked'
  | 'pickup_verified'
  | 'attachment_viewed'
  | 'attachments_purged'
  | 'notification_dispatched'
  | 'account_deleted'
  | 'payment_submitted'
  | 'payment_verified'
  | 'payment_rejected'
  | 'barangay_updated'
  | 'document_catalog_updated'
  | 'requirement_catalog_updated'
  | 'custom_form_updated'
  | 'manager_role_updated'
  | 'manager_barangay_assigned'
  | 'manager_admin_request_updated'
  | 'manager_barangay_toggled'
  | 'manager_document_type_created'
  | 'manager_document_type_updated'
  | 'manager_user_deleted';

export interface Database {
  public: {
    Tables: {
      barangays: {
        Row: {
          id: string;
          psgc_code: string | null;
          name: string;
          city_municipality: string;
          province: string;
          region: string;
          hall_address: string;
          hall_latitude: number | null;
          hall_longitude: number | null;
          google_maps_url: string | null;
          gcash_qr_storage_path: string | null;
          gcash_account_name: string | null;
          gcash_account_number: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          psgc_code?: string | null;
          name: string;
          city_municipality: string;
          province?: string;
          region?: string;
          hall_address?: string;
          hall_latitude?: number | null;
          hall_longitude?: number | null;
          google_maps_url?: string | null;
          gcash_qr_storage_path?: string | null;
          gcash_account_name?: string | null;
          gcash_account_number?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          psgc_code?: string | null;
          name?: string;
          city_municipality?: string;
          province?: string;
          region?: string;
          hall_address?: string;
          hall_latitude?: number | null;
          hall_longitude?: number | null;
          google_maps_url?: string | null;
          gcash_qr_storage_path?: string | null;
          gcash_account_name?: string | null;
          gcash_account_number?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      barangay_admin_requests: {
        Row: {
          id: string;
          psgc_code: string | null;
          barangay_name: string;
          city_municipality: string;
          province: string;
          region: string;
          hall_address: string;
          google_maps_url: string | null;
          applicant_name: string;
          applicant_position: string;
          applicant_email: string;
          contact_number: string;
          notes: string | null;
          status: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          psgc_code?: string | null;
          barangay_name: string;
          city_municipality: string;
          province?: string;
          region?: string;
          hall_address?: string;
          google_maps_url?: string | null;
          applicant_name: string;
          applicant_position: string;
          applicant_email: string;
          contact_number: string;
          notes?: string | null;
          status?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          status?: string;
          notes?: string | null;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          full_name: string;
          address: string;
          contact_number: string;
          role: UserRole;
          privacy_consent_at: string;
          created_at: string;
          barangay_id: string | null;
          barangay_code: string | null;
          barangay_name: string | null;
          city_municipality: string | null;
          province: string | null;
          region: string | null;
        };
        Insert: {
          id: string;
          full_name: string;
          address: string;
          contact_number: string;
          role?: UserRole;
          privacy_consent_at: string;
          created_at?: string;
          barangay_id?: string | null;
          barangay_code?: string | null;
          barangay_name?: string | null;
          city_municipality?: string | null;
          province?: string | null;
          region?: string | null;
        };
        Update: {
          id?: string;
          full_name?: string;
          address?: string;
          contact_number?: string;
          role?: UserRole;
          privacy_consent_at?: string;
          created_at?: string;
          barangay_id?: string | null;
          barangay_code?: string | null;
          barangay_name?: string | null;
          city_municipality?: string | null;
          province?: string | null;
          region?: string | null;
        };
        Relationships: [];
      };
      document_types: {
        Row: {
          id: string;
          barangay_id: string | null;
          name: string;
          description: string;
          fee: number;
          processing_days: number;
          required_docs: RequiredDocSpec[];
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          barangay_id?: string | null;
          name: string;
          description?: string;
          fee?: number;
          processing_days?: number;
          required_docs?: RequiredDocSpec[];
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          barangay_id?: string | null;
          name?: string;
          description?: string;
          fee?: number;
          processing_days?: number;
          required_docs?: RequiredDocSpec[];
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      barangay_document_configs: {
        Row: {
          id: string;
          barangay_id: string;
          document_type_id: string;
          is_enabled: boolean;
          custom_name: string | null;
          custom_description: string | null;
          fee: number | null;
          processing_days: number | null;
          required_docs: RequiredDocSpec[] | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          barangay_id: string;
          document_type_id: string;
          is_enabled?: boolean;
          custom_name?: string | null;
          custom_description?: string | null;
          fee?: number | null;
          processing_days?: number | null;
          required_docs?: RequiredDocSpec[] | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          barangay_id?: string;
          document_type_id?: string;
          is_enabled?: boolean;
          custom_name?: string | null;
          custom_description?: string | null;
          fee?: number | null;
          processing_days?: number | null;
          required_docs?: RequiredDocSpec[] | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      barangay_requirements: {
        Row: {
          id: string;
          barangay_id: string;
          key: string;
          label: string;
          description: string;
          requirement_kind: RequirementKind;
          custom_form_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          barangay_id: string;
          key: string;
          label: string;
          description?: string;
          requirement_kind?: RequirementKind;
          custom_form_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          barangay_id?: string;
          key?: string;
          label?: string;
          description?: string;
          requirement_kind?: RequirementKind;
          custom_form_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      barangay_custom_forms: {
        Row: {
          id: string;
          barangay_id: string;
          title: string;
          description: string;
          placement_mode: CustomFormPlacementMode;
          step_position: CustomFormStepPosition;
          target_document_ids: string[];
          include_standard_requirements: boolean;
          fields: CustomFormField[];
          is_active: boolean;
          sort_order: number;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          barangay_id: string;
          title: string;
          description?: string;
          placement_mode?: CustomFormPlacementMode;
          step_position?: CustomFormStepPosition;
          target_document_ids?: string[];
          include_standard_requirements?: boolean;
          fields?: CustomFormField[];
          is_active?: boolean;
          sort_order?: number;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          barangay_id?: string;
          title?: string;
          description?: string;
          placement_mode?: CustomFormPlacementMode;
          step_position?: CustomFormStepPosition;
          target_document_ids?: string[];
          include_standard_requirements?: boolean;
          fields?: CustomFormField[];
          is_active?: boolean;
          sort_order?: number;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      pickup_slots: {
        Row: {
          id: string;
          slot_date: string;
          time_window: string;
          max_capacity: number;
          booked_count: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          slot_date: string;
          time_window: string;
          max_capacity: number;
          booked_count?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          slot_date?: string;
          time_window?: string;
          max_capacity?: number;
          booked_count?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      requests: {
        Row: {
          id: string;
          resident_id: string | null;
          resident_full_name: string | null;
          resident_address: string | null;
          resident_contact_number: string | null;
          resident_account_deleted: boolean;
          document_type_id: string;
          purpose: string;
          status: RequestStatus;
          rejection_reason: string | null;
          pickup_slot_id: string | null;
          estimated_pickup_date: string | null;
          processing_days_snapshot: number;
          required_docs_snapshot: RequiredDocSpec[] | null;
          custom_form_responses: CustomFormSubmission[];
          qr_token: string | null;
          reviewed_by: string | null;
          completed_at: string | null;
          created_at: string;
          updated_at: string;
          barangay_id: string | null;
          payment_method: PaymentMethod;
          payment_timing: PaymentTiming;
          payment_status: PaymentStatus;
          payment_amount: number;
          payment_reference: string | null;
          payment_proof_path: string | null;
          payment_notes: string | null;
          payment_verified_by: string | null;
          payment_verified_at: string | null;
        };
        Insert: {
          id?: string;
          resident_id?: string | null;
          resident_full_name?: string | null;
          resident_address?: string | null;
          resident_contact_number?: string | null;
          resident_account_deleted?: boolean;
          document_type_id: string;
          purpose: string;
          status?: RequestStatus;
          rejection_reason?: string | null;
          pickup_slot_id?: string | null;
          estimated_pickup_date?: string | null;
          processing_days_snapshot?: number;
          required_docs_snapshot?: RequiredDocSpec[] | null;
          custom_form_responses?: CustomFormSubmission[];
          qr_token?: string | null;
          reviewed_by?: string | null;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
          barangay_id?: string | null;
          payment_method?: PaymentMethod;
          payment_timing?: PaymentTiming;
          payment_status?: PaymentStatus;
          payment_amount?: number;
          payment_reference?: string | null;
          payment_proof_path?: string | null;
          payment_notes?: string | null;
          payment_verified_by?: string | null;
          payment_verified_at?: string | null;
        };
        Update: {
          id?: string;
          resident_id?: string | null;
          resident_full_name?: string | null;
          resident_address?: string | null;
          resident_contact_number?: string | null;
          resident_account_deleted?: boolean;
          document_type_id?: string;
          purpose?: string;
          status?: RequestStatus;
          rejection_reason?: string | null;
          pickup_slot_id?: string | null;
          estimated_pickup_date?: string | null;
          processing_days_snapshot?: number;
          required_docs_snapshot?: RequiredDocSpec[] | null;
          custom_form_responses?: CustomFormSubmission[];
          qr_token?: string | null;
          reviewed_by?: string | null;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
          barangay_id?: string | null;
          payment_method?: PaymentMethod;
          payment_timing?: PaymentTiming;
          payment_status?: PaymentStatus;
          payment_amount?: number;
          payment_reference?: string | null;
          payment_proof_path?: string | null;
          payment_notes?: string | null;
          payment_verified_by?: string | null;
          payment_verified_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'requests_resident_id_fkey';
            columns: ['resident_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'requests_document_type_id_fkey';
            columns: ['document_type_id'];
            isOneToOne: false;
            referencedRelation: 'document_types';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'requests_pickup_slot_id_fkey';
            columns: ['pickup_slot_id'];
            isOneToOne: false;
            referencedRelation: 'pickup_slots';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'requests_reviewed_by_fkey';
            columns: ['reviewed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'requests_barangay_id_fkey';
            columns: ['barangay_id'];
            isOneToOne: false;
            referencedRelation: 'barangays';
            referencedColumns: ['id'];
          },
        ];
      };
      request_attachments: {
        Row: {
          id: string;
          request_id: string;
          storage_path: string;
          doc_type: string;
          uploaded_at: string;
        };
        Insert: {
          id?: string;
          request_id: string;
          storage_path: string;
          doc_type: string;
          uploaded_at?: string;
        };
        Update: {
          id?: string;
          request_id?: string;
          storage_path?: string;
          doc_type?: string;
          uploaded_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'request_attachments_request_id_fkey';
            columns: ['request_id'];
            isOneToOne: false;
            referencedRelation: 'requests';
            referencedColumns: ['id'];
          },
        ];
      };
      audit_logs: {
        Row: {
          id: number;
          actor_id: string | null;
          barangay_id: string | null;
          action: string;
          request_id: string | null;
          metadata: Record<string, Json | undefined>;
          created_at: string;
        };
        Insert: {
          id?: never;
          actor_id?: string | null;
          barangay_id?: string | null;
          action: string;
          request_id?: string | null;
          metadata?: Record<string, Json | undefined>;
          created_at?: string;
        };
        Update: {
          id?: never;
          actor_id?: never;
          barangay_id?: never;
          action?: never;
          request_id?: never;
          metadata?: never;
          created_at?: never;
        };
        Relationships: [];
      };
      user_push_tokens: {
        Row: {
          id: string;
          user_id: string;
          expo_push_token: string;
          platform: 'android' | 'ios';
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          expo_push_token: string;
          platform: 'android' | 'ios';
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          expo_push_token?: string;
          platform?: 'android' | 'ios';
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      deleted_account_records: {
        Row: {
          id: string;
          original_user_id: string;
          full_name: string;
          email: string | null;
          address: string;
          contact_number: string;
          role: UserRole;
          barangay_id: string | null;
          barangay_name: string | null;
          city_municipality: string | null;
          province: string | null;
          region: string | null;
          privacy_consent_at: string | null;
          account_created_at: string | null;
          deleted_by: 'self' | 'app_manager';
          retained_requests_count: number;
          purged_attachments_count: number;
          deleted_at: string;
        };
        Insert: {
          id?: string;
          original_user_id: string;
          full_name: string;
          email?: string | null;
          address?: string;
          contact_number?: string;
          role?: UserRole;
          barangay_id?: string | null;
          barangay_name?: string | null;
          city_municipality?: string | null;
          province?: string | null;
          region?: string | null;
          privacy_consent_at?: string | null;
          account_created_at?: string | null;
          deleted_by?: 'self' | 'app_manager';
          retained_requests_count?: number;
          purged_attachments_count?: number;
          deleted_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_staff: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      current_user_barangay_id: {
        Args: Record<PropertyKey, never>;
        Returns: string | null;
      };
      book_pickup_slot: {
        Args: {
          p_request_id: string;
          p_slot_id: string;
        };
        Returns: Database['public']['Tables']['requests']['Row'];
      };
      verify_pickup: {
        Args: {
          p_qr_token: string;
          p_staff_id: string;
        };
        Returns: Database['public']['Tables']['requests']['Row'];
      };
      get_expired_attachment_paths: {
        Args: {
          p_retention_days?: number;
        };
        Returns: {
          attachment_id: string;
          request_id: string;
          storage_path: string;
        }[];
      };
      assign_my_barangay: {
        Args: {
          p_barangay_code: string | null;
          p_barangay_name: string;
          p_city_municipality: string;
          p_province?: string;
          p_region?: string;
        };
        Returns: Database['public']['Tables']['profiles']['Row'];
      };
      set_request_payment_option: {
        Args: {
          p_request_id: string;
          p_method: PaymentMethod;
          p_timing: PaymentTiming;
        };
        Returns: Database['public']['Tables']['requests']['Row'];
      };
      submit_gcash_payment: {
        Args: {
          p_request_id: string;
          p_reference_number: string;
          p_proof_path: string;
        };
        Returns: Database['public']['Tables']['requests']['Row'];
      };
      verify_request_payment: {
        Args: {
          p_request_id: string;
          p_decision: 'verified' | 'rejected';
          p_method?: PaymentMethod | null;
          p_reference?: string | null;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['requests']['Row'];
      };
      complete_oauth_profile: {
        Args: {
          p_full_name: string;
          p_address: string;
          p_contact_number: string;
          p_barangay_code?: string | null;
          p_barangay_name?: string | null;
          p_city_municipality?: string | null;
          p_province?: string | null;
          p_region?: string | null;
          p_privacy_consent_accepted: boolean;
        };
        Returns: Database['public']['Tables']['profiles']['Row'];
      };
    };
    Enums: {
      user_role: UserRole;
      request_status: RequestStatus;
      payment_method: PaymentMethod;
      payment_timing: PaymentTiming;
      payment_status: PaymentStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}

// -----------------------------------------------------------------------------
// Domain aliases
// -----------------------------------------------------------------------------
export type Profile = Database['public']['Tables']['profiles']['Row'];
export type ProfileUpdate = Pick<
  Database['public']['Tables']['profiles']['Update'],
  'full_name' | 'address' | 'contact_number'
>;

export type DocumentType = Database['public']['Tables']['document_types']['Row'];
export type BarangayDocumentConfig =
  Database['public']['Tables']['barangay_document_configs']['Row'];
export type BarangayRequirement = Database['public']['Tables']['barangay_requirements']['Row'];
export type BarangayCustomForm = Database['public']['Tables']['barangay_custom_forms']['Row'];

/** Resolved document definition for a specific barangay (global default + override, or barangay custom). */
export interface EffectiveDocumentType {
  id: string;
  name: string;
  description: string;
  fee: number;
  processingDays: number;
  requiredDocs: RequiredDocSpec[];
  isEnabled: boolean;
  isGlobalDefault: boolean;
  isCustomized: boolean;
  barangayId: string | null;
  globalDefaults?: {
    name: string;
    description: string;
    fee: number;
    processingDays: number;
    requiredDocs: RequiredDocSpec[];
    isActive: boolean;
  };
}

/** Requirement catalog item with the list of document IDs that currently require it. */
export interface BarangayRequirementItem {
  key: string;
  label: string;
  description: string;
  kind: RequirementKind;
  customFormId?: string | null;
  isCustom: boolean;
  id?: string;
  assignedDocumentIds: string[];
}
export type PickupSlot = Database['public']['Tables']['pickup_slots']['Row'];
export type PickupSlotInsert = Pick<
  Database['public']['Tables']['pickup_slots']['Insert'],
  'slot_date' | 'time_window' | 'max_capacity'
>;
export type PickupSlotUpdate = Pick<
  Database['public']['Tables']['pickup_slots']['Update'],
  'slot_date' | 'time_window' | 'max_capacity'
>;

export type Barangay = Database['public']['Tables']['barangays']['Row'];
export type BarangayUpdate = Pick<
  Database['public']['Tables']['barangays']['Update'],
  | 'hall_address'
  | 'hall_latitude'
  | 'hall_longitude'
  | 'google_maps_url'
  | 'gcash_qr_storage_path'
  | 'gcash_account_name'
  | 'gcash_account_number'
>;

export type DocumentRequest = Database['public']['Tables']['requests']['Row'];
export type RequestAttachment = Database['public']['Tables']['request_attachments']['Row'];
export type AuditLog = Database['public']['Tables']['audit_logs']['Row'];
export type UserPushToken = Database['public']['Tables']['user_push_tokens']['Row'];
export type DeletedAccountRecord = Database['public']['Tables']['deleted_account_records']['Row'];

/** Hydrated request row returned by list/detail queries with joined relations. */
export interface RequestWithDetails extends DocumentRequest {
  document_type: Pick<DocumentType, 'id' | 'name' | 'fee' | 'required_docs'> | null;
  pickup_slot: Pick<PickupSlot, 'id' | 'slot_date' | 'time_window' | 'max_capacity' | 'booked_count'> | null;
  resident?: Pick<Profile, 'id' | 'full_name' | 'address' | 'contact_number'> | null;
  reviewer?: Pick<Profile, 'id' | 'full_name'> | null;
  barangay?: Barangay | null;
  attachments?: RequestAttachment[];
}

/** Response returned by Vercel `POST /api/verify-pickup`. */
export interface VerifyPickupResponse {
  ok: true;
  request: DocumentRequest;
  resident: Pick<Profile, 'id' | 'full_name' | 'address' | 'contact_number'>;
  documentType: Pick<DocumentType, 'id' | 'name' | 'fee'>;
  pickupSlot: Pick<PickupSlot, 'id' | 'slot_date' | 'time_window'> | null;
}

/** Request payload accepted by Vercel `POST /api/notify-resident`. */
export interface NotifyResidentPayload {
  requestId: string;
  event: 'reviewing' | 'ready' | 'rejected' | 'completed' | 'slot_reminder';
  message?: string;
}

/** Response returned by Vercel `POST /api/notify-resident`. */
export interface NotifyResidentResponse {
  ok: true;
  requestId: string;
  event: NotifyResidentPayload['event'];
  deliveredVia: 'email_and_push' | 'email' | 'push' | 'in_app_logged';
  emailId?: string;
  pushSentCount?: number;
  auditLogged: true;
}

/** Request payload accepted by Vercel `POST /api/purge-attachments`. */
export interface PurgeAttachmentsPayload {
  retentionDays?: number;
  dryRun?: boolean;
}

/** Response returned by Vercel `POST /api/purge-attachments`. */
export interface PurgeAttachmentsResponse {
  ok: true;
  retentionDays: number;
  dryRun: boolean;
  matchedCount: number;
  purgedCount: number;
  failedCount: number;
  affectedRequestCount: number;
  hasMore: boolean;
  auditLogged: boolean;
  triggeredBy: 'cron_secret' | 'admin' | 'app_manager';
}

/** Request payload accepted by Vercel `POST /api/delete-account`. */
export interface DeleteAccountPayload {
  confirmation: 'DELETE';
}

/** Response returned by Vercel `POST /api/delete-account`. */
export interface DeleteAccountResponse {
  ok: true;
  deletedRequestsCount: number;
  retainedRequestsCount?: number;
  deletedAttachmentsCount: number;
  auditLogged: boolean;
}

/** Request payload accepted by Vercel `POST /api/request-barangay-admin`. */
export interface BarangayAdminRequestPayload {
  psgcCode?: string | null;
  barangayName: string;
  cityMunicipality: string;
  province?: string;
  region?: string;
  hallAddress: string;
  googleMapsUrl?: string | null;
  applicantName: string;
  applicantPosition: string;
  applicantEmail: string;
  contactNumber: string;
  notes?: string | null;
}

/** Response returned by Vercel `POST /api/request-barangay-admin`. */
export interface BarangayAdminRequestResponse {
  ok: true;
  requestId: string | null;
  deliveredVia: 'email' | 'recorded_only';
}

export type BarangayAdminRequestRow =
  Database['public']['Tables']['barangay_admin_requests']['Row'];

/** Privacy-minimized user record visible to the App Manager (no address/phone/IDs). */
export interface ManagerUserRecord {
  id: string;
  fullName: string;
  email: string | null;
  emailConfirmed: boolean;
  role: UserRole;
  barangayId: string | null;
  barangayName: string | null;
  cityMunicipality: string | null;
  createdAt: string;
  privacyConsentAt: string | null;
  isSelf: boolean;
}

/** Privacy-minimized barangay record visible to the App Manager (no private financial numbers). */
export interface ManagerBarangaySummary {
  id: string;
  psgcCode: string | null;
  name: string;
  cityMunicipality: string;
  province: string;
  region: string;
  hallAddress: string;
  googleMapsUrl: string | null;
  isActive: boolean;
  hasGcashQr: boolean;
  gcashAccountName: string | null;
  createdAt: string;
}

export interface ManagerOverviewMetrics {
  totalUsers: number;
  residentCount: number;
  staffCount: number;
  adminCount: number;
  totalBarangays: number;
  activeBarangays: number;
  pendingAdminRequests: number;
  requestCounts: {
    total: number;
    pending: number;
    reviewing: number;
    ready: number;
    completed: number;
    rejected: number;
  };
}

export interface ManagerDailyBucket {
  date: string;
  requests: number;
  registrations: number;
}

export interface ManagerDocumentTypeStat {
  id: string;
  name: string;
  fee: number;
  count: number;
  completedCount: number;
  verifiedRevenue: number;
}

export interface ManagerBarangayStat {
  id: string;
  name: string;
  cityMunicipality: string;
  isActive: boolean;
  userCount: number;
  requestCount: number;
  completedCount: number;
}

export interface ManagerAnalyticsSummary {
  deletedAccountsCount: number;
  emailConfirmedUsers: number;
  completionRatePct: number;
  rejectionRatePct: number;
  verifiedRevenueTotal: number;
  paymentMethods: {
    cash: number;
    gcash: number;
  };
  paymentStatuses: {
    unpaid: number;
    submitted: number;
    verified: number;
    rejected: number;
    waived: number;
  };
  adminRequestsByStatus: {
    pending: number;
    approved: number;
    rejected: number;
  };
  dailyTrend14d: ManagerDailyBucket[];
  documentTypeStats: ManagerDocumentTypeStat[];
  topBarangays: ManagerBarangayStat[];
}

export interface ManagerAuditEntry {
  id: number;
  action: string;
  createdAt: string;
  hasActor: boolean;
  metadata: Record<string, Json | undefined>;
}

/** Response returned by Vercel `GET /api/app-manager`. */
export interface AppManagerDashboardResponse {
  ok: true;
  generatedAt: string;
  metrics: ManagerOverviewMetrics;
  analytics?: ManagerAnalyticsSummary;
  users: ManagerUserRecord[];
  adminRequests: BarangayAdminRequestRow[];
  barangays: ManagerBarangaySummary[];
  documentTypes: DocumentType[];
  auditLogs: ManagerAuditEntry[];
}

/** Discriminated union of actions accepted by Vercel `POST /api/app-manager`. */
export type AppManagerActionPayload =
  | { action: 'update_user_role'; userId: string; role: UserRole }
  | { action: 'assign_user_barangay'; userId: string; barangayId: string | null }
  | { action: 'delete_user'; userId: string; confirmation: 'DELETE' }
  | {
      action: 'review_admin_request';
      requestId: string;
      decision: 'approved' | 'rejected';
      promoteApplicant?: boolean;
      notes?: string;
    }
  | { action: 'toggle_barangay'; barangayId: string; isActive: boolean }
  | {
      action: 'create_document_type';
      name: string;
      description?: string;
      fee: number;
      processingDays: number;
      isActive?: boolean;
      requiredDocs: RequiredDocSpec[];
    }
  | {
      action: 'update_document_type';
      documentTypeId: string;
      fee: number;
      isActive: boolean;
      description?: string;
      processingDays?: number;
      requiredDocs?: RequiredDocSpec[];
    }
  | { action: 'run_retention_purge'; dryRun?: boolean; retentionDays?: number };

/** Response returned by Vercel `POST /api/app-manager`. */
export interface AppManagerActionResponse {
  ok: true;
  action: AppManagerActionPayload['action'];
  message: string;
  promotedUser?: boolean;
  accountCreated?: boolean;
  emailedCredentials?: boolean;
  temporaryPasswordFallback?: string;
  purgeResult?: PurgeAttachmentsResponse;
  deletedRequestsCount?: number;
  deletedAttachmentsCount?: number;
}

/** Supported third-party OAuth identity providers. */
export type OAuthProvider = 'google';

/** Payload sent to Vercel `POST /api/bot-challenge` to verify Cloudflare Turnstile. */
export interface BotVerifyPayload {
  turnstileToken: string;
  honeypot?: string;
}

/** Proof token returned by Vercel `POST /api/bot-challenge`. */
export interface BotVerifyResponse {
  ok: true;
  verifiedToken: string;
  expiresAt: string;
}

/** Standard error response returned by Vercel `/api/*` endpoints. */
export interface ApiErrorResponse {
  ok: false;
  code: string;
  error: string;
}
