import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { Platform, Pressable, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import {
  CanvasDropZone,
  DraggableCanvasCard,
  DraggablePaletteItem,
  type BuilderDragPayload,
} from '@/components/DraggableWrapper';
import { getNestedGlassTileStyle } from '@/components/GlassSurface';
import { DESKTOP_BREAKPOINT } from '@/constants/theme';
import { useTheme } from '@/contexts/ThemeContext';
import {
  createDefaultField,
  CUSTOM_FORM_ELEMENT_PALETTE,
  generateCustomFieldId,
  getElementMeta,
} from '@/services/customFormService';
import type { CustomFormField, CustomFormFieldType } from '@/types/database';

interface FormBuilderWorkspaceProps {
  fields: CustomFormField[];
  onChangeFields: (nextFields: CustomFormField[]) => void;
  disabled?: boolean;
}

/**
 * Elderly-friendly drag-and-drop Form Builder workspace.
 * - Web: Full HTML5 drag-and-drop from Toolbox -> Canvas (any insertion slot) AND drag-to-reorder on Canvas.
 * - Mobile/Tablet: Touch drag-to-reorder on collapsed cards + one-tap "+ Add" from Toolbox.
 * - All platforms: Large, clearly labeled Move Up / Move Down / Edit / Copy / Remove buttons on every field.
 */
export function FormBuilderWorkspace({
  fields,
  onChangeFields,
  disabled = false,
}: FormBuilderWorkspaceProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const { colors, isDark } = useTheme();

  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [activeDrag, setActiveDrag] = useState<BuilderDragPayload | null>(null);
  const [newOptionDrafts, setNewOptionDrafts] = useState<Record<string, string>>({});

  function insertFieldAt(type: CustomFormFieldType, targetIndex?: number) {
    if (disabled) return;
    const created = createDefaultField(type);
    const next = [...fields];
    const insertIdx =
      typeof targetIndex === 'number'
        ? Math.min(Math.max(targetIndex, 0), next.length)
        : next.length;
    next.splice(insertIdx, 0, created);
    onChangeFields(next);
    setEditingFieldId(created.id);
  }

  function reorderField(fromIndex: number, toIndex: number) {
    if (disabled) return;
    if (fromIndex < 0 || fromIndex >= fields.length) return;
    const clampedTarget = Math.min(Math.max(toIndex, 0), fields.length - 1);
    if (fromIndex === clampedTarget) return;
    const next = [...fields];
    const [moved] = next.splice(fromIndex, 1);
    if (!moved) return;
    next.splice(clampedTarget, 0, moved);
    onChangeFields(next);
  }

  function handleDropPayload(payload: BuilderDragPayload, targetIndex: number) {
    setActiveDrag(null);
    if (disabled) return;

    if (payload.source === 'palette') {
      insertFieldAt(payload.fieldType, targetIndex);
      return;
    }

    const fromIndex = payload.fromIndex;
    if (fromIndex < 0 || fromIndex >= fields.length) return;
    const next = [...fields];
    const [moved] = next.splice(fromIndex, 1);
    if (!moved) return;
    const adjustedIndex = fromIndex < targetIndex ? targetIndex - 1 : targetIndex;
    const clamped = Math.min(Math.max(adjustedIndex, 0), next.length);
    next.splice(clamped, 0, moved);
    onChangeFields(next);
  }

  function updateField(fieldId: string, patch: Partial<CustomFormField>) {
    onChangeFields(
      fields.map((item) => (item.id === fieldId ? { ...item, ...patch } : item))
    );
  }

  function duplicateField(index: number) {
    if (disabled) return;
    const source = fields[index];
    if (!source) return;
    const copy: CustomFormField = {
      ...source,
      id: generateCustomFieldId(),
      label: `${source.label} (Copy)`,
      options: source.options ? [...source.options] : undefined,
    };
    const next = [...fields];
    next.splice(index + 1, 0, copy);
    onChangeFields(next);
    setEditingFieldId(copy.id);
  }

  function removeField(fieldId: string) {
    if (disabled) return;
    onChangeFields(fields.filter((item) => item.id !== fieldId));
    if (editingFieldId === fieldId) {
      setEditingFieldId(null);
    }
  }

  function handleUpdateOption(field: CustomFormField, optIndex: number, text: string) {
    const nextOptions = [...(field.options ?? [])];
    nextOptions[optIndex] = text;
    updateField(field.id, { options: nextOptions });
  }

  function handleRemoveOption(field: CustomFormField, optIndex: number) {
    const nextOptions = (field.options ?? []).filter((_, i) => i !== optIndex);
    updateField(field.id, {
      options: nextOptions.length > 0 ? nextOptions : ['Option 1'],
    });
  }

  function handleAddOption(field: CustomFormField) {
    const draft = (newOptionDrafts[field.id] ?? '').trim();
    const current = field.options ?? [];
    const nextLabel = draft || `Option ${current.length + 1}`;
    updateField(field.id, { options: [...current, nextLabel] });
    setNewOptionDrafts((prev) => ({ ...prev, [field.id]: '' }));
  }

  const toolboxSection = (
    <Card
      title="Element Toolbox"
      subtitle={
        Platform.OS === 'web'
          ? 'Drag any box onto your form on the right, or click it to add immediately.'
          : 'Tap any element below to add it to your form.'
      }
    >
      <View className="gap-2.5">
        {CUSTOM_FORM_ELEMENT_PALETTE.map((item) => (
          <DraggablePaletteItem
            key={item.type}
            fieldType={item.type}
            disabled={disabled}
            onDragStart={setActiveDrag}
            onDragEnd={() => setActiveDrag(null)}
          >
            <Pressable
              disabled={disabled}
              onPress={() => insertFieldAt(item.type)}
              accessibilityRole="button"
              accessibilityLabel={`Add ${item.label}`}
              style={getNestedGlassTileStyle(isDark, false)}
              className="flex-row items-center gap-3 rounded-2xl border p-3"
            >
              <View className="h-10 w-10 items-center justify-center rounded-xl bg-primary-50">
                <MaterialIcons name={item.icon} size={22} color={colors.primary} />
              </View>
              <View className="flex-1 gap-0.5">
                <Text className="text-sm font-bold text-ink">{item.label}</Text>
                <Text className="text-xs leading-4 text-ink-muted" numberOfLines={2}>
                  {item.description}
                </Text>
              </View>
              <View className="flex-row items-center gap-1 rounded-full bg-primary px-2.5 py-1.5">
                <MaterialIcons name="add" size={14} color="#FFFFFF" />
                <Text className="text-xs font-bold text-white">Add</Text>
              </View>
            </Pressable>
          </DraggablePaletteItem>
        ))}
      </View>
    </Card>
  );

  const canvasSection = (
    <Card
      title={`Your Form Canvas (${fields.length} ${fields.length === 1 ? 'element' : 'elements'})`}
      subtitle={
        Platform.OS === 'web'
          ? 'Drag cards up or down to reorder, drop new elements from the Toolbox, or use the big Up / Down buttons.'
          : 'Drag a collapsed card vertically to reorder, or tap the big Up / Down buttons.'
      }
    >
      <View className="gap-2.5">
        {fields.length === 0 ? (
          <CanvasDropZone
            targetIndex={0}
            activeDrag={activeDrag}
            onDropPayload={handleDropPayload}
            empty
            label={
              Platform.OS === 'web'
                ? 'Drag any element from the Toolbox and drop it here — or click + Add to start building your form.'
                : 'Tap any element in the Toolbox above to start adding questions to your form.'
            }
          />
        ) : (
          <>
            <CanvasDropZone
              targetIndex={0}
              activeDrag={activeDrag}
              onDropPayload={handleDropPayload}
              label="Drop here to place at top"
            />

            {fields.map((field, index) => {
              const meta = getElementMeta(field.type);
              const isEditing = editingFieldId === field.id;

              return (
                <View key={field.id} className="gap-2">
                  <DraggableCanvasCard
                    index={index}
                    totalCount={fields.length}
                    disableDrag={disabled || isEditing}
                    activeDrag={activeDrag}
                    onDragStart={setActiveDrag}
                    onDragEnd={() => setActiveDrag(null)}
                    onDropPayload={handleDropPayload}
                    onTouchReorder={reorderField}
                  >
                    <View
                      className="gap-3 rounded-2xl border-2 bg-surface-muted p-4"
                      style={{
                        borderColor: isEditing ? colors.primary : colors.borderStrong,
                      }}
                    >
                      {/* Top row: Drag handle, order number, type badge, required badge */}
                      <View className="flex-row flex-wrap items-center justify-between gap-2">
                        <View className="flex-1 flex-row items-center gap-2">
                          <View
                            className="h-9 w-9 items-center justify-center rounded-xl border border-border bg-surface"
                            accessibilityLabel="Drag to reorder"
                          >
                            <MaterialIcons
                              name="drag-indicator"
                              size={20}
                              color={isEditing ? colors.inkSubtle : colors.primary}
                            />
                          </View>
                          <View className="rounded-full bg-primary px-2.5 py-0.5">
                            <Text className="text-xs font-extrabold text-white">#{index + 1}</Text>
                          </View>
                          <View className="flex-row items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-0.5">
                            <MaterialIcons name={meta.icon} size={14} color={colors.primary} />
                            <Text className="text-xs font-bold text-ink">{meta.shortLabel}</Text>
                          </View>
                        </View>

                        {!meta.isDisplayOnly ? (
                          <View
                            className={`rounded-full px-2.5 py-0.5 ${
                              field.required
                                ? 'bg-amber-100 dark:bg-amber-950'
                                : 'bg-surface'
                            }`}
                          >
                            <Text
                              className={`text-xs font-bold ${
                                field.required
                                  ? 'text-amber-900 dark:text-amber-300'
                                  : 'text-ink-subtle'
                              }`}
                            >
                              {field.required ? 'Required' : 'Optional'}
                            </Text>
                          </View>
                        ) : (
                          <View className="rounded-full bg-primary-50 px-2.5 py-0.5">
                            <Text className="text-xs font-bold text-primary">Info Only</Text>
                          </View>
                        )}
                      </View>

                      {/* Question summary preview */}
                      <View className="gap-1 px-1">
                        <Text className="text-base font-extrabold text-ink">
                          {field.label || 'Untitled Question'}
                        </Text>
                        {field.helpText ? (
                          <Text className="text-xs leading-5 text-ink-muted">
                            {field.helpText}
                          </Text>
                        ) : null}

                        {!isEditing && meta.hasOptions && field.options && field.options.length > 0 ? (
                          <View className="flex-row flex-wrap gap-1.5 pt-1">
                            {field.options.map((opt, idx) => (
                              <View
                                key={`${field.id}-preview-${idx}`}
                                className="rounded-full border border-border bg-surface px-2.5 py-1"
                              >
                                <Text className="text-xs font-medium text-ink-muted">{opt}</Text>
                              </View>
                            ))}
                          </View>
                        ) : null}
                      </View>

                      {/* Expanded inline elderly-friendly editor */}
                      {isEditing ? (
                        <View className="gap-3.5 rounded-xl border border-border bg-surface p-3.5">
                          <View className="gap-1">
                            <Text className="text-xs font-bold text-primary">
                              {meta.isDisplayOnly
                                ? 'Section Title'
                                : 'Question Text (what residents read)'}
                            </Text>
                            <TextInput
                              value={field.label}
                              onChangeText={(text) => updateField(field.id, { label: text })}
                              placeholder={
                                meta.isDisplayOnly
                                  ? 'Example: Business Information'
                                  : 'Example: What is your business name?'
                              }
                              placeholderTextColor={colors.inkSubtle}
                              maxLength={160}
                              editable={!disabled}
                              className="min-h-[44px] rounded-xl border border-border-strong bg-surface-muted px-3.5 py-2.5 text-base font-medium text-ink"
                            />
                          </View>

                          <View className="gap-1">
                            <Text className="text-xs font-bold text-primary">
                              {meta.isDisplayOnly
                                ? 'Instructions / Helper Text'
                                : 'Helpful Hint for Residents (Optional)'}
                            </Text>
                            <TextInput
                              value={field.helpText ?? ''}
                              onChangeText={(text) => updateField(field.id, { helpText: text })}
                              placeholder="Simple note to help residents understand this question"
                              placeholderTextColor={colors.inkSubtle}
                              multiline
                              numberOfLines={2}
                              maxLength={300}
                              editable={!disabled}
                              className="min-h-[52px] rounded-xl border border-border-strong bg-surface-muted px-3.5 py-2.5 text-sm text-ink"
                            />
                          </View>

                          {!meta.isDisplayOnly && !meta.hasOptions && field.type !== 'yes_no' ? (
                            <View className="gap-1">
                              <Text className="text-xs font-bold text-primary">
                                Example Answer / Placeholder (Optional)
                              </Text>
                              <TextInput
                                value={field.placeholder ?? ''}
                                onChangeText={(text) =>
                                  updateField(field.id, { placeholder: text })
                                }
                                placeholder="Example text shown inside the empty box"
                                placeholderTextColor={colors.inkSubtle}
                                maxLength={140}
                                editable={!disabled}
                                className="min-h-[44px] rounded-xl border border-border-strong bg-surface-muted px-3.5 py-2.5 text-sm text-ink"
                              />
                            </View>
                          ) : null}

                          {meta.hasOptions ? (
                            <View className="gap-2.5 rounded-xl border border-border bg-surface-muted p-3">
                              <Text className="text-xs font-bold uppercase tracking-wider text-primary">
                                Answer Choices
                              </Text>

                              {(field.options ?? []).map((opt, optIdx) => (
                                <View
                                  key={`${field.id}-opt-${optIdx}`}
                                  className="flex-row items-center gap-2"
                                >
                                  <View className="h-7 w-7 items-center justify-center rounded-full bg-surface">
                                    <Text className="text-xs font-bold text-ink-muted">
                                      {optIdx + 1}
                                    </Text>
                                  </View>
                                  <TextInput
                                    value={opt}
                                    onChangeText={(text) =>
                                      handleUpdateOption(field, optIdx, text)
                                    }
                                    placeholder={`Choice ${optIdx + 1}`}
                                    placeholderTextColor={colors.inkSubtle}
                                    maxLength={120}
                                    editable={!disabled}
                                    className="min-h-[40px] flex-1 rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm font-medium text-ink"
                                  />
                                  <Pressable
                                    disabled={disabled || (field.options?.length ?? 0) <= 1}
                                    onPress={() => handleRemoveOption(field, optIdx)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Remove choice ${optIdx + 1}`}
                                    className="h-9 w-9 items-center justify-center rounded-xl border border-border bg-surface"
                                    style={{
                                      opacity:
                                        disabled || (field.options?.length ?? 0) <= 1 ? 0.4 : 1,
                                    }}
                                  >
                                    <MaterialIcons
                                      name="close"
                                      size={18}
                                      color={colors.danger}
                                    />
                                  </Pressable>
                                </View>
                              ))}

                              <View className="flex-row items-center gap-2 pt-1">
                                <TextInput
                                  value={newOptionDrafts[field.id] ?? ''}
                                  onChangeText={(text) =>
                                    setNewOptionDrafts((prev) => ({ ...prev, [field.id]: text }))
                                  }
                                  placeholder="Type a new choice and tap Add"
                                  placeholderTextColor={colors.inkSubtle}
                                  maxLength={120}
                                  editable={!disabled}
                                  onSubmitEditing={() => handleAddOption(field)}
                                  className="min-h-[42px] flex-1 rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink"
                                />
                                <Button
                                  label="Add Choice"
                                  icon="add"
                                  size="sm"
                                  variant="primary"
                                  disabled={disabled}
                                  onPress={() => handleAddOption(field)}
                                />
                              </View>
                            </View>
                          ) : null}

                          {!meta.isDisplayOnly ? (
                            <View className="flex-row items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted px-3.5 py-2.5">
                              <View className="flex-1">
                                <Text className="text-sm font-bold text-ink">
                                  Required Question
                                </Text>
                                <Text className="text-xs text-ink-muted">
                                  Residents must answer this before moving to the next step.
                                </Text>
                              </View>
                              <Switch
                                value={field.required}
                                disabled={disabled}
                                onValueChange={(val) => updateField(field.id, { required: val })}
                                trackColor={{ false: colors.borderStrong, true: colors.primary }}
                                thumbColor="#FFFFFF"
                              />
                            </View>
                          ) : null}
                        </View>
                      ) : null}

                      {/* Clear Elderly-Friendly Action Buttons */}
                      <View className="flex-row flex-wrap items-center gap-2 border-t border-border pt-2.5">
                        <Button
                          label={isEditing ? 'Done Editing' : 'Edit Question'}
                          icon={isEditing ? 'check' : 'edit'}
                          variant={isEditing ? 'primary' : 'outline'}
                          size="sm"
                          disabled={disabled}
                          onPress={() => setEditingFieldId(isEditing ? null : field.id)}
                        />
                        <Button
                          label="Move Up"
                          icon="arrow-upward"
                          variant="outline"
                          size="sm"
                          disabled={disabled || index === 0}
                          onPress={() => reorderField(index, index - 1)}
                        />
                        <Button
                          label="Move Down"
                          icon="arrow-downward"
                          variant="outline"
                          size="sm"
                          disabled={disabled || index === fields.length - 1}
                          onPress={() => reorderField(index, index + 1)}
                        />
                        <Button
                          label="Copy"
                          icon="content-copy"
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          onPress={() => duplicateField(index)}
                        />
                        <Button
                          label="Remove"
                          icon="delete-outline"
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          onPress={() => removeField(field.id)}
                        />
                      </View>
                    </View>
                  </DraggableCanvasCard>

                  <CanvasDropZone
                    targetIndex={index + 1}
                    activeDrag={activeDrag}
                    onDropPayload={handleDropPayload}
                    label={`Drop here to place after #${index + 1}`}
                  />
                </View>
              );
            })}
          </>
        )}
      </View>
    </Card>
  );

  return isDesktop ? (
    <View className="flex-row items-start gap-6">
      <View className="w-[340px]">{toolboxSection}</View>
      <View className="flex-1">{canvasSection}</View>
    </View>
  ) : (
    <View className="gap-5">
      {toolboxSection}
      {canvasSection}
    </View>
  );
}
