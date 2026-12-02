import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Text, View } from 'react-native';

import { Card } from '@/components/Card';
import { useTheme } from '@/contexts/ThemeContext';
import { formatCustomFormAnswerValue } from '@/services/customFormService';
import type { CustomFormSubmission } from '@/types/database';

interface CustomFormAnswersCardProps {
  submissions: CustomFormSubmission[] | null | undefined;
  title?: string;
  subtitle?: string;
}

/**
 * Displays immutable barangay custom form answers submitted alongside a request.
 * Rendered on both the Resident Request Detail screen and Barangay Admin Review screen.
 */
export function CustomFormAnswersCard({
  submissions,
  title = 'Additional Barangay Form Details',
  subtitle = 'Answers submitted on your barangay’s custom request form.',
}: CustomFormAnswersCardProps) {
  const { colors } = useTheme();
  const validSubmissions = Array.isArray(submissions)
    ? submissions.filter((sub) => sub && Array.isArray(sub.answers) && sub.answers.length > 0)
    : [];

  if (validSubmissions.length === 0) {
    return null;
  }

  return (
    <Card title={title} subtitle={subtitle}>
      <View className="gap-4">
        {validSubmissions.map((sub, idx) => (
          <View
            key={`${sub.formId}-${idx}`}
            className="gap-3 rounded-xl border border-border bg-surface-muted p-4"
          >
            <View className="flex-row items-center gap-2 border-b border-border pb-2.5">
              <MaterialIcons name="fact-check" size={18} color={colors.primary} />
              <Text className="flex-1 text-sm font-bold text-ink">{sub.formTitle}</Text>
            </View>

            <View className="gap-3">
              {sub.answers.map((answer) => (
                <View key={answer.fieldId} className="gap-0.5">
                  <View className="flex-row flex-wrap items-center gap-1.5">
                    <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                      {answer.label}
                    </Text>
                    {answer.type === 'resident_info' ? (
                      <View className="flex-row items-center gap-0.5 rounded-full border border-primary-200 bg-primary-50 px-1.5 py-0.5">
                        <MaterialIcons name="person" size={10} color={colors.primary} />
                        <Text className="text-[10px] font-bold text-primary">Profile</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text className="text-sm font-medium leading-5 text-ink">
                    {formatCustomFormAnswerValue(answer)}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}
