import { CATEGORY_LABELS, type Triage, URGENCY_LABELS } from '@building-desk/shared';
import { Sparkles } from 'lucide-react-native';
import { View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useTheme } from '../lib/theme';
import { PressableScale, T } from './ui';

/**
 * The AI's reading of the description: a title, kind and urgency the tenant can take in one
 * tap. Only a suggestion; everything stays editable above.
 */
export function TriageSuggestion({ suggestion, onUse }: { suggestion: Triage; onUse: () => void }) {
  const { c } = useTheme();
  const summary = `${suggestion.title} · ${CATEGORY_LABELS[suggestion.category]} · ${URGENCY_LABELS[suggestion.urgency]}`;
  return (
    <Animated.View entering={FadeIn} exiting={FadeOut}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          padding: 12,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: c.line,
          backgroundColor: c.panel,
        }}
      >
        <Sparkles size={20} color={c.brandText} />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="caption" color="muted">
            Suggested from what you wrote
          </T>
          <T v="label">{summary}</T>
        </View>
        <PressableScale
          onPress={onUse}
          haptic
          accessibilityRole="button"
          accessibilityLabel={`Use suggestion: ${summary}`}
          style={{
            paddingHorizontal: 14,
            minHeight: 40,
            justifyContent: 'center',
            borderRadius: 999,
            backgroundColor: c.brandSoft,
          }}
        >
          <T v="label" color={c.brandText}>
            Use
          </T>
        </PressableScale>
      </View>
    </Animated.View>
  );
}
