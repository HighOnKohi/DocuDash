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
import { CustomFormRenderer } from '@/components/CustomFormRenderer';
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
import { FadeSlideIn, StepTransitionView } from '@/components/MotionPrimitives';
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
import {
  buildCustomFormSubmission,
  deriveFallbackPurposeFromSubmissions,
  getEffectiveCustomFormAnswers,
  getMatchingCustomFormsForDocument,
  listActiveCustomFormsForResident,
  resolveResidentAutoFillValues,
  subscribeToBarangayCustomForms,
  validateCustomFormAnswers,
  type CustomFormAnswersMap,
  type CustomFormAnswerValue,
} from '@/services/customFormService';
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
  BarangayCustomForm,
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

type WizardStep =
  | { kind: 'document'; key: string; label: string; shortLabel: string }
  | { kind: 'purpose'; key: string; label: string; shortLabel: string }
  | { kind: 'requirements'; key: string; label: string; shortLabel: string }
  | { kind: 'payment'; key: string; label: string; shortLabel: string }
  | {
      kind: 'custom_form';
      key: string;
      label: string;
      shortLabel: string;
      form: BarangayCustomForm;
    }
  | { kind: 'review'; key: string; label: string; shortLabel: string };

function toCustomFormWizardStep(form: BarangayCustomForm): WizardStep {
  const trimmed = form.title.trim();
  const shortLabel = trimmed.length > 16 ? `${trimmed.slice(0, 15).trim()}…` : trimmed;
  return {
    kind: 'custom_form',
    key: `custom-${form.id}`,
    label: trimmed,
    shortLabel,
    form,
  };
}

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
  const { profile, user } = useAuth();
  const { colors, isDark } = useTheme();
  const glassCanvasStyle = useGlassCanvasStyle();
  const barangayId = profile?.barangay_id ?? null;

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [currentStep, setCurrentStep] = useState(0);
  const [stepDirection, setStepDirection] = useState<'forward' | 'backward' | 'none'>('none');
  const [highestReachedStep, setHighestReachedStep] = useState(0);

  const [barangay, setBarangay] = useState<Barangay | null>(null);
  const [documentTypes, setDocumentTypes] = useState<EffectiveDocumentType[]>([]);
  const [customForms, setCustomForms] = useState<BarangayCustomForm[]>([]);
  const [customAnswersByForm, setCustomAnswersByForm] = useState<
    Record<string, CustomFormAnswersMap>
  >({});
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedDocTypeId, setSelectedDocTypeId] = useState<string | null>(null);
  const [purpose, setPurpose] = useState('');
  const [uploads, setUploads] = useState<Record<string, SelectedUpload>>({});
  const [acknowledgedNotes, setAcknowledgedNotes] = useState<Record<string, boolean>>({});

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
      const [types, activeForms] = await Promise.all([
        listAvailableDocumentsForResident(barangayId),
        listActiveCustomFormsForResident(barangayId),
      ]);
      setDocumentTypes(types);
      setCustomForms(activeForms);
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
    void Promise.all([
      listAvailableDocumentsForResident(barangayId),
      listActiveCustomFormsForResident(barangayId),
    ])
      .then(([types, activeForms]) => {
        if (!active) return;
        setDocumentTypes(types);
        setCustomForms(activeForms);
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
    const unsubCatalog = subscribeToBarangayCatalog(barangayId, () => {
      void fetchDocuments();
    });
    const unsubForms = subscribeToBarangayCustomForms(barangayId, () => {
      void fetchDocuments();
    });
    return () => {
      unsubCatalog();
      unsubForms();
    };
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

  const residentAutoFillValues = useMemo(
    () => resolveResidentAutoFillValues(profile, user?.email, barangay),
    [profile, user?.email, barangay]
  );

  const selectedDocType = useMemo(
    () => documentTypes.find((item) => item.id === selectedDocTypeId) ?? null,
    [documentTypes, selectedDocTypeId]
  );

  const estimatedPickupDate = useMemo(
    () =>
      selectedDocType ? calculateEstimatedPickupDate(selectedDocType.processingDays) : null,
    [selectedDocType]
  );

  const matchedForms = useMemo(
    () => getMatchingCustomFormsForDocument(customForms, selectedDocType),
    [customForms, selectedDocType]
  );

  const customFormById = useMemo(() => {
    const map = new Map<string, BarangayCustomForm>();
    for (const f of customForms) {
      map.set(f.id, f);
    }
    return map;
  }, [customForms]);

  const wizardSteps = useMemo<WizardStep[]>(() => {
    const steps: WizardStep[] = [
      { kind: 'document', key: 'document', label: 'Choose Document', shortLabel: 'Document' },
    ];

    if (matchedForms.replacingForm) {
      steps.push(toCustomFormWizardStep(matchedForms.replacingForm));
      if (matchedForms.replacingForm.include_standard_requirements) {
        steps.push({
          kind: 'requirements',
          key: 'requirements',
          label: 'Upload Requirements',
          shortLabel: 'Requirements',
        });
      }
      if (!selectedDocType || selectedDocType.fee > 0) {
        steps.push({
          kind: 'payment',
          key: 'payment',
          label: 'Payment Option',
          shortLabel: 'Payment',
        });
      }
      steps.push({
        kind: 'review',
        key: 'review',
        label: 'Pickup Date & Review',
        shortLabel: 'Review',
      });
      return steps;
    }

    for (const form of matchedForms.afterDocumentForms) {
      steps.push(toCustomFormWizardStep(form));
    }

    steps.push({ kind: 'purpose', key: 'purpose', label: 'State Purpose', shortLabel: 'Purpose' });

    for (const form of matchedForms.afterPurposeForms) {
      steps.push(toCustomFormWizardStep(form));
    }

    steps.push({
      kind: 'requirements',
      key: 'requirements',
      label: 'Upload Requirements',
      shortLabel: 'Requirements',
    });

    for (const form of matchedForms.afterRequirementsForms) {
      steps.push(toCustomFormWizardStep(form));
    }

    steps.push({
      kind: 'payment',
      key: 'payment',
      label: 'Payment Option',
      shortLabel: 'Payment',
    });

    for (const form of matchedForms.beforeReviewStepForms) {
      steps.push(toCustomFormWizardStep(form));
    }

    steps.push({
      kind: 'review',
      key: 'review',
      label: 'Pickup Date & Review',
      shortLabel: 'Review',
    });

    return steps;
  }, [matchedForms, selectedDocType]);

  const progressItems = useMemo<StepProgressItem[]>(
    () =>
      wizardSteps.map((s) => ({
        key: s.key,
        label: s.label,
        shortLabel: s.shortLabel,
      })),
    [wizardSteps]
  );

  const safeStepIndex = Math.min(currentStep, Math.max(wizardSteps.length - 1, 0));
  const activeStep = wizardSteps[safeStepIndex] ?? wizardSteps[0]!;

  function handleChangeCustomAnswer(
    formId: string,
    fieldId: string,
    value: CustomFormAnswerValue
  ) {
    setCustomAnswersByForm((prev) => ({
      ...prev,
      [formId]: {
        ...(prev[formId] ?? {}),
        [fieldId]: value,
      },
    }));
    if (formError) setFormError(null);
  }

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
    const stepDef = wizardSteps[stepIndex];
    if (!stepDef) return null;

    if (stepDef.kind === 'document') {
      if (!selectedDocType) {
        return 'Please choose the document you need before continuing.';
      }
      return null;
    }

    if (stepDef.kind === 'purpose') {
      const trimmedPurpose = purpose.trim();
      if (trimmedPurpose.length < 3 || trimmedPurpose.length > 500) {
        return 'Please write or tap why you need this document (at least 3 characters).';
      }
      return null;
    }

    if (stepDef.kind === 'requirements') {
      const requiredDocs = selectedDocType?.requiredDocs ?? [];
      for (const spec of requiredDocs) {
        if (spec.kind === 'note') {
          if (!acknowledgedNotes[spec.key]) {
            return `Please read "${spec.label}" and tap "I Understand / Noted" to continue.`;
          }
          continue;
        }
        if (spec.kind === 'custom_form') {
          const linked = spec.customFormId ? customFormById.get(spec.customFormId) : null;
          if (
            linked &&
            matchedForms.inlineRequirementForms.some((f) => f.id === linked.id)
          ) {
            const err = validateCustomFormAnswers(
              linked,
              customAnswersByForm[linked.id] ?? {},
              residentAutoFillValues
            );
            if (err) return `${linked.title}: ${err}`;
          }
          continue;
        }
        if (!uploads[spec.key]) {
          return `Please take a photo or attach: ${spec.label}.`;
        }
      }
      return null;
    }

    if (stepDef.kind === 'payment') {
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

    if (stepDef.kind === 'custom_form') {
      return validateCustomFormAnswers(
        stepDef.form,
        customAnswersByForm[stepDef.form.id] ?? {},
        residentAutoFillValues
      );
    }

    if (stepDef.kind === 'review') {
      for (const inlineForm of matchedForms.beforeSubmitInlineForms) {
        const err = validateCustomFormAnswers(
          inlineForm,
          customAnswersByForm[inlineForm.id] ?? {},
          residentAutoFillValues
        );
        if (err) return err;
      }
      return null;
    }

    return null;
  }

  function scrollToTop() {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  function goToStep(targetIndex: number) {
    const clamped = Math.min(Math.max(targetIndex, 0), wizardSteps.length - 1);
    if (clamped > safeStepIndex) {
      for (let i = safeStepIndex; i < clamped; i += 1) {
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
    setStepDirection(clamped > safeStepIndex ? 'forward' : clamped < safeStepIndex ? 'backward' : 'none');
    setCurrentStep(clamped);
    setHighestReachedStep((prev) => Math.max(prev, clamped));
    scrollToTop();
  }

  function handleNextStep() {
    const err = validateStep(safeStepIndex);
    if (err) {
      setFormError(err);
      return;
    }
    goToStep(safeStepIndex + 1);
  }

  function handlePrevStep() {
    if (safeStepIndex > 0) {
      goToStep(safeStepIndex - 1);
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

    for (let i = 0; i < wizardSteps.length; i += 1) {
      const err = validateStep(i);
      if (err) {
        setCurrentStep(i);
        setFormError(err);
        scrollToTop();
        return;
      }
    }

    if (!selectedDocType) return;

    const includesPurposeStep = wizardSteps.some((s) => s.kind === 'purpose');
    const includesRequirementsStep = wizardSteps.some((s) => s.kind === 'requirements');
    const customStepForms = wizardSteps
      .filter((s): s is Extract<WizardStep, { kind: 'custom_form' }> => s.kind === 'custom_form')
      .map((s) => s.form);
    const seenFormIds = new Set<string>();
    const allApplicableForms: BarangayCustomForm[] = [];
    for (const f of [
      ...customStepForms,
      ...(includesRequirementsStep ? matchedForms.inlineRequirementForms : []),
      ...matchedForms.beforeSubmitInlineForms,
    ]) {
      if (!seenFormIds.has(f.id)) {
        seenFormIds.add(f.id);
        allApplicableForms.push(f);
      }
    }
    const customFormResponses = allApplicableForms.map((form) =>
      buildCustomFormSubmission(form, customAnswersByForm[form.id] ?? {}, residentAutoFillValues)
    );

    const effectivePurpose = includesPurposeStep
      ? purpose.trim()
      : deriveFallbackPurposeFromSubmissions(
          customFormResponses,
          matchedForms.replacingForm?.title ?? selectedDocType.name
        );

    const attachmentRequiredDocs = includesRequirementsStep
      ? (selectedDocType.requiredDocs ?? []).filter(
          (spec) => spec.kind !== 'note' && spec.kind !== 'custom_form'
        )
      : [];
    const isPayingGcashNow =
      selectedDocType.fee > 0 && paymentMethod === 'gcash' && paymentTiming === 'pay_now';

    setSubmitting(true);
    let createdId: string | null = null;

    try {
      setSubmitProgress('Sending your request to the barangay...');
      const created = await createRequest({
        documentTypeId: selectedDocType.id,
        purpose: effectivePurpose,
        paymentMethod: selectedDocType.fee > 0 ? paymentMethod : 'cash',
        paymentTiming:
          selectedDocType.fee > 0 && paymentMethod === 'gcash' ? paymentTiming : 'pay_on_pickup',
        customFormResponses,
      });
      createdId = created.id;

      for (let i = 0; i < attachmentRequiredDocs.length; i += 1) {
        const spec = attachmentRequiredDocs[i];
        if (!spec) continue;
        const picked = uploads[spec.key];
        if (!picked) continue;

        setSubmitProgress(
          `Uploading ${spec.label} (${i + 1} of ${attachmentRequiredDocs.length})...`
        );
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
      setAcknowledgedNotes({});
      setCustomAnswersByForm({});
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

  const attachmentSpecs = useMemo(
    () =>
      (selectedDocType?.requiredDocs ?? []).filter(
        (spec) => spec.kind !== 'note' && spec.kind !== 'custom_form'
      ),
    [selectedDocType]
  );
  const requiredCount = attachmentSpecs.length;
  const uploadedCount = attachmentSpecs.filter((spec) => Boolean(uploads[spec.key])).length;

  const barangayDisplayName = barangay?.name ?? profile?.barangay_name ?? 'Your Barangay';

  const step1Card = (
    <Card
      animated={false}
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
                  {(() => {
                    const docMatches = getMatchingCustomFormsForDocument(customForms, doc);
                    const totalCustom =
                      (docMatches.replacingForm ? 1 : 0) +
                      docMatches.inlineRequirementForms.length +
                      docMatches.afterDocumentForms.length +
                      docMatches.afterPurposeForms.length +
                      docMatches.afterRequirementsForms.length +
                      docMatches.beforeReviewStepForms.length +
                      docMatches.beforeSubmitInlineForms.length;
                    if (totalCustom === 0) return null;
                    return (
                      <View className="flex-row items-center gap-1 rounded-full border border-primary-200 bg-primary-50 px-2.5 py-1">
                        <MaterialIcons name="dynamic-form" size={14} color={colors.primary} />
                        <Text className="text-xs font-bold text-primary">
                          {docMatches.replacingForm ? 'Custom barangay form' : 'Includes extra form'}
                        </Text>
                      </View>
                    );
                  })()}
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
      animated={false}
      title={`Step ${safeStepIndex + 1}: State Purpose`}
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
          animated={false}
          title={`Step ${safeStepIndex + 1}: Complete Requirements`}
          subtitle="Complete each numbered item below — take photos of IDs, read barangay notes, or fill out any attached form."
        >
          <View className="gap-4">
            {selectedDocType.requiredDocs.length === 0 ? (
              <Banner
                tone="success"
                message="No extra requirements are needed for this document."
              />
            ) : (
              selectedDocType.requiredDocs.map((spec, index) => {
                // 1) Requirement Note / Reminder (no file upload needed)
                if (spec.kind === 'note') {
                  const isNoted = Boolean(acknowledgedNotes[spec.key]);
                  return (
                    <View
                      key={spec.key}
                      className="gap-3 rounded-2xl border-2 p-4"
                      style={{
                        borderColor: isNoted ? colors.success + '88' : colors.primary + '55',
                        backgroundColor: isDark
                          ? 'rgba(59, 106, 230, 0.10)'
                          : 'rgba(238, 242, 255, 0.72)',
                      }}
                    >
                      <View className="flex-row items-start justify-between gap-2.5">
                        <View className="flex-1 gap-1">
                          <View className="flex-row items-center gap-2">
                            <View
                              className={`h-6 w-6 items-center justify-center rounded-full ${
                                isNoted ? 'bg-emerald-600' : 'bg-primary'
                              }`}
                            >
                              {isNoted ? (
                                <MaterialIcons name="check" size={15} color="#FFFFFF" />
                              ) : (
                                <Text className="text-xs font-extrabold text-white">
                                  {index + 1}
                                </Text>
                              )}
                            </View>
                            <MaterialIcons name="info" size={18} color={colors.primary} />
                            <Text className="flex-1 text-base font-extrabold text-ink">
                              {spec.label}
                            </Text>
                          </View>
                          {spec.description ? (
                            <Text className="pl-8 text-sm leading-6 text-ink">
                              {spec.description}
                            </Text>
                          ) : null}
                        </View>
                        <View
                          className={`rounded-full px-2.5 py-1 ${
                            isNoted
                              ? 'bg-emerald-100 dark:bg-emerald-950'
                              : 'bg-primary-50'
                          }`}
                        >
                          <Text
                            className={`text-xs font-bold ${
                              isNoted
                                ? 'text-emerald-800 dark:text-emerald-300'
                                : 'text-primary'
                            }`}
                          >
                            {isNoted ? 'Noted' : 'Note'}
                          </Text>
                        </View>
                      </View>

                      <Pressable
                        disabled={submitting}
                        onPress={() => {
                          setAcknowledgedNotes((prev) => ({ ...prev, [spec.key]: !isNoted }));
                          if (formError) setFormError(null);
                        }}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: isNoted }}
                        className={`min-h-[48px] flex-row items-center justify-center gap-2 rounded-xl border-2 px-4 py-2.5 ${
                          isNoted
                            ? 'border-emerald-500 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/60'
                            : 'border-primary bg-surface'
                        }`}
                      >
                        <MaterialIcons
                          name={isNoted ? 'check-box' : 'check-box-outline-blank'}
                          size={22}
                          color={isNoted ? colors.success : colors.primary}
                        />
                        <Text
                          className={`text-sm font-extrabold ${
                            isNoted
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-primary'
                          }`}
                        >
                          {isNoted ? 'Understood / Noted' : 'Tap to Confirm: I Understand'}
                        </Text>
                      </Pressable>
                    </View>
                  );
                }

                // 2) Linked Custom Barangay Form
                if (spec.kind === 'custom_form') {
                  const linkedForm = spec.customFormId
                    ? customFormById.get(spec.customFormId) ?? null
                    : null;
                  const isInlineForm = Boolean(
                    linkedForm &&
                      matchedForms.inlineRequirementForms.some((f) => f.id === linkedForm.id)
                  );
                  const dedicatedStepIdx = linkedForm
                    ? wizardSteps.findIndex(
                        (s) => s.kind === 'custom_form' && s.form.id === linkedForm.id
                      )
                    : -1;
                  const formIsValid = linkedForm
                    ? validateCustomFormAnswers(
                        linkedForm,
                        customAnswersByForm[linkedForm.id] ?? {},
                        residentAutoFillValues
                      ) === null
                    : true;

                  return (
                    <View
                      key={spec.key}
                      className="gap-3.5 rounded-2xl border-2 border-primary/40 bg-surface-muted p-4"
                    >
                      <View className="flex-row items-start justify-between gap-2.5">
                        <View className="flex-1 gap-1">
                          <View className="flex-row items-center gap-2">
                            <View
                              className={`h-6 w-6 items-center justify-center rounded-full ${
                                formIsValid ? 'bg-emerald-600' : 'bg-primary'
                              }`}
                            >
                              {formIsValid ? (
                                <MaterialIcons name="check" size={15} color="#FFFFFF" />
                              ) : (
                                <Text className="text-xs font-extrabold text-white">
                                  {index + 1}
                                </Text>
                              )}
                            </View>
                            <MaterialIcons name="dynamic-form" size={18} color={colors.primary} />
                            <Text className="flex-1 text-base font-extrabold text-ink">
                              {spec.label}
                            </Text>
                          </View>
                          {spec.description ? (
                            <Text className="pl-8 text-sm leading-5 text-ink-muted">
                              {spec.description}
                            </Text>
                          ) : null}
                        </View>
                        <View
                          className={`rounded-full px-2.5 py-1 ${
                            formIsValid
                              ? 'bg-emerald-100 dark:bg-emerald-950'
                              : 'bg-amber-100 dark:bg-amber-950'
                          }`}
                        >
                          <Text
                            className={`text-xs font-bold ${
                              formIsValid
                                ? 'text-emerald-800 dark:text-emerald-300'
                                : 'text-amber-900 dark:text-amber-300'
                            }`}
                          >
                            {formIsValid ? 'Ready' : 'Fill Out'}
                          </Text>
                        </View>
                      </View>

                      {!linkedForm ? (
                        <Banner
                          tone="info"
                          message="This custom form is currently paused by your barangay office — no action needed."
                        />
                      ) : isInlineForm ? (
                        <View className="rounded-xl border border-border bg-surface p-4">
                          <CustomFormRenderer
                            fields={linkedForm.fields}
                            answers={customAnswersByForm[linkedForm.id] ?? {}}
                            onChangeAnswer={(fieldId, val) =>
                              handleChangeCustomAnswer(linkedForm.id, fieldId, val)
                            }
                            residentInfo={residentAutoFillValues}
                            disabled={submitting}
                          />
                        </View>
                      ) : dedicatedStepIdx >= 0 ? (
                        <View className="flex-row flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-3">
                          <Text className="flex-1 text-sm font-medium text-ink-muted">
                            This form is completed on{' '}
                            <Text className="font-bold text-ink">
                              Step {dedicatedStepIdx + 1}
                            </Text>
                            .
                          </Text>
                          <Button
                            label={`Go to Step ${dedicatedStepIdx + 1}`}
                            variant="outline"
                            size="sm"
                            onPress={() => goToStep(dedicatedStepIdx)}
                          />
                        </View>
                      ) : null}
                    </View>
                  );
                }

                // 3) Standard Photo / File Attachment Requirement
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

            {attachmentSpecs.length > 0 ? (
              <View className="flex-row items-start gap-2 rounded-xl border border-border bg-surface-muted p-3">
                <MaterialIcons name="lock" size={16} color={colors.primary} style={{ marginTop: 2 }} />
                <Text className="flex-1 text-xs leading-5 text-ink-muted">
                  Your photos are private and safe (RA 10173). Only authorized barangay staff can
                  view them to process your document, and photos are automatically deleted 30 days
                  after completion.
                </Text>
              </View>
            ) : null}
          </View>
        </Card>
  ) : null;

  const step4Card = selectedDocType ? (
    <Card
      animated={false}
      title={`Step ${safeStepIndex + 1}: Payment Option (GCash / Cash)`}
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

  const purposeStepIdx = wizardSteps.findIndex((s) => s.kind === 'purpose');
  const reqStepIdx = wizardSteps.findIndex((s) => s.kind === 'requirements');
  const paymentStepIdx = wizardSteps.findIndex((s) => s.kind === 'payment');

  const step5ReviewSection = (
    <View className="gap-5">
      {/* Final Step: Automatic Estimated Pickup Date */}
      {selectedDocType && estimatedPickupDate ? (
        <Card
          animated={false}
          title={`Step ${safeStepIndex + 1}: Estimated Pickup Date`}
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

      {/* Inline "Before Final Submission" Custom Forms (if configured by this barangay) */}
      {matchedForms.beforeSubmitInlineForms.map((inlineForm) => (
        <Card
          key={inlineForm.id}
          animated={false}
          title={inlineForm.title}
          subtitle={
            inlineForm.description ||
            `Additional information requested by ${barangayDisplayName} before sending.`
          }
        >
          <CustomFormRenderer
            fields={inlineForm.fields}
            answers={customAnswersByForm[inlineForm.id] ?? {}}
            onChangeAnswer={(fieldId, val) =>
              handleChangeCustomAnswer(inlineForm.id, fieldId, val)
            }
            residentInfo={residentAutoFillValues}
            disabled={submitting}
          />
        </Card>
      ))}

      {/* Review Summary with quick Change actions */}
      <Card
        animated={false}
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

            {purposeStepIdx >= 0 ? (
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
                  onPress={() => goToStep(purposeStepIdx)}
                />
              </View>
            ) : null}

            {wizardSteps.map((stepDef, idx) => {
              if (stepDef.kind !== 'custom_form') return null;
              const questionFields = stepDef.form.fields.filter((f) => f.type !== 'section_header');
              const answerMap = getEffectiveCustomFormAnswers(
                stepDef.form.fields,
                customAnswersByForm[stepDef.form.id] ?? {},
                residentAutoFillValues
              );
              const answeredCount = questionFields.filter((f) => {
                const v = answerMap[f.id];
                if (typeof v === 'boolean') return true;
                if (Array.isArray(v)) return v.length > 0;
                return typeof v === 'string' && v.trim().length > 0;
              }).length;

              return (
                <View
                  key={stepDef.key}
                  className="flex-row items-center justify-between gap-2 border-t border-border pt-2.5"
                >
                  <View className="flex-1 gap-0.5">
                    <Text className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                      {stepDef.form.title}
                    </Text>
                    <Text className="text-sm font-bold text-ink">
                      {answeredCount} of {questionFields.length} answered
                    </Text>
                  </View>
                  <Button
                    label="Change"
                    variant="ghost"
                    size="sm"
                    disabled={submitting}
                    onPress={() => goToStep(idx)}
                  />
                </View>
              );
            })}

            {reqStepIdx >= 0 ? (
              <View className="flex-row items-center justify-between gap-2 border-t border-border pt-2.5">
                <View className="flex-1 gap-0.5">
                  <Text className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                    Requirements
                  </Text>
                  <Text className="text-sm font-bold text-ink">
                    {(() => {
                      const parts: string[] = [];
                      if (requiredCount > 0) {
                        parts.push(`${uploadedCount}/${requiredCount} files`);
                      }
                      const noteSpecs = (selectedDocType?.requiredDocs ?? []).filter(
                        (s) => s.kind === 'note'
                      );
                      if (noteSpecs.length > 0) {
                        const notedCount = noteSpecs.filter((s) => acknowledgedNotes[s.key]).length;
                        parts.push(`${notedCount}/${noteSpecs.length} notes`);
                      }
                      if (matchedForms.inlineRequirementForms.length > 0) {
                        parts.push(
                          `${matchedForms.inlineRequirementForms.length} ${
                            matchedForms.inlineRequirementForms.length === 1 ? 'form' : 'forms'
                          }`
                        );
                      }
                      return parts.length > 0 ? parts.join(' · ') : 'None required';
                    })()}
                  </Text>
                </View>
                <Button
                  label="Change"
                  variant="ghost"
                  size="sm"
                  disabled={submitting}
                  onPress={() => goToStep(reqStepIdx)}
                />
              </View>
            ) : null}

            {paymentStepIdx >= 0 ? (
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
                  onPress={() => goToStep(paymentStepIdx)}
                />
              </View>
            ) : null}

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

  const nextStepMeta = wizardSteps[safeStepIndex + 1];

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

          {/* Dynamic Multi-Step Progress Bar */}
          {!loadingData && documentTypes.length > 0 ? (
            <StepProgressBar
              steps={progressItems}
              currentStep={safeStepIndex}
              highestReachedStep={Math.min(highestReachedStep, wizardSteps.length - 1)}
              onStepPress={(idx) => goToStep(idx)}
            />
          ) : null}

          {/* Selected document reminder strip on middle steps */}
          {!loadingData &&
          selectedDocType &&
          safeStepIndex > 0 &&
          safeStepIndex < wizardSteps.length - 1 ? (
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
              <StepTransitionView stepKey={activeStep.key} direction={stepDirection}>
                {activeStep.kind === 'document' ? step1Card : null}
                {activeStep.kind === 'purpose' ? step2Card : null}
                {activeStep.kind === 'requirements' ? step3Card : null}
                {activeStep.kind === 'payment' ? step4Card : null}
                {activeStep.kind === 'custom_form' ? (
                  <Card
                    animated={false}
                    title={`Step ${safeStepIndex + 1}: ${activeStep.form.title}`}
                    subtitle={
                      activeStep.form.description ||
                      `Please complete this form provided by ${barangayDisplayName}.`
                    }
                  >
                    <CustomFormRenderer
                      fields={activeStep.form.fields}
                      answers={customAnswersByForm[activeStep.form.id] ?? {}}
                      onChangeAnswer={(fieldId, val) =>
                        handleChangeCustomAnswer(activeStep.form.id, fieldId, val)
                      }
                      residentInfo={residentAutoFillValues}
                      disabled={submitting}
                    />
                  </Card>
                ) : null}
                {activeStep.kind === 'review' ? step5ReviewSection : null}
              </StepTransitionView>

              {/* Paginated Step Footer Controls */}
              {documentTypes.length > 0 ? (
                <FadeSlideIn delay={60}>
                  <GlassSurface intensity="regular" borderRadius={20}>
                  <View className="gap-3.5 p-4">
                    {formError ? <Banner tone="error" message={formError} /> : null}
                    {submitProgress ? <Banner tone="info" message={submitProgress} /> : null}

                    <View className="flex-row flex-wrap items-center gap-3">
                      {safeStepIndex > 0 ? (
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
                        {safeStepIndex < wizardSteps.length - 1 ? (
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
                </FadeSlideIn>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
