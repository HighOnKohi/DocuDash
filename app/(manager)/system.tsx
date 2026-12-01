import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';

import { LiveStatusPill } from '@/components/AnalyticsCharts';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { FLOATING_NAV_CLEARANCE } from '@/components/FloatingPillNavBar';
import { GlassModal, useGlassCanvasStyle } from '@/components/GlassSurface';
import { Banner, EmptyState, LoadingState } from '@/components/StateView';
import {
  formatFee,
  formatProcessingTime,
  slugifyRequirementKey,
} from '@/constants/format';
import { sanitizeDigitsOnly } from '@/constants/phone';
import { useManagerData } from '@/contexts/ManagerDataContext';
import { useTheme } from '@/contexts/ThemeContext';
import {
  createDocumentTypeConfig,
  runManagerRetentionPurge,
  updateDocumentTypeConfig,
} from '@/services/managerService';
import { toServiceError } from '@/services/supabase';
import type {
  DocumentType,
  PurgeAttachmentsResponse,
  RequiredDocSpec,
} from '@/types/database';

const PROCESSING_PRESETS = [
  { label: 'Same Day', days: 0 },
  { label: '1 Day', days: 1 },
  { label: '2 Days', days: 2 },
  { label: '3 Days', days: 3 },
  { label: '5 Days', days: 5 },
] as const;

export default function ManagerSystemScreen() {
  const { colors } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const { data, loading, refreshing, error, lastSyncedAt, refresh } = useManagerData();

  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(
    null
  );

  // Document type create / edit modal
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingDoc, setEditingDoc] = useState<DocumentType | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftFee, setDraftFee] = useState('0');
  const [draftProcessingDays, setDraftProcessingDays] = useState('1');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftActive, setDraftActive] = useState(true);
  const [draftRequiredDocs, setDraftRequiredDocs] = useState<RequiredDocSpec[]>([]);
  const [newReqLabel, setNewReqLabel] = useState('');
  const [newReqDesc, setNewReqDesc] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [savingDoc, setSavingDoc] = useState(false);

  // Retention purge state
  const [retentionDaysInput, setRetentionDaysInput] = useState('30');
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [lastPurgeResult, setLastPurgeResult] = useState<PurgeAttachmentsResponse | null>(null);

  function openCreateModal() {
    setModalMode('create');
    setEditingDoc(null);
    setDraftName('');
    setDraftFee('0');
    setDraftProcessingDays('1');
    setDraftDescription('');
    setDraftActive(true);
    setDraftRequiredDocs([
      {
        key: 'valid_id',
        label: 'Valid government-issued ID',
        description: 'Clear photo of a current ID showing your full name and address.',
      },
    ]);
    setNewReqLabel('');
    setNewReqDesc('');
    setModalError(null);
    setFeedback(null);
  }

  function openDocEditor(doc: DocumentType) {
    setModalMode('edit');
    setEditingDoc(doc);
    setDraftName(doc.name);
    setDraftFee(String(doc.fee));
    setDraftProcessingDays(String(doc.processing_days ?? 1));
    setDraftDescription(doc.description);
    setDraftActive(doc.is_active);
    setDraftRequiredDocs(doc.required_docs ?? []);
    setNewReqLabel('');
    setNewReqDesc('');
    setModalError(null);
    setFeedback(null);
  }

  function closeModal() {
    if (savingDoc) return;
    setModalMode(null);
    setEditingDoc(null);
    setModalError(null);
  }

  function handleAddRequirementToDraft() {
    const label = newReqLabel.trim();
    if (label.length < 2) {
      setModalError('Enter a requirement name (at least 2 characters) before adding.');
      return;
    }
    const key = slugifyRequirementKey(label);
    if (draftRequiredDocs.some((item) => item.key === key)) {
      setModalError('This requirement is already in the list.');
      return;
    }
    setModalError(null);
    setDraftRequiredDocs((prev) => [
      ...prev,
      { key, label, description: newReqDesc.trim() },
    ]);
    setNewReqLabel('');
    setNewReqDesc('');
  }

  function handleRemoveRequirementFromDraft(key: string) {
    setDraftRequiredDocs((prev) => prev.filter((item) => item.key !== key));
  }

  async function handleSaveDoc() {
    setModalError(null);
    const numericFee = Number.parseFloat(draftFee.trim());
    if (!Number.isFinite(numericFee) || numericFee < 0 || numericFee > 100000) {
      setModalError('Enter a valid fee amount between PHP 0 and PHP 100,000.');
      return;
    }

    const parsedDays = Number.parseInt(draftProcessingDays.trim(), 10);
    if (!Number.isInteger(parsedDays) || parsedDays < 0 || parsedDays > 60) {
      setModalError('Estimated processing time must be between 0 and 60 working days.');
      return;
    }

    if (modalMode === 'create') {
      const trimmedName = draftName.trim();
      if (trimmedName.length < 3 || trimmedName.length > 120) {
        setModalError('Document name must be between 3 and 120 characters.');
        return;
      }

      setSavingDoc(true);
      try {
        const res = await createDocumentTypeConfig({
          name: trimmedName,
          description: draftDescription.trim(),
          fee: numericFee,
          processingDays: parsedDays,
          isActive: draftActive,
          requiredDocs: draftRequiredDocs,
        });
        await refresh({ silent: true });
        setFeedback({ tone: 'success', message: res.message });
        setModalMode(null);
      } catch (err) {
        setModalError(toServiceError(err, 'Unable to create document type.').message);
      } finally {
        setSavingDoc(false);
      }
      return;
    }

    if (!editingDoc) return;

    setSavingDoc(true);
    try {
      const res = await updateDocumentTypeConfig({
        documentTypeId: editingDoc.id,
        fee: numericFee,
        processingDays: parsedDays,
        isActive: draftActive,
        description: draftDescription.trim(),
        requiredDocs: draftRequiredDocs,
      });
      await refresh({ silent: true });
      setFeedback({ tone: 'success', message: res.message });
      setModalMode(null);
      setEditingDoc(null);
    } catch (err) {
      setModalError(toServiceError(err, 'Unable to update document type.').message);
    } finally {
      setSavingDoc(false);
    }
  }

  async function handleRetentionPurge(dryRun: boolean) {
    const parsedDays = Number.parseInt(retentionDaysInput.trim(), 10);
    if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 365) {
      setFeedback({
        tone: 'error',
        message: 'Retention days must be a whole number between 1 and 365.',
      });
      return;
    }

    setPurgeBusy(true);
    setFeedback(null);
    try {
      const res = await runManagerRetentionPurge({ dryRun, retentionDays: parsedDays });
      if (res.purgeResult) {
        setLastPurgeResult(res.purgeResult);
      }
      if (!dryRun) {
        await refresh({ silent: true });
      }
      setFeedback({ tone: 'success', message: res.message });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: toServiceError(err, 'Unable to run attachment retention purge.').message,
      });
    } finally {
      setPurgeBusy(false);
    }
  }

  if (loading && !data) {
    return (
      <View className="flex-1 p-6">
        <LoadingState message="Loading platform configuration..." />
      </View>
    );
  }

  return (
    <>
      <ScrollView
        className="flex-1 bg-surface-muted"
        style={glassCanvasStyle}
        contentContainerStyle={{ padding: 20, paddingBottom: FLOATING_NAV_CLEARANCE, gap: 18 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh({ silent: true })}
            tintColor={colors.primary}
          />
        }
      >
        <View className="flex-row flex-wrap items-center justify-between gap-3">
          <View className="flex-1 gap-1">
            <View className="flex-row flex-wrap items-center gap-2.5">
              <Text className="text-2xl font-extrabold text-ink">
                Platform &amp; RA 10173 Maintenance
              </Text>
              <LiveStatusPill lastSyncedAt={lastSyncedAt} />
            </View>
            <Text className="text-sm text-ink-muted">
              Manage default document types inherited by all barangays and run 30-day attachment
              retention purges.
            </Text>
          </View>
          <Button
            label="Refresh"
            variant="outline"
            size="sm"
            icon="refresh"
            loading={refreshing}
            onPress={() => void refresh({ silent: true })}
          />
        </View>

        {error ? <Banner tone="error" message={error} /> : null}
        {feedback ? <Banner tone={feedback.tone} message={feedback.message} /> : null}

        {/* Section 1: Default Document Types Catalogue */}
        <Card
          title="Default Document Types Catalogue"
          subtitle="Global defaults available to every barangay (each barangay admin can customize fees, processing time, requirements, or create barangay-exclusive documents)."
          rightSlot={
            <Button
              label="New Default Document"
              size="sm"
              icon="add"
              onPress={openCreateModal}
            />
          }
        >
          {!data || data.documentTypes.length === 0 ? (
            <EmptyState
              icon="description"
              title="No default document types configured"
              description="Add default barangay certificates here so newly onboarded barangays start with a ready catalogue."
              actionLabel="Add Default Document"
              onAction={openCreateModal}
            />
          ) : (
            <View className="gap-2.5">
              {data.documentTypes.map((doc) => (
                <View
                  key={doc.id}
                  className="flex-row flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-surface-muted p-4"
                >
                  <View className="min-w-[220px] flex-1 gap-1.5">
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text className="text-base font-bold text-ink">{doc.name}</Text>
                      <View className="rounded-full border border-primary-200 bg-primary-50 px-2.5 py-0.5">
                        <Text className="text-xs font-bold text-primary">
                          {formatFee(doc.fee)}
                        </Text>
                      </View>
                      <View className="rounded-full border border-border bg-surface px-2.5 py-0.5">
                        <Text className="text-xs font-semibold text-ink-muted">
                          {formatProcessingTime(doc.processing_days)}
                        </Text>
                      </View>
                      <View
                        className={`rounded-full px-2 py-0.5 ${
                          doc.is_active
                            ? 'bg-emerald-100 dark:bg-emerald-950'
                            : 'bg-surface'
                        }`}
                      >
                        <Text
                          className={`text-[10px] font-bold uppercase ${
                            doc.is_active
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-ink-subtle'
                          }`}
                        >
                          {doc.is_active ? 'Active' : 'Disabled'}
                        </Text>
                      </View>
                    </View>
                    <Text className="text-xs leading-5 text-ink-muted">{doc.description}</Text>
                    <Text className="text-[11px] font-medium text-ink-subtle">
                      Default requirements ({doc.required_docs?.length ?? 0}):{' '}
                      {(doc.required_docs ?? []).map((r) => r.label).join(', ') || 'None'}
                    </Text>
                  </View>

                  <Button
                    label="Edit"
                    size="sm"
                    variant="outline"
                    icon="edit"
                    onPress={() => openDocEditor(doc)}
                  />
                </View>
              ))}
            </View>
          )}
        </Card>

        {/* Section 2: RA 10173 30-Day Retention Purge */}
        <Card
          title="RA 10173 Attachment Retention Purge"
          subtitle="Purges expired ID files from private Storage on requests completed or rejected past the retention period. Counts only — zero PII viewed."
        >
          <View className="gap-4">
            <View className="gap-1.5">
              <Text className="text-xs font-semibold text-ink">
                Retention Window (Days, default 30)
              </Text>
              <TextInput
                value={retentionDaysInput}
                onChangeText={(value) => setRetentionDaysInput(sanitizeDigitsOnly(value, 3))}
                keyboardType="number-pad"
                editable={!purgeBusy}
                className="max-w-[160px] rounded-xl border border-border-strong bg-surface-input px-3.5 py-2.5 text-sm font-semibold text-ink"
              />
            </View>

            <View className="flex-row flex-wrap gap-2.5">
              <Button
                label="Preview Expired Count (Dry Run)"
                variant="outline"
                size="sm"
                icon="search"
                loading={purgeBusy}
                onPress={() => void handleRetentionPurge(true)}
              />
              <Button
                label="Purge Expired Attachments"
                variant="danger"
                size="sm"
                icon="cleaning-services"
                loading={purgeBusy}
                onPress={() => void handleRetentionPurge(false)}
              />
            </View>

            {lastPurgeResult ? (
              <View className="gap-1.5 rounded-xl border border-border bg-surface-muted p-3.5">
                <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                  {lastPurgeResult.dryRun ? 'Dry Run Summary' : 'Purge Result'} (
                  {lastPurgeResult.retentionDays} days)
                </Text>
                <Text className="text-sm text-ink">
                  Eligible attachments: <Text className="font-bold">{lastPurgeResult.matchedCount}</Text> ·
                  Purged: <Text className="font-bold">{lastPurgeResult.purgedCount}</Text> ·
                  Failed: <Text className="font-bold">{lastPurgeResult.failedCount}</Text> ·
                  Requests affected:{' '}
                  <Text className="font-bold">{lastPurgeResult.affectedRequestCount}</Text>
                </Text>
              </View>
            ) : null}
          </View>
        </Card>
      </ScrollView>

      {/* Create / Edit Default Document Type Modal */}
      <GlassModal
        visible={modalMode !== null}
        onRequestClose={closeModal}
        maxWidth={520}
        maxHeight="92%"
      >
        <View className="flex-row items-center justify-between border-b border-border px-5 py-4">
          <View className="flex-1 gap-0.5 pr-2">
            <Text className="text-base font-bold text-ink">
              {modalMode === 'create'
                ? 'Add New Default Document Type'
                : 'Edit Default Document Type'}
            </Text>
            <Text className="text-xs text-ink-muted" numberOfLines={1}>
              {modalMode === 'create'
                ? 'Available as a default across all barangays.'
                : editingDoc?.name}
            </Text>
          </View>
          <Pressable onPress={closeModal} hitSlop={8}>
            <MaterialIcons name="close" size={20} color={colors.inkMuted} />
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator keyboardShouldPersistTaps="handled">
          <View className="gap-4 p-5">
            {modalMode === 'create' ? (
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
            ) : null}

            <View className="flex-row gap-3">
              <View className="flex-1 gap-1.5">
                <Text className="text-xs font-semibold text-ink">Default Fee (PHP, 0 = Free)</Text>
                <TextInput
                  value={draftFee}
                  onChangeText={setDraftFee}
                  keyboardType="decimal-pad"
                  editable={!savingDoc}
                  className="rounded-xl border border-border-strong bg-surface-input px-3.5 py-2.5 text-sm font-semibold text-ink"
                />
              </View>
              <View className="flex-1 gap-1.5">
                <Text className="text-xs font-semibold text-ink">Processing Time (Working Days)</Text>
                <TextInput
                  value={draftProcessingDays}
                  onChangeText={(value) => setDraftProcessingDays(sanitizeDigitsOnly(value, 2))}
                  keyboardType="number-pad"
                  maxLength={2}
                  editable={!savingDoc}
                  className="rounded-xl border border-border-strong bg-surface-input px-3.5 py-2.5 text-sm font-semibold text-ink"
                />
              </View>
            </View>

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

            <View className="gap-1.5">
              <Text className="text-xs font-semibold text-ink">Description</Text>
              <TextInput
                value={draftDescription}
                onChangeText={setDraftDescription}
                placeholder="Plain-language explanation of what this certificate is for."
                placeholderTextColor={colors.inkSubtle}
                multiline
                numberOfLines={3}
                maxLength={600}
                editable={!savingDoc}
                className="min-h-[84px] rounded-xl border border-border-strong bg-surface-input px-3.5 py-2.5 text-sm text-ink"
                textAlignVertical="top"
              />
            </View>

            {/* Default Requirements List */}
            <View className="gap-2.5 rounded-xl border border-border bg-surface-muted p-3.5">
              <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                Default Required Documents ({draftRequiredDocs.length})
              </Text>

              {draftRequiredDocs.map((spec) => (
                <View
                  key={spec.key}
                  className="flex-row items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
                >
                  <View className="flex-1">
                    <Text className="text-xs font-bold text-ink">{spec.label}</Text>
                    {spec.description ? (
                      <Text className="text-[11px] text-ink-muted">{spec.description}</Text>
                    ) : null}
                  </View>
                  <Pressable
                    onPress={() => handleRemoveRequirementFromDraft(spec.key)}
                    disabled={savingDoc}
                    hitSlop={8}
                  >
                    <MaterialIcons name="delete-outline" size={18} color={colors.danger} />
                  </Pressable>
                </View>
              ))}

              <View className="gap-2 border-t border-border pt-2.5">
                <TextInput
                  value={newReqLabel}
                  onChangeText={setNewReqLabel}
                  placeholder="Add requirement (e.g. Valid ID, Cedula, Mayor's Permit)"
                  placeholderTextColor={colors.inkSubtle}
                  maxLength={120}
                  editable={!savingDoc}
                  className="rounded-lg border border-border-strong bg-surface px-3 py-2 text-xs font-medium text-ink"
                />
                <TextInput
                  value={newReqDesc}
                  onChangeText={setNewReqDesc}
                  placeholder="Short helper instructions for residents (optional)"
                  placeholderTextColor={colors.inkSubtle}
                  maxLength={300}
                  editable={!savingDoc}
                  className="rounded-lg border border-border-strong bg-surface px-3 py-2 text-xs text-ink"
                />
                <Button
                  label="Add Requirement"
                  icon="add-circle-outline"
                  variant="outline"
                  size="sm"
                  disabled={savingDoc}
                  onPress={handleAddRequirementToDraft}
                />
              </View>
            </View>

            <Pressable
              onPress={() => setDraftActive((prev) => !prev)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: draftActive }}
              className="flex-row items-center justify-between rounded-xl border border-border bg-surface-muted px-3.5 py-3"
            >
              <Text className="text-sm font-semibold text-ink">Active Globally by Default</Text>
              <MaterialIcons
                name={draftActive ? 'check-circle' : 'cancel'}
                size={20}
                color={draftActive ? colors.success : colors.inkSubtle}
              />
            </Pressable>

            {modalError ? <Banner tone="error" message={modalError} /> : null}

            <View className="flex-row justify-end gap-2.5">
              <Button
                label="Cancel"
                variant="outline"
                size="sm"
                disabled={savingDoc}
                onPress={closeModal}
              />
              <Button
                label={modalMode === 'create' ? 'Create Document Type' : 'Save Changes'}
                variant="primary"
                size="sm"
                loading={savingDoc}
                onPress={() => void handleSaveDoc()}
              />
            </View>
          </View>
        </ScrollView>
      </GlassModal>
    </>
  );
}
