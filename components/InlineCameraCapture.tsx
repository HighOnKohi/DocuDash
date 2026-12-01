import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import { useRef, useState } from 'react';
import { Image, Linking, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Banner } from '@/components/StateView';
import { useTheme } from '@/contexts/ThemeContext';
import { getPermissionEnableSteps } from '@/services/permissionService';
import { MAX_ATTACHMENT_BYTES } from '@/services/storageService';

export interface CapturedCameraPhoto {
  uri: string;
  fileName: string;
  contentType: 'image/jpeg';
  sizeBytes: number;
  webFile?: File;
}

export interface InlineCameraCaptureProps {
  /** Human-readable name of the requirement being photographed. */
  label: string;
  /** Invoked when the resident confirms "Use This Photo". */
  onCapture: (photo: CapturedCameraPhoto) => void;
  /** Invoked when the resident closes the in-page camera. */
  onClose: () => void;
}

/**
 * In-page native (Android / iOS) camera capture powered by `expo-camera`'s
 * `CameraView`. Residents can snap a photo of their ID or requirement directly
 * inside the request page, review clarity, retake, or confirm without leaving.
 * Web uses the sibling `InlineCameraCapture.web.tsx` implementation.
 */
export function InlineCameraCapture({
  label,
  onCapture,
  onClose,
}: InlineCameraCaptureProps) {
  const { colors } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);

  const [facing, setFacing] = useState<CameraType>('back');
  const [cameraReady, setCameraReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CapturedCameraPhoto | null>(null);

  async function handleTakePhoto() {
    if (!cameraRef.current || !cameraReady || capturing) return;
    setCapturing(true);
    setCaptureError(null);

    try {
      const result = await cameraRef.current.takePictureAsync({
        quality: 0.78,
        exif: false,
      });

      if (!result?.uri) {
        setCaptureError('Could not capture photo. Please hold steady and try again.');
        return;
      }

      let sizeBytes = 0;
      try {
        const res = await fetch(result.uri);
        const buf = await res.arrayBuffer();
        sizeBytes = buf.byteLength;
      } catch {
        sizeBytes = 0;
      }

      if (sizeBytes > MAX_ATTACHMENT_BYTES) {
        setCaptureError('Captured photo is larger than 5 MB. Please try again in good lighting.');
        return;
      }

      const safeBase = label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32);
      const fileName = `${safeBase || 'document'}-${Date.now()}.jpg`;

      setPreview({
        uri: result.uri,
        fileName,
        contentType: 'image/jpeg',
        sizeBytes,
      });
    } catch {
      setCaptureError('Unable to take photo right now. Please try again or use Choose File.');
    } finally {
      setCapturing(false);
    }
  }

  if (!permission) {
    return (
      <View className="items-center justify-center rounded-xl border border-border bg-surface p-6">
        <Text className="text-sm font-medium text-ink-muted">Checking camera access...</Text>
      </View>
    );
  }

  if (!permission.granted) {
    const isBlocked = !permission.canAskAgain;
    const cameraGuide = getPermissionEnableSteps('camera');

    return (
      <View className="gap-3 rounded-xl border border-border-strong bg-surface p-4">
        <Banner
          tone="warning"
          title="Camera permission needed"
          message={`Allow DocuDash to use your camera so you can take a photo of your ${label}.`}
        />

        {isBlocked && cameraGuide.steps.length > 0 ? (
          <View className="gap-1.5 rounded-lg border border-border bg-surface-muted p-3">
            <Text className="text-xs font-bold text-ink">{cameraGuide.heading}</Text>
            {cameraGuide.steps.map((step, index) => (
              <Text key={step} className="text-xs leading-5 text-ink-muted">
                {index + 1}. {step}
              </Text>
            ))}
          </View>
        ) : null}

        <View className="flex-row flex-wrap gap-2">
          {isBlocked ? (
            <Button
              label="Open Phone Settings"
              icon="open-in-new"
              size="md"
              onPress={() => void Linking.openSettings()}
            />
          ) : (
            <Button
              label="Allow Camera"
              icon="photo-camera"
              size="md"
              onPress={() => void requestPermission()}
            />
          )}
          <Button label="Cancel" variant="outline" size="md" onPress={onClose} />
        </View>
      </View>
    );
  }

  if (preview) {
    return (
      <View className="gap-3 rounded-xl border-2 border-primary bg-surface p-4">
        <View className="flex-row items-center gap-2">
          <MaterialIcons name="photo" size={20} color={colors.primary} />
          <Text className="flex-1 text-base font-bold text-ink">Check Your Photo</Text>
        </View>
        <Text className="text-sm leading-5 text-ink-muted">
          Make sure the name and details on your <Text className="font-bold text-ink">{label}</Text>{' '}
          are bright and easy to read.
        </Text>

        <View className="overflow-hidden rounded-xl border border-border bg-black">
          <Image
            source={{ uri: preview.uri }}
            resizeMode="contain"
            style={{ width: '100%', height: 280 }}
            accessibilityLabel={`Preview photo of ${label}`}
          />
        </View>

        <View className="gap-2.5">
          <Button
            label="Use This Photo"
            icon="check-circle"
            variant="primary"
            size="lg"
            onPress={() => onCapture(preview)}
            fullWidth
          />
          <View className="flex-row gap-2.5">
            <View className="flex-1">
              <Button
                label="Retake Photo"
                icon="replay"
                variant="outline"
                size="md"
                onPress={() => {
                  setPreview(null);
                  setCameraReady(false);
                }}
                fullWidth
              />
            </View>
            <View className="flex-1">
              <Button
                label="Close"
                icon="close"
                variant="ghost"
                size="md"
                onPress={onClose}
                fullWidth
              />
            </View>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View className="gap-3 rounded-xl border-2 border-primary bg-surface p-4">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1 flex-row items-center gap-2">
          <MaterialIcons name="photo-camera" size={20} color={colors.primary} />
          <Text className="flex-1 text-base font-bold text-ink" numberOfLines={1}>
            Photo: {label}
          </Text>
        </View>
        <Button label="Close" variant="ghost" size="sm" icon="close" onPress={onClose} />
      </View>

      <Text className="text-sm leading-5 text-ink-muted">
        Place your document flat inside the white box in good lighting, hold steady, then tap{' '}
        <Text className="font-bold text-ink">Take Photo</Text>.
      </Text>

      {captureError ? <Banner tone="error" message={captureError} /> : null}

      <View className="relative h-[320px] overflow-hidden rounded-xl border border-border bg-black">
        <CameraView
          ref={cameraRef}
          style={{ flex: 1 }}
          facing={facing}
          onCameraReady={() => setCameraReady(true)}
        />
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center p-5">
          <View className="h-full w-full rounded-xl border-2 border-dashed border-white/90" />
        </View>
      </View>

      <View className="gap-2.5">
        <Button
          label={capturing ? 'Taking Photo...' : 'Take Photo'}
          icon="photo-camera"
          variant="primary"
          size="lg"
          loading={capturing}
          disabled={!cameraReady || capturing}
          onPress={() => void handleTakePhoto()}
          fullWidth
        />
        <View className="flex-row gap-2.5">
          <View className="flex-1">
            <Button
              label="Flip Camera"
              icon="flip-camera-android"
              variant="outline"
              size="md"
              disabled={capturing}
              onPress={() => {
                setCameraReady(false);
                setFacing((prev) => (prev === 'back' ? 'front' : 'back'));
              }}
              fullWidth
            />
          </View>
          <View className="flex-1">
            <Button
              label="Cancel"
              icon="close"
              variant="outline"
              size="md"
              disabled={capturing}
              onPress={onClose}
              fullWidth
            />
          </View>
        </View>
      </View>
    </View>
  );
}
