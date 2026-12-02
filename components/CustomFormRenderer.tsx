import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Pressable, Text, View } from 'react-native';

import { getNestedGlassTileStyle } from '@/components/GlassSurface';
import { SelectField } from '@/components/SelectField';
import { TextField } from '@/components/TextField';
import { sanitizePhoneInput } from '@/constants/phone';
import { useTheme } from '@/contexts/ThemeContext';
import type {
  CustomFormAnswersMap,
  CustomFormAnswerValue,
} from '@/services/customFormService';
import type { CustomFormField } from '@/types/database';

interface CustomFormRendererProps {
  fields: CustomFormField[];
  answers: CustomFormAnswersMap;
  onChangeAnswer: (fieldId: string, value: CustomFormAnswerValue) => void;
  disabled?: boolean;
}

function FieldLabelHeader({
  label,
  helpText,
  required,
}: {
  label: string;
  helpText?: string;
  required: boolean;
}) {
  return (
    <View className="gap-0.5">
      <Text className="text-base font-bold text-ink">
        {label}
        {required ? <Text className="text-red-600 dark:text-red-400"> *</Text> : null}
      </Text>
      {helpText ? <Text className="text-sm leading-5 text-ink-muted">{helpText}</Text> : null}
    </View>
  );
}

/**
 * Elderly-friendly, high-contrast renderer for barangay-exclusive custom forms.
 * Used in both the Resident Request Wizard and the Barangay Admin Form Builder Live Preview.
 */
export function CustomFormRenderer({
  fields,
  answers,
  onChangeAnswer,
  disabled = false,
}: CustomFormRendererProps) {
  const { colors, isDark } = useTheme();

  if (fields.length === 0) {
    return (
      <View className="rounded-2xl border border-dashed border-border-strong bg-surface-muted p-6">
        <Text className="text-center text-sm font-medium text-ink-muted">
          No questions have been added to this form yet.
        </Text>
      </View>
    );
  }

  return (
    <View className="gap-5">
      {fields.map((field) => {
        const rawValue = answers[field.id];

        if (field.type === 'section_header') {
          return (
            <View
              key={field.id}
              className="gap-1 rounded-2xl border border-primary-200 bg-primary-50/70 px-4 py-3.5 dark:border-primary-800 dark:bg-primary-950/30"
            >
              <Text className="text-base font-extrabold text-primary">{field.label}</Text>
              {field.helpText ? (
                <Text className="text-sm leading-5 text-ink-muted">{field.helpText}</Text>
              ) : null}
            </View>
          );
        }

        if (field.type === 'short_text') {
          return (
            <TextField
              key={field.id}
              label={field.label}
              helperText={field.helpText || undefined}
              placeholder={field.placeholder || 'Type your answer here'}
              value={typeof rawValue === 'string' ? rawValue : ''}
              onChangeText={(text) => onChangeAnswer(field.id, text)}
              maxLength={240}
              editable={!disabled}
              required={field.required}
            />
          );
        }

        if (field.type === 'long_text') {
          return (
            <TextField
              key={field.id}
              label={field.label}
              helperText={field.helpText || undefined}
              placeholder={field.placeholder || 'Write your detailed answer here'}
              value={typeof rawValue === 'string' ? rawValue : ''}
              onChangeText={(text) => onChangeAnswer(field.id, text)}
              multiline
              numberOfLines={4}
              maxLength={1000}
              editable={!disabled}
              required={field.required}
            />
          );
        }

        if (field.type === 'number') {
          return (
            <TextField
              key={field.id}
              label={field.label}
              helperText={field.helpText || 'Enter numbers only'}
              placeholder={field.placeholder || '0'}
              value={typeof rawValue === 'string' ? rawValue : ''}
              onChangeText={(text) =>
                onChangeAnswer(field.id, text.replace(/[^0-9.-]/g, ''))
              }
              keyboardType="numeric"
              maxLength={32}
              editable={!disabled}
              required={field.required}
            />
          );
        }

        if (field.type === 'date') {
          return (
            <TextField
              key={field.id}
              label={field.label}
              helperText={field.helpText || 'Use format YYYY-MM-DD (for example, 1985-06-20)'}
              placeholder={field.placeholder || 'YYYY-MM-DD'}
              value={typeof rawValue === 'string' ? rawValue : ''}
              onChangeText={(text) =>
                onChangeAnswer(field.id, text.replace(/[^0-9-]/g, '').slice(0, 10))
              }
              keyboardType="numbers-and-punctuation"
              maxLength={10}
              editable={!disabled}
              required={field.required}
            />
          );
        }

        if (field.type === 'phone') {
          return (
            <TextField
              key={field.id}
              label={field.label}
              helperText={
                field.helpText || 'Digits and optional leading + only (e.g. 09178246109)'
              }
              placeholder={field.placeholder || '09178246109'}
              value={typeof rawValue === 'string' ? rawValue : ''}
              onChangeText={(text) => onChangeAnswer(field.id, sanitizePhoneInput(text))}
              keyboardType="phone-pad"
              maxLength={13}
              editable={!disabled}
              required={field.required}
            />
          );
        }

        if (field.type === 'yes_no') {
          const isYes = rawValue === true;
          const isNo = rawValue === false;
          return (
            <View key={field.id} className="gap-2.5">
              <FieldLabelHeader
                label={field.label}
                helpText={field.helpText}
                required={field.required}
              />
              <View className="flex-row gap-3">
                <Pressable
                  disabled={disabled}
                  onPress={() => onChangeAnswer(field.id, true)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isYes, disabled }}
                  style={getNestedGlassTileStyle(isDark, isYes)}
                  className="min-h-[56px] flex-1 flex-row items-center justify-center gap-2 rounded-2xl border-2 px-4 py-3"
                >
                  <MaterialIcons
                    name={isYes ? 'check-circle' : 'radio-button-unchecked'}
                    size={22}
                    color={isYes ? colors.primary : colors.inkSubtle}
                  />
                  <Text
                    className={`text-base font-extrabold ${
                      isYes ? 'text-primary' : 'text-ink'
                    }`}
                  >
                    Yes
                  </Text>
                </Pressable>

                <Pressable
                  disabled={disabled}
                  onPress={() => onChangeAnswer(field.id, false)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isNo, disabled }}
                  style={getNestedGlassTileStyle(isDark, isNo)}
                  className="min-h-[56px] flex-1 flex-row items-center justify-center gap-2 rounded-2xl border-2 px-4 py-3"
                >
                  <MaterialIcons
                    name={isNo ? 'cancel' : 'radio-button-unchecked'}
                    size={22}
                    color={isNo ? colors.primary : colors.inkSubtle}
                  />
                  <Text
                    className={`text-base font-extrabold ${
                      isNo ? 'text-primary' : 'text-ink'
                    }`}
                  >
                    No
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        }

        if (field.type === 'single_choice') {
          const selectedOption = typeof rawValue === 'string' ? rawValue : '';
          const options = field.options ?? [];
          return (
            <View key={field.id} className="gap-2.5">
              <FieldLabelHeader
                label={field.label}
                helpText={field.helpText}
                required={field.required}
              />
              <View className="gap-2.5">
                {options.map((opt) => {
                  const selected = selectedOption === opt;
                  return (
                    <Pressable
                      key={opt}
                      disabled={disabled}
                      onPress={() => onChangeAnswer(field.id, opt)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected, disabled }}
                      style={getNestedGlassTileStyle(isDark, selected)}
                      className="min-h-[52px] flex-row items-center gap-3 rounded-2xl border-2 px-4 py-3"
                    >
                      <MaterialIcons
                        name={selected ? 'radio-button-checked' : 'radio-button-unchecked'}
                        size={24}
                        color={selected ? colors.primary : colors.inkSubtle}
                      />
                      <Text
                        className={`flex-1 text-base font-semibold ${
                          selected ? 'text-primary' : 'text-ink'
                        }`}
                      >
                        {opt}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        }

        if (field.type === 'multi_choice') {
          const selectedList = Array.isArray(rawValue) ? rawValue : [];
          const options = field.options ?? [];
          return (
            <View key={field.id} className="gap-2.5">
              <FieldLabelHeader
                label={field.label}
                helpText={field.helpText || 'You may tap more than one box.'}
                required={field.required}
              />
              <View className="gap-2.5">
                {options.map((opt) => {
                  const checked = selectedList.includes(opt);
                  return (
                    <Pressable
                      key={opt}
                      disabled={disabled}
                      onPress={() => {
                        const next = checked
                          ? selectedList.filter((item) => item !== opt)
                          : [...selectedList, opt];
                        onChangeAnswer(field.id, next);
                      }}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked, disabled }}
                      style={getNestedGlassTileStyle(isDark, checked)}
                      className="min-h-[52px] flex-row items-center gap-3 rounded-2xl border-2 px-4 py-3"
                    >
                      <MaterialIcons
                        name={checked ? 'check-box' : 'check-box-outline-blank'}
                        size={24}
                        color={checked ? colors.primary : colors.inkSubtle}
                      />
                      <Text
                        className={`flex-1 text-base font-semibold ${
                          checked ? 'text-primary' : 'text-ink'
                        }`}
                      >
                        {opt}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        }

        if (field.type === 'dropdown') {
          const selectedOption = typeof rawValue === 'string' && rawValue ? rawValue : null;
          const options = (field.options ?? []).map((opt) => ({
            value: opt,
            label: opt,
          }));
          return (
            <View key={field.id} className="gap-1">
              <SelectField
                label={field.required ? `${field.label} *` : field.label}
                placeholder={field.placeholder || 'Tap to choose an option'}
                value={selectedOption}
                displayValue={selectedOption ?? undefined}
                options={options}
                disabled={disabled}
                searchPlaceholder="Search options..."
                emptyMessage="No matching options found."
                onSelect={(opt) => onChangeAnswer(field.id, opt.value)}
              />
              {field.helpText ? (
                <Text className="px-1 text-xs text-ink-muted">{field.helpText}</Text>
              ) : null}
            </View>
          );
        }

        return null;
      })}
    </View>
  );
}
