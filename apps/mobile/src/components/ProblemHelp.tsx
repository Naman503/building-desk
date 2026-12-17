import { CATEGORY_LABELS, type RequestSummary, URGENCY_LABELS } from '@building-desk/shared';
import { ChevronRight, Search, Sparkles } from 'lucide-react-native';
import { View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { highlight, type Problem } from '../lib/search';
import { elevation, useTheme } from '../lib/theme';
import { IconTile, PressableScale, T } from './ui';

/**
 * Help under the "What's wrong?" field: an open request that sounds the same (so it is not
 * reported twice), common problems that fit what was typed, and what was filled in from a pick.
 */
export function ProblemHelp({
  query,
  suggestions,
  duplicate,
  picked,
  onPick,
  onOpenDuplicate,
  duplicateDisabled = false,
}: {
  query: string;
  suggestions: Problem[];
  duplicate: RequestSummary | null;
  picked: Problem | null;
  onPick: (p: Problem) => void;
  onOpenDuplicate: (r: RequestSummary) => void;
  /** While the report is sending, leaving for the other request would cut it short. */
  duplicateDisabled?: boolean;
}) {
  const theme = useTheme();
  const { c } = theme;
  const glow = theme.tone('glow');
  if (!duplicate && suggestions.length === 0 && !picked) return null;
  return (
    <Animated.View layout={LinearTransition.springify()} style={{ gap: 10 }}>
      {duplicate ? (
        <Animated.View entering={FadeIn} exiting={FadeOut}>
          <PressableScale
            scaleTo={0.98}
            onPress={() => onOpenDuplicate(duplicate)}
            disabled={duplicateDisabled}
            accessibilityState={{ disabled: duplicateDisabled }}
            accessibilityRole="button"
            accessibilityLabel={`Already reported: ${duplicate.title}, ${duplicate.ref}. Open it to add details instead.`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              padding: 12,
              borderRadius: 18,
              backgroundColor: glow.soft,
            }}
          >
            <IconTile icon={Search} tone="glow" size={38} />
            <View style={{ flex: 1, gap: 2 }}>
              <T v="label" color={glow.text}>
                Already reported: {duplicate.title}
              </T>
              <T v="caption" color={glow.text}>
                {duplicate.ref} · open it to add details instead
              </T>
            </View>
            <ChevronRight size={18} color={glow.text} />
          </PressableScale>
        </Animated.View>
      ) : null}

      {suggestions.length > 0 ? (
        <Animated.View
          entering={FadeIn}
          exiting={FadeOut}
          accessibilityLabel="Suggestions"
          style={[
            { backgroundColor: c.panel, borderRadius: 18, overflow: 'hidden' },
            elevation(theme),
          ]}
        >
          {suggestions.map((p, i) => {
            const [before, hit, after] = highlight(p.title, query);
            return (
              <PressableScale
                key={p.title}
                scaleTo={0.99}
                haptic
                onPress={() => onPick(p)}
                accessibilityRole="button"
                accessibilityLabel={`${p.title}, ${CATEGORY_LABELS[p.category]}`}
                accessibilityHint="Fills in the title, kind and urgency"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 14,
                  minHeight: 48,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: c.sunken,
                }}
              >
                <Search size={16} color={c.faint} />
                <T color="muted" style={{ flex: 1 }} numberOfLines={1}>
                  {before}
                  <T v="bodyStrong">{hit}</T>
                  <T>{after}</T>
                </T>
                <View
                  style={{
                    backgroundColor: c.brandSoft,
                    borderRadius: 999,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                  }}
                >
                  <T v="caption" color="brandText">
                    {CATEGORY_LABELS[p.category]}
                  </T>
                </View>
              </PressableScale>
            );
          })}
        </Animated.View>
      ) : picked ? (
        <Animated.View
          entering={FadeIn}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            padding: 10,
            paddingHorizontal: 12,
            borderRadius: 14,
            backgroundColor: c.brandSoft,
          }}
        >
          <Sparkles size={16} color={c.brandText} />
          <T v="small" color="brandText" style={{ flex: 1 }}>
            Filled in: {CATEGORY_LABELS[picked.category]},{' '}
            {URGENCY_LABELS[picked.urgency].toLowerCase()} urgency. Change either below.
          </T>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
