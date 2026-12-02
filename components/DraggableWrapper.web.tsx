import type { ReactNode } from 'react';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { useTheme } from '@/contexts/ThemeContext';
import type { CustomFormFieldType, ResidentProfileFieldKey } from '@/types/database';

export type BuilderDragPayload =
  | {
      source: 'palette';
      fieldType: CustomFormFieldType;
      autoFillSource?: ResidentProfileFieldKey;
    }
  | { source: 'canvas'; fromIndex: number };

const DRAG_MIME = 'application/x-docudash-form-item';

export interface DraggablePaletteItemProps {
  fieldType: CustomFormFieldType;
  autoFillSource?: ResidentProfileFieldKey;
  disabled?: boolean;
  onDragStart: (payload: BuilderDragPayload) => void;
  onDragEnd: () => void;
  children: ReactNode;
}

export function DraggablePaletteItem({
  fieldType,
  autoFillSource,
  disabled = false,
  onDragStart,
  onDragEnd,
  children,
}: DraggablePaletteItemProps) {
  const [dragging, setDragging] = useState(false);

  return (
    <div
      draggable={!disabled}
      onDragStart={(event) => {
        if (disabled) return;
        const payload: BuilderDragPayload = {
          source: 'palette',
          fieldType,
          ...(autoFillSource ? { autoFillSource } : {}),
        };
        event.dataTransfer.effectAllowed = 'copy';
        try {
          event.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
          event.dataTransfer.setData('text/plain', fieldType);
        } catch {
          // Fallback to React drag state when browser restricts custom MIME types.
        }
        setDragging(true);
        onDragStart(payload);
      }}
      onDragEnd={() => {
        setDragging(false);
        onDragEnd();
      }}
      style={{
        cursor: disabled ? 'default' : dragging ? 'grabbing' : 'grab',
        opacity: dragging ? 0.55 : 1,
        userSelect: 'none',
      }}
    >
      {children}
    </div>
  );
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

export function DraggableCanvasCard({
  index,
  disableDrag = false,
  activeDrag,
  onDragStart,
  onDragEnd,
  onDropPayload,
  children,
}: DraggableCanvasCardProps) {
  const { colors } = useTheme();
  const [isDraggingSelf, setIsDraggingSelf] = useState(false);
  const [hoverSide, setHoverSide] = useState<'before' | 'after' | null>(null);

  function parsePayload(event: React.DragEvent<HTMLDivElement>): BuilderDragPayload | null {
    try {
      const raw = event.dataTransfer.getData(DRAG_MIME);
      if (raw) {
        return JSON.parse(raw) as BuilderDragPayload;
      }
    } catch {
      // Ignore parse issues and fall back to activeDrag state.
    }
    return activeDrag;
  }

  return (
    <div
      draggable={!disableDrag}
      onDragStart={(event) => {
        if (disableDrag) return;
        const payload: BuilderDragPayload = { source: 'canvas', fromIndex: index };
        event.dataTransfer.effectAllowed = 'move';
        try {
          event.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
          event.dataTransfer.setData('text/plain', String(index));
        } catch {
          // Fallback to React state.
        }
        setIsDraggingSelf(true);
        onDragStart(payload);
      }}
      onDragEnd={() => {
        setIsDraggingSelf(false);
        setHoverSide(null);
        onDragEnd();
      }}
      onDragOver={(event) => {
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        const midpoint = rect.top + rect.height / 2;
        setHoverSide(event.clientY < midpoint ? 'before' : 'after');
      }}
      onDragLeave={() => {
        setHoverSide(null);
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const payload = parsePayload(event);
        const side = hoverSide ?? 'after';
        setHoverSide(null);
        setIsDraggingSelf(false);
        if (!payload) return;
        const targetIndex = side === 'before' ? index : index + 1;
        onDropPayload(payload, targetIndex);
      }}
      style={{
        opacity: isDraggingSelf ? 0.45 : 1,
        transition: 'opacity 140ms ease',
        position: 'relative',
      }}
    >
      {hoverSide === 'before' ? (
        <View
          className="mb-2 h-1.5 rounded-full"
          style={{ backgroundColor: colors.primary }}
        />
      ) : null}
      {children}
      {hoverSide === 'after' ? (
        <View
          className="mt-2 h-1.5 rounded-full"
          style={{ backgroundColor: colors.primary }}
        />
      ) : null}
    </div>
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
  targetIndex,
  activeDrag,
  onDropPayload,
  empty = false,
  label = 'Drop element here',
  children,
}: CanvasDropZoneProps) {
  const { colors, isDark } = useTheme();
  const [isOver, setIsOver] = useState(false);

  function parsePayload(event: React.DragEvent<HTMLDivElement>): BuilderDragPayload | null {
    try {
      const raw = event.dataTransfer.getData(DRAG_MIME);
      if (raw) {
        return JSON.parse(raw) as BuilderDragPayload;
      }
    } catch {
      // Fallback to activeDrag state.
    }
    return activeDrag;
  }

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        if (!isOver) setIsOver(true);
      }}
      onDragLeave={() => setIsOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setIsOver(false);
        const payload = parsePayload(event);
        if (payload) {
          onDropPayload(payload, targetIndex);
        }
      }}
      style={{ width: '100%' }}
    >
      {children ? (
        <View
          style={
            isOver
              ? {
                  borderColor: colors.primary,
                  borderWidth: 2,
                  borderRadius: 20,
                  backgroundColor: isDark
                    ? 'rgba(59, 106, 230, 0.16)'
                    : 'rgba(238, 242, 255, 0.9)',
                }
              : undefined
          }
        >
          {children}
        </View>
      ) : (
        <View
          className="items-center justify-center rounded-xl border-2 border-dashed px-3"
          style={{
            minHeight: empty ? 112 : activeDrag || isOver ? 46 : 14,
            opacity: empty || activeDrag || isOver ? 1 : 0.35,
            borderColor: isOver
              ? colors.primary
              : activeDrag
                ? colors.primary + '88'
                : colors.borderStrong,
            backgroundColor: isOver
              ? isDark
                ? 'rgba(59, 106, 230, 0.22)'
                : 'rgba(238, 242, 255, 0.95)'
              : 'transparent',
          }}
        >
          {empty || activeDrag || isOver ? (
            <Text
              className={`text-center font-bold ${empty ? 'text-sm' : 'text-xs'}`}
              style={{ color: isOver || activeDrag ? colors.primary : colors.inkSubtle }}
            >
              {isOver ? 'Release to place here' : label}
            </Text>
          ) : null}
        </View>
      )}
    </div>
  );
}
