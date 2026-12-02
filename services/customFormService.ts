import { validatePhilippinePhoneNumber } from '@/constants/phone';
import type {
  Barangay,
  BarangayCustomForm,
  CustomFormField,
  CustomFormFieldAnswer,
  CustomFormFieldType,
  CustomFormPlacementMode,
  CustomFormStepPosition,
  CustomFormSubmission,
  EffectiveDocumentType,
  Profile,
  ResidentProfileFieldKey,
} from '@/types/database';

import { appendAuditLog } from './auditService';
import { getSupabaseClient, ServiceError, toServiceError } from './supabase';

export type CustomFormAnswerValue = string | string[] | boolean | null | undefined;
export type CustomFormAnswersMap = Record<string, CustomFormAnswerValue>;

export interface BarangayCustomFormsSnapshot {
  forms: BarangayCustomForm[];
  migrationPending: boolean;
}

export interface SaveBarangayCustomFormInput {
  id?: string;
  barangayId: string;
  title: string;
  description?: string;
  placementMode: CustomFormPlacementMode;
  stepPosition?: CustomFormStepPosition;
  targetDocumentIds: string[];
  includeStandardRequirements?: boolean;
  fields: CustomFormField[];
  isActive?: boolean;
  sortOrder?: number;
}

export interface MatchedCustomForms {
  replacingForm: BarangayCustomForm | null;
  inlineRequirementForms: BarangayCustomForm[];
  afterDocumentForms: BarangayCustomForm[];
  afterPurposeForms: BarangayCustomForm[];
  afterRequirementsForms: BarangayCustomForm[];
  beforeReviewStepForms: BarangayCustomForm[];
  beforeSubmitInlineForms: BarangayCustomForm[];
}

export type ResidentAutoFillValues = Record<ResidentProfileFieldKey, string>;

export interface ResidentProfileFieldMeta {
  key: ResidentProfileFieldKey;
  label: string;
  shortLabel: string;
  description: string;
  icon:
    | 'person'
    | 'phone'
    | 'email'
    | 'home'
    | 'location-city'
    | 'map'
    | 'public';
  sampleValue: string;
  multiline?: boolean;
  isPhone?: boolean;
}

export const RESIDENT_PROFILE_FIELDS: readonly ResidentProfileFieldMeta[] = [
  {
    key: 'full_name',
    label: 'Resident Full Name',
    shortLabel: 'Full Name',
    description: 'Fetches the signed-in resident’s registered full name',
    icon: 'person',
    sampleValue: 'Juan Dela Cruz',
  },
  {
    key: 'contact_number',
    label: 'Resident Contact Number',
    shortLabel: 'Contact Number',
    description: 'Fetches the resident’s registered mobile number',
    icon: 'phone',
    sampleValue: '09178246109',
    isPhone: true,
  },
  {
    key: 'email',
    label: 'Resident Email Address',
    shortLabel: 'Email Address',
    description: 'Fetches the resident’s registered account email',
    icon: 'email',
    sampleValue: 'juan.delacruz@example.com',
  },
  {
    key: 'address',
    label: 'Complete Residential Address',
    shortLabel: 'Complete Address',
    description: 'Fetches the resident’s house/street and barangay address',
    icon: 'home',
    sampleValue: '123 Mabini St., Purok 2',
    multiline: true,
  },
  {
    key: 'barangay_name',
    label: 'Barangay',
    shortLabel: 'Barangay',
    description: 'Fetches the resident’s registered Barangay name',
    icon: 'location-city',
    sampleValue: 'Barangay San Isidro',
  },
  {
    key: 'city_municipality',
    label: 'City / Municipality',
    shortLabel: 'City / Municipality',
    description: 'Fetches the resident’s registered City or Municipality',
    icon: 'location-city',
    sampleValue: 'Quezon City',
  },
  {
    key: 'province',
    label: 'Province',
    shortLabel: 'Province',
    description: 'Fetches the resident’s registered Province',
    icon: 'map',
    sampleValue: 'Metro Manila',
  },
  {
    key: 'region',
    label: 'Region',
    shortLabel: 'Region',
    description: 'Fetches the resident’s registered Philippine Region',
    icon: 'public',
    sampleValue: 'National Capital Region (NCR)',
  },
] as const;

const VALID_RESIDENT_PROFILE_KEYS = new Set<string>(
  RESIDENT_PROFILE_FIELDS.map((item) => item.key)
);

export function getResidentProfileFieldMeta(
  key: ResidentProfileFieldKey | null | undefined
): ResidentProfileFieldMeta | null {
  if (!key) return null;
  return RESIDENT_PROFILE_FIELDS.find((item) => item.key === key) ?? null;
}

export function isAutoFillCompatibleFieldType(type: CustomFormFieldType): boolean {
  return (
    type === 'resident_info' ||
    type === 'short_text' ||
    type === 'long_text' ||
    type === 'phone'
  );
}

export interface CustomFormElementMeta {
  type: CustomFormFieldType;
  label: string;
  shortLabel: string;
  description: string;
  icon:
    | 'person'
    | 'short-text'
    | 'notes'
    | 'pin'
    | 'calendar-today'
    | 'phone'
    | 'radio-button-checked'
    | 'check-box'
    | 'arrow-drop-down-circle'
    | 'rule'
    | 'title';
  hasOptions: boolean;
  isDisplayOnly?: boolean;
}

export const CUSTOM_FORM_ELEMENT_PALETTE: readonly CustomFormElementMeta[] = [
  {
    type: 'resident_info',
    label: 'Resident Info (Auto-Fill)',
    shortLabel: 'Resident Info',
    description: 'Auto-fetches resident name, phone, email, or address from their profile',
    icon: 'person',
    hasOptions: false,
  },
  {
    type: 'short_text',
    label: 'Short Answer',
    shortLabel: 'Short Text',
    description: 'One-line answer (e.g. Business Name, Guardian)',
    icon: 'short-text',
    hasOptions: false,
  },
  {
    type: 'long_text',
    label: 'Long Answer',
    shortLabel: 'Paragraph',
    description: 'Multi-line box for explanations or remarks',
    icon: 'notes',
    hasOptions: false,
  },
  {
    type: 'number',
    label: 'Number',
    shortLabel: 'Number',
    description: 'Numbers only (e.g. Years of Stay, Age)',
    icon: 'pin',
    hasOptions: false,
  },
  {
    type: 'date',
    label: 'Date',
    shortLabel: 'Date',
    description: 'Calendar date (e.g. Birthdate, Event Date)',
    icon: 'calendar-today',
    hasOptions: false,
  },
  {
    type: 'phone',
    label: 'Phone Number',
    shortLabel: 'Phone',
    description: 'Mobile or emergency contact number',
    icon: 'phone',
    hasOptions: false,
  },
  {
    type: 'single_choice',
    label: 'Pick One (Buttons)',
    shortLabel: 'Pick One',
    description: 'Large radio buttons — choose one answer',
    icon: 'radio-button-checked',
    hasOptions: true,
  },
  {
    type: 'multi_choice',
    label: 'Checkboxes (Pick Many)',
    shortLabel: 'Checkboxes',
    description: 'Tick one or more boxes that apply',
    icon: 'check-box',
    hasOptions: true,
  },
  {
    type: 'dropdown',
    label: 'Dropdown Menu',
    shortLabel: 'Dropdown',
    description: 'Compact menu to select one option',
    icon: 'arrow-drop-down-circle',
    hasOptions: true,
  },
  {
    type: 'yes_no',
    label: 'Yes or No',
    shortLabel: 'Yes / No',
    description: 'Big easy-to-tap Yes and No buttons',
    icon: 'rule',
    hasOptions: false,
  },
  {
    type: 'section_header',
    label: 'Section Heading / Note',
    shortLabel: 'Heading',
    description: 'Title or instructions text (no answer required)',
    icon: 'title',
    hasOptions: false,
    isDisplayOnly: true,
  },
] as const;

export interface CustomFormStarterTemplate {
  key: string;
  name: string;
  summary: string;
  placementMode: CustomFormPlacementMode;
  fields: Omit<CustomFormField, 'id'>[];
}

export const CUSTOM_FORM_TEMPLATES: readonly CustomFormStarterTemplate[] = [
  {
    key: 'business_details',
    name: 'Business Permit Details',
    summary: 'Attached as a requirement to collect business name, type, location, and ownership.',
    placementMode: 'via_requirement',
    fields: [
      {
        type: 'section_header',
        label: 'Business Information',
        helpText: 'Please provide your business details as registered in our barangay.',
        required: false,
      },
      {
        type: 'short_text',
        label: 'Business Name',
        placeholder: 'Example: Maria Sari-Sari Store',
        required: true,
      },
      {
        type: 'single_choice',
        label: 'Type of Application',
        options: ['New Business', 'Annual Renewal'],
        required: true,
      },
      {
        type: 'short_text',
        label: 'Business Address / Purok',
        placeholder: 'House/Stall No., Street, Purok',
        required: true,
      },
      {
        type: 'yes_no',
        label: 'Do you own the business property?',
        helpText: 'Select No if you are renting or leasing the space.',
        required: true,
      },
    ],
  },
  {
    key: 'indigency_survey',
    name: 'Indigency / Assistance Info',
    summary: 'Simple elderly-friendly questions for medical, educational, or senior citizen aid.',
    placementMode: 'extra_step',
    fields: [
      {
        type: 'single_choice',
        label: 'Type of Assistance Needed',
        options: [
          'Medical / Hospital Assistance',
          'Educational / Scholarship Aid',
          'Senior Citizen / PWD Support',
          'Burial / Financial Assistance',
        ],
        required: true,
      },
      {
        type: 'short_text',
        label: 'Name of Beneficiary (if requesting for a family member)',
        placeholder: 'Leave blank if for yourself',
        required: false,
      },
      {
        type: 'number',
        label: 'Number of Dependents in Household',
        placeholder: 'Example: 3',
        required: true,
      },
      {
        type: 'yes_no',
        label: 'Are you a Senior Citizen or PWD?',
        required: true,
      },
      {
        type: 'long_text',
        label: 'Additional Details or Remarks',
        placeholder: 'Optional note for the Barangay Captain or Secretary',
        required: false,
      },
    ],
  },
  {
    key: 'residency_verification',
    name: 'Residency Verification Form',
    summary: 'Captures years of stay, purok/sitio, and emergency contact details via requirement.',
    placementMode: 'via_requirement',
    fields: [
      {
        type: 'number',
        label: 'How many years have you lived in this barangay?',
        placeholder: 'Example: 5',
        required: true,
      },
      {
        type: 'short_text',
        label: 'Purok / Sitio / Zone',
        placeholder: 'Example: Purok 3',
        required: true,
      },
      {
        type: 'single_choice',
        label: 'Housing Status',
        options: ['Homeowner', 'Renter / Tenant', 'Living with Relatives'],
        required: true,
      },
      {
        type: 'phone',
        label: 'Emergency Contact Number',
        placeholder: '09178246109',
        required: false,
      },
    ],
  },
  {
    key: 'resident_profile_declaration',
    name: 'Resident Profile & Declaration',
    summary:
      'Automatically fetches the resident’s name, phone, and address from their profile, plus a quick confirmation.',
    placementMode: 'via_requirement',
    fields: [
      {
        type: 'section_header',
        label: 'Applicant Information (Auto-Filled)',
        helpText:
          'Your details below are loaded automatically from your DocuDash resident profile. Please double-check them.',
        required: false,
      },
      {
        type: 'resident_info',
        label: 'Resident Full Name',
        helpText: 'Automatically fetched from your resident profile.',
        autoFillSource: 'full_name',
        autoFillReadOnly: true,
        required: true,
      },
      {
        type: 'resident_info',
        label: 'Resident Contact Number',
        helpText: 'Automatically fetched from your resident profile.',
        autoFillSource: 'contact_number',
        autoFillReadOnly: false,
        required: true,
      },
      {
        type: 'resident_info',
        label: 'Complete Residential Address',
        helpText: 'Automatically fetched from your resident profile.',
        autoFillSource: 'address',
        autoFillReadOnly: false,
        required: true,
      },
      {
        type: 'yes_no',
        label: 'I confirm that my resident information above is true and up to date.',
        required: true,
      },
    ],
  },
];

let fieldSequence = 0;

export function generateCustomFieldId(): string {
  fieldSequence += 1;
  return `fld_${Date.now().toString(36)}_${fieldSequence.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function getElementMeta(type: CustomFormFieldType): CustomFormElementMeta {
  return (
    CUSTOM_FORM_ELEMENT_PALETTE.find((item) => item.type === type) ??
    CUSTOM_FORM_ELEMENT_PALETTE[0]!
  );
}

/** Creates an auto-filled Resident Profile Info field for the specified attribute. */
export function createResidentInfoField(
  source: ResidentProfileFieldKey = 'full_name',
  readOnly = true
): CustomFormField {
  const meta = getResidentProfileFieldMeta(source) ?? RESIDENT_PROFILE_FIELDS[0]!;
  return {
    id: generateCustomFieldId(),
    type: 'resident_info',
    label: meta.label,
    helpText: readOnly
      ? 'Automatically fetched from your DocuDash resident profile.'
      : 'Pre-filled from your resident profile. You may update this if needed.',
    placeholder: meta.sampleValue,
    required: true,
    autoFillSource: meta.key,
    autoFillReadOnly: readOnly,
  };
}

/** Creates a 3-field quick bundle (Full Name, Contact Number, Complete Address). */
export function createBasicResidentInfoBundle(readOnly = true): CustomFormField[] {
  return [
    createResidentInfoField('full_name', readOnly),
    createResidentInfoField('contact_number', readOnly),
    createResidentInfoField('address', readOnly),
  ];
}

/** Creates a friendly pre-filled form element ready to customize on the canvas. */
export function createDefaultField(
  type: CustomFormFieldType,
  autoFillSource?: ResidentProfileFieldKey
): CustomFormField {
  const id = generateCustomFieldId();
  switch (type) {
    case 'resident_info':
      return createResidentInfoField(autoFillSource ?? 'full_name', true);
    case 'short_text':
      return {
        id,
        type,
        label: 'Short Answer Question',
        placeholder: 'Type your answer here',
        helpText: '',
        required: true,
      };
    case 'long_text':
      return {
        id,
        type,
        label: 'Detailed Information',
        placeholder: 'Write your full explanation here',
        helpText: '',
        required: false,
      };
    case 'number':
      return {
        id,
        type,
        label: 'Number Question',
        placeholder: 'Example: 1',
        helpText: '',
        required: true,
      };
    case 'date':
      return {
        id,
        type,
        label: 'Date',
        placeholder: 'YYYY-MM-DD (e.g. 1965-08-15)',
        helpText: 'Enter Year-Month-Day',
        required: true,
      };
    case 'phone':
      return {
        id,
        type,
        label: 'Contact / Emergency Number',
        placeholder: '09178246109',
        helpText: 'Digits and optional + only',
        required: false,
      };
    case 'single_choice':
      return {
        id,
        type,
        label: 'Choose One Option',
        helpText: '',
        required: true,
        options: ['Option 1', 'Option 2'],
      };
    case 'multi_choice':
      return {
        id,
        type,
        label: 'Select All That Apply',
        helpText: '',
        required: false,
        options: ['Choice A', 'Choice B'],
      };
    case 'dropdown':
      return {
        id,
        type,
        label: 'Select From List',
        helpText: '',
        required: true,
        options: ['First Choice', 'Second Choice'],
      };
    case 'yes_no':
      return {
        id,
        type,
        label: 'Yes or No Question',
        helpText: '',
        required: true,
      };
    case 'section_header':
      return {
        id,
        type,
        label: 'Section Heading',
        helpText: 'Add clear, simple instructions for your residents here.',
        required: false,
      };
  }
}

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; message?: unknown };
  const code = typeof record.code === 'string' ? record.code : '';
  const msg = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('barangay_custom_forms') && (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}

function normalizeFields(raw: unknown): CustomFormField[] {
  if (!Array.isArray(raw)) return [];
  const validTypes = new Set<string>(CUSTOM_FORM_ELEMENT_PALETTE.map((e) => e.type));
  const out: CustomFormField[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const type = typeof rec.type === 'string' && validTypes.has(rec.type)
      ? (rec.type as CustomFormFieldType)
      : 'short_text';
    const label = typeof rec.label === 'string' ? rec.label.trim() : '';
    if (!label) continue;
    const id =
      typeof rec.id === 'string' && rec.id.trim().length > 0
        ? rec.id.trim()
        : generateCustomFieldId();
    const meta = getElementMeta(type);
    const options = meta.hasOptions
      ? (Array.isArray(rec.options)
          ? rec.options
              .map((opt) => (typeof opt === 'string' ? opt.trim() : ''))
              .filter(Boolean)
          : [])
      : undefined;

    const rawAutoFill =
      typeof rec.autoFillSource === 'string' && VALID_RESIDENT_PROFILE_KEYS.has(rec.autoFillSource)
        ? (rec.autoFillSource as ResidentProfileFieldKey)
        : null;
    const effectiveAutoFill: ResidentProfileFieldKey | null =
      type === 'resident_info'
        ? (rawAutoFill ?? 'full_name')
        : isAutoFillCompatibleFieldType(type)
          ? rawAutoFill
          : null;
    const autoFillReadOnly =
      effectiveAutoFill !== null ? Boolean(rec.autoFillReadOnly) : undefined;

    out.push({
      id,
      type,
      label: label.slice(0, 160),
      helpText: typeof rec.helpText === 'string' ? rec.helpText.trim().slice(0, 300) : '',
      placeholder:
        typeof rec.placeholder === 'string' ? rec.placeholder.trim().slice(0, 140) : '',
      required: meta.isDisplayOnly ? false : Boolean(rec.required),
      ...(meta.hasOptions ? { options: options && options.length > 0 ? options : ['Option 1'] } : {}),
      ...(effectiveAutoFill !== null
        ? {
            autoFillSource: effectiveAutoFill,
            autoFillReadOnly: Boolean(autoFillReadOnly),
          }
        : {}),
    });
  }
  return out;
}

function normalizeFormRow(row: BarangayCustomForm): BarangayCustomForm {
  return {
    ...row,
    target_document_ids: Array.isArray(row.target_document_ids) ? row.target_document_ids : [],
    fields: normalizeFields(row.fields),
  };
}

/** Loads all custom forms owned exclusively by the specified barangay (Admin view). */
export async function listBarangayCustomForms(
  barangayId: string
): Promise<BarangayCustomFormsSnapshot> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('barangay_custom_forms')
    .select('*')
    .eq('barangay_id', barangayId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    if (isMissingTableError(error)) {
      return { forms: [], migrationPending: true };
    }
    throw toServiceError(error, 'Unable to load barangay custom forms.');
  }

  return {
    forms: (data ?? []).map(normalizeFormRow),
    migrationPending: false,
  };
}

/** Loads ONLY active custom forms exclusive to the resident's assigned barangay. */
export async function listActiveCustomFormsForResident(
  barangayId: string | null | undefined
): Promise<BarangayCustomForm[]> {
  if (!barangayId) return [];
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('barangay_custom_forms')
    .select('*')
    .eq('barangay_id', barangayId)
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    if (isMissingTableError(error)) {
      return [];
    }
    throw toServiceError(error, 'Unable to load custom barangay forms.');
  }

  return (data ?? []).map(normalizeFormRow);
}

/** Creates or updates a barangay-exclusive custom form and records an audit entry. */
export async function saveBarangayCustomForm(
  input: SaveBarangayCustomFormInput
): Promise<BarangayCustomForm> {
  const title = input.title.trim();
  if (title.length < 2 || title.length > 120) {
    throw new ServiceError('Form title must be between 2 and 120 characters.', {
      code: 'invalid_form_title',
    });
  }

  const description = (input.description ?? '').trim();
  if (description.length > 500) {
    throw new ServiceError('Form instructions must be 500 characters or fewer.', {
      code: 'invalid_form_description',
    });
  }

  const sanitizedFields = normalizeFields(input.fields);
  const answerableCount = sanitizedFields.filter((f) => f.type !== 'section_header').length;
  if (answerableCount === 0) {
    throw new ServiceError(
      'Please add at least one question or input element to your form before saving.',
      { code: 'empty_custom_form' }
    );
  }

  for (const field of sanitizedFields) {
    const meta = getElementMeta(field.type);
    if (meta.hasOptions && (!field.options || field.options.length < 1)) {
      throw new ServiceError(
        `Add at least one option for "${field.label}" before saving.`,
        { code: 'missing_field_options' }
      );
    }
  }

  const supabase = getSupabaseClient();
  const payload = {
    barangay_id: input.barangayId,
    title,
    description,
    placement_mode: input.placementMode,
    step_position:
      input.stepPosition ??
      (input.placementMode === 'via_requirement' ? 'inline_requirements' : 'after_document'),
    target_document_ids: input.placementMode === 'via_requirement' ? [] : input.targetDocumentIds,
    include_standard_requirements: Boolean(input.includeStandardRequirements),
    fields: sanitizedFields,
    is_active: input.isActive ?? true,
    sort_order: input.sortOrder ?? 0,
  };

  let saved: BarangayCustomForm;
  if (input.id) {
    const { data, error } = await supabase
      .from('barangay_custom_forms')
      .update(payload)
      .eq('id', input.id)
      .eq('barangay_id', input.barangayId)
      .select('*')
      .single();

    if (error) {
      throw toServiceError(error, 'Unable to update custom form.');
    }
    saved = normalizeFormRow(data);
  } else {
    const { data, error } = await supabase
      .from('barangay_custom_forms')
      .insert(payload)
      .select('*')
      .single();

    if (error) {
      throw toServiceError(error, 'Unable to save custom form.');
    }
    saved = normalizeFormRow(data);
  }

  await appendAuditLog({
    action: 'custom_form_updated',
    metadata: {
      barangay_id: input.barangayId,
      form_id: saved.id,
      form_title: saved.title,
      placement_mode: saved.placement_mode,
      field_count: saved.fields.length,
      is_active: saved.is_active,
      operation: input.id ? 'updated' : 'created',
    },
  }).catch(() => {});

  return saved;
}

/** Quickly toggles whether a barangay custom form is visible to residents. */
export async function toggleBarangayCustomFormActive(
  formId: string,
  barangayId: string,
  isActive: boolean,
  title: string
): Promise<BarangayCustomForm> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('barangay_custom_forms')
    .update({ is_active: isActive })
    .eq('id', formId)
    .eq('barangay_id', barangayId)
    .select('*')
    .single();

  if (error) {
    throw toServiceError(error, 'Unable to update custom form status.');
  }

  await appendAuditLog({
    action: 'custom_form_updated',
    metadata: {
      barangay_id: barangayId,
      form_id: formId,
      form_title: title,
      is_active: isActive,
      operation: isActive ? 'activated' : 'paused',
    },
  }).catch(() => {});

  return normalizeFormRow(data);
}

/** Permanently deletes a barangay custom form (submitted request snapshots remain preserved). */
export async function deleteBarangayCustomForm(
  formId: string,
  barangayId: string,
  title: string
): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('barangay_custom_forms')
    .delete()
    .eq('id', formId)
    .eq('barangay_id', barangayId);

  if (error) {
    throw toServiceError(error, 'Unable to delete custom form.');
  }

  await appendAuditLog({
    action: 'custom_form_updated',
    metadata: {
      barangay_id: barangayId,
      form_id: formId,
      form_title: title,
      operation: 'deleted',
    },
  }).catch(() => {});
}

/** Subscribes to live Realtime changes on this barangay's custom forms. */
export function subscribeToBarangayCustomForms(
  barangayId: string | null | undefined,
  onChange: () => void
): () => void {
  if (!barangayId) return () => {};
  const supabase = getSupabaseClient();
  const channel = supabase
    .channel(`barangay-custom-forms-${barangayId}-${Date.now()}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'barangay_custom_forms',
        filter: `barangay_id=eq.${barangayId}`,
      },
      () => onChange()
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Resolves all active barangay custom forms applicable to the selected document:
 * 1. Forms linked directly via `requiredDocs` entries with `kind === 'custom_form'`.
 * 2. Forms configured as global/targeted `extra_step`, `before_submit`, `replace_form`,
 *    or legacy `after_document`.
 * Deduplicates by `form.id` so a form never renders twice in the same request.
 */
export function getMatchingCustomFormsForDocument(
  forms: BarangayCustomForm[],
  selectedDoc: EffectiveDocumentType | null
): MatchedCustomForms {
  const activeForms = forms.filter((f) => f.is_active);
  const byId = new Map<string, BarangayCustomForm>();
  for (const f of activeForms) {
    byId.set(f.id, f);
  }

  const requirementLinkedFormIds = new Set<string>();
  const requirementOrderedForms: BarangayCustomForm[] = [];

  for (const req of selectedDoc?.requiredDocs ?? []) {
    if (req.kind === 'custom_form' && req.customFormId) {
      const linked = byId.get(req.customFormId);
      if (linked && !requirementLinkedFormIds.has(linked.id)) {
        requirementLinkedFormIds.add(linked.id);
        requirementOrderedForms.push(linked);
      }
    }
  }

  const documentId = selectedDoc?.id ?? null;
  const directMatchingForms = activeForms.filter((form) => {
    if (form.placement_mode === 'via_requirement') return false;
    if (form.target_document_ids.length === 0) return true;
    return Boolean(documentId && form.target_document_ids.includes(documentId));
  });

  // Merge requirement-linked + direct-targeted forms without duplicates
  const seen = new Set<string>();
  const combined: BarangayCustomForm[] = [];
  for (const form of [...requirementOrderedForms, ...directMatchingForms]) {
    if (seen.has(form.id)) continue;
    seen.add(form.id);
    combined.push(form);
  }

  const replacingForm = combined.find((f) => f.placement_mode === 'replace_form') ?? null;
  const inlineRequirementForms: BarangayCustomForm[] = [];
  const afterDocumentForms: BarangayCustomForm[] = [];
  const afterPurposeForms: BarangayCustomForm[] = [];
  const afterRequirementsForms: BarangayCustomForm[] = [];
  const beforeReviewStepForms: BarangayCustomForm[] = [];
  const beforeSubmitInlineForms: BarangayCustomForm[] = [];

  for (const form of combined) {
    if (replacingForm && form.id === replacingForm.id) continue;

    const isLinkedViaRequirement = requirementLinkedFormIds.has(form.id);

    if (form.placement_mode === 'before_submit') {
      beforeSubmitInlineForms.push(form);
      continue;
    }

    if (form.placement_mode === 'via_requirement' || isLinkedViaRequirement) {
      if (form.step_position === 'after_document') {
        afterDocumentForms.push(form);
      } else if (form.step_position === 'after_purpose') {
        afterPurposeForms.push(form);
      } else if (form.step_position === 'after_requirements') {
        afterRequirementsForms.push(form);
      } else if (form.step_position === 'before_review') {
        beforeReviewStepForms.push(form);
      } else {
        inlineRequirementForms.push(form);
      }
      continue;
    }

    if (form.placement_mode === 'after_document') {
      afterDocumentForms.push(form);
      continue;
    }

    if (form.placement_mode === 'extra_step') {
      if (form.step_position === 'after_purpose') {
        afterPurposeForms.push(form);
      } else if (form.step_position === 'after_requirements') {
        afterRequirementsForms.push(form);
      } else if (form.step_position === 'before_review') {
        beforeReviewStepForms.push(form);
      } else {
        afterDocumentForms.push(form);
      }
    }
  }

  return {
    replacingForm,
    inlineRequirementForms,
    afterDocumentForms,
    afterPurposeForms,
    afterRequirementsForms,
    beforeReviewStepForms,
    beforeSubmitInlineForms,
  };
}

/** Resolves the signed-in resident's live profile values for auto-filled custom form fields. */
export function resolveResidentAutoFillValues(
  profile: Profile | null | undefined,
  email?: string | null,
  barangay?: Partial<Pick<Barangay, 'name' | 'city_municipality' | 'province' | 'region'>> | null
): ResidentAutoFillValues {
  return {
    full_name: profile?.full_name?.trim() ?? '',
    contact_number: profile?.contact_number?.trim() ?? '',
    email: email?.trim() ?? '',
    address: profile?.address?.trim() ?? '',
    barangay_name: profile?.barangay_name?.trim() || barangay?.name?.trim() || '',
    city_municipality:
      profile?.city_municipality?.trim() || barangay?.city_municipality?.trim() || '',
    province: profile?.province?.trim() || barangay?.province?.trim() || '',
    region: profile?.region?.trim() || barangay?.region?.trim() || '',
  };
}

/** Builds realistic sample resident values for the Barangay Admin Form Builder Live Preview. */
export function buildPreviewResidentAutoFillValues(
  barangay?: {
    name?: string | null;
    cityMunicipality?: string | null;
    province?: string | null;
    region?: string | null;
  } | null
): ResidentAutoFillValues {
  const barangayName = barangay?.name?.trim() || 'Barangay San Isidro';
  const city = barangay?.cityMunicipality?.trim() || 'Quezon City';
  const province = barangay?.province?.trim() || 'Metro Manila';
  const region = barangay?.region?.trim() || 'National Capital Region (NCR)';
  return {
    full_name: 'Juan Dela Cruz',
    contact_number: '09178246109',
    email: 'juan.delacruz@example.com',
    address: `123 Mabini St., ${barangayName}, ${city}`,
    barangay_name: barangayName,
    city_municipality: city,
    province,
    region,
  };
}

/**
 * Purely derives the effective answers map by combining user edits with fetched
 * resident profile values (locked fields always stay synced when a value is on file).
 */
export function getEffectiveCustomFormAnswers(
  fields: readonly CustomFormField[],
  rawAnswers: CustomFormAnswersMap,
  residentValues?: ResidentAutoFillValues | null
): CustomFormAnswersMap {
  if (!residentValues) return rawAnswers;
  const merged: CustomFormAnswersMap = { ...rawAnswers };
  for (const field of fields) {
    if (!field.autoFillSource) continue;
    const fetched = residentValues[field.autoFillSource] ?? '';
    if (field.autoFillReadOnly && fetched.length > 0) {
      merged[field.id] = fetched;
    } else if (merged[field.id] === undefined && fetched.length > 0) {
      merged[field.id] = fetched;
    }
  }
  return merged;
}

/** Validates resident answers for a single custom form and returns a plain-language error or null. */
export function validateCustomFormAnswers(
  form: BarangayCustomForm,
  answers: CustomFormAnswersMap,
  residentValues?: ResidentAutoFillValues | null
): string | null {
  const effectiveAnswers = getEffectiveCustomFormAnswers(form.fields, answers, residentValues);

  for (const field of form.fields) {
    if (field.type === 'section_header') continue;
    const raw = effectiveAnswers[field.id];

    if (field.type === 'yes_no') {
      if (field.required && typeof raw !== 'boolean') {
        return `Please tap Yes or No for "${field.label}".`;
      }
      continue;
    }

    if (field.type === 'multi_choice') {
      const list = Array.isArray(raw) ? raw : [];
      if (field.required && list.length === 0) {
        return `Please choose at least one option for "${field.label}".`;
      }
      continue;
    }

    const str = typeof raw === 'string' ? raw.trim() : '';
    if (field.required && str.length === 0) {
      return `Please complete "${field.label}" before continuing.`;
    }

    const isPhoneField =
      field.type === 'phone' ||
      (field.type === 'resident_info' && field.autoFillSource === 'contact_number');
    if (str.length > 0 && isPhoneField) {
      const check = validatePhilippinePhoneNumber(str);
      if (!check.ok) {
        return `"${field.label}": ${check.error}`;
      }
    }

    if (str.length > 0 && field.type === 'number') {
      if (!/^-?\d+(\.\d+)?$/.test(str)) {
        return `Please enter numbers only for "${field.label}".`;
      }
    }

    if (str.length > 0 && field.type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        return `Please enter "${field.label}" in YYYY-MM-DD format (for example, 1985-06-20).`;
      }
    }
  }

  return null;
}

/** Builds an immutable snapshot object to save on `requests.custom_form_responses`. */
export function buildCustomFormSubmission(
  form: BarangayCustomForm,
  answers: CustomFormAnswersMap,
  residentValues?: ResidentAutoFillValues | null
): CustomFormSubmission {
  const effectiveAnswers = getEffectiveCustomFormAnswers(form.fields, answers, residentValues);
  const fieldAnswers: CustomFormFieldAnswer[] = [];
  for (const field of form.fields) {
    if (field.type === 'section_header') continue;
    const raw = effectiveAnswers[field.id];
    let normalizedValue: string | string[] | boolean | null = null;
    if (field.type === 'yes_no') {
      normalizedValue = typeof raw === 'boolean' ? raw : null;
    } else if (field.type === 'multi_choice') {
      normalizedValue = Array.isArray(raw) ? raw : [];
    } else {
      const str = typeof raw === 'string' ? raw.trim() : '';
      normalizedValue = str.length > 0 ? str : null;
    }
    fieldAnswers.push({
      fieldId: field.id,
      label: field.label,
      type: field.type,
      value: normalizedValue,
    });
  }

  return {
    formId: form.id,
    formTitle: form.title,
    placementMode: form.placement_mode,
    answers: fieldAnswers,
  };
}

/** Formats any single custom form answer into a clean human-readable string. */
export function formatCustomFormAnswerValue(answer: CustomFormFieldAnswer): string {
  if (answer.value === null || answer.value === undefined) {
    return 'Not answered';
  }
  if (typeof answer.value === 'boolean') {
    return answer.value ? 'Yes' : 'No';
  }
  if (Array.isArray(answer.value)) {
    return answer.value.length > 0 ? answer.value.join(', ') : 'None selected';
  }
  return answer.value.trim() || 'Not answered';
}

/**
 * When a barangay custom form replaces the standard Purpose step, derives a clean
 * 3–500 character summary for `requests.purpose` so queue previews & DB checks stay valid.
 */
export function deriveFallbackPurposeFromSubmissions(
  submissions: CustomFormSubmission[],
  replacingFormTitle: string
): string {
  for (const sub of submissions) {
    for (const ans of sub.answers) {
      if (typeof ans.value === 'string' && ans.value.trim().length >= 3) {
        const candidate = `${ans.label}: ${ans.value.trim()}`;
        return candidate.slice(0, 480);
      }
      if (Array.isArray(ans.value) && ans.value.length > 0) {
        const candidate = `${ans.label}: ${ans.value.join(', ')}`;
        return candidate.slice(0, 480);
      }
    }
  }
  const fallback = `Submitted via ${replacingFormTitle.trim() || 'Barangay Custom Form'}`;
  return fallback.slice(0, 480);
}
