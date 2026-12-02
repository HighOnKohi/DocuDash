import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { LiveStatusPill } from '@/components/AnalyticsCharts';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { CustomFormRenderer } from '@/components/CustomFormRenderer';
import { FLOATING_NAV_CLEARANCE } from '@/components/FloatingPillNavBar';
import { FormBuilderWorkspace } from '@/components/FormBuilderWorkspace';
import {
  getNestedGlassTileStyle,
  GlassModal,
  GlassSurface,
  useGlassCanvasStyle,
} from '@/components/GlassSurface';
import { FadeSlideIn, StepTransitionView } from '@/components/MotionPrimitives';
import { Banner, EmptyState, LoadingState } from '@/components/StateView';
import { StepProgressBar, type StepProgressItem } from '@/components/StepProgressBar';
import { formatCustomFormPlacementLabel } from '@/constants/format';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useLiveSync } from '@/hooks/useLiveSync';
import {
  getBarangayCatalog,
  subscribeToBarangayCatalog,
  syncCustomFormRequirementBinding,
  unlinkCustomFormFromRequirements,
} from '@/services/barangayCatalogService';
import {
  buildPreviewResidentAutoFillValues,
  CUSTOM_FORM_TEMPLATES,
  deleteBarangayCustomForm,
  generateCustomFieldId,
  listBarangayCustomForms,
  saveBarangayCustomForm,
  subscribeToBarangayCustomForms,
  toggleBarangayCustomFormActive,
  type CustomFormAnswersMap,
  type CustomFormStarterTemplate,
} from '@/services/customFormService';
import { toServiceError } from '@/services/supabase';
import type {
  BarangayCustomForm,
  CustomFormField,
  CustomFormPlacementMode,
  CustomFormStepPosition,
  EffectiveDocumentType,
} from '@/types/database';

const BUILDER_STEPS: readonly StepProgressItem[] = [
  { key: 'setup', label: 'Form Name & Placement', shortLabel: 'Placement' },
  { key: 'design', label: 'Drag & Drop Elements', shortLabel: 'Build Form' },
  { key: 'preview', label: 'Preview & Publish', shortLabel: 'Preview' },
];

interface PlacementOption {
  mode: CustomFormPlacementMode;
  title: string;
  description: string;
  icon: 'checklist' | 'linear-scale' | 'fact-check' | 'swap-horiz';
}

const PLACEMENT_OPTIONS: readonly PlacementOption[] = [
  {
    mode: 'via_requirement',
    title: 'Attach via Document Requirements (Recommended)',
    description:
      'Connects directly to your barangay’s Requirements Matrix. Any document where this requirement is ticked will automatically attach this custom form for residents.',
    icon: 'checklist',
  },
  {
    mode: 'extra_step',
    title: 'Append as an Extra Process Step',
    description:
      'Adds this form as its own numbered step inside the resident request wizard. Choose exactly where in the process it appears.',
    icon: 'linear-scale',
  },
  {
    mode: 'before_submit',
    title: 'Append Before Final Submission',
    description:
      'Displays on the final Review & Submit page right before the resident taps Submit (great for declarations, confirmations, or extra notes).',
    icon: 'fact-check',
  },
  {
    mode: 'replace_form',
    title: 'Replace the Standard Request Form',
    description:
      'Replaces the standard Purpose & Requirements steps with this custom form for your chosen document(s) or all documents. Payment & automatic pickup date remain intact.',
    icon: 'swap-horiz',
  },
];

const REQUIREMENT_DISPLAY_POSITIONS: readonly {
  value: CustomFormStepPosition;
  label: string;
  hint: string;
}[] = [
  {
    value: 'inline_requirements',
    label: 'Inside the Requirements Step (Recommended)',
    hint: 'Shows right inside Step 3 Requirements alongside ID uploads and requirement notes.',
  },
  {
    value: 'after_document',
    label: 'As its own step right after Choose Document',
    hint: 'Opens as a dedicated page right after the resident chooses a document requiring this form.',
  },
  {
    value: 'after_requirements',
    label: 'As its own step right after Upload Requirements',
    hint: 'Opens as a dedicated page right after the resident uploads their IDs.',
  },
];

const STEP_POSITIONS: readonly { value: CustomFormStepPosition; label: string; hint: string }[] = [
  {
    value: 'after_document',
    label: 'Right after Step 1 (Choose Document)',
    hint: 'Resident fills this before stating their purpose.',
  },
  {
    value: 'after_purpose',
    label: 'After State Purpose',
    hint: 'Resident fills this after entering their purpose.',
  },
  {
    value: 'after_requirements',
    label: 'After Upload Requirements',
    hint: 'Resident fills this after taking photos / uploading IDs.',
  },
  {
    value: 'before_review',
    label: 'Right before Review & Pickup Date',
    hint: 'Last questionnaire step before reviewing and submitting.',
  },
];

export default function AdminCustomFormsScreen() {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const { profile } = useAuth();
  const { colors, isDark } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const barangayId = profile?.barangay_id ?? null;
  const barangayLabel = profile?.barangay_name ?? 'Your Barangay';

  const previewResidentInfo = useMemo(
    () =>
      buildPreviewResidentAutoFillValues({
        name: profile?.barangay_name,
        cityMunicipality: profile?.city_municipality,
        province: profile?.province,
        region: profile?.region,
      }),
    [profile?.barangay_name, profile?.city_municipality, profile?.province, profile?.region]
  );

  const [forms, setForms] = useState<BarangayCustomForm[]>([]);
  const [documents, setDocuments] = useState<EffectiveDocumentType[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loading, setLoading] = useState(Boolean(barangayId));
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Builder state
  const [editorOpen, setEditorOpen] = useState(false);
  const [builderStep, setBuilderStep] = useState(0);
  const [builderDirection, setBuilderDirection] = useState<'forward' | 'backward' | 'none'>('none');
  const [highestStep, setHighestStep] = useState(0);
  const [editingFormId, setEditingFormId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftPlacement, setDraftPlacement] = useState<CustomFormPlacementMode>('via_requirement');
  const [draftStepPosition, setDraftStepPosition] =
    useState<CustomFormStepPosition>('inline_requirements');
  const [draftAppliesToAll, setDraftAppliesToAll] = useState(false);
  const [draftTargetDocIds, setDraftTargetDocIds] = useState<string[]>([]);
  const [draftIncludeStdReqs, setDraftIncludeStdReqs] = useState(false);
  const [draftIsActive, setDraftIsActive] = useState(true);
  const [draftFields, setDraftFields] = useState<CustomFormField[]>([]);
  const [previewAnswers, setPreviewAnswers] = useState<CustomFormAnswersMap>({});
  const [builderError, setBuilderError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<BarangayCustomForm | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAll = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!barangayId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }
      if (!options.silent) setLoading(true);
      try {
        const [formsSnap, catalogSnap] = await Promise.all([
          listBarangayCustomForms(barangayId),
          getBarangayCatalog(barangayId),
        ]);
        setForms(formsSnap.forms);
        setMigrationPending(formsSnap.migrationPending);
        setDocuments(catalogSnap.documents);
      } catch (error) {
        if (!options.silent) {
          setFeedback({
            tone: 'error',
            message: toServiceError(error, 'Unable to load barangay custom forms.').message,
          });
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [barangayId]
  );

  const subscribeForms = useCallback(
    (notify: () => void) => {
      const unsubForms = subscribeToBarangayCustomForms(barangayId, notify);
      const unsubCatalog = subscribeToBarangayCatalog(barangayId, notify);
      return () => {
        unsubForms();
        unsubCatalog();
      };
    },
    [barangayId]
  );

  const { lastSyncedAt, markSynced } = useLiveSync({
    enabled: Boolean(barangayId),
    onSync: () => loadAll({ silent: true }),
    subscribe: subscribeForms,
  });

  useEffect(() => {
    if (!barangayId) {
      return;
    }
    let active = true;
    void Promise.all([listBarangayCustomForms(barangayId), getBarangayCatalog(barangayId)])
      .then(([formsSnap, catalogSnap]) => {
        if (!active) return;
        setForms(formsSnap.forms);
        setMigrationPending(formsSnap.migrationPending);
        setDocuments(catalogSnap.documents);
        markSynced();
      })
      .catch((error) => {
        if (!active) return;
        setFeedback({
          tone: 'error',
          message: toServiceError(error, 'Unable to load barangay custom forms.').message,
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [barangayId, markSynced]);

  const docNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const doc of documents) {
      map.set(doc.id, doc.name);
    }
    return map;
  }, [documents]);

  const linkedDocIdsByFormId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const doc of documents) {
      for (const req of doc.requiredDocs) {
        if (req.kind === 'custom_form' && req.customFormId) {
          const existing = map.get(req.customFormId) ?? [];
          if (!existing.includes(doc.id)) {
            existing.push(doc.id);
          }
          map.set(req.customFormId, existing);
        }
      }
    }
    return map;
  }, [documents]);

  function scrollTop() {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  function openNewForm(template?: CustomFormStarterTemplate) {
    setFeedback(null);
    setBuilderError(null);
    setEditingFormId(null);
    setBuilderStep(0);
    setHighestStep(0);
    setPreviewAnswers({});

    if (template) {
      const mode: CustomFormPlacementMode =
        template.placementMode === 'after_document' ? 'via_requirement' : template.placementMode;
      setDraftTitle(template.name);
      setDraftDescription(template.summary);
      setDraftPlacement(mode);
      setDraftStepPosition(mode === 'via_requirement' ? 'inline_requirements' : 'after_document');
      const isViaReq = mode === 'via_requirement';
      setDraftAppliesToAll(!isViaReq);
      setDraftTargetDocIds(isViaReq && documents[0] ? [documents[0].id] : []);
      setDraftIncludeStdReqs(false);
      setDraftIsActive(true);
      setDraftFields(
        template.fields.map((f) => ({
          ...f,
          id: generateCustomFieldId(),
          options: f.options ? [...f.options] : undefined,
        }))
      );
    } else {
      setDraftTitle('');
      setDraftDescription('');
      setDraftPlacement('via_requirement');
      setDraftStepPosition('inline_requirements');
      setDraftAppliesToAll(false);
      setDraftTargetDocIds([]);
      setDraftIncludeStdReqs(false);
      setDraftIsActive(true);
      setDraftFields([]);
    }

    setEditorOpen(true);
    scrollTop();
  }

  function openEditForm(form: BarangayCustomForm) {
    setFeedback(null);
    setBuilderError(null);
    setEditingFormId(form.id);
    setBuilderStep(0);
    setHighestStep(2);
    setPreviewAnswers({});
    setDraftTitle(form.title);
    setDraftDescription(form.description);
    const effectiveMode: CustomFormPlacementMode =
      form.placement_mode === 'after_document' ? 'via_requirement' : form.placement_mode;
    setDraftPlacement(effectiveMode);
    setDraftStepPosition(form.step_position);
    const linkedIds = linkedDocIdsByFormId.get(form.id) ?? [];
    if (effectiveMode === 'via_requirement') {
      setDraftAppliesToAll(false);
      setDraftTargetDocIds(linkedIds.length > 0 ? [...linkedIds] : [...form.target_document_ids]);
    } else {
      setDraftAppliesToAll(form.target_document_ids.length === 0);
      setDraftTargetDocIds([...form.target_document_ids]);
    }
    setDraftIncludeStdReqs(form.include_standard_requirements);
    setDraftIsActive(form.is_active);
    setDraftFields(
      form.fields.map((f) => ({
        ...f,
        options: f.options ? [...f.options] : undefined,
      }))
    );
    setEditorOpen(true);
    scrollTop();
  }

  function openDuplicateForm(form: BarangayCustomForm) {
    setFeedback(null);
    setBuilderError(null);
    setEditingFormId(null);
    setBuilderStep(0);
    setHighestStep(2);
    setPreviewAnswers({});
    setDraftTitle(`${form.title} (Copy)`.slice(0, 120));
    setDraftDescription(form.description);
    const effectiveMode: CustomFormPlacementMode =
      form.placement_mode === 'after_document' ? 'via_requirement' : form.placement_mode;
    setDraftPlacement(effectiveMode);
    setDraftStepPosition(form.step_position);
    const linkedIds = linkedDocIdsByFormId.get(form.id) ?? [];
    if (effectiveMode === 'via_requirement') {
      setDraftAppliesToAll(false);
      setDraftTargetDocIds(linkedIds.length > 0 ? [...linkedIds] : [...form.target_document_ids]);
    } else {
      setDraftAppliesToAll(form.target_document_ids.length === 0);
      setDraftTargetDocIds([...form.target_document_ids]);
    }
    setDraftIncludeStdReqs(form.include_standard_requirements);
    setDraftIsActive(false);
    setDraftFields(
      form.fields.map((f) => ({
        ...f,
        id: generateCustomFieldId(),
        options: f.options ? [...f.options] : undefined,
      }))
    );
    setEditorOpen(true);
    scrollTop();
  }

  function handleSelectPlacement(mode: CustomFormPlacementMode) {
    setDraftPlacement(mode);
    setBuilderError(null);
    if (mode === 'via_requirement') {
      setDraftAppliesToAll(false);
      if (
        draftStepPosition !== 'inline_requirements' &&
        draftStepPosition !== 'after_document' &&
        draftStepPosition !== 'after_requirements'
      ) {
        setDraftStepPosition('inline_requirements');
      }
    } else if (mode === 'extra_step' && draftStepPosition === 'inline_requirements') {
      setDraftStepPosition('after_document');
    }
  }

  function toggleTargetDoc(docId: string) {
    setDraftTargetDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
    setBuilderError(null);
  }

  function validateBuilderStep(stepIdx: number): string | null {
    if (stepIdx === 0) {
      if (draftTitle.trim().length < 2) {
        return 'Please enter a clear name for your form (at least 2 characters).';
      }
      if (draftPlacement !== 'via_requirement' && !draftAppliesToAll && draftTargetDocIds.length === 0) {
        return 'Please tick at least one document, or select "All Documents".';
      }
      return null;
    }

    if (stepIdx === 1) {
      const answerable = draftFields.filter((f) => f.type !== 'section_header');
      if (answerable.length === 0) {
        return 'Please add at least one question from the Element Toolbox before continuing.';
      }
      for (const f of draftFields) {
        if (!f.label.trim()) {
          return 'Every form element needs a question text or heading label.';
        }
      }
      return null;
    }

    return null;
  }

  function goToBuilderStep(targetIdx: number) {
    const clamped = Math.min(Math.max(targetIdx, 0), BUILDER_STEPS.length - 1);
    if (clamped > builderStep) {
      for (let i = builderStep; i < clamped; i += 1) {
        const err = validateBuilderStep(i);
        if (err) {
          setBuilderStep(i);
          setBuilderError(err);
          scrollTop();
          return;
        }
      }
    }
    setBuilderError(null);
    setBuilderDirection(clamped > builderStep ? 'forward' : clamped < builderStep ? 'backward' : 'none');
    setBuilderStep(clamped);
    setHighestStep((prev) => Math.max(prev, clamped));
    scrollTop();
  }

  async function handleSaveForm() {
    if (!barangayId) return;
    setBuilderError(null);

    for (let i = 0; i <= 1; i += 1) {
      const err = validateBuilderStep(i);
      if (err) {
        setBuilderStep(i);
        setBuilderError(err);
        scrollTop();
        return;
      }
    }

    const effectiveTargetIds =
      draftPlacement === 'via_requirement' || draftAppliesToAll ? [] : draftTargetDocIds;

    setSaving(true);
    try {
      const saved = await saveBarangayCustomForm({
        id: editingFormId ?? undefined,
        barangayId,
        title: draftTitle,
        description: draftDescription,
        placementMode: draftPlacement,
        stepPosition: draftStepPosition,
        targetDocumentIds: effectiveTargetIds,
        includeStandardRequirements: draftPlacement === 'replace_form' && draftIncludeStdReqs,
        fields: draftFields,
        isActive: draftIsActive,
      });

      // Keep barangay_requirements + document mappings synced with via_requirement forms!
      if (draftPlacement === 'via_requirement') {
        await syncCustomFormRequirementBinding(
          barangayId,
          { id: saved.id, title: saved.title, description: saved.description },
          draftTargetDocIds,
          documents
        );
      } else if (editingFormId) {
        await unlinkCustomFormFromRequirements(barangayId, saved.id, documents);
      }

      await loadAll({ silent: true });
      setEditorOpen(false);
      setFeedback({
        tone: 'success',
        message: editingFormId
          ? `Saved changes to "${saved.title}" (exclusive to ${barangayLabel}).`
          : `Created "${saved.title}" for ${barangayLabel} residents.`,
      });
      scrollTop();
    } catch (error) {
      setBuilderError(toServiceError(error, 'Unable to save custom form.').message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(form: BarangayCustomForm, nextActive: boolean) {
    if (!barangayId) return;
    setBusyId(form.id);
    setFeedback(null);
    try {
      await toggleBarangayCustomFormActive(form.id, barangayId, nextActive, form.title);
      await loadAll({ silent: true });
      setFeedback({
        tone: 'info',
        message: `"${form.title}" is now ${nextActive ? 'active for residents' : 'paused (hidden from residents)'}.`,
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: toServiceError(error, 'Unable to update form status.').message,
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!barangayId || !deleteTarget) return;
    setDeleting(true);
    setFeedback(null);
    try {
      await unlinkCustomFormFromRequirements(barangayId, deleteTarget.id, documents);
      await deleteBarangayCustomForm(deleteTarget.id, barangayId, deleteTarget.title);
      await loadAll({ silent: true });
      setFeedback({
        tone: 'success',
        message: `Deleted "${deleteTarget.title}". Past resident submissions remain preserved in request records.`,
      });
      setDeleteTarget(null);
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: toServiceError(error, 'Unable to delete form.').message,
      });
    } finally {
      setDeleting(false);
    }
  }

  const nextBuilderStep = BUILDER_STEPS[builderStep + 1];

  return (
    <>
      <ScrollView
        ref={scrollRef}
        className="flex-1 bg-surface-muted"
        style={glassCanvasStyle}
        contentContainerStyle={{ padding: 24, paddingBottom: FLOATING_NAV_CLEARANCE }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadAll({ silent: true });
            }}
            tintColor={colors.primary}
          />
        }
      >
        <View className="mx-auto w-full max-w-6xl gap-6">
          {editorOpen ? (
            <>
              {/* Builder Top Bar */}
              <View className="flex-row flex-wrap items-center justify-between gap-3">
                <Pressable
                  onPress={() => {
                    setEditorOpen(false);
                    setBuilderError(null);
                  }}
                  disabled={saving}
                  accessibilityRole="button"
                  className="flex-row items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3.5 py-2"
                >
                  <MaterialIcons name="arrow-back" size={18} color={colors.ink} />
                  <Text className="text-sm font-bold text-ink">Back to Custom Forms</Text>
                </Pressable>

                <View className="flex-row items-center gap-2 rounded-full border border-primary-200 bg-primary-50 px-3 py-1">
                  <MaterialIcons name="lock" size={14} color={colors.primary} />
                  <Text className="text-xs font-bold text-primary">
                    Exclusive to {barangayLabel}
                  </Text>
                </View>
              </View>

              <View className="gap-1">
                <Text className="text-2xl font-extrabold text-ink">
                  {editingFormId ? `Edit Form: ${draftTitle || 'Untitled'}` : 'Create Custom Form'}
                </Text>
                <Text className="text-base text-ink-muted">
                  Follow these 3 simple steps to design a form exclusively for {barangayLabel}{' '}
                  residents.
                </Text>
              </View>

              <StepProgressBar
                steps={BUILDER_STEPS}
                currentStep={builderStep}
                highestReachedStep={highestStep}
                onStepPress={(idx) => goToBuilderStep(idx)}
              />

              <StepTransitionView
                stepKey={BUILDER_STEPS[builderStep]?.key ?? String(builderStep)}
                direction={builderDirection}
              >
              {/* STEP 0: Name & Placement */}
              {builderStep === 0 ? (
                <View className="gap-5">
                  <Card
                    animated={false}
                    title="Step 1: Name Your Form"
                    subtitle="Use simple, clear words so even senior residents immediately understand what this form is for."
                  >
                    <View className="gap-4">
                      <View className="gap-1.5">
                        <Text className="text-sm font-bold text-ink">
                          Form Title <Text className="text-red-600 dark:text-red-400">*</Text>
                        </Text>
                        <TextInput
                          value={draftTitle}
                          onChangeText={(text) => {
                            setDraftTitle(text);
                            if (builderError) setBuilderError(null);
                          }}
                          placeholder="Example: Business Clearance Additional Details"
                          placeholderTextColor={colors.inkSubtle}
                          maxLength={120}
                          editable={!saving}
                          className="min-h-[48px] rounded-xl border border-border-strong bg-surface-muted px-4 py-3 text-base font-semibold text-ink"
                        />
                      </View>

                      <View className="gap-1.5">
                        <Text className="text-sm font-bold text-ink">
                          Short Instructions for Residents (Optional)
                        </Text>
                        <TextInput
                          value={draftDescription}
                          onChangeText={setDraftDescription}
                          placeholder="Example: Please fill out your business details below so we can prepare your clearance faster."
                          placeholderTextColor={colors.inkSubtle}
                          multiline
                          numberOfLines={3}
                          maxLength={500}
                          editable={!saving}
                          className="min-h-[76px] rounded-xl border border-border-strong bg-surface-muted px-4 py-3 text-sm text-ink"
                        />
                      </View>

                      <View className="flex-row items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted px-4 py-3">
                        <View className="flex-1">
                          <Text className="text-sm font-bold text-ink">
                            Active &amp; Visible to Residents
                          </Text>
                          <Text className="text-xs text-ink-muted">
                            Turn off to save as a private draft while you are still editing.
                          </Text>
                        </View>
                        <Switch
                          value={draftIsActive}
                          disabled={saving}
                          onValueChange={setDraftIsActive}
                          trackColor={{ false: colors.borderStrong, true: colors.primary }}
                          thumbColor="#FFFFFF"
                        />
                      </View>
                    </View>
                  </Card>

                  <Card
                    animated={false}
                    title="Where Should This Form Appear?"
                    subtitle="Choose how this form connects to your barangay's resident document request flow."
                  >
                    <View className="gap-3">
                      {PLACEMENT_OPTIONS.map((opt) => {
                        const selected = draftPlacement === opt.mode;
                        return (
                          <Pressable
                            key={opt.mode}
                            disabled={saving}
                            onPress={() => handleSelectPlacement(opt.mode)}
                            accessibilityRole="radio"
                            accessibilityState={{ selected }}
                            style={getNestedGlassTileStyle(isDark, selected)}
                            className="flex-row items-start gap-3.5 rounded-2xl border-2 p-4"
                          >
                            <MaterialIcons
                              name={selected ? 'radio-button-checked' : 'radio-button-unchecked'}
                              size={24}
                              color={selected ? colors.primary : colors.inkSubtle}
                              style={{ marginTop: 2 }}
                            />
                            <View className="h-10 w-10 items-center justify-center rounded-xl bg-primary-50">
                              <MaterialIcons name={opt.icon} size={22} color={colors.primary} />
                            </View>
                            <View className="flex-1 gap-1">
                              <Text className="text-base font-extrabold text-ink">{opt.title}</Text>
                              <Text className="text-sm leading-5 text-ink-muted">
                                {opt.description}
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })}

                      {/* Display style selector when mode = via_requirement */}
                      {draftPlacement === 'via_requirement' ? (
                        <View className="gap-2.5 rounded-2xl border border-primary-200 bg-primary-50/60 p-4 dark:border-primary-800 dark:bg-primary-950/30">
                          <Text className="text-sm font-extrabold text-primary">
                            How Should This Requirement Form Display to Residents?
                          </Text>
                          {REQUIREMENT_DISPLAY_POSITIONS.map((pos) => {
                            const selected = draftStepPosition === pos.value;
                            return (
                              <Pressable
                                key={pos.value}
                                disabled={saving}
                                onPress={() => setDraftStepPosition(pos.value)}
                                accessibilityRole="radio"
                                accessibilityState={{ selected }}
                                className={`flex-row items-start gap-2.5 rounded-xl border p-3 ${
                                  selected
                                    ? 'border-primary bg-surface'
                                    : 'border-border bg-surface-muted'
                                }`}
                              >
                                <MaterialIcons
                                  name={
                                    selected ? 'radio-button-checked' : 'radio-button-unchecked'
                                  }
                                  size={20}
                                  color={selected ? colors.primary : colors.inkSubtle}
                                  style={{ marginTop: 1 }}
                                />
                                <View className="flex-1">
                                  <Text className="text-sm font-bold text-ink">{pos.label}</Text>
                                  <Text className="text-xs text-ink-muted">{pos.hint}</Text>
                                </View>
                              </Pressable>
                            );
                          })}
                        </View>
                      ) : null}

                      {/* Step position selector when mode = extra_step */}
                      {draftPlacement === 'extra_step' ? (
                        <View className="gap-2.5 rounded-2xl border border-primary-200 bg-primary-50/60 p-4 dark:border-primary-800 dark:bg-primary-950/30">
                          <Text className="text-sm font-extrabold text-primary">
                            Where in the Request Process Should This Step Appear?
                          </Text>
                          {STEP_POSITIONS.map((pos) => {
                            const selected = draftStepPosition === pos.value;
                            return (
                              <Pressable
                                key={pos.value}
                                disabled={saving}
                                onPress={() => setDraftStepPosition(pos.value)}
                                accessibilityRole="radio"
                                accessibilityState={{ selected }}
                                className={`flex-row items-start gap-2.5 rounded-xl border p-3 ${
                                  selected
                                    ? 'border-primary bg-surface'
                                    : 'border-border bg-surface-muted'
                                }`}
                              >
                                <MaterialIcons
                                  name={
                                    selected ? 'radio-button-checked' : 'radio-button-unchecked'
                                  }
                                  size={20}
                                  color={selected ? colors.primary : colors.inkSubtle}
                                  style={{ marginTop: 1 }}
                                />
                                <View className="flex-1">
                                  <Text className="text-sm font-bold text-ink">{pos.label}</Text>
                                  <Text className="text-xs text-ink-muted">{pos.hint}</Text>
                                </View>
                              </Pressable>
                            );
                          })}
                        </View>
                      ) : null}

                      {/* Optional keep-requirements toggle when mode = replace_form */}
                      {draftPlacement === 'replace_form' ? (
                        <View className="flex-row items-center justify-between gap-3 rounded-2xl border border-primary-200 bg-primary-50/60 p-4 dark:border-primary-800 dark:bg-primary-950/30">
                          <View className="flex-1 gap-0.5">
                            <Text className="text-sm font-extrabold text-ink">
                              Also keep ID / File Requirement Uploads?
                            </Text>
                            <Text className="text-xs leading-5 text-ink-muted">
                              Leave OFF to replace both Purpose and Requirement Uploads completely.
                              Turn ON if residents still need to take photos of IDs alongside your
                              custom form.
                            </Text>
                          </View>
                          <Switch
                            value={draftIncludeStdReqs}
                            disabled={saving}
                            onValueChange={setDraftIncludeStdReqs}
                            trackColor={{ false: colors.borderStrong, true: colors.primary }}
                            thumbColor="#FFFFFF"
                          />
                        </View>
                      ) : null}
                    </View>
                  </Card>

                  {/* Target Document Selection / Requirement Assignment */}
                  <Card
                    animated={false}
                    title={
                      draftPlacement === 'via_requirement'
                        ? 'Assign as Requirement for Documents'
                        : 'Which Documents Use This Form?'
                    }
                    subtitle={
                      draftPlacement === 'via_requirement'
                        ? 'Tick the documents that should require this form now (or manage it anytime in Document Settings -> Requirements Matrix).'
                        : 'Apply this form to every document in your barangay, or tick only specific documents.'
                    }
                  >
                    <View className="gap-3.5">
                      {draftPlacement !== 'via_requirement' ? (
                        <View className="flex-row flex-wrap gap-3">
                          <Pressable
                            disabled={saving}
                            onPress={() => {
                              setDraftAppliesToAll(true);
                              setBuilderError(null);
                            }}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: draftAppliesToAll }}
                            style={getNestedGlassTileStyle(isDark, draftAppliesToAll)}
                            className="min-w-[200px] flex-1 flex-row items-center gap-2.5 rounded-2xl border-2 p-3.5"
                          >
                            <MaterialIcons
                              name={
                                draftAppliesToAll
                                  ? 'radio-button-checked'
                                  : 'radio-button-unchecked'
                              }
                              size={22}
                              color={draftAppliesToAll ? colors.primary : colors.inkSubtle}
                            />
                            <Text className="flex-1 text-sm font-bold text-ink">
                              All Documents in {barangayLabel}
                            </Text>
                          </Pressable>

                          <Pressable
                            disabled={saving}
                            onPress={() => {
                              setDraftAppliesToAll(false);
                              setBuilderError(null);
                            }}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: !draftAppliesToAll }}
                            style={getNestedGlassTileStyle(isDark, !draftAppliesToAll)}
                            className="min-w-[200px] flex-1 flex-row items-center gap-2.5 rounded-2xl border-2 p-3.5"
                          >
                            <MaterialIcons
                              name={
                                !draftAppliesToAll
                                  ? 'radio-button-checked'
                                  : 'radio-button-unchecked'
                              }
                              size={22}
                              color={!draftAppliesToAll ? colors.primary : colors.inkSubtle}
                            />
                            <Text className="flex-1 text-sm font-bold text-ink">
                              Only Specific Documents
                            </Text>
                          </Pressable>
                        </View>
                      ) : null}

                      {draftPlacement === 'via_requirement' || !draftAppliesToAll ? (
                        <View className="gap-2">
                          {documents.length === 0 ? (
                            <Banner
                              tone="warning"
                              message="No document types found for your barangay yet. Add documents in Document Settings first."
                            />
                          ) : (
                            <View className="flex-row flex-wrap gap-2.5">
                              {documents.map((doc) => {
                                const checked = draftTargetDocIds.includes(doc.id);
                                return (
                                  <Pressable
                                    key={doc.id}
                                    disabled={saving}
                                    onPress={() => toggleTargetDoc(doc.id)}
                                    accessibilityRole="checkbox"
                                    accessibilityState={{ checked }}
                                    style={getNestedGlassTileStyle(isDark, checked)}
                                    className="min-w-[210px] flex-1 flex-row items-center gap-2.5 rounded-xl border-2 px-3.5 py-3"
                                  >
                                    <MaterialIcons
                                      name={checked ? 'check-box' : 'check-box-outline-blank'}
                                      size={22}
                                      color={checked ? colors.primary : colors.inkSubtle}
                                    />
                                    <View className="flex-1">
                                      <Text className="text-sm font-bold text-ink">{doc.name}</Text>
                                      {!doc.isEnabled ? (
                                        <Text className="text-[11px] text-ink-subtle">
                                          Currently hidden
                                        </Text>
                                      ) : null}
                                    </View>
                                  </Pressable>
                                );
                              })}
                            </View>
                          )}
                        </View>
                      ) : null}
                    </View>
                  </Card>
                </View>
              ) : null}

              {/* STEP 1: Drag & Drop Form Builder */}
              {builderStep === 1 ? (
                <FormBuilderWorkspace
                  fields={draftFields}
                  onChangeFields={(next) => {
                    setDraftFields(next);
                    if (builderError) setBuilderError(null);
                  }}
                  disabled={saving}
                />
              ) : null}

              {/* STEP 2: Live Resident Preview & Save */}
              {builderStep === 2 ? (
                <View className="gap-5">
                  <Card
                    animated={false}
                    title="Live Resident Preview"
                    subtitle="Try tapping and typing below — this is the exact layout your residents will see."
                  >
                    <View className="gap-4 rounded-2xl border border-border bg-surface-muted p-4">
                      <View className="gap-1 border-b border-border pb-3">
                        <Text className="text-xl font-extrabold text-ink">
                          {draftTitle.trim() || 'Untitled Form'}
                        </Text>
                        {draftDescription.trim() ? (
                          <Text className="text-sm leading-5 text-ink-muted">
                            {draftDescription.trim()}
                          </Text>
                        ) : null}
                      </View>

                      <CustomFormRenderer
                        fields={draftFields}
                        answers={previewAnswers}
                        onChangeAnswer={(fieldId, val) =>
                          setPreviewAnswers((prev) => ({ ...prev, [fieldId]: val }))
                        }
                        residentInfo={previewResidentInfo}
                        isPreview
                      />
                    </View>
                  </Card>

                  <Card
                    animated={false}
                    title="Publish Summary"
                    subtitle="Confirm where and for whom this custom form will appear."
                  >
                    <View className="gap-2.5 rounded-xl border border-border bg-surface-muted p-4">
                      <View className="flex-row justify-between gap-2">
                        <Text className="text-sm text-ink-muted">Exclusivity</Text>
                        <Text className="text-sm font-bold text-primary">
                          Exclusive to {barangayLabel}
                        </Text>
                      </View>
                      <View className="flex-row justify-between gap-2">
                        <Text className="text-sm text-ink-muted">Placement</Text>
                        <Text className="flex-1 text-right text-sm font-bold text-ink">
                          {formatCustomFormPlacementLabel(draftPlacement, draftStepPosition)}
                        </Text>
                      </View>
                      <View className="flex-row justify-between gap-2">
                        <Text className="text-sm text-ink-muted">
                          {draftPlacement === 'via_requirement'
                            ? 'Assigned via Requirements'
                            : 'Target Documents'}
                        </Text>
                        <Text className="flex-1 text-right text-sm font-bold text-ink">
                          {draftPlacement !== 'via_requirement' && draftAppliesToAll
                            ? 'All Documents'
                            : draftTargetDocIds
                                .map((id) => docNameById.get(id) ?? 'Document')
                                .join(', ') || 'Assign later in Requirements Matrix'}
                        </Text>
                      </View>
                      <View className="flex-row justify-between gap-2">
                        <Text className="text-sm text-ink-muted">Questions</Text>
                        <Text className="text-sm font-bold text-ink">
                          {draftFields.filter((f) => f.type !== 'section_header').length} question(s)
                        </Text>
                      </View>
                      {draftFields.some((f) => Boolean(f.autoFillSource)) ? (
                        <View className="flex-row justify-between gap-2">
                          <Text className="text-sm text-ink-muted">Auto-Fetched Resident Info</Text>
                          <Text className="text-sm font-bold text-primary">
                            {draftFields.filter((f) => Boolean(f.autoFillSource)).length} profile{' '}
                            {draftFields.filter((f) => Boolean(f.autoFillSource)).length === 1
                              ? 'field'
                              : 'fields'}
                          </Text>
                        </View>
                      ) : null}
                      <View className="flex-row justify-between gap-2">
                        <Text className="text-sm text-ink-muted">Status</Text>
                        <Text className="text-sm font-bold text-ink">
                          {draftIsActive ? 'Active (Visible to Residents)' : 'Saved as Draft'}
                        </Text>
                      </View>
                    </View>
                  </Card>
                </View>
              ) : null}
              </StepTransitionView>

              {/* Paginated Builder Footer */}
              <FadeSlideIn delay={60}>
                <GlassSurface intensity="regular" borderRadius={20}>
                <View className="gap-3.5 p-4">
                  {builderError ? <Banner tone="error" message={builderError} /> : null}

                  <View className="flex-row flex-wrap items-center gap-3">
                    {builderStep > 0 ? (
                      <View className="min-w-[116px]">
                        <Button
                          label="Back"
                          icon="arrow-back"
                          variant="outline"
                          size="lg"
                          disabled={saving}
                          onPress={() => goToBuilderStep(builderStep - 1)}
                          fullWidth
                        />
                      </View>
                    ) : null}

                    <View className="min-w-[180px] flex-1">
                      {builderStep < BUILDER_STEPS.length - 1 ? (
                        <Button
                          label={`Next: ${nextBuilderStep?.shortLabel ?? 'Continue'}`}
                          icon="arrow-forward"
                          variant="primary"
                          size="lg"
                          disabled={saving}
                          onPress={() => goToBuilderStep(builderStep + 1)}
                          fullWidth
                        />
                      ) : (
                        <Button
                          label={
                            saving
                              ? 'Saving Form...'
                              : editingFormId
                                ? 'Save Form Changes'
                                : 'Save & Publish Form'
                          }
                          icon="save"
                          variant="primary"
                          size="lg"
                          loading={saving}
                          onPress={() => void handleSaveForm()}
                          fullWidth
                        />
                      )}
                    </View>
                  </View>
                </View>
                </GlassSurface>
              </FadeSlideIn>
            </>
          ) : (
            <>
              {/* Overview Header */}
              <View className="flex-row flex-wrap items-center justify-between gap-4">
                <View className="flex-1 gap-1.5">
                  <View className="flex-row flex-wrap items-center gap-2.5">
                    <Text className="text-2xl font-extrabold text-ink">
                      Barangay Custom Form Builder
                    </Text>
                    {barangayId ? <LiveStatusPill lastSyncedAt={lastSyncedAt} /> : null}
                  </View>
                  <Text className="text-sm text-ink-muted">
                    Design extra questionnaires or replacement request forms exclusively for{' '}
                    <Text className="font-bold text-ink">{barangayLabel}</Text>. Forms created here
                    are never shared with other barangays.
                  </Text>
                </View>

                {barangayId && !migrationPending ? (
                  <View className="flex-row flex-wrap items-center gap-2.5">
                    <Button
                      label="Document Settings"
                      variant="outline"
                      size="sm"
                      icon="description"
                      onPress={() => router.push('/(admin)/documents')}
                    />
                    <Button
                      label="Create Custom Form"
                      variant="primary"
                      size="md"
                      icon="add"
                      onPress={() => openNewForm()}
                    />
                  </View>
                ) : null}
              </View>

              {feedback ? <Banner tone={feedback.tone} message={feedback.message} /> : null}

              {!barangayId ? (
                <EmptyState
                  icon="account-balance"
                  title="Link your barangay office first"
                  description="Assign your admin account to your Philippine barangay before creating barangay-exclusive custom forms."
                  actionLabel="Go to Barangay Office"
                  onAction={() => router.replace('/(admin)/barangay')}
                />
              ) : loading ? (
                <LoadingState message="Loading your barangay's custom forms..." />
              ) : migrationPending ? (
                <Banner
                  tone="warning"
                  message="Database upgrade needed: run supabase/migrations/011_barangay_custom_forms.sql in your Supabase SQL Editor to enable Barangay Custom Forms."
                  actionLabel="Retry Check"
                  onAction={() => void loadAll()}
                />
              ) : (
                <>
                  {/* Quick Starter Templates for Elderly-Friendly Onboarding */}
                  <Card
                    title="Start a New Custom Form"
                    subtitle="Pick a ready-made template or start from a blank canvas — you can drag, drop, and edit every question."
                  >
                    <View className="flex-row flex-wrap gap-3">
                      <Pressable
                        onPress={() => openNewForm()}
                        accessibilityRole="button"
                        style={getNestedGlassTileStyle(isDark, true)}
                        className="min-w-[210px] flex-1 gap-2 rounded-2xl border-2 p-4"
                      >
                        <View className="h-10 w-10 items-center justify-center rounded-xl bg-primary">
                          <MaterialIcons name="add" size={24} color="#FFFFFF" />
                        </View>
                        <Text className="text-base font-extrabold text-primary">
                          Start Blank Form
                        </Text>
                        <Text className="text-xs leading-5 text-ink-muted">
                          Build your own custom questions from scratch with drag-and-drop.
                        </Text>
                      </Pressable>

                      {CUSTOM_FORM_TEMPLATES.map((tpl) => (
                        <Pressable
                          key={tpl.key}
                          onPress={() => openNewForm(tpl)}
                          accessibilityRole="button"
                          style={getNestedGlassTileStyle(isDark, false)}
                          className="min-w-[210px] flex-1 gap-2 rounded-2xl border p-4"
                        >
                          <View className="h-10 w-10 items-center justify-center rounded-xl bg-primary-50">
                            <MaterialIcons name="dynamic-form" size={22} color={colors.primary} />
                          </View>
                          <Text className="text-base font-bold text-ink">{tpl.name}</Text>
                          <Text className="text-xs leading-5 text-ink-muted">{tpl.summary}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </Card>

                  {/* Existing Custom Forms for THIS Barangay */}
                  <Card
                    title={`Your Barangay's Custom Forms (${forms.length})`}
                    subtitle={`Only visible to residents and staff of ${barangayLabel}.`}
                  >
                    {forms.length === 0 ? (
                      <EmptyState
                        icon="dynamic-form"
                        title="No custom forms yet"
                        description="Create a form above to append extra questions after selecting a document, add a new step, or replace the standard request form."
                        actionLabel="Create Your First Form"
                        onAction={() => openNewForm()}
                      />
                    ) : (
                      <View className="gap-3.5">
                        {forms.map((form) => {
                          const isBusy = busyId === form.id;
                          const questionCount = form.fields.filter(
                            (f) => f.type !== 'section_header'
                          ).length;
                          const autoFetchCount = form.fields.filter((f) =>
                            Boolean(f.autoFillSource)
                          ).length;
                          const linkedIds = linkedDocIdsByFormId.get(form.id) ?? [];
                          const targetLabels =
                            form.placement_mode === 'via_requirement'
                              ? linkedIds.length > 0
                                ? linkedIds.map((id) => docNameById.get(id) ?? 'Document')
                                : ['Assign in Requirements Matrix']
                              : form.target_document_ids.length === 0
                                ? ['All Documents']
                                : form.target_document_ids.map(
                                    (id) => docNameById.get(id) ?? 'Document'
                                  );

                          return (
                            <View
                              key={form.id}
                              className="gap-3 rounded-2xl border border-border-strong bg-surface-muted p-4"
                            >
                              <View className="flex-row flex-wrap items-start justify-between gap-3">
                                <View className="min-w-[220px] flex-1 gap-1">
                                  <View className="flex-row flex-wrap items-center gap-2">
                                    <Text className="text-lg font-extrabold text-ink">
                                      {form.title}
                                    </Text>
                                    <View
                                      className={`rounded-full px-2.5 py-0.5 ${
                                        form.is_active
                                          ? 'bg-emerald-100 dark:bg-emerald-950'
                                          : 'bg-surface'
                                      }`}
                                    >
                                      <Text
                                        className={`text-xs font-bold ${
                                          form.is_active
                                            ? 'text-emerald-800 dark:text-emerald-300'
                                            : 'text-ink-subtle'
                                        }`}
                                      >
                                        {form.is_active ? 'Active' : 'Paused'}
                                      </Text>
                                    </View>
                                  </View>

                                  {form.description ? (
                                    <Text className="text-sm text-ink-muted">
                                      {form.description}
                                    </Text>
                                  ) : null}
                                </View>

                                <View className="flex-row items-center gap-2">
                                  <Text className="text-xs font-semibold text-ink-muted">
                                    {form.is_active ? 'On' : 'Off'}
                                  </Text>
                                  <Switch
                                    value={form.is_active}
                                    disabled={isBusy}
                                    onValueChange={(val) => void handleToggleActive(form, val)}
                                    trackColor={{
                                      false: colors.borderStrong,
                                      true: colors.primary,
                                    }}
                                    thumbColor="#FFFFFF"
                                  />
                                </View>
                              </View>

                              <View className="flex-row flex-wrap items-center gap-2">
                                <View className="flex-row items-center gap-1 rounded-full border border-primary-200 bg-primary-50 px-2.5 py-1">
                                  <MaterialIcons
                                    name="layers"
                                    size={14}
                                    color={colors.primary}
                                  />
                                  <Text className="text-xs font-bold text-primary">
                                    {formatCustomFormPlacementLabel(
                                      form.placement_mode,
                                      form.step_position
                                    )}
                                  </Text>
                                </View>

                                <View className="flex-row items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1">
                                  <MaterialIcons
                                    name="help-outline"
                                    size={14}
                                    color={colors.inkMuted}
                                  />
                                  <Text className="text-xs font-semibold text-ink-muted">
                                    {questionCount}{' '}
                                    {questionCount === 1 ? 'question' : 'questions'}
                                  </Text>
                                </View>

                                {autoFetchCount > 0 ? (
                                  <View className="flex-row items-center gap-1 rounded-full border border-primary-200 bg-primary-50 px-2.5 py-1">
                                    <MaterialIcons
                                      name="person"
                                      size={14}
                                      color={colors.primary}
                                    />
                                    <Text className="text-xs font-bold text-primary">
                                      {autoFetchCount} auto-filled from profile
                                    </Text>
                                  </View>
                                ) : null}

                                {targetLabels.map((label, idx) => (
                                  <View
                                    key={`${form.id}-target-${idx}`}
                                    className="rounded-full border border-border bg-surface px-2.5 py-1"
                                  >
                                    <Text className="text-xs font-semibold text-ink">
                                      {label}
                                    </Text>
                                  </View>
                                ))}
                              </View>

                              <View className="flex-row flex-wrap gap-2 border-t border-border pt-3">
                                <Button
                                  label="Edit Form"
                                  icon="edit"
                                  variant="primary"
                                  size="sm"
                                  disabled={isBusy}
                                  onPress={() => openEditForm(form)}
                                />
                                <Button
                                  label="Duplicate"
                                  icon="content-copy"
                                  variant="outline"
                                  size="sm"
                                  disabled={isBusy}
                                  onPress={() => openDuplicateForm(form)}
                                />
                                <Button
                                  label="Delete"
                                  icon="delete-outline"
                                  variant="ghost"
                                  size="sm"
                                  disabled={isBusy}
                                  onPress={() => setDeleteTarget(form)}
                                />
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </Card>
                </>
              )}
            </>
          )}
        </View>
      </ScrollView>

      {/* Delete Confirmation Modal */}
      <GlassModal
        visible={Boolean(deleteTarget)}
        onRequestClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        maxWidth={440}
      >
        <View className="gap-4 p-5">
          <View className="flex-row items-center gap-2.5">
            <MaterialIcons name="delete-forever" size={24} color={colors.danger} />
            <Text className="text-lg font-extrabold text-ink">Delete Custom Form?</Text>
          </View>
          <Text className="text-sm leading-5 text-ink-muted">
            Are you sure you want to delete{' '}
            <Text className="font-bold text-ink">{deleteTarget?.title}</Text>? Residents will no
            longer see this form on new requests. Any answers already submitted on past requests
            will remain safely saved.
          </Text>
          <View className="flex-row justify-end gap-2.5 pt-1">
            <Button
              label="Cancel"
              variant="outline"
              size="sm"
              disabled={deleting}
              onPress={() => setDeleteTarget(null)}
            />
            <Button
              label={deleting ? 'Deleting...' : 'Delete Form'}
              variant="danger"
              size="sm"
              loading={deleting}
              onPress={() => void handleConfirmDelete()}
            />
          </View>
        </View>
      </GlassModal>
    </>
  );
}
