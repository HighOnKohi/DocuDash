import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { PanResponder, Text, View } from 'react-native';

import { useTheme } from '@/contexts/ThemeContext';
import type { CustomFormFieldType, ResidentProfileFieldKey } from '@/types/database';

export type BuilderDragPayload =
  | {
      source: 'palette';
      fieldType: CustomFormFieldType;
      autoFillSource?: ResidentProfileFieldKey;
    }
  | { source: 'canvas'; fromIndex: number };

export interface DraggablePaletteItemProps {
  fieldType: CustomFormFieldType;
  autoFillSource?: ResidentProfileFieldKey;
  disabled?: boolean;
  onDragStart: (payload: BuilderDragPayload) => void;
  onDragEnd: () => void;
  children: ReactNode;
}

/**
 * Native mobile/tablet wrapper for palette items.
 * Palette items add immediately on tap inside the builder.
 */
export function DraggablePaletteItem({ children }: DraggablePaletteItemProps) {
  return <View>{children}</View>;
}

export interface DraggableCanvasCardProps {
  index: number;
  totalCount: number;
  disableDrag?: boolean;
  activeDrag: BuilderDragPayload | null;
  onDragStart: (payload: BuilderDragPayload) => void;
  onDragEnd: () => void;
  onDropPayload: (payload: BuilderDragPayload, targetIndex: number) => void;
  onTouchReorder?: (fromIndex: number, toIndex: number) => void;
  children: ReactNode;
}

/**
 * Native touch drag-to-reorder card using PanResponder.
 * Drag vertically after a short vertical move when the card is collapsed,
 * or use the elderly-friendly Up / Down buttons inside the card.
 */
export function DraggableCanvasCard({
  index,
  totalCount,
  disableDrag = false,
  onDragStart,
  onDragEnd,
  onTouchReorder,
  children,
}: DraggableCanvasCardProps) {
  const { colors } = useTheme();
  const [cardHeight, setCardHeight] = useState(128);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [previewDelta, setPreviewDelta] = useState(0);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          !disableDrag &&
          Math.abs(gesture.dy) > 14 &&
          Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.4,
        onPanResponderGrant: () => {
          setDragging(true);
          setDragOffsetY(0);
          setPreviewDelta(0);
          onDragStart({ source: 'canvas', fromIndex: index });
        },
        onPanResponderMove: (_, gesture) => {
          setDragOffsetY(gesture.dy);
          const stepPx = Math.max(cardHeight, 96);
          const rawDelta = Math.round(gesture.dy / stepPx);
          const clampedTarget = Math.min(Math.max(index + rawDelta, 0), totalCount - 1);
          setPreviewDelta(clampedTarget - index);
        },
        onPanResponderRelease: (_, gesture) => {
          const stepPx = Math.max(cardHeight, 96);
          const rawDelta = Math.round(gesture.dy / stepPx);
          const targetIndex = Math.min(Math.max(index + rawDelta, 0), totalCount - 1);
          setDragOffsetY(0);
          setDragging(false);
          setPreviewDelta(0);
          onDragEnd();
          if (targetIndex !== index && onTouchReorder) {
            onTouchReorder(index, targetIndex);
          }
        },
        onPanResponderTerminate: () => {
          setDragOffsetY(0);
          setDragging(false);
          setPreviewDelta(0);
          onDragEnd();
        },
      }),
    [disableDrag, index, totalCount, cardHeight, onDragStart, onDragEnd, onTouchReorder]
  );

  return (
    <View
      onLayout={(e) => {
        const nextHeight = Math.round(e.nativeEvent.layout.height);
        if (nextHeight > 40 && Math.abs(nextHeight - cardHeight) > 8) {
          setCardHeight(nextHeight);
        }
      }}
      {...(disableDrag ? {} : panResponder.panHandlers)}
      style={{
        transform: [{ translateY: dragOffsetY }],
        zIndex: dragging ? 40 : 1,
        opacity: dragging ? 0.92 : 1,
      }}
    >
      {dragging && previewDelta !== 0 ? (
        <View
          className="mb-1.5 self-center rounded-full px-3 py-1"
          style={{ backgroundColor: colors.primary }}
        >
          <Text className="text-xs font-bold text-white">
            Moving to position #{index + previewDelta + 1}
          </Text>
        </View>
      ) : null}
      {children}
    </View>
  );
}

export interface CanvasDropZoneProps {
  targetIndex: number;
  activeDrag: BuilderDragPayload | null;
  onDropPayload: (payload: BuilderDragPayload, targetIndex: number) => void;
  empty?: boolean;
  label?: string;
  children?: ReactNode;
}

export function CanvasDropZone({
  empty = false,
  label = 'Tap an element from the Toolbox to add it here',
  children,
}: CanvasDropZoneProps) {
  const { colors } = useTheme();
  if (children) {
    return <View>{children}</View>;
  }
  if (!empty) {
    return null;
  }
  return (
    <View
      className="items-center justify-center rounded-2xl border-2 border-dashed p-6"
      style={{ borderColor: colors.borderStrong }}
    >
      <Text className="text-center text-sm font-semibold text-ink-muted">{label}</Text>
    </View>
  );
}
