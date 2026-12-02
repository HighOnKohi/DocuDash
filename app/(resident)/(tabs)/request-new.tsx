import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { FLOATING_NAV_CLEARANCE } from '@/components/FloatingPillNavBar';
import { GcashPaymentDetails } from '@/components/GcashPaymentDetails';
import {
  getNestedGlassTileStyle,
  GlassSurface,
  useGlassCanvasStyle,
} from '@/components/GlassSurface';
import {
  InlineCameraCapture,
  type CapturedCameraPhoto,
} from '@/components/InlineCameraCapture';
import { Banner, EmptyState, LoadingState } from '@/components/StateView';
import { StepProgressBar, type StepProgressItem } from '@/components/StepProgressBar';
import { TextField } from '@/components/TextField';
import {
  calculateEstimatedPickupDate,
  formatFee,
  formatProcessingTime,
  formatSlotDate,
} from '@/constants/format';
import { DESKTOP_BREAKPOINT } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import {
  listAvailableDocumentsForResident,
  subscribeToBarangayCatalog,
} from '@/services/barangayCatalogService';
import { getBarangayById, openBarangayHallInMaps } from '@/services/barangayService';
import { createRequest, submitGcashPayment } from '@/services/requestService';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_BYTES,
  uploadPaymentProofFile,
  uploadRequirementAttachment,
  type UploadableFileBody,
} from '@/services/storageService';
import { ServiceError, toServiceError } from '@/services/supabase';
import type {
  Barangay,
  EffectiveDocumentType,
  PaymentMethod,
  PaymentTiming,
} from '@/types/database';

interface SelectedUpload {
  docType: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uri: string;
  webFile?: File;
}

const PURPOSE_SUGGESTIONS = [
  'Local job / employment requirement',
  'Bank account or loan application',
  'Medical or hospital assistance',
  'Senior citizen or social welfare assistance',
  'Scholarship or school enrollment',
  'Business permit application / renewal',
];

const REQUEST_STEPS: readonly StepProgressItem[] = [
  { key: 'document', label: 'Choose Document', shortLabel: 'Document' },
  { key: 'purpose', label: 'State Purpose', shortLabel: 'Purpose' },
  { key: 'requirements', label: 'Upload Requirements', shortLabel: 'Requirements' },
  { key: 'payment', label: 'Payment Option', shortLabel: 'Payment' },
  { key: 'review', label: 'Pickup Date & Review', shortLabel: 'Review' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function inferMimeType(asset: DocumentPicker.DocumentPickerAsset): string {
  if (asset.mimeType) return asset.mimeType.toLowerCase();
  const lowerName = asset.name.toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

async function readUploadBody(item: SelectedUpload): Promise<UploadableFileBody> {
  if (item.webFile) {
    return item.webFile;
  }
  const response = await fetch(item.uri);
  return response.arrayBuffer();
}

export default function NewRequestScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const { profile } = useAuth();
  const { colors, isDark } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const barangayId = profile?.barangay_id ?? null;

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [currentStep, setCurrentStep] = useState(0);
  const [highestReachedStep, setHighestReachedStep] = useState(0);

  const [barangay, setBarangay] = useState<Barangay | null>(null);
  const [documentTypes, setDocumentTypes] = useState<EffectiveDocumentType[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedDocTypeId, setSelectedDocTypeId] = useState<string | null>(null);
  const [purpose, setPurpose] = useState('');
  const [uploads, setUploads] = useState<Record<string, SelectedUpload>>({});

  // In-page camera target: either a requirement `key`, `'payment_proof'`, or `null`.
  const [activeCameraTarget, setActiveCameraTarget] = useState<string | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paymentTiming, setPaymentTiming] = useState<PaymentTiming>('pay_on_pickup');
  const [gcashRef, setGcashRef] = useState('');
  const [paymentProof, setPaymentProof] = useState<SelectedUpload | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitProgress, setSubmitProgress] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const fetchDocuments = useCallback(async () => {
    try {
      const types = await listAvailableDocumentsForResident(barangayId);
      setDocumentTypes(types);
      setSelectedDocTypeId((current) =>
        current && types.some((t) => t.id === current) ? current : (types[0]?.id ?? null)
      );
      setLoadError(null);
    } catch (error) {
      setLoadError(toServiceError(error, 'Unable to load available documents.').message);
    } finally {
      setLoadingData(false);
    }
  }, [barangayId]);

  const loadInitialData = useCallback(async () => {
    setLoadingData(true);
    setLoadError(null);
    await fetchDocuments();
  }, [fetchDocuments]);

  useEffect(() => {
    let active = true;
    void listAvailableDocumentsForResident(barangayId)
      .then((types) => {
        if (!active) return;
        setDocumentTypes(types);
        setSelectedDocTypeId((current) =>
          current && types.some((t) => t.id === current) ? current : (types[0]?.id ?? null)
        );
        setLoadError(null);
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(toServiceError(error, 'Unable to load available documents.').message);
      })
      .finally(() => {
        if (active) setLoadingData(false);
      });
    return () => {
      active = false;
    };
  }, [barangayId]);

  useEffect(() => {
    const unsubscribe = subscribeToBarangayCatalog(barangayId, () => {
      void fetchDocuments();
    });
    return unsubscribe;
  }, [barangayId, fetchDocuments]);

  useEffect(() => {
    if (!barangayId) return;
    let active = true;
    void getBarangayById(barangayId)
      .then((row) => {
        if (active) setBarangay(row);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [barangayId]);

  const selectedDocType = useMemo(
    () => documentTypes.find((item) => item.id === selectedDocTypeId) ?? null,
    [documentTypes, selectedDocTypeId]
  );

  const estimatedPickupDate = useMemo(
    () =>
      selectedDocType ? calculateEstimatedPickupDate(selectedDocType.processingDays) : null,
    [selectedDocType]
  );

  function handleSelectDocType(id: string) {
    if (id === selectedDocTypeId) return;
    setSelectedDocTypeId(id);
    setActiveCameraTarget(null);
    setHighestReachedStep(0);
    // Keep already-attached requirements whose keys are also required by the newly selected doc!
    const nextDoc = documentTypes.find((d) => d.id === id);
    const allowedKeys = new Set((nextDoc?.requiredDocs ?? []).map((r) => r.key));
    setUploads((prev) => {
      const preserved: Record<string, SelectedUpload> = {};
      for (const [key, value] of Object.entries(prev)) {
        if (allowedKeys.has(key)) {
          preserved[key] = value;
        }
      }
      return preserved;
    });
    setFormError(null);
  }

  function validateStep(stepIndex: number): string | null {
    if (stepIndex === 0) {
      if (!selectedDocType) {
        return 'Please choose the document you need before continuing.';
      }
      return null;
    }

    if (stepIndex === 1) {
      const trimmedPurpose = purpose.trim();
      if (trimmedPurpose.length < 3 || trimmedPurpose.length > 500) {
        return 'Please write or tap why you need this document (at least 3 characters).';
      }
      return null;
    }

    if (stepIndex === 2) {
      const requiredDocs = selectedDocType?.requiredDocs ?? [];
      const missingDocs = requiredDocs.filter((doc) => !uploads[doc.key]);
      if (missingDocs.length > 0) {
        return `Please take a photo or attach: ${missingDocs.map((d) => d.label).join(', ')}.`;
      }
      return null;
    }

    if (stepIndex === 3) {
      const isPayingGcashNow =
        Boolean(selectedDocType && selectedDocType.fee > 0) &&
        paymentMethod === 'gcash' &&
        paymentTiming === 'pay_now';
      const hasPartialGcashInput =
        isPayingGcashNow && (Boolean(paymentProof) || gcashRef.trim().length > 0);
      if (hasPartialGcashInput) {
        if (gcashRef.trim().length < 6) {
          return 'Enter your GCash reference number (at least 6 characters) or remove the receipt to pay later.';
        }
        if (!paymentProof) {
          return 'Attach or take a photo of your GCash receipt, or clear the reference number to pay later.';
        }
      }
      return null;
    }

    return null;
  }

  function scrollToTop() {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  function goToStep(targetIndex: number) {
    const clamped = Math.min(Math.max(targetIndex, 0), REQUEST_STEPS.length - 1);
    if (clamped > currentStep) {
      for (let i = currentStep; i < clamped; i += 1) {
        const err = validateStep(i);
        if (err) {
          setCurrentStep(i);
          setFormError(err);
          scrollToTop();
          return;
        }
      }
    }
    setFormError(null);
    setActiveCameraTarget(null);
    setCurrentStep(clamped);
    setHighestReachedStep((prev) => Math.max(prev, clamped));
    scrollToTop();
  }

  function handleNextStep() {
    const err = validateStep(currentStep);
    if (err) {
      setFormError(err);
      return;
    }
    goToStep(currentStep + 1);
  }

  function handlePrevStep() {
    if (currentStep > 0) {
      goToStep(currentStep - 1);
    }
  }

  async function handlePickFile(docTypeKey: string) {
    setFormError(null);
    setActiveCameraTarget(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [...ALLOWED_ATTACHMENT_MIME_TYPES],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;

      const mimeType = inferMimeType(asset);
      if (!(ALLOWED_ATTACHMENT_MIME_TYPES as readonly string[]).includes(mimeType)) {
        setFormError('Please select a photo (JPG, PNG, WebP) or a PDF file.');
        return;
      }

      const sizeBytes = asset.size ?? asset.file?.size ?? 0;
      if (sizeBytes > MAX_ATTACHMENT_BYTES) {
        setFormError('That file is too large. Please choose a file smaller than 5 MB.');
        return;
      }

      setUploads((prev) => ({
        ...prev,
        [docTypeKey]: {
          docType: docTypeKey,
          fileName: asset.name,
          contentType: mimeType,
          sizeBytes,
          uri: asset.uri,
          webFile: asset.file,
        },
      }));
    } catch (error) {
      setFormError(toServiceError(error, 'Unable to select file.').message);
    }
  }

  function handleCameraCaptureForRequirement(docTypeKey: string, photo: CapturedCameraPhoto) {
    setFormError(null);
    setUploads((prev) => ({
      ...prev,
      [docTypeKey]: {
        docType: docTypeKey,
        fileName: photo.fileName,
        contentType: photo.contentType,
        sizeBytes: photo.sizeBytes,
        uri: photo.uri,
        webFile: photo.webFile,
      },
    }));
    setActiveCameraTarget(null);
  }

  function handleRemoveFile(docTypeKey: string) {
    setUploads((prev) => {
      const next = { ...prev };
      delete next[docTypeKey];
      return next;
    });
  }

  async function handlePickPaymentProof() {
    setFormError(null);
    setActiveCameraTarget(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [...ALLOWED_ATTACHMENT_MIME_TYPES],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;

      const mimeType = inferMimeType(asset);
      if (!(ALLOWED_ATTACHMENT_MIME_TYPES as readonly string[]).includes(mimeType)) {
        setFormError('Please select a photo (JPG, PNG, WebP) or PDF of your GCash receipt.');
        return;
      }

      const sizeBytes = asset.size ?? asset.file?.size ?? 0;
      if (sizeBytes > MAX_ATTACHMENT_BYTES) {
        setFormError('Selected receipt is too large (max 5 MB).');
        return;
      }

      setPaymentProof({
        docType: 'payment_proof',
        fileName: asset.name,
        contentType: mimeType,
        sizeBytes,
        uri: asset.uri,
        webFile: asset.file,
      });
    } catch (error) {
      setFormError(toServiceError(error, 'Unable to select receipt file.').message);
    }
  }

  function handleCameraCaptureForReceipt(photo: CapturedCameraPhoto) {
    setFormError(null);
    setPaymentProof({
      docType: 'payment_proof',
      fileName: photo.fileName,
      contentType: photo.contentType,
      sizeBytes: photo.sizeBytes,
      uri: photo.uri,
      webFile: photo.webFile,
    });
    setActiveCameraTarget(null);
  }

  async function handleSubmit() {
    setFormError(null);

    for (let i = 0; i <= 3; i += 1) {
      const err = validateStep(i);
      if (err) {
        setCurrentStep(i);
        setFormError(err);
        scrollToTop();
        return;
      }
    }

    if (!selectedDocType) return;

    const trimmedPurpose = purpose.trim();
    const requiredDocs = selectedDocType.requiredDocs ?? [];
    const isPayingGcashNow =
      selectedDocType.fee > 0 && paymentMethod === 'gcash' && paymentTiming === 'pay_now';

    setSubmitting(true);
    let createdId: string | null = null;

    try {
      setSubmitProgress('Sending your request to the barangay...');
      const created = await createRequest({
        documentTypeId: selectedDocType.id,
        purpose: trimmedPurpose,
        paymentMethod: selectedDocType.fee > 0 ? paymentMethod : 'cash',
        paymentTiming:
          selectedDocType.fee > 0 && paymentMethod === 'gcash' ? paymentTiming : 'pay_on_pickup',
      });
      createdId = created.id;

      for (let i = 0; i < requiredDocs.length; i += 1) {
        const spec = requiredDocs[i];
        if (!spec) continue;
        const picked = uploads[spec.key];
        if (!picked) continue;

        setSubmitProgress(`Uploading ${spec.label} (${i + 1} of ${requiredDocs.length})...`);
        const fileBody = await readUploadBody(picked);
        await uploadRequirementAttachment({
          requestId: created.id,
          docType: spec.key,
          file: fileBody,
          fileName: picked.fileName,
          contentType: picked.contentType,
        });
      }

      if (isPayingGcashNow && paymentProof && gcashRef.trim().length >= 6) {
        setSubmitProgress('Sending your GCash receipt...');
        const proofBody = await readUploadBody(paymentProof);
        const proofPath = await uploadPaymentProofFile({
          requestId: created.id,
          file: proofBody,
          fileName: paymentProof.fileName,
          contentType: paymentProof.contentType,
        });
        await submitGcashPayment(created.id, gcashRef.trim(), proofPath);
      }

      setPurpose('');
      setUploads({});
      setGcashRef('');
      setPaymentProof(null);
      setActiveCameraTarget(null);
      setCurrentStep(0);
      setHighestReachedStep(0);
      router.push({
        pathname: '/(resident)/request/[id]',
        params: { id: created.id },
      });
    } catch (error) {
      const friendly =
        error instanceof ServiceError
          ? error.message
          : toServiceError(error, 'Unable to complete your request.').message;

      if (createdId) {
        router.push({
          pathname: '/(resident)/request/[id]',
          params: { id: createdId, notice: friendly },
        });
      } else {
        setFormError(friendly);
      }
    } finally {
      setSubmitting(false);
      setSubmitProgress(null);
    }
  }

  const requiredCount = selectedDocType?.requiredDocs.length ?? 0;
  const uploadedCount = selectedDocType
    ? selectedDocType.requiredDocs.filter((spec) => Boolean(uploads[spec.key])).length
    : 0;

  const barangayDisplayName = barangay?.name ?? profile?.barangay_name ?? 'Your Barangay';

  const step1Card = (
    <Card
      title="Step 1: Choose Your Document"
      subtitle={`Tap the certificate or clearance you need from ${barangayDisplayName}.`}
    >
      {documentTypes.length === 0 ? (
        <EmptyState
          icon="description"
          title="No documents available right now"
          description="Your barangay office has not enabled any document types yet. Please check again later or contact your Barangay Hall."
        />
      ) : (
        <View className={isDesktop ? 'flex-row flex-wrap gap-3.5' : 'gap-3.5'}>
          {documentTypes.map((doc) => {
            const selected = doc.id === selectedDocTypeId;
            return (
              <Pressable
                key={doc.id}
                onPress={() => handleSelectDocType(doc.id)}
                disabled={submitting}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                style={[
                  isDesktop ? { flexBasis: '48%', flexGrow: 1 } : undefined,
                  getNestedGlassTileStyle(isDark, selected),
                ]}
                className="gap-2.5 rounded-2xl border-2 p-4"
              >
                <View className="flex-row items-start justify-between gap-2.5">
                  <View className="flex-1 flex-row items-start gap-2.5">
                    <MaterialIcons
                      name={selected ? 'radio-button-checked' : 'radio-button-unchecked'}
                      size={24}
                      color={selected ? colors.primary : colors.inkSubtle}
                      style={{ marginTop: 1 }}
                    />
                    <Text className="flex-1 text-lg font-bold leading-6 text-ink">{doc.name}</Text>
                  </View>
                  <View className="rounded-full border border-primary-200 bg-primary-50 px-3 py-1">
                    <Text className="text-sm font-extrabold text-primary">
                      {formatFee(doc.fee)}
                    </Text>
                  </View>
                </View>

                {doc.description ? (
                  <Text className="pl-8 text-sm leading-5 text-ink-muted">{doc.description}</Text>
                ) : null}

                <View className="flex-row flex-wrap items-center gap-2 pl-8 pt-0.5">
                  <View className="flex-row items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1">
                    <MaterialIcons name="schedule" size={14} color={colors.primary} />
                    <Text className="text-xs font-bold text-ink">
                      {formatProcessingTime(doc.processingDays)}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1">
                    <MaterialIcons name="checklist" size={14} color={colors.inkMuted} />
                    <Text className="text-xs font-semibold text-ink-muted">
                      {doc.requiredDocs.length}{' '}
                      {doc.requiredDocs.length === 1 ? 'requirement' : 'requirements'}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
    </Card>
  );

  const step2Card = (
    <Card
      title="Step 2: State Purpose"
      subtitle="Tell the barangay office where you will use this document, or tap a common reason below."
    >
      <View className="gap-3.5">
        <TextField
          label="Purpose of request"
          value={purpose}
          onChangeText={(text) => {
            setPurpose(text);
            if (formError) setFormError(null);
          }}
          placeholder="Example: For job application, hospital help, or bank account"
          multiline
          numberOfLines={3}
          maxLength={500}
          editable={!submitting}
          required
        />
        <View className="gap-2">
          <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
            Quick choices (tap to fill):
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {PURPOSE_SUGGESTIONS.map((suggestion) => {
              const isSelected = purpose.trim() === suggestion;
              return (
                <Pressable
                  key={suggestion}
                  onPress={() => {
                    setPurpose(suggestion);
                    if (formError) setFormError(null);
                  }}
                  disabled={submitting}
                  style={getNestedGlassTileStyle(isDark, isSelected)}
                  className="min-h-[40px] justify-center rounded-full border px-3.5 py-2"
                >
                  <Text
                    className={`text-sm font-semibold ${
                      isSelected ? 'text-primary' : 'text-ink-muted'
                    }`}
                  >
                    {suggestion}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Card>
  );

  const step3Card = selectedDocType ? (
        <Card
          title="Step 3: Upload Requirements"
          subtitle="Use your camera right here to take a clear photo, or choose a file from your device."
        >
          <View className="gap-4">
            {selectedDocType.requiredDocs.length === 0 ? (
              <Banner
                tone="success"
                message="No extra IDs or documents need to be uploaded for this request."
              />
            ) : (
              selectedDocType.requiredDocs.map((spec, index) => {
                const picked = uploads[spec.key];
                const isCameraOpen = activeCameraTarget === spec.key;
                const isImage = Boolean(picked && picked.contentType !== 'application/pdf');

                return (
                  <View
                    key={spec.key}
                    className="gap-3 rounded-2xl border border-border-strong bg-surface-muted p-4"
                  >
                    <View className="flex-row items-start justify-between gap-2.5">
                      <View className="flex-1 gap-1">
                        <View className="flex-row items-center gap-2">
                          <View
                            className={`h-6 w-6 items-center justify-center rounded-full ${
                              picked ? 'bg-emerald-600' : 'bg-primary'
                            }`}
                          >
                            {picked ? (
                              <MaterialIcons name="check" size={15} color="#FFFFFF" />
                            ) : (
                              <Text className="text-xs font-extrabold text-white">{index + 1}</Text>
                            )}
                          </View>
                          <Text className="flex-1 text-base font-bold text-ink">
                            {spec.label}
                          </Text>
                        </View>
                        {spec.description ? (
                          <Text className="pl-8 text-sm leading-5 text-ink-muted">
                            {spec.description}
                          </Text>
                        ) : null}
                      </View>
                      {picked ? (
                        <View className="rounded-full bg-emerald-100 px-2.5 py-1 dark:bg-emerald-950">
                          <Text className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                            Ready
                          </Text>
                        </View>
                      ) : (
                        <View className="rounded-full bg-amber-100 px-2.5 py-1 dark:bg-amber-950">
                          <Text className="text-xs font-bold text-amber-900 dark:text-amber-300">
                            Needed
                          </Text>
                        </View>
                      )}
                    </View>

                    {/* In-page live camera capture */}
                    {isCameraOpen ? (
                      <InlineCameraCapture
                        label={spec.label}
                        onCapture={(photo) => handleCameraCaptureForRequirement(spec.key, photo)}
                        onClose={() => setActiveCameraTarget(null)}
                      />
                    ) : picked ? (
                      <View className="gap-3 rounded-xl border border-emerald-300 bg-surface p-3 dark:border-emerald-800">
                        {isImage ? (
                          <View className="overflow-hidden rounded-lg border border-border bg-surface-muted">
                            <Image
                              source={{ uri: picked.uri }}
                              resizeMode="contain"
                              style={{ width: '100%', height: 180 }}
                              accessibilityLabel={`Attached photo for ${spec.label}`}
                            />
                          </View>
                        ) : null}

                        <View className="flex-row items-center gap-2.5">
                          <MaterialIcons
                            name={
                              picked.contentType === 'application/pdf'
                                ? 'picture-as-pdf'
                                : 'check-circle'
                            }
                            size={20}
                            color={colors.success}
                          />
                          <View className="flex-1">
                            <Text className="text-sm font-semibold text-ink" numberOfLines={1}>
                              {picked.fileName}
                            </Text>
                            {picked.sizeBytes > 0 ? (
                              <Text className="text-xs text-ink-subtle">
                                {formatBytes(picked.sizeBytes)}
                              </Text>
                            ) : null}
                          </View>
                        </View>

                        <View className="flex-row flex-wrap gap-2">
                          <Button
                            label="Retake Photo"
                            icon="photo-camera"
                            variant="outline"
                            size="sm"
                            disabled={submitting}
                            onPress={() => setActiveCameraTarget(spec.key)}
                          />
                          <Button
                            label="Change File"
                            icon="upload-file"
                            variant="outline"
                            size="sm"
                            disabled={submitting}
                            onPress={() => void handlePickFile(spec.key)}
                          />
                          <Button
                            label="Remove"
                            icon="delete-outline"
                            variant="ghost"
                            size="sm"
                            disabled={submitting}
                            onPress={() => handleRemoveFile(spec.key)}
                          />
                        </View>
                      </View>
                    ) : (
                      <View className="flex-row flex-wrap gap-2.5">
                        <View className="min-w-[148px] flex-1">
                          <Button
                            label="Take Photo"
                            icon="photo-camera"
                            variant="primary"
                            size="md"
                            disabled={submitting}
                            onPress={() => setActiveCameraTarget(spec.key)}
                            fullWidth
                          />
                        </View>
                        <View className="min-w-[148px] flex-1">
                          <Button
                            label="Choose File"
                            icon="upload-file"
                            variant="outline"
                            size="md"
                            disabled={submitting}
                            onPress={() => void handlePickFile(spec.key)}
                            fullWidth
                          />
                        </View>
                      </View>
                    )}
                  </View>
                );
              })
            )}

            <View className="flex-row items-start gap-2 rounded-xl border border-border bg-surface-muted p-3">
              <MaterialIcons name="lock" size={16} color={colors.primary} style={{ marginTop: 2 }} />
              <Text className="flex-1 text-xs leading-5 text-ink-muted">
                Your photos are private and safe (RA 10173). Only authorized barangay staff can
                view them to process your document, and photos are automatically deleted 30 days
                after completion.
              </Text>
            </View>
          </View>
        </Card>
  ) : null;

  const step4Card = selectedDocType ? (
    <Card
      title="Step 4: Payment Option (GCash / Cash)"
      subtitle={
        selectedDocType.fee > 0
          ? `Document fee: ${formatFee(selectedDocType.fee)}. Choose how you want to pay.`
          : 'No payment needed — this certificate is Free.'
      }
    >
          {selectedDocType.fee <= 0 ? (
            <Banner tone="success" message="This document is completely FREE (PHP 0.00)." />
          ) : (
            <View className="gap-3">
              <Pressable
                onPress={() => {
                  setPaymentMethod('cash');
                  setPaymentTiming('pay_on_pickup');
                }}
                disabled={submitting}
                accessibilityRole="radio"
                accessibilityState={{ selected: paymentMethod === 'cash' }}
                style={getNestedGlassTileStyle(isDark, paymentMethod === 'cash')}
                className="flex-row items-start gap-3 rounded-2xl border-2 p-4"
              >
                <MaterialIcons
                  name={
                    paymentMethod === 'cash' ? 'radio-button-checked' : 'radio-button-unchecked'
                  }
                  size={24}
                  color={paymentMethod === 'cash' ? colors.primary : colors.inkSubtle}
                />
                <View className="flex-1 gap-0.5">
                  <Text className="text-base font-bold text-ink">
                    Pay Cash at Barangay Hall
                  </Text>
                  <Text className="text-sm leading-5 text-ink-muted">
                    Pay {formatFee(selectedDocType.fee)} in cash when you pick up your document.
                  </Text>
                </View>
              </Pressable>

              <Pressable
                onPress={() => {
                  setPaymentMethod('gcash');
                  setPaymentTiming('pay_now');
                }}
                disabled={submitting}
                accessibilityRole="radio"
                accessibilityState={{ selected: paymentMethod === 'gcash' }}
                style={getNestedGlassTileStyle(isDark, paymentMethod === 'gcash')}
                className="flex-row items-start gap-3 rounded-2xl border-2 p-4"
              >
                <MaterialIcons
                  name={
                    paymentMethod === 'gcash' ? 'radio-button-checked' : 'radio-button-unchecked'
                  }
                  size={24}
                  color={paymentMethod === 'gcash' ? colors.primary : colors.inkSubtle}
                />
                <View className="flex-1 gap-0.5">
                  <Text className="text-base font-bold text-ink">Pay Now with GCash</Text>
                  <Text className="text-sm leading-5 text-ink-muted">
                    Scan your barangay&apos;s GCash QR code and upload your receipt now (or later
                    from your request status page).
                  </Text>
                </View>
              </Pressable>

              {paymentMethod === 'gcash' ? (
                <View className="gap-3 rounded-xl border border-border bg-surface-muted p-4">
                  <GcashPaymentDetails
                    barangay={barangay}
                    emptyTone="info"
                    emptyMessage="Your barangay office has not uploaded a GCash QR image yet. You can still submit now and pay Cash upon pickup."
                  />

                  <View className="rounded-xl border border-border-strong bg-surface px-3.5 py-3">
                    <Text className="text-xs font-bold text-primary">
                      GCash Reference Number (optional now)
                    </Text>
                    <TextInput
                      value={gcashRef}
                      onChangeText={setGcashRef}
                      placeholder="Enter GCash reference number"
                      placeholderTextColor={colors.inkSubtle}
                      maxLength={64}
                      editable={!submitting}
                      className="mt-1 min-h-[30px] p-0 text-base font-semibold text-ink"
                    />
                  </View>

                  {activeCameraTarget === 'payment_proof' ? (
                    <InlineCameraCapture
                      label="GCash Payment Receipt"
                      onCapture={handleCameraCaptureForReceipt}
                      onClose={() => setActiveCameraTarget(null)}
                    />
                  ) : paymentProof ? (
                    <View className="flex-row items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-3 dark:border-emerald-800 dark:bg-emerald-950/50">
                      <Text
                        className="flex-1 text-sm font-semibold text-emerald-900 dark:text-emerald-200"
                        numberOfLines={1}
                      >
                        Receipt: {paymentProof.fileName}
                      </Text>
                      <Pressable onPress={() => setPaymentProof(null)} hitSlop={8}>
                        <MaterialIcons name="close" size={20} color={colors.inkSubtle} />
                      </Pressable>
                    </View>
                  ) : (
                    <View className="flex-row flex-wrap gap-2">
                      <View className="min-w-[130px] flex-1">
                        <Button
                          label="Upload Receipt"
                          icon="upload-file"
                          variant="outline"
                          size="sm"
                          disabled={submitting}
                          onPress={() => void handlePickPaymentProof()}
                          fullWidth
                        />
                      </View>
                      <View className="min-w-[130px] flex-1">
                        <Button
                          label="Take Photo"
                          icon="photo-camera"
                          variant="outline"
                          size="sm"
                          disabled={submitting}
                          onPress={() => setActiveCameraTarget('payment_proof')}
                          fullWidth
                        />
                      </View>
                    </View>
                  )}
                </View>
              ) : null}
            </View>
          )}
        </Card>
  ) : null;

  const step5ReviewSection = (
    <View className="gap-5">
      {/* Step 5: Automatic Estimated Pickup Date */}
      {selectedDocType && estimatedPickupDate ? (
        <Card
          title="Step 5: Estimated Pickup Date"
          subtitle="Automatically calculated from your barangay's processing time — no slot booking needed."
        >
          <View className="gap-3.5">
            <View
              className="flex-row items-center gap-3.5 rounded-2xl border-2 p-4"
              style={{
                borderColor: colors.primary + '55',
                backgroundColor: isDark ? 'rgba(59, 106, 230, 0.14)' : 'rgba(238, 242, 255, 0.85)',
              }}
            >
              <View className="h-12 w-12 items-center justify-center rounded-2xl bg-primary">
                <MaterialIcons name="event-available" size={26} color="#FFFFFF" />
              </View>
              <View className="flex-1 gap-0.5">
                <Text className="text-xs font-bold uppercase tracking-wider text-primary">
                  Estimated Ready Date
                </Text>
                <Text className="text-xl font-extrabold text-ink">
                  {formatSlotDate(estimatedPickupDate)}
                </Text>
                <Text className="text-sm font-medium text-ink-muted">
                  Processing time: {formatProcessingTime(selectedDocType.processingDays)}
                </Text>
              </View>
            </View>

            <Text className="text-sm leading-5 text-ink-muted">
              This date is set automatically by <Text className="font-bold text-ink">{barangayDisplayName}</Text>{' '}
              (excluding weekends). You will receive an alert and your{' '}
              <Text className="font-bold text-ink">QR Pickup Pass</Text> as soon as your document
              is approved and ready to claim at the Barangay Hall.
            </Text>

            {barangay || profile?.barangay_name ? (
              <Button
                label="View Barangay Hall on Google Maps"
                icon="map"
                variant="outline"
                size="md"
                onPress={() =>
                  void openBarangayHallInMaps(
                    barangay ?? {
                      name: profile?.barangay_name,
                      city_municipality: profile?.city_municipality,
                      province: profile?.province,
                    }
                  )
                }
                fullWidth
              />
            ) : null}
          </View>
        </Card>
      ) : null}

      {/* Review Summary with quick Change actions */}
      <Card
        title="Review Before Sending"
        subtitle="Check your details below. Tap Change on any line if you want to edit it."
      >
        <View className="gap-3">
          <View className="gap-2.5 rounded-xl border border-border bg-surface-muted p-4">
            <View className="flex-row items-center justify-between gap-2">
              <View className="flex-1 gap-0.5">
                <Text className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                  Document &amp; Fee
                </Text>
                <Text className="text-sm font-bold text-ink">
                  {selectedDocType?.name ?? '—'} ·{' '}
                  <Text className="text-primary">
                    {selectedDocType ? formatFee(selectedDocType.fee) : '—'}
                  </Text>
                </Text>
              </View>
              <Button
                label="Change"
                variant="ghost"
                size="sm"
                disabled={submitting}
                onPress={() => goToStep(0)}
              />
            </View>

            <View className="flex-row items-center justify-between gap-2 border-t border-border pt-2.5">
              <View className="flex-1 gap-0.5">
                <Text className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                  Purpose
                </Text>
                <Text className="text-sm font-medium text-ink" numberOfLines={2}>
                  {purpose.trim() || '—'}
                </Text>
              </View>
              <Button
                label="Change"
                variant="ghost"
                size="sm"
                disabled={submitting}
                onPress={() => goToStep(1)}
              />
            </View>

            <View className="flex-row items-center justify-between gap-2 border-t border-border pt-2.5">
              <View className="flex-1 gap-0.5">
                <Text className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                  Requirements
                </Text>
                <Text className="text-sm font-bold text-ink">
                  {requiredCount === 0
                    ? 'None required'
                    : `${uploadedCount} of ${requiredCount} attached`}
                </Text>
              </View>
              <Button
                label="Change"
                variant="ghost"
                size="sm"
                disabled={submitting}
                onPress={() => goToStep(2)}
              />
            </View>

            <View className="flex-row items-center justify-between gap-2 border-t border-border pt-2.5">
              <View className="flex-1 gap-0.5">
                <Text className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                  Payment
                </Text>
                <Text className="text-sm font-bold text-ink">
                  {!selectedDocType || selectedDocType.fee <= 0
                    ? 'Free (PHP 0.00)'
                    : paymentMethod === 'gcash'
                      ? paymentProof && gcashRef.trim().length >= 6
                        ? `GCash (Receipt attached · Ref ${gcashRef.trim()})`
                        : 'GCash (Pay now or later)'
                      : 'Cash at Barangay Hall'}
                </Text>
              </View>
              <Button
                label="Change"
                variant="ghost"
                size="sm"
                disabled={submitting}
                onPress={() => goToStep(3)}
              />
            </View>

            <View className="flex-row items-center justify-between gap-2 border-t border-border pt-2.5">
              <Text className="text-sm font-semibold text-ink-muted">Est. Pickup Date</Text>
              <Text className="text-base font-extrabold text-primary">
                {estimatedPickupDate ? formatSlotDate(estimatedPickupDate) : '—'}
              </Text>
            </View>
          </View>
        </View>
      </Card>
    </View>
  );

  const nextStepMeta = REQUEST_STEPS[currentStep + 1];

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-surface-muted"
      style={glassCanvasStyle}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        ref={scrollRef}
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + (isDesktop ? 24 : 16),
          paddingBottom: isDesktop ? 44 : FLOATING_NAV_CLEARANCE,
          paddingHorizontal: isDesktop ? 28 : 18,
        }}
      >
        <View className="mx-auto w-full max-w-3xl gap-5">
          {/* Clear Elderly-Friendly Page Header */}
          <View className="gap-1.5">
            <View className="flex-row flex-wrap items-center gap-2">
              <Text className="text-2xl font-extrabold text-ink">Request a Document</Text>
              {profile?.barangay_name ? (
                <View className="rounded-full border border-primary-200 bg-primary-50 px-3 py-0.5">
                  <Text className="text-xs font-bold text-primary">{profile.barangay_name}</Text>
                </View>
              ) : null}
            </View>
            <Text className="text-base leading-6 text-ink-muted">
              Complete one quick step at a time. You can take photos of your IDs directly on this
              page.
            </Text>
          </View>

          {/* 5-Step Progress Bar */}
          {!loadingData && documentTypes.length > 0 ? (
            <StepProgressBar
              steps={REQUEST_STEPS}
              currentStep={currentStep}
              highestReachedStep={highestReachedStep}
              onStepPress={(idx) => goToStep(idx)}
            />
          ) : null}

          {/* Selected document reminder strip on middle steps */}
          {!loadingData && selectedDocType && currentStep >= 1 && currentStep <= 3 ? (
            <GlassSurface intensity="subtle" borderRadius={14}>
              <View className="flex-row items-center justify-between gap-2 px-4 py-2.5">
                <View className="flex-1 flex-row items-center gap-2">
                  <MaterialIcons name="description" size={18} color={colors.primary} />
                  <Text className="flex-1 text-sm font-bold text-ink" numberOfLines={1}>
                    {selectedDocType.name}{' '}
                    <Text className="font-semibold text-primary">
                      ({formatFee(selectedDocType.fee)})
                    </Text>
                  </Text>
                </View>
                <Pressable
                  onPress={() => goToStep(0)}
                  disabled={submitting}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text className="text-xs font-bold text-primary">Change</Text>
                </Pressable>
              </View>
            </GlassSurface>
          ) : null}

          {loadError ? (
            <Banner
              tone="error"
              message={loadError}
              actionLabel="Try Again"
              onAction={() => void loadInitialData()}
            />
          ) : null}

          {loadingData ? (
            <LoadingState message="Loading available documents for your barangay..." />
          ) : (
            <>
              {currentStep === 0 ? step1Card : null}
              {currentStep === 1 ? step2Card : null}
              {currentStep === 2 ? step3Card : null}
              {currentStep === 3 ? step4Card : null}
              {currentStep === 4 ? step5ReviewSection : null}

              {/* Paginated Step Footer Controls */}
              {documentTypes.length > 0 ? (
                <GlassSurface intensity="regular" borderRadius={20}>
                  <View className="gap-3.5 p-4">
                    {formError ? <Banner tone="error" message={formError} /> : null}
                    {submitProgress ? <Banner tone="info" message={submitProgress} /> : null}

                    <View className="flex-row flex-wrap items-center gap-3">
                      {currentStep > 0 ? (
                        <View className="min-w-[116px]">
                          <Button
                            label="Back"
                            icon="arrow-back"
                            variant="outline"
                            size="lg"
                            disabled={submitting}
                            onPress={handlePrevStep}
                            fullWidth
                          />
                        </View>
                      ) : null}

                      <View className="min-w-[180px] flex-1">
                        {currentStep < REQUEST_STEPS.length - 1 ? (
                          <Button
                            label={`Next: ${nextStepMeta?.shortLabel ?? 'Continue'}`}
                            icon="arrow-forward"
                            variant="primary"
                            size="lg"
                            disabled={submitting || !selectedDocType}
                            onPress={handleNextStep}
                            fullWidth
                          />
                        ) : (
                          <Button
                            label={submitting ? 'Sending Request...' : 'Submit Document Request'}
                            icon="send"
                            variant="primary"
                            size="lg"
                            loading={submitting}
                            disabled={documentTypes.length === 0}
                            onPress={() => void handleSubmit()}
                            fullWidth
                          />
                        )}
                      </View>
                    </View>
                  </View>
                </GlassSurface>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
