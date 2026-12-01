import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { FLOATING_NAV_CLEARANCE } from '@/components/FloatingPillNavBar';
import {
  GlassGroup,
  GlassModal,
  GlassSurface,
  useGlassCanvasStyle,
} from '@/components/GlassSurface';
import { ScalePressable } from '@/components/MotionPrimitives';
import { Banner, EmptyState, LoadingState } from '@/components/StateView';
import {
  calculateEstimatedPickupDate,
  formatFee,
  formatProcessingTime,
  formatSlotDate,
} from '@/constants/format';
import { sanitizeDigitsOnly } from '@/constants/phone';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useLiveSync } from '@/hooks/useLiveSync';
import {
  addBarangayRequirement,
  createBarangayDocumentType,
  deleteBarangayDocumentType,
  deleteBarangayRequirement,
  getBarangayCatalog,
  resetBarangayDocumentOverride,
  saveBarangayDocumentConfig,
  subscribeToBarangayCatalog,
  toggleRequirementForDocument,
} from '@/services/barangayCatalogService';
import { toServiceError } from '@/services/supabase';
import type {
  BarangayRequirementItem,
  EffectiveDocumentType,
  RequiredDocSpec,
} from '@/types/database';

type TabKey = 'documents' | 'requirements';

const PROCESSING_PRESETS = [
  { label: 'Same Day', days: 0 },
  { label: '1 Day', days: 1 },
  { label: '2 Days', days: 2 },
  { label: '3 Days', days: 3 },
  { label: '5 Days', days: 5 },
] as const;

export default function AdminDocumentsCustomizationScreen() {
  const { profile } = useAuth();
  const { colors } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const barangayId = profile?.barangay_id ?? null;

  const [activeTab, setActiveTab] = useState<TabKey>('documents');
  const [documents, setDocuments] = useState<EffectiveDocumentType[]>([]);
  const [requirements, setRequirements] = useState<BarangayRequirementItem[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Document create / customize modal state
  const [docModalMode, setDocModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingDoc, setEditingDoc] = useState<EffectiveDocumentType | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftFee, setDraftFee] = useState('0');
  const [draftProcessingDays, setDraftProcessingDays] = useState('1');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [draftSelectedReqKeys, setDraftSelectedReqKeys] = useState<string[]>([]);
  const [docModalError, setDocModalError] = useState<string | null>(null);
  const [savingDoc, setSavingDoc] = useState(false);

  // Add requirement modal state
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [newReqLabel, setNewReqLabel] = useState('');
  const [newReqDescription, setNewReqDescription] = useState('');
  const [newReqDocIds, setNewReqDocIds] = useState<string[]>([]);
  const [reqModalError, setReqModalError] = useState<string | null>(null);
  const [savingReq, setSavingReq] = useState(false);

  const loadCatalog = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!barangayId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }
      if (!options.silent) setLoading(true);
      try {
        const snapshot = await getBarangayCatalog(barangayId);
        setDocuments(snapshot.documents);
        setRequirements(snapshot.requirements);
        setMigrationPending(snapshot.migrationPending);
      } catch (error) {
        if (!options.silent) {
          setFeedback({
            tone: 'error',
            message: toServiceError(error, 'Unable to load barangay document settings.').message,
          });
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [barangayId]
  );

  const subscribeCatalog = useCallback(
    (notify: () => void) => subscribeToBarangayCatalog(barangayId, notify),
    [barangayId]
  );

  const { lastSyncedAt, markSynced } = useLiveSync({
    enabled: Boolean(barangayId),
    onSync: () => loadCatalog({ silent: true }),
    subscribe: subscribeCatalog,
  });

  useEffect(() => {
    if (!barangayId) return;
    let active = true;
    void getBarangayCatalog(barangayId)
      .then((snapshot) => {
        if (!active) return;
        setDocuments(snapshot.documents);
        setRequirements(snapshot.requirements);
        setMigrationPending(snapshot.migrationPending);
        markSynced();
      })
      .catch((error) => {
        if (!active) return;
        setFeedback({
          tone: 'error',
          message: toServiceError(error, 'Unable to load barangay document settings.').message,
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [barangayId, markSynced]);

  const enabledCount = useMemo(
    () => documents.filter((d) => d.isEnabled).length,
    [documents]
  );

  function openCreateDocumentModal() {
    setDocModalMode('create');
    setEditingDoc(null);
    setDraftName('');
    setDraftFee('0');
    setDraftProcessingDays('1');
    setDraftDescription('');
    setDraftEnabled(true);
    setDraftSelectedReqKeys(
      requirements.some((r) => r.key === 'valid_id') ? ['valid_id'] : []
    );
    setDocModalError(null);
    setFeedback(null);
  }

  function openEditDocumentModal(doc: EffectiveDocumentType) {
    setDocModalMode('edit');
    setEditingDoc(doc);
    setDraftName(doc.name);
    setDraftFee(String(doc.fee));
    setDraftProcessingDays(String(doc.processingDays));
    setDraftDescription(doc.description);
    setDraftEnabled(doc.isEnabled);
    setDraftSelectedReqKeys(doc.requiredDocs.map((r) => r.key));
    setDocModalError(null);
    setFeedback(null);
  }

  function openAddRequirementModal() {
    setReqModalOpen(true);
    setNewReqLabel('');
    setNewReqDescription('');
    setNewReqDocIds([]);
    setReqModalError(null);
    setFeedback(null);
  }

  function toggleDraftReqKey(key: string) {
    setDraftSelectedReqKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  }

  function toggleNewReqDocId(docId: string) {
    setNewReqDocIds((prev) =>
      prev.includes(docId) ? prev.filter((item) => item !== docId) : [...prev, docId]
    );
  }

  async function handleToggleDocumentEnabled(doc: EffectiveDocumentType, nextEnabled: boolean) {
    if (!barangayId) return;
    setBusyKey(`toggle-${doc.id}`);
    setFeedback(null);
    try {
      await saveBarangayDocumentConfig(barangayId, doc, { isEnabled: nextEnabled });
      await loadCatalog({ silent: true });
      setFeedback({
        tone: 'success',
        message: `${doc.name} is now ${nextEnabled ? 'available' : 'hidden'} for residents of your barangay.`,
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: toServiceError(error, 'Unable to update document availability.').message,
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleResetDefault(doc: EffectiveDocumentType) {
    if (!barangayId) return;
    setBusyKey(`reset-${doc.id}`);
    setFeedback(null);
    try {
      await resetBarangayDocumentOverride(barangayId, doc);
      await loadCatalog({ silent: true });
      setFeedback({
        tone: 'info',
        message: `${doc.globalDefaults?.name ?? doc.name} restored to App Manager defaults.`,
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: toServiceError(error, 'Unable to reset document defaults.').message,
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeleteCustomDocument(doc: EffectiveDocumentType) {
    if (!barangayId) return;
    setBusyKey(`delete-${doc.id}`);
    setFeedback(null);
    try {
      const result = await deleteBarangayDocumentType(barangayId, doc);
      await loadCatalog({ silent: true });
      setFeedback({
        tone: 'success',
        message: result.archivedInstead
          ? `${doc.name} already has past resident requests, so it was hidden instead of deleted.`
          : `Deleted custom document "${doc.name}".`,
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: toServiceError(error, 'Unable to delete document type.').message,
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveDocumentModal() {
    if (!barangayId) return;
    setDocModalError(null);

    const trimmedName = draftName.trim();
    if (trimmedName.length < 3 || trimmedName.length > 120) {
      setDocModalError('Document name must be between 3 and 120 characters.');
      return;
    }

    const numericFee = Number.parseFloat(draftFee.trim());
    if (!Number.isFinite(numericFee) || numericFee < 0 || numericFee > 100000) {
      setDocModalError('Fee must be between PHP 0 and PHP 100,000.');
      return;
    }

    const parsedDays = Number.parseInt(draftProcessingDays.trim(), 10);
    if (!Number.isInteger(parsedDays) || parsedDays < 0 || parsedDays > 60) {
      setDocModalError('Estimated processing time must be between 0 and 60 working days.');
      return;
    }

    const reqByKey = new Map<string, RequiredDocSpec>();
    for (const r of requirements) {
      reqByKey.set(r.key, { key: r.key, label: r.label, description: r.description });
    }
    for (const existingSpec of editingDoc?.requiredDocs ?? []) {
      if (!reqByKey.has(existingSpec.key)) {
        reqByKey.set(existingSpec.key, existingSpec);
      }
    }

    const selectedSpecs: RequiredDocSpec[] = draftSelectedReqKeys
      .map((key) => reqByKey.get(key))
      .filter((spec): spec is RequiredDocSpec => Boolean(spec));

    setSavingDoc(true);
    try {
      if (docModalMode === 'create') {
        await createBarangayDocumentType(barangayId, {
          name: trimmedName,
          description: draftDescription.trim(),
          fee: numericFee,
          processingDays: parsedDays,
          requiredDocs: selectedSpecs,
        });
        await loadCatalog({ silent: true });
        setDocModalMode(null);
        setFeedback({
          tone: 'success',
          message: `Created "${trimmedName}" exclusively for your barangay.`,
        });
      } else if (editingDoc) {
        await saveBarangayDocumentConfig(barangayId, editingDoc, {
          name: trimmedName,
          description: draftDescription.trim(),
          fee: numericFee,
          processingDays: parsedDays,
          isEnabled: draftEnabled,
          requiredDocs: selectedSpecs,
        });
        await loadCatalog({ silent: true });
        setDocModalMode(null);
        setEditingDoc(null);
        setFeedback({
          tone: 'success',
          message: `Saved barangay settings for "${trimmedName}".`,
        });
      }
    } catch (error) {
      setDocModalError(toServiceError(error, 'Unable to save document settings.').message);
    } finally {
      setSavingDoc(false);
    }
  }

  async function handleSaveNewRequirement() {
    if (!barangayId) return;
    setReqModalError(null);
    const trimmedLabel = newReqLabel.trim();
    if (trimmedLabel.length < 2 || trimmedLabel.length > 120) {
      setReqModalError('Requirement name must be between 2 and 120 characters.');
      return;
    }

    setSavingReq(true);
    try {
      await addBarangayRequirement(
        barangayId,
        {
          label: trimmedLabel,
          description: newReqDescription.trim(),
          assignToDocumentIds: newReqDocIds,
        },
        documents
      );
      await loadCatalog({ silent: true });
      setReqModalOpen(false);
      setFeedback({
        tone: 'success',
        message: `Added requirement "${trimmedLabel}"${
          newReqDocIds.length > 0
            ? ` and assigned it to ${newReqDocIds.length} document(s).`
            : '.'
        }`,
      });
    } catch (error) {
      setReqModalError(toServiceError(error, 'Unable to add requirement.').message);
    } finally {
      setSavingReq(false);
    }
  }

  async function handleToggleMatrixRequirement(
    requirement: BarangayRequirementItem,
    doc: EffectiveDocumentType,
    nextChecked: boolean
  ) {
    if (!barangayId) return;
    const key = `matrix-${requirement.key}-${doc.id}`;
    setBusyKey(key);
    setFeedback(null);
    try {
      await toggleRequirementForDocument(barangayId, requirement, doc, nextChecked);
      await loadCatalog({ silent: true });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: toServiceError(error, 'Unable to update requirement mapping.').message,
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeleteCustomRequirement(requirement: BarangayRequirementItem) {
    if (!barangayId) return;
    setBusyKey(`del-req-${requirement.key}`);
    setFeedback(null);
    try {
      await deleteBarangayRequirement(barangayId, requirement, documents);
      await loadCatalog({ silent: true });
      setFeedback({
        tone: 'success',
        message: `Removed custom requirement "${requirement.label}".`,
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: toServiceError(error, 'Unable to delete requirement.').message,
      });
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <>
      <ScrollView
        className="flex-1 bg-surface-muted"
        style={glassCanvasStyle}
        contentContainerStyle={{ padding: 24, paddingBottom: FLOATING_NAV_CLEARANCE }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadCatalog({ silent: true });
            }}
            tintColor={colors.primary}
          />
        }
      >
        <View className="mx-auto w-full max-w-6xl gap-6">
          {/* Header */}
          <View className="flex-row flex-wrap items-center justify-between gap-4">
            <View className="gap-1.5">
              <View className="flex-row flex-wrap items-center gap-2.5">
                <Text className="text-2xl font-bold text-ink">
                  Document &amp; Requirement Settings
                </Text>
                {barangayId ? <LiveStatusPill lastSyncedAt={lastSyncedAt} /> : null}
              </View>
              <Text className="text-sm text-ink-muted">
                {profile?.barangay_name
                  ? `Exclusive configuration for ${profile.barangay_name}${
                      profile.city_municipality ? `, ${profile.city_municipality}` : ''
                    } — does not affect other barangays.`
                  : 'Customize available documents, processing times, fees, and requirements for your barangay.'}
              </Text>
            </View>

            {barangayId ? (
              <View className="flex-row flex-wrap items-center gap-2.5">
                <Button
                  label="Add Requirement"
                  variant="outline"
                  size="sm"
                  icon="playlist-add"
                  onPress={openAddRequirementModal}
                />
                <Button
                  label="New Document Type"
                  variant="primary"
                  size="sm"
                  icon="add"
                  onPress={openCreateDocumentModal}
                />
              </View>
            ) : null}
          </View>

          {!barangayId ? (
            <EmptyState
              icon="account-balance"
              title="Link your barangay office first"
              description="Assign your admin account to your Philippine barangay before customizing document types, processing times, and required IDs."
              actionLabel="Go to Barangay Office"
              onAction={() => router.replace('/(admin)/barangay')}
            />
          ) : (
            <>
              {migrationPending ? (
                <Banner
                  tone="warning"
                  title="Database migration 010 pending"
                  message="Run supabase/migrations/010_barangay_document_customization.sql in the Supabase SQL Editor to enable saving per-barangay customizations and custom requirements."
                />
              ) : null}

              {feedback ? <Banner tone={feedback.tone} message={feedback.message} /> : null}

              {/* Mode Switcher */}
              <GlassGroup spacing={8} className="flex-row flex-wrap gap-2">
                <ScalePressable
                  onPress={() => setActiveTab('documents')}
                  pressedScale={0.97}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: activeTab === 'documents' }}
                  className={
                    activeTab === 'documents'
                      ? 'rounded-full border border-primary bg-primary px-4 py-2'
                      : undefined
                  }
                >
                  {activeTab === 'documents' ? (
                    <Text className="text-xs font-bold text-white">
                      Documents Catalogue ({enabledCount}/{documents.length} active)
                    </Text>
                  ) : (
                    <GlassSurface intensity="subtle" interactive borderRadius={9999}>
                      <View className="px-4 py-2">
                        <Text className="text-xs font-semibold text-ink-muted">
                          Documents Catalogue ({enabledCount}/{documents.length} active)
                        </Text>
                      </View>
                    </GlassSurface>
                  )}
                </ScalePressable>

                <ScalePressable
                  onPress={() => setActiveTab('requirements')}
                  pressedScale={0.97}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: activeTab === 'requirements' }}
                  className={
                    activeTab === 'requirements'
                      ? 'rounded-full border border-primary bg-primary px-4 py-2'
                      : undefined
                  }
                >
                  {activeTab === 'requirements' ? (
                    <Text className="text-xs font-bold text-white">
                      Requirements Matrix ({requirements.length})
                    </Text>
                  ) : (
                    <GlassSurface intensity="subtle" interactive borderRadius={9999}>
                      <View className="px-4 py-2">
                        <Text className="text-xs font-semibold text-ink-muted">
                          Requirements Matrix ({requirements.length})
                        </Text>
                      </View>
                    </GlassSurface>
                  )}
                </ScalePressable>
              </GlassGroup>

              {loading ? (
                <LoadingState message="Loading your barangay's document settings..." />
              ) : activeTab === 'documents' ? (
                <Card
                  title="Barangay Documents Catalogue"
                  subtitle="Toggle which documents residents can request, set fees and estimated processing times (which automatically determine the resident's pickup date), or add new custom certificates."
                >
                  {documents.length === 0 ? (
                    <EmptyState
                      icon="description"
                      title="No documents configured yet"
                      description="Create a new barangay document type to start accepting online requests."
                      actionLabel="Create Document Type"
                      onAction={openCreateDocumentModal}
                    />
                  ) : (
                    <View className="gap-3">
                      {documents.map((doc) => {
                        const previewPickupDate = calculateEstimatedPickupDate(doc.processingDays);
                        const isBusy = busyKey === `toggle-${doc.id}` || busyKey === `reset-${doc.id}` || busyKey === `delete-${doc.id}`;
                        return (
                          <View
                            key={doc.id}
                            className="gap-3 rounded-xl border border-border bg-surface-muted p-4"
                          >
                            <View className="flex-row flex-wrap items-start justify-between gap-3">
                              <View className="min-w-[220px] flex-1 gap-1.5">
                                <View className="flex-row flex-wrap items-center gap-2">
                                  <Text className="text-base font-bold text-ink">{doc.name}</Text>

                                  <View className="rounded-full border border-primary-200 bg-primary-50 px-2.5 py-0.5">
                                    <Text className="text-xs font-bold text-primary">
                                      {formatFee(doc.fee)}
                                    </Text>
                                  </View>

                                  <View className="rounded-full border border-border bg-surface px-2.5 py-0.5">
                                    <Text className="text-xs font-semibold text-ink">
                                      {formatProcessingTime(doc.processingDays)}
                                    </Text>
                                  </View>

                                  <View
                                    className={`rounded-full px-2 py-0.5 ${
                                      !doc.isGlobalDefault
                                        ? 'bg-amber-100 dark:bg-amber-950'
                                        : doc.isCustomized
                                          ? 'bg-sky-100 dark:bg-sky-950'
                                          : 'bg-surface'
                                    }`}
                                  >
                                    <Text
                                      className={`text-[10px] font-bold uppercase ${
                                        !doc.isGlobalDefault
                                          ? 'text-amber-800 dark:text-amber-300'
                                          : doc.isCustomized
                                            ? 'text-sky-800 dark:text-sky-300'
                                            : 'text-ink-subtle'
                                      }`}
                                    >
                                      {!doc.isGlobalDefault
                                        ? 'Barangay Custom'
                                        : doc.isCustomized
                                          ? 'Customized'
                                          : 'App Default'}
                                    </Text>
                                  </View>
                                </View>

                                {doc.description ? (
                                  <Text className="text-xs leading-5 text-ink-muted">
                                    {doc.description}
                                  </Text>
                                ) : null}

                                <View className="flex-row flex-wrap items-center gap-3 pt-0.5">
                                  <View className="flex-row items-center gap-1">
                                    <MaterialIcons
                                      name="event-available"
                                      size={14}
                                      color={colors.primary}
                                    />
                                    <Text className="text-xs font-medium text-ink-muted">
                                      If requested today: Est. pickup{' '}
                                      <Text className="font-bold text-ink">
                                        {formatSlotDate(previewPickupDate)}
                                      </Text>
                                    </Text>
                                  </View>
                                  <View className="flex-row items-center gap-1">
                                    <MaterialIcons
                                      name="checklist"
                                      size={14}
                                      color={colors.inkSubtle}
                                    />
                                    <Text className="text-xs text-ink-subtle">
                                      {doc.requiredDocs.length} required{' '}
                                      {doc.requiredDocs.length === 1 ? 'document' : 'documents'}
                                    </Text>
                                  </View>
                                </View>

                                {doc.requiredDocs.length > 0 ? (
                                  <View className="flex-row flex-wrap gap-1.5 pt-1">
                                    {doc.requiredDocs.map((req) => (
                                      <View
                                        key={req.key}
                                        className="rounded-md border border-border bg-surface px-2 py-0.5"
                                      >
                                        <Text className="text-[11px] font-medium text-ink-muted">
                                          {req.label}
                                        </Text>
                                      </View>
                                    ))}
                                  </View>
                                ) : null}
                              </View>

                              <View className="items-end gap-2.5">
                                <View className="flex-row items-center gap-2 rounded-full border border-border bg-surface px-3 py-1">
                                  <Text className="text-xs font-semibold text-ink-muted">
                                    {doc.isEnabled ? 'Available' : 'Hidden'}
                                  </Text>
                                  <Switch
                                    value={doc.isEnabled}
                                    disabled={isBusy}
                                    onValueChange={(next) =>
                                      void handleToggleDocumentEnabled(doc, next)
                                    }
                                    trackColor={{
                                      false: colors.borderStrong,
                                      true: colors.primary + '80',
                                    }}
                                    thumbColor={doc.isEnabled ? colors.primary : colors.surface}
                                  />
                                </View>

                                <View className="flex-row flex-wrap gap-2">
                                  <Button
                                    label="Customize"
                                    size="sm"
                                    variant="outline"
                                    icon="edit"
                                    disabled={isBusy}
                                    onPress={() => openEditDocumentModal(doc)}
                                  />
                                  {doc.isGlobalDefault && doc.isCustomized ? (
                                    <Button
                                      label="Reset"
                                      size="sm"
                                      variant="ghost"
                                      icon="restart-alt"
                                      loading={busyKey === `reset-${doc.id}`}
                                      disabled={isBusy}
                                      onPress={() => void handleResetDefault(doc)}
                                    />
                                  ) : !doc.isGlobalDefault ? (
                                    <Button
                                      label="Delete"
                                      size="sm"
                                      variant="danger"
                                      icon="delete-outline"
                                      loading={busyKey === `delete-${doc.id}`}
                                      disabled={isBusy}
                                      onPress={() => void handleDeleteCustomDocument(doc)}
                                    />
                                  ) : null}
                                </View>
                              </View>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </Card>
              ) : (
                <Card
                  title="Requirements &amp; Document Mapping"
                  subtitle="Check which documents require each ID or supporting paper. Tap 'Add Requirement' to create new requirements like Mayor's Permit, Cedula, or Purok Endorsement."
                  rightSlot={
                    <Button
                      label="Add Requirement"
                      size="sm"
                      icon="add"
                      onPress={openAddRequirementModal}
                    />
                  }
                >
                  {requirements.length === 0 ? (
                    <EmptyState
                      icon="checklist"
                      title="No requirements defined yet"
                      description="Add your first requirement and check which documents need it."
                      actionLabel="Add Requirement"
                      onAction={openAddRequirementModal}
                    />
                  ) : (
                    <View className="gap-3">
                      {requirements.map((req) => (
                        <View
                          key={req.key}
                          className="gap-3 rounded-xl border border-border bg-surface-muted p-4"
                        >
                          <View className="flex-row flex-wrap items-start justify-between gap-2">
                            <View className="min-w-[200px] flex-1 gap-0.5">
                              <View className="flex-row flex-wrap items-center gap-2">
                                <Text className="text-sm font-bold text-ink">{req.label}</Text>
                                {req.isCustom ? (
                                  <View className="rounded-full bg-amber-100 px-2 py-0.5 dark:bg-amber-950">
                                    <Text className="text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">
                                      Barangay Custom
                                    </Text>
                                  </View>
                                ) : null}
                              </View>
                              {req.description ? (
                                <Text className="text-xs leading-5 text-ink-muted">
                                  {req.description}
                                </Text>
                              ) : null}
                            </View>

                            {req.isCustom ? (
                              <Button
                                label="Remove"
                                variant="danger"
                                size="sm"
                                icon="delete-outline"
                                loading={busyKey === `del-req-${req.key}`}
                                disabled={busyKey !== null}
                                onPress={() => void handleDeleteCustomRequirement(req)}
                              />
                            ) : null}
                          </View>

                          <View className="gap-2 border-t border-border pt-2.5">
                            <Text className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                              Required for:
                            </Text>
                            <View className="flex-row flex-wrap gap-2">
                              {documents.map((doc) => {
                                const checked = req.assignedDocumentIds.includes(doc.id);
                                const cellKey = `matrix-${req.key}-${doc.id}`;
                                const cellBusy = busyKey === cellKey;
                                return (
                                  <Pressable
                                    key={doc.id}
                                    onPress={() =>
                                      void handleToggleMatrixRequirement(req, doc, !checked)
                                    }
                                    disabled={busyKey !== null}
                                    accessibilityRole="checkbox"
                                    accessibilityState={{ checked, disabled: busyKey !== null }}
                                    className={`flex-row items-center gap-1.5 rounded-full border px-3 py-1.5 ${
                                      checked
                                        ? 'border-primary bg-primary-50'
                                        : 'border-border bg-surface'
                                    }`}
                                    style={cellBusy ? { opacity: 0.6 } : undefined}
                                  >
                                    <MaterialIcons
                                      name={checked ? 'check-box' : 'check-box-outline-blank'}
                                      size={17}
                                      color={checked ? colors.primary : colors.inkSubtle}
                                    />
                                    <Text
                                      className={`text-xs font-semibold ${
                                        checked ? 'text-primary' : 'text-ink-muted'
                                      }`}
                                    >
                                      {doc.name}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                          </View>
                        </View>
                      ))}
                    </View>
                  )}
                </Card>
              )}
            </>
          )}
        </View>
      </ScrollView>

      {/* Create / Customize Document Modal */}
      <GlassModal
        visible={docModalMode !== null}
        onRequestClose={() => {
          if (!savingDoc) setDocModalMode(null);
        }}
        maxWidth={540}
        maxHeight="92%"
      >
        <View className="flex-row items-center justify-between border-b border-border px-5 py-4">
          <View className="flex-1 gap-0.5 pr-2">
            <Text className="text-base font-bold text-ink">
              {docModalMode === 'create'
                ? 'Create Barangay Document Type'
                : 'Customize Document for Your Barangay'}
            </Text>
            <Text className="text-xs text-ink-muted" numberOfLines={1}>
              {docModalMode === 'create'
                ? 'Only residents in your barangay will see this document.'
                : editingDoc?.name}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              if (!savingDoc) setDocModalMode(null);
            }}
            hitSlop={8}
          >
            <MaterialIcons name="close" size={20} color={colors.inkMuted} />
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator keyboardShouldPersistTaps="handled">
          <View className="gap-4 p-5">
            <View className="gap-1.5">
              <Text className="text-xs font-semibold text-ink">Document Name *</Text>
              <TextInput
                value={draftName}
                onChangeText={setDraftName}
                placeholder="e.g. Certificate of Good Moral Character"
                placeholderTextColor={colors.inkSubtle}
                maxLength={120}
                editable={!savingDoc}
                className="rounded-xl border border-border-strong bg-surface-input px-3.5 py-2.5 text-sm font-semibold text-ink"
              />
            </View>

            <View className="flex-row gap-3">
              <View className="flex-1 gap-1.5">
                <Text className="text-xs font-semibold text-ink">Fee (PHP, 0 = Free)</Text>
                <TextInput
                  value={draftFee}
                  onChangeText={setDraftFee}
                  keyboardType="decimal-pad"
                  editable={!savingDoc}
                  className="rounded-xl border border-border-strong bg-surface-input px-3.5 py-2.5 text-sm font-semibold text-ink"
                />
              </View>
              <View className="flex-1 gap-1.5">
                <Text className="text-xs font-semibold text-ink">
                  Processing Time (Working Days)
                </Text>
                <TextInput
                  value={draftProcessingDays}
                  onChangeText={(val) => setDraftProcessingDays(sanitizeDigitsOnly(val, 2))}
                  keyboardType="number-pad"
                  maxLength={2}
                  editable={!savingDoc}
                  className="rounded-xl border border-border-strong bg-surface-input px-3.5 py-2.5 text-sm font-semibold text-ink"
                />
              </View>
            </View>

            <View className="gap-1.5">
              <View className="flex-row flex-wrap gap-1.5">
                {PROCESSING_PRESETS.map((preset) => {
                  const selected = Number.parseInt(draftProcessingDays, 10) === preset.days;
                  return (
                    <Pressable
                      key={preset.days}
                      onPress={() => setDraftProcessingDays(String(preset.days))}
                      disabled={savingDoc}
                      className={`rounded-full border px-3 py-1 ${
                        selected
                          ? 'border-primary bg-primary-50'
                          : 'border-border bg-surface-muted'
                      }`}
                    >
                      <Text
                        className={`text-xs font-semibold ${
                          selected ? 'text-primary' : 'text-ink-muted'
                        }`}
                      >
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text className="text-xs text-ink-muted">
                Estimated pickup date for requests filed today:{' '}
                <Text className="font-bold text-primary">
                  {formatSlotDate(
                    calculateEstimatedPickupDate(Number.parseInt(draftProcessingDays || '1', 10))
                  )}
                </Text>
              </Text>
            </View>

            <View className="gap-1.5">
              <Text className="text-xs font-semibold text-ink">Description (shown to residents)</Text>
              <TextInput
                value={draftDescription}
                onChangeText={setDraftDescription}
                placeholder="Write a simple description that any resident can easily understand."
                placeholderTextColor={colors.inkSubtle}
                multiline
                numberOfLines={3}
                maxLength={600}
                editable={!savingDoc}
                className="min-h-[82px] rounded-xl border border-border-strong bg-surface-input px-3.5 py-2.5 text-sm text-ink"
                textAlignVertical="top"
              />
            </View>

            <View className="gap-2 rounded-xl border border-border bg-surface-muted p-3.5">
              <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                Requirements Needed ({draftSelectedReqKeys.length} selected)
              </Text>
              {requirements.length === 0 ? (
                <Text className="text-xs text-ink-muted">
                  No requirements available yet. Add requirements from the Requirements Matrix tab.
                </Text>
              ) : (
                <View className="gap-2">
                  {requirements.map((req) => {
                    const checked = draftSelectedReqKeys.includes(req.key);
                    return (
                      <Pressable
                        key={req.key}
                        onPress={() => toggleDraftReqKey(req.key)}
                        disabled={savingDoc}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked }}
                        className={`flex-row items-start gap-2.5 rounded-lg border px-3 py-2.5 ${
                          checked
                            ? 'border-primary bg-primary-50'
                            : 'border-border bg-surface'
                        }`}
                      >
                        <MaterialIcons
                          name={checked ? 'check-box' : 'check-box-outline-blank'}
                          size={19}
                          color={checked ? colors.primary : colors.inkSubtle}
                        />
                        <View className="flex-1">
                          <Text
                            className={`text-xs font-bold ${
                              checked ? 'text-primary' : 'text-ink'
                            }`}
                          >
                            {req.label}
                          </Text>
                          {req.description ? (
                            <Text className="text-[11px] text-ink-muted">{req.description}</Text>
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>

            {docModalMode === 'edit' ? (
              <Pressable
                onPress={() => setDraftEnabled((prev) => !prev)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: draftEnabled }}
                className="flex-row items-center justify-between rounded-xl border border-border bg-surface-muted px-3.5 py-3"
              >
                <Text className="text-sm font-semibold text-ink">
                  Available for Residents in Your Barangay
                </Text>
                <MaterialIcons
                  name={draftEnabled ? 'check-circle' : 'cancel'}
                  size={20}
                  color={draftEnabled ? colors.success : colors.inkSubtle}
                />
              </Pressable>
            ) : null}

            {docModalError ? <Banner tone="error" message={docModalError} /> : null}

            <View className="flex-row justify-end gap-2.5">
              <Button
                label="Cancel"
                variant="outline"
                size="sm"
                disabled={savingDoc}
                onPress={() => setDocModalMode(null)}
              />
              <Button
                label={docModalMode === 'create' ? 'Create Document' : 'Save Settings'}
                variant="primary"
                size="sm"
                loading={savingDoc}
                onPress={() => void handleSaveDocumentModal()}
              />
            </View>
          </View>
        </ScrollView>
      </GlassModal>

      {/* Add Custom Requirement Modal */}
      <GlassModal
        visible={reqModalOpen}
        onRequestClose={() => {
          if (!savingReq) setReqModalOpen(false);
        }}
        maxWidth={500}
        maxHeight="90%"
      >
        <View className="flex-row items-center justify-between border-b border-border px-5 py-4">
          <View className="flex-1 gap-0.5 pr-2">
            <Text className="text-base font-bold text-ink">Add Barangay Requirement</Text>
            <Text className="text-xs text-ink-muted">
              Example: Mayor&apos;s Permit, Purok Endorsement, Senior Citizen ID.
            </Text>
          </View>
          <Pressable
            onPress={() => {
              if (!savingReq) setReqModalOpen(false);
            }}
            hitSlop={8}
          >
            <MaterialIcons name="close" size={20} color={colors.inkMuted} />
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator keyboardShouldPersistTaps="handled">
          <View className="gap-4 p-5">
            <View className="gap-1.5">
              <Text className="text-xs font-semibold text-ink">Requirement Name *</Text>
              <TextInput
                value={newReqLabel}
                onChangeText={setNewReqLabel}
                placeholder="e.g. Mayor's Permit"
                placeholderTextColor={colors.inkSubtle}
                maxLength={120}
                editable={!savingReq}
                className="rounded-xl border border-border-strong bg-surface-input px-3.5 py-2.5 text-sm font-semibold text-ink"
              />
            </View>

            <View className="gap-1.5">
              <Text className="text-xs font-semibold text-ink">
                Simple Instructions for Residents (optional)
              </Text>
              <TextInput
                value={newReqDescription}
                onChangeText={setNewReqDescription}
                placeholder="e.g. Take a clear photo of your latest City or Municipal Mayor's Permit."
                placeholderTextColor={colors.inkSubtle}
                multiline
                numberOfLines={2}
                maxLength={400}
                editable={!savingReq}
                className="min-h-[68px] rounded-xl border border-border-strong bg-surface-input px-3.5 py-2.5 text-sm text-ink"
                textAlignVertical="top"
              />
            </View>

            <View className="gap-2 rounded-xl border border-border bg-surface-muted p-3.5">
              <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                Require This For ({newReqDocIds.length} selected)
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {documents.map((doc) => {
                  const checked = newReqDocIds.includes(doc.id);
                  return (
                    <Pressable
                      key={doc.id}
                      onPress={() => toggleNewReqDocId(doc.id)}
                      disabled={savingReq}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      className={`flex-row items-center gap-1.5 rounded-full border px-3 py-1.5 ${
                        checked
                          ? 'border-primary bg-primary-50'
                          : 'border-border bg-surface'
                      }`}
                    >
                      <MaterialIcons
                        name={checked ? 'check-box' : 'check-box-outline-blank'}
                        size={17}
                        color={checked ? colors.primary : colors.inkSubtle}
                      />
                      <Text
                        className={`text-xs font-semibold ${
                          checked ? 'text-primary' : 'text-ink-muted'
                        }`}
                      >
                        {doc.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {reqModalError ? <Banner tone="error" message={reqModalError} /> : null}

            <View className="flex-row justify-end gap-2.5">
              <Button
                label="Cancel"
                variant="outline"
                size="sm"
                disabled={savingReq}
                onPress={() => setReqModalOpen(false)}
              />
              <Button
                label="Add Requirement"
                variant="primary"
                size="sm"
                icon="add"
                loading={savingReq}
                onPress={() => void handleSaveNewRequirement()}
              />
            </View>
          </View>
        </ScrollView>
      </GlassModal>
    </>
  );
}
