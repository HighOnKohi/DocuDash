import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useEffect, useRef, useState } from 'react';
import { Image, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Banner } from '@/components/StateView';
import { useTheme } from '@/contexts/ThemeContext';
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

const MAX_CAPTURE_DIMENSION = 1600;

/**
 * In-page web camera capture powered by `navigator.mediaDevices.getUserMedia`,
 * `<video>`, and `<canvas>`. Works directly inside the request page on desktop
 * webcams and mobile browsers without navigating away.
 */
export function InlineCameraCapture({
  label,
  onCapture,
  onClose,
}: InlineCameraCaptureProps) {
  const { colors } = useTheme();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [cameraReady, setCameraReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CapturedCameraPhoto | null>(null);

  // Stop webcam whenever we show preview or unmount
  useEffect(() => {
    if (preview) {
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;

    async function startCamera() {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (!cancelled) {
          setCameraError(
            'Camera is not available in this browser. Please tap "Choose File" instead.'
          );
        }
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing } },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) return;

        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play();

        if (!cancelled) {
          setCameraError(null);
          setCameraReady(true);
        }
      } catch (err) {
        if (!cancelled) {
          const detail =
            err instanceof Error ? err.message : 'Camera permission was denied or unavailable.';
          setCameraError(
            `Unable to open camera (${detail}). Please allow camera access in your browser or tap "Choose File".`
          );
          setCameraReady(false);
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      setCameraReady(false);
    };
  }, [facing, preview]);

  async function handleTakePhoto() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0) {
      setCameraError('Camera is still warming up. Please wait a second and try again.');
      return;
    }

    setCapturing(true);
    setCameraError(null);

    try {
      const scale = Math.min(
        1,
        MAX_CAPTURE_DIMENSION / Math.max(video.videoWidth, video.videoHeight)
      );
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setCameraError('Unable to process camera image in this browser.');
        return;
      }

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', 0.84);
      });

      if (!blob || blob.size === 0) {
        setCameraError('Could not capture photo. Please try again.');
        return;
      }

      if (blob.size > MAX_ATTACHMENT_BYTES) {
        setCameraError('Captured photo exceeds 5 MB. Please try again.');
        return;
      }

      const safeBase = label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32);
      const fileName = `${safeBase || 'document'}-${Date.now()}.jpg`;
      const webFile = new File([blob], fileName, { type: 'image/jpeg' });
      const objectUrl = URL.createObjectURL(blob);

      setPreview({
        uri: objectUrl,
        fileName,
        contentType: 'image/jpeg',
        sizeBytes: blob.size,
        webFile,
      });
    } catch {
      setCameraError('Unable to capture photo right now. Please try again or use Choose File.');
    } finally {
      setCapturing(false);
    }
  }

  function handleRetake() {
    if (preview?.uri?.startsWith('blob:')) {
      URL.revokeObjectURL(preview.uri);
    }
    setPreview(null);
  }

  function handleCancel() {
    if (preview?.uri?.startsWith('blob:')) {
      URL.revokeObjectURL(preview.uri);
    }
    onClose();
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
                onPress={handleRetake}
                fullWidth
              />
            </View>
            <View className="flex-1">
              <Button
                label="Close"
                icon="close"
                variant="ghost"
                size="md"
                onPress={handleCancel}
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
            Camera: {label}
          </Text>
        </View>
        <Button label="Close" variant="ghost" size="sm" icon="close" onPress={handleCancel} />
      </View>

      <Text className="text-sm leading-5 text-ink-muted">
        Hold your document steady inside the white box, then click{' '}
        <Text className="font-bold text-ink">Take Photo</Text>.
      </Text>

      {cameraError ? (
        <Banner
          tone="warning"
          title="Camera unavailable"
          message={cameraError}
          actionLabel="Close Camera"
          onAction={handleCancel}
        />
      ) : (
        <View className="relative h-[320px] overflow-hidden rounded-xl border border-border bg-black">
          <video
            ref={videoRef}
            muted
            playsInline
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
          <canvas ref={canvasRef} style={{ display: 'none' }} />
          <View pointerEvents="none" className="absolute inset-0 items-center justify-center p-5">
            <View className="h-full w-full rounded-xl border-2 border-dashed border-white/90" />
          </View>
        </View>
      )}

      {!cameraError ? (
        <View className="gap-2.5">
          <Button
            label={
              capturing
                ? 'Capturing Photo...'
                : cameraReady
                  ? 'Take Photo'
                  : 'Starting Camera...'
            }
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
                onPress={() =>
                  setFacing((prev) => (prev === 'environment' ? 'user' : 'environment'))
                }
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
                onPress={handleCancel}
                fullWidth
              />
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
