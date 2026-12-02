import { slugifyRequirementKey } from '@/constants/format';
import type {
  BarangayDocumentConfig,
  BarangayRequirement,
  BarangayRequirementItem,
  DocumentType,
  EffectiveDocumentType,
  RequiredDocSpec,
  RequirementKind,
} from '@/types/database';

import { appendAuditLog } from './auditService';
import { getSupabaseClient, ServiceError, toServiceError } from './supabase';

export interface BarangayCatalogSnapshot {
  documents: EffectiveDocumentType[];
  requirements: BarangayRequirementItem[];
  migrationPending: boolean;
}

function isMissingSchemaObjectError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === '42P01' || code === '42703' || code === 'PGRST204' || code === 'PGRST205';
}

export function normalizeRequirementKind(raw: unknown): RequirementKind {
  if (raw === 'note' || raw === 'custom_form' || raw === 'attachment') {
    return raw;
  }
  return 'attachment';
}

function normalizeRequiredDocs(raw: unknown): RequiredDocSpec[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const list: RequiredDocSpec[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<RequiredDocSpec> & {
      requirement_kind?: unknown;
      custom_form_id?: unknown;
    };
    const key = typeof obj.key === 'string' ? obj.key.trim() : '';
    const label = typeof obj.label === 'string' ? obj.label.trim() : '';
    if (!key || !label || seen.has(key)) continue;
    seen.add(key);
    const kind = normalizeRequirementKind(obj.kind ?? obj.requirement_kind);
    const rawFormId =
      typeof obj.customFormId === 'string'
        ? obj.customFormId.trim()
        : typeof obj.custom_form_id === 'string'
          ? obj.custom_form_id.trim()
          : '';
    list.push({
      key,
      label,
      description: typeof obj.description === 'string' ? obj.description.trim() : '',
      kind,
      ...(kind === 'custom_form' && rawFormId ? { customFormId: rawFormId } : {}),
    });
  }
  return list;
}

/**
 * Loads the resolved document catalogue and requirement-to-document mapping
 * exclusively for `barangayId` (combining App Manager global defaults,
 * per-barangay overrides in `barangay_document_configs`, barangay-custom
 * `document_types`, and custom `barangay_requirements`).
 */
export async function getBarangayCatalog(
  barangayId: string | null | undefined
): Promise<BarangayCatalogSnapshot> {
  const supabase = getSupabaseClient();
  let migrationPending = false;

  const { data: docRows, error: docError } = await supabase
    .from('document_types')
    .select('*')
    .order('name', { ascending: true });

  if (docError) {
    throw toServiceError(docError, 'Unable to load document catalogue.');
  }

  let configs: BarangayDocumentConfig[] = [];
  let customRequirements: BarangayRequirement[] = [];

  if (barangayId) {
    const [cfgRes, reqRes] = await Promise.all([
      supabase
        .from('barangay_document_configs')
        .select('*')
        .eq('barangay_id', barangayId),
      supabase
        .from('barangay_requirements')
        .select('*')
        .eq('barangay_id', barangayId)
        .order('label', { ascending: true }),
    ]);

    if (cfgRes.error) {
      if (isMissingSchemaObjectError(cfgRes.error)) {
        migrationPending = true;
      } else {
        throw toServiceError(cfgRes.error, 'Unable to load barangay document settings.');
      }
    } else {
      configs = cfgRes.data ?? [];
    }

    if (reqRes.error) {
      if (isMissingSchemaObjectError(reqRes.error)) {
        migrationPending = true;
      } else {
        throw toServiceError(reqRes.error, 'Unable to load barangay requirements.');
      }
    } else {
      customRequirements = reqRes.data ?? [];
    }
  }

  const configByDocId = new Map<string, BarangayDocumentConfig>();
  for (const cfg of configs) {
    configByDocId.set(cfg.document_type_id, cfg);
  }

  const allDocs = (docRows ?? []) as DocumentType[];
  const documents: EffectiveDocumentType[] = [];

  for (const dt of allDocs) {
    const isGlobalDefault = !dt.barangay_id;

    // Exclude global types that the App Manager disabled globally, and exclude
    // any barangay-custom types that don't belong to this barangay.
    if (isGlobalDefault && !dt.is_active) continue;
    if (!isGlobalDefault && dt.barangay_id !== barangayId) continue;

    const baseRequiredDocs = normalizeRequiredDocs(dt.required_docs);
    const baseProcessingDays =
      typeof dt.processing_days === 'number' && Number.isFinite(dt.processing_days)
        ? dt.processing_days
        : 1;

    if (isGlobalDefault) {
      const cfg = configByDocId.get(dt.id);
      const effectiveName = cfg?.custom_name?.trim() || dt.name;
      const effectiveDescription =
        cfg?.custom_description !== null && cfg?.custom_description !== undefined
          ? cfg.custom_description
          : dt.description;
      const effectiveFee =
        cfg?.fee !== null && cfg?.fee !== undefined ? Number(cfg.fee) : Number(dt.fee);
      const effectiveProcessingDays =
        cfg?.processing_days !== null && cfg?.processing_days !== undefined
          ? cfg.processing_days
          : baseProcessingDays;
      const effectiveRequiredDocs =
        cfg?.required_docs !== null && cfg?.required_docs !== undefined
          ? normalizeRequiredDocs(cfg.required_docs)
          : baseRequiredDocs;

      documents.push({
        id: dt.id,
        name: effectiveName,
        description: effectiveDescription,
        fee: effectiveFee,
        processingDays: effectiveProcessingDays,
        requiredDocs: effectiveRequiredDocs,
        isEnabled: cfg ? cfg.is_enabled : dt.is_active,
        isGlobalDefault: true,
        isCustomized: Boolean(cfg),
        barangayId: null,
        globalDefaults: {
          name: dt.name,
          description: dt.description,
          fee: Number(dt.fee),
          processingDays: baseProcessingDays,
          requiredDocs: baseRequiredDocs,
          isActive: dt.is_active,
        },
      });
    } else {
      documents.push({
        id: dt.id,
        name: dt.name,
        description: dt.description,
        fee: Number(dt.fee),
        processingDays: baseProcessingDays,
        requiredDocs: baseRequiredDocs,
        isEnabled: dt.is_active,
        isGlobalDefault: false,
        isCustomized: true,
        barangayId: dt.barangay_id,
      });
    }
  }

  documents.sort((a, b) => a.name.localeCompare(b.name));

  // Build unified requirement catalog (standard defaults + barangay custom/overridden requirements)
  const reqMap = new Map<string, BarangayRequirementItem>();
  const builtinKeys = new Set<string>();

  for (const dt of allDocs) {
    if (dt.barangay_id && dt.barangay_id !== barangayId) continue;
    for (const spec of normalizeRequiredDocs(dt.required_docs)) {
      if (!dt.barangay_id) {
        builtinKeys.add(spec.key);
      }
      if (!reqMap.has(spec.key)) {
        reqMap.set(spec.key, {
          key: spec.key,
          label: spec.label,
          description: spec.description,
          kind: normalizeRequirementKind(spec.kind),
          customFormId: spec.customFormId ?? null,
          isCustom: false,
          assignedDocumentIds: [],
        });
      }
    }
  }

  const customReqByKey = new Map<string, BarangayRequirement>();
  for (const custom of customRequirements) {
    customReqByKey.set(custom.key, custom);
    const kind = normalizeRequirementKind(custom.requirement_kind);
    reqMap.set(custom.key, {
      id: custom.id,
      key: custom.key,
      label: custom.label,
      description: custom.description,
      kind,
      customFormId: kind === 'custom_form' ? (custom.custom_form_id ?? null) : null,
      isCustom: !builtinKeys.has(custom.key),
      assignedDocumentIds: [],
    });
  }

  for (const doc of documents) {
    // Keep each document's requiredDocs synced with any barangay-level requirement edits
    doc.requiredDocs = doc.requiredDocs.map((spec) => {
      const override = customReqByKey.get(spec.key);
      if (!override) return spec;
      const kind = normalizeRequirementKind(override.requirement_kind);
      return {
        key: spec.key,
        label: override.label,
        description: override.description,
        kind,
        ...(kind === 'custom_form' && override.custom_form_id
          ? { customFormId: override.custom_form_id }
          : {}),
      };
    });

    for (const spec of doc.requiredDocs) {
      let item = reqMap.get(spec.key);
      if (!item) {
        item = {
          key: spec.key,
          label: spec.label,
          description: spec.description,
          kind: normalizeRequirementKind(spec.kind),
          customFormId: spec.customFormId ?? null,
          isCustom: false,
          assignedDocumentIds: [],
        };
        reqMap.set(spec.key, item);
      }
      if (!item.assignedDocumentIds.includes(doc.id)) {
        item.assignedDocumentIds.push(doc.id);
      }
    }
  }

  const requirements = Array.from(reqMap.values()).sort((a, b) => {
    if (a.key === 'valid_id' && b.key !== 'valid_id') return -1;
    if (b.key === 'valid_id' && a.key !== 'valid_id') return 1;
    if (a.isCustom !== b.isCustom) return a.isCustom ? -1 : 1;
    return a.label.localeCompare(b.label);
  });

  return { documents, requirements, migrationPending };
}

/**
 * Returns only the enabled/active documents for a resident's barangay,
 * complete with customized fees, processing times, and required documents.
 */
export async function listAvailableDocumentsForResident(
  barangayId: string | null | undefined
): Promise<EffectiveDocumentType[]> {
  const snapshot = await getBarangayCatalog(barangayId);
  return snapshot.documents.filter((doc) => doc.isEnabled);
}

export interface SaveBarangayDocumentUpdates {
  isEnabled?: boolean;
  name?: string;
  description?: string;
  fee?: number;
  processingDays?: number;
  requiredDocs?: RequiredDocSpec[];
}

/**
 * Saves per-barangay document customization (upserts `barangay_document_configs`
 * for global defaults, or updates `document_types` for barangay-custom docs).
 */
export async function saveBarangayDocumentConfig(
  barangayId: string,
  doc: EffectiveDocumentType,
  updates: SaveBarangayDocumentUpdates,
  options: { skipAudit?: boolean } = {}
): Promise<void> {
  if (!barangayId) {
    throw new ServiceError('Please link your barangay office before customizing documents.', {
      code: 'barangay_required',
    });
  }

  const nextEnabled = updates.isEnabled ?? doc.isEnabled;
  const nextName = (updates.name ?? doc.name).trim();
  const nextDescription = (updates.description ?? doc.description).trim().slice(0, 600);
  const nextFee = updates.fee ?? doc.fee;
  const nextProcessingDays = updates.processingDays ?? doc.processingDays;
  const nextRequiredDocs = normalizeRequiredDocs(updates.requiredDocs ?? doc.requiredDocs);

  if (nextName.length < 3 || nextName.length > 120) {
    throw new ServiceError('Document name must be between 3 and 120 characters.', {
      code: 'invalid_name',
    });
  }
  if (!Number.isFinite(nextFee) || nextFee < 0 || nextFee > 100000) {
    throw new ServiceError('Fee must be between PHP 0 and PHP 100,000.', {
      code: 'invalid_fee',
    });
  }
  if (
    !Number.isInteger(nextProcessingDays) ||
    nextProcessingDays < 0 ||
    nextProcessingDays > 60
  ) {
    throw new ServiceError('Estimated processing time must be between 0 and 60 working days.', {
      code: 'invalid_processing_days',
    });
  }

  const roundedFee = Math.round(nextFee * 100) / 100;
  const supabase = getSupabaseClient();

  if (doc.isGlobalDefault) {
    const { error } = await supabase.from('barangay_document_configs').upsert(
      {
        barangay_id: barangayId,
        document_type_id: doc.id,
        is_enabled: nextEnabled,
        custom_name: nextName === doc.globalDefaults?.name ? null : nextName,
        custom_description: nextDescription,
        fee: roundedFee,
        processing_days: nextProcessingDays,
        required_docs: nextRequiredDocs,
      },
      { onConflict: 'barangay_id,document_type_id' }
    );

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        throw new ServiceError(
          'Database migration 010_barangay_document_customization.sql must be applied in Supabase before saving barangay customizations.',
          { code: 'migration_required' }
        );
      }
      throw toServiceError(error, 'Unable to save barangay document settings.');
    }
  } else {
    const { error } = await supabase
      .from('document_types')
      .update({
        name: nextName,
        description: nextDescription,
        fee: roundedFee,
        processing_days: nextProcessingDays,
        required_docs: nextRequiredDocs,
        is_active: nextEnabled,
      })
      .eq('id', doc.id)
      .eq('barangay_id', barangayId);

    if (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ServiceError('Another document in your barangay already uses this name.', {
          code: 'duplicate_name',
        });
      }
      throw toServiceError(error, 'Unable to update custom barangay document.');
    }
  }

  if (!options.skipAudit) {
    await appendAuditLog({
      action: 'document_catalog_updated',
      barangayId,
      metadata: {
        barangay_id: barangayId,
        document_type_id: doc.id,
        document_name: nextName,
        is_enabled: nextEnabled,
        fee: roundedFee,
        processing_days: nextProcessingDays,
      },
    }).catch(() => {});
  }
}

/**
 * Reverts a global default document type back to the App Manager's defaults for this barangay.
 */
export async function resetBarangayDocumentOverride(
  barangayId: string,
  doc: EffectiveDocumentType
): Promise<void> {
  if (!doc.isGlobalDefault) return;
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('barangay_document_configs')
    .delete()
    .eq('barangay_id', barangayId)
    .eq('document_type_id', doc.id);

  if (error) {
    throw toServiceError(error, 'Unable to reset document to platform defaults.');
  }

  await appendAuditLog({
    action: 'document_catalog_updated',
    barangayId,
    metadata: {
      barangay_id: barangayId,
      document_type_id: doc.id,
      reset_to_default: true,
    },
  }).catch(() => {});
}

/**
 * Creates a brand-new barangay-exclusive document type (visible only to
 * residents and staff of `barangayId`).
 */
export async function createBarangayDocumentType(
  barangayId: string,
  input: {
    name: string;
    description?: string;
    fee: number;
    processingDays: number;
    requiredDocs: RequiredDocSpec[];
  }
): Promise<DocumentType> {
  if (!barangayId) {
    throw new ServiceError('Please link your barangay office first.', {
      code: 'barangay_required',
    });
  }

  const name = input.name.trim();
  const description = (input.description ?? '').trim().slice(0, 600);
  if (name.length < 3 || name.length > 120) {
    throw new ServiceError('Document name must be between 3 and 120 characters.', {
      code: 'invalid_name',
    });
  }
  if (!Number.isFinite(input.fee) || input.fee < 0 || input.fee > 100000) {
    throw new ServiceError('Fee must be between PHP 0 and PHP 100,000.', {
      code: 'invalid_fee',
    });
  }
  if (
    !Number.isInteger(input.processingDays) ||
    input.processingDays < 0 ||
    input.processingDays > 60
  ) {
    throw new ServiceError('Estimated processing time must be between 0 and 60 working days.', {
      code: 'invalid_processing_days',
    });
  }

  const roundedFee = Math.round(input.fee * 100) / 100;
  const requiredDocs = normalizeRequiredDocs(input.requiredDocs);
  const supabase = getSupabaseClient();

  const { data, error } = await supabase
    .from('document_types')
    .insert({
      barangay_id: barangayId,
      name,
      description,
      fee: roundedFee,
      processing_days: input.processingDays,
      required_docs: requiredDocs,
      is_active: true,
    })
    .select('*')
    .single();

  if (error || !data) {
    if (isMissingSchemaObjectError(error)) {
      throw new ServiceError(
        'Database migration 010_barangay_document_customization.sql must be applied in Supabase before creating barangay document types.',
        { code: 'migration_required' }
      );
    }
    if ((error as { code?: string } | null)?.code === '23505') {
      throw new ServiceError('A document with this name already exists in your barangay.', {
        code: 'duplicate_name',
      });
    }
    throw toServiceError(error, 'Unable to create custom barangay document type.');
  }

  await appendAuditLog({
    action: 'document_catalog_updated',
    barangayId,
    metadata: {
      barangay_id: barangayId,
      document_type_id: data.id,
      document_name: data.name,
      created_custom_document: true,
      fee: roundedFee,
      processing_days: input.processingDays,
    },
  }).catch(() => {});

  return data;
}

/**
 * Deletes a barangay-custom document type if unused, or hides it (`is_active = false`)
 * if historical resident requests already reference it.
 */
export async function deleteBarangayDocumentType(
  barangayId: string,
  doc: EffectiveDocumentType
): Promise<{ archivedInstead: boolean }> {
  if (doc.isGlobalDefault) {
    throw new ServiceError(
      'Platform default documents cannot be deleted — toggle them off instead.',
      { code: 'cannot_delete_default' }
    );
  }

  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('document_types')
    .delete()
    .eq('id', doc.id)
    .eq('barangay_id', barangayId);

  if (error) {
    if ((error as { code?: string }).code === '23503') {
      await saveBarangayDocumentConfig(barangayId, doc, { isEnabled: false });
      return { archivedInstead: true };
    }
    throw toServiceError(error, 'Unable to delete barangay document type.');
  }

  await appendAuditLog({
    action: 'document_catalog_updated',
    barangayId,
    metadata: {
      barangay_id: barangayId,
      document_type_id: doc.id,
      document_name: doc.name,
      deleted_custom_document: true,
    },
  }).catch(() => {});

  return { archivedInstead: false };
}

/**
 * Adds a new custom requirement to `barangay_requirements` (file attachment,
 * requirement note, or linked custom barangay form) and assigns it to any
 * selected documents in that barangay.
 */
export async function addBarangayRequirement(
  barangayId: string,
  input: {
    label: string;
    description?: string;
    kind?: RequirementKind;
    customFormId?: string | null;
    assignToDocumentIds: string[];
  },
  allDocuments: EffectiveDocumentType[]
): Promise<BarangayRequirement> {
  if (!barangayId) {
    throw new ServiceError('Please link your barangay office first.', {
      code: 'barangay_required',
    });
  }

  const label = input.label.trim();
  const description = (input.description ?? '').trim().slice(0, 400);
  const kind: RequirementKind = normalizeRequirementKind(input.kind);
  const customFormId = kind === 'custom_form' ? (input.customFormId?.trim() || null) : null;

  if (label.length < 2 || label.length > 120) {
    throw new ServiceError('Requirement name must be between 2 and 120 characters.', {
      code: 'invalid_requirement_label',
    });
  }
  if (kind === 'note' && description.length < 3) {
    throw new ServiceError('Please write the requirement note / instruction for residents.', {
      code: 'invalid_requirement_note',
    });
  }
  if (kind === 'custom_form' && !customFormId) {
    throw new ServiceError('Please select a custom barangay form to link to this requirement.', {
      code: 'custom_form_required',
    });
  }

  const key = slugifyRequirementKey(label);
  const supabase = getSupabaseClient();

  const { data, error } = await supabase
    .from('barangay_requirements')
    .insert({
      barangay_id: barangayId,
      key,
      label,
      description,
      requirement_kind: kind,
      custom_form_id: customFormId,
    })
    .select('*')
    .single();

  if (error || !data) {
    if (isMissingSchemaObjectError(error)) {
      throw new ServiceError(
        'Database migration 011_barangay_custom_forms.sql must be applied in Supabase before adding custom requirement types.',
        { code: 'migration_required' }
      );
    }
    if ((error as { code?: string } | null)?.code === '23505') {
      throw new ServiceError('A requirement with this name already exists for your barangay.', {
        code: 'duplicate_requirement',
      });
    }
    throw toServiceError(error, 'Unable to add custom requirement.');
  }

  const selectedIds = new Set(input.assignToDocumentIds);
  const spec: RequiredDocSpec = {
    key: data.key,
    label: data.label,
    description: data.description,
    kind,
    ...(customFormId ? { customFormId } : {}),
  };

  for (const doc of allDocuments) {
    if (!selectedIds.has(doc.id)) continue;
    if (doc.requiredDocs.some((r) => r.key === spec.key)) continue;
    await saveBarangayDocumentConfig(
      barangayId,
      doc,
      { requiredDocs: [...doc.requiredDocs, spec] },
      { skipAudit: true }
    );
  }

  await appendAuditLog({
    action: 'requirement_catalog_updated',
    barangayId,
    metadata: {
      barangay_id: barangayId,
      requirement_key: data.key,
      requirement_label: data.label,
      requirement_kind: kind,
      custom_form_id: customFormId,
      assigned_documents_count: selectedIds.size,
      operation: 'added',
    },
  }).catch(() => {});

  return data;
}

/**
 * Edits any requirement (custom or barangay-local override of a built-in
 * requirement) — updating its name, instructions, type (attachment/note/form),
 * linked custom form, and which documents require it.
 */
export async function updateBarangayRequirement(
  barangayId: string,
  existing: BarangayRequirementItem,
  input: {
    label: string;
    description?: string;
    kind: RequirementKind;
    customFormId?: string | null;
    assignToDocumentIds: string[];
  },
  allDocuments: EffectiveDocumentType[]
): Promise<BarangayRequirement> {
  if (!barangayId) {
    throw new ServiceError('Please link your barangay office first.', {
      code: 'barangay_required',
    });
  }

  const label = input.label.trim();
  const description = (input.description ?? '').trim().slice(0, 400);
  const kind: RequirementKind = normalizeRequirementKind(input.kind);
  const customFormId = kind === 'custom_form' ? (input.customFormId?.trim() || null) : null;

  if (label.length < 2 || label.length > 120) {
    throw new ServiceError('Requirement name must be between 2 and 120 characters.', {
      code: 'invalid_requirement_label',
    });
  }
  if (kind === 'note' && description.length < 3) {
    throw new ServiceError('Please write the requirement note / instruction for residents.', {
      code: 'invalid_requirement_note',
    });
  }
  if (kind === 'custom_form' && !customFormId) {
    throw new ServiceError('Please select a custom barangay form to link to this requirement.', {
      code: 'custom_form_required',
    });
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('barangay_requirements')
    .upsert(
      {
        barangay_id: barangayId,
        key: existing.key,
        label,
        description,
        requirement_kind: kind,
        custom_form_id: customFormId,
      },
      { onConflict: 'barangay_id,key' }
    )
    .select('*')
    .single();

  if (error || !data) {
    if (isMissingSchemaObjectError(error)) {
      throw new ServiceError(
        'Database migration 011_barangay_custom_forms.sql must be applied in Supabase before editing requirement types.',
        { code: 'migration_required' }
      );
    }
    throw toServiceError(error, 'Unable to update requirement.');
  }

  const selectedIds = new Set(input.assignToDocumentIds);
  const updatedSpec: RequiredDocSpec = {
    key: existing.key,
    label,
    description,
    kind,
    ...(customFormId ? { customFormId } : {}),
  };

  for (const doc of allDocuments) {
    const currentlyHas = doc.requiredDocs.some((r) => r.key === existing.key);
    const shouldHave = selectedIds.has(doc.id);

    if (shouldHave) {
      const nextDocs = currentlyHas
        ? doc.requiredDocs.map((r) => (r.key === existing.key ? updatedSpec : r))
        : [...doc.requiredDocs, updatedSpec];
      await saveBarangayDocumentConfig(
        barangayId,
        doc,
        { requiredDocs: nextDocs },
        { skipAudit: true }
      );
    } else if (currentlyHas) {
      await saveBarangayDocumentConfig(
        barangayId,
        doc,
        { requiredDocs: doc.requiredDocs.filter((r) => r.key !== existing.key) },
        { skipAudit: true }
      );
    }
  }

  await appendAuditLog({
    action: 'requirement_catalog_updated',
    barangayId,
    metadata: {
      barangay_id: barangayId,
      requirement_key: existing.key,
      requirement_label: label,
      requirement_kind: kind,
      custom_form_id: customFormId,
      assigned_documents_count: selectedIds.size,
      operation: 'updated',
    },
  }).catch(() => {});

  return data;
}

/**
 * Syncs a `via_requirement` custom form with its linked entry in `barangay_requirements`
 * and updates document assignments in one atomic helper called from the Form Builder.
 */
export async function syncCustomFormRequirementBinding(
  barangayId: string,
  form: { id: string; title: string; description: string },
  assignToDocumentIds: string[],
  allDocuments: EffectiveDocumentType[]
): Promise<void> {
  const supabase = getSupabaseClient();

  const { data: existingRows } = await supabase
    .from('barangay_requirements')
    .select('*')
    .eq('barangay_id', barangayId)
    .eq('custom_form_id', form.id)
    .limit(1);

  const existingRow = existingRows?.[0] as BarangayRequirement | undefined;
  const reqKey = existingRow?.key ?? `form_${slugifyRequirementKey(form.title).slice(0, 48)}`;
  const label = form.title.trim().slice(0, 120);
  const description = form.description.trim().slice(0, 400);

  const { error } = await supabase
    .from('barangay_requirements')
    .upsert(
      {
        barangay_id: barangayId,
        key: reqKey,
        label,
        description,
        requirement_kind: 'custom_form',
        custom_form_id: form.id,
      },
      { onConflict: 'barangay_id,key' }
    );

  if (error) {
    if (isMissingSchemaObjectError(error)) return;
    throw toServiceError(error, 'Unable to link custom form to barangay requirements.');
  }

  const selectedIds = new Set(assignToDocumentIds);
  const spec: RequiredDocSpec = {
    key: reqKey,
    label,
    description,
    kind: 'custom_form',
    customFormId: form.id,
  };

  for (const doc of allDocuments) {
    const currentlyHas = doc.requiredDocs.some(
      (r) => r.key === reqKey || (r.kind === 'custom_form' && r.customFormId === form.id)
    );
    const shouldHave = selectedIds.has(doc.id);

    if (shouldHave) {
      const nextDocs = currentlyHas
        ? doc.requiredDocs.map((r) =>
            r.key === reqKey || (r.kind === 'custom_form' && r.customFormId === form.id) ? spec : r
          )
        : [...doc.requiredDocs, spec];
      await saveBarangayDocumentConfig(
        barangayId,
        doc,
        { requiredDocs: nextDocs },
        { skipAudit: true }
      );
    } else if (currentlyHas) {
      await saveBarangayDocumentConfig(
        barangayId,
        doc,
        {
          requiredDocs: doc.requiredDocs.filter(
            (r) => r.key !== reqKey && !(r.kind === 'custom_form' && r.customFormId === form.id)
          ),
        },
        { skipAudit: true }
      );
    }
  }
}

/**
 * Unlinks and removes any `barangay_requirements` rows connected to a custom form
 * (used when deleting a custom form or switching it away from requirement-based binding).
 */
export async function unlinkCustomFormFromRequirements(
  barangayId: string,
  customFormId: string,
  allDocuments: EffectiveDocumentType[]
): Promise<void> {
  const supabase = getSupabaseClient();
  const { data: linkedRows } = await supabase
    .from('barangay_requirements')
    .select('id, key')
    .eq('barangay_id', barangayId)
    .eq('custom_form_id', customFormId);

  const linkedKeys = new Set((linkedRows ?? []).map((row) => row.key));

  for (const doc of allDocuments) {
    const hasLinked = doc.requiredDocs.some(
      (r) => linkedKeys.has(r.key) || (r.kind === 'custom_form' && r.customFormId === customFormId)
    );
    if (!hasLinked) continue;
    await saveBarangayDocumentConfig(
      barangayId,
      doc,
      {
        requiredDocs: doc.requiredDocs.filter(
          (r) =>
            !linkedKeys.has(r.key) &&
            !(r.kind === 'custom_form' && r.customFormId === customFormId)
        ),
      },
      { skipAudit: true }
    );
  }

  if (linkedRows && linkedRows.length > 0) {
    await supabase
      .from('barangay_requirements')
      .delete()
      .eq('barangay_id', barangayId)
      .eq('custom_form_id', customFormId);
  }
}

/**
 * Checks or unchecks a requirement for a single document within `barangayId`.
 */
export async function toggleRequirementForDocument(
  barangayId: string,
  requirement: Pick<
    BarangayRequirementItem,
    'key' | 'label' | 'description' | 'kind' | 'customFormId'
  >,
  doc: EffectiveDocumentType,
  checked: boolean
): Promise<void> {
  const exists = doc.requiredDocs.some((item) => item.key === requirement.key);
  if (checked === exists) return;

  const kind = normalizeRequirementKind(requirement.kind);
  const nextDocs: RequiredDocSpec[] = checked
    ? [
        ...doc.requiredDocs,
        {
          key: requirement.key,
          label: requirement.label,
          description: requirement.description,
          kind,
          ...(kind === 'custom_form' && requirement.customFormId
            ? { customFormId: requirement.customFormId }
            : {}),
        },
      ]
    : doc.requiredDocs.filter((item) => item.key !== requirement.key);

  await saveBarangayDocumentConfig(
    barangayId,
    doc,
    { requiredDocs: nextDocs },
    { skipAudit: true }
  );

  await appendAuditLog({
    action: 'requirement_catalog_updated',
    barangayId,
    metadata: {
      barangay_id: barangayId,
      requirement_key: requirement.key,
      document_type_id: doc.id,
      document_name: doc.name,
      required: checked,
    },
  }).catch(() => {});
}

/**
 * Deletes a custom barangay requirement and removes it from all documents in that barangay.
 */
export async function deleteBarangayRequirement(
  barangayId: string,
  requirement: BarangayRequirementItem,
  allDocuments: EffectiveDocumentType[]
): Promise<void> {
  if (!requirement.isCustom || !requirement.id) {
    throw new ServiceError(
      'Built-in requirements cannot be deleted — uncheck all documents to stop requiring them.',
      { code: 'cannot_delete_builtin' }
    );
  }

  for (const doc of allDocuments) {
    if (!doc.requiredDocs.some((r) => r.key === requirement.key)) continue;
    await saveBarangayDocumentConfig(
      barangayId,
      doc,
      { requiredDocs: doc.requiredDocs.filter((r) => r.key !== requirement.key) },
      { skipAudit: true }
    );
  }

  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('barangay_requirements')
    .delete()
    .eq('id', requirement.id)
    .eq('barangay_id', barangayId);

  if (error) {
    throw toServiceError(error, 'Unable to delete custom requirement.');
  }

  await appendAuditLog({
    action: 'requirement_catalog_updated',
    barangayId,
    metadata: {
      barangay_id: barangayId,
      requirement_key: requirement.key,
      requirement_label: requirement.label,
      operation: 'deleted',
    },
  }).catch(() => {});
}

/**
 * Subscribes to live changes in document types, per-barangay document configs,
 * and per-barangay requirements so both residents and barangay admins see updates immediately.
 */
export function subscribeToBarangayCatalog(
  barangayId: string | null | undefined,
  onChange: () => void
): () => void {
  const supabase = getSupabaseClient();
  let channel = supabase
    .channel(`barangay-catalog-${barangayId ?? 'global'}-${Date.now()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'document_types' },
      () => onChange()
    );

  if (barangayId) {
    channel = channel
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'barangay_document_configs',
          filter: `barangay_id=eq.${barangayId}`,
        },
        () => onChange()
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'barangay_requirements',
          filter: `barangay_id=eq.${barangayId}`,
        },
        () => onChange()
      );
  }

  channel.subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
