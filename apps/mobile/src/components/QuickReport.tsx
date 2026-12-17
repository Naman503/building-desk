import { CATEGORY_LABELS, type Category, categoryTone } from '@building-desk/shared';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useTheme } from '../lib/theme';
import { categoryIcon } from './icons';
import { PressableScale, T } from './ui';

/** The problems tenants report most, one tap from the home screen. */
const QUICK: Category[] = [
  'plumbing',
  'electrical',
  'hvac',
  'appliance',
  'security',
  'pest_control',
];

export function QuickReport() {
  const theme = useTheme();
  const router = useRouter();
  return (
    <View style={{ gap: 10 }}>
      <T v="caption" color="muted" accessibilityRole="header">
        Something broken? Start a report
      </T>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 10, paddingRight: 18 }}
        style={{ marginRight: -18 }}
      >
        {QUICK.map((category) => {
          const t = theme.tone(categoryTone[category]);
          const Icon = categoryIcon[category];
          return (
            <PressableScale
              key={category}
              haptic
              onPress={() => router.push({ pathname: '/new', params: { category } })}
              accessibilityRole="button"
              accessibilityLabel={`Report a ${CATEGORY_LABELS[category].toLowerCase()} problem`}
              style={{
                width: 86,
                paddingVertical: 12,
                borderRadius: 20,
                backgroundColor: theme.c.panel,
                borderWidth: 1,
                borderColor: theme.c.line,
                alignItems: 'center',
                gap: 8,
              }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 12,
                  backgroundColor: t.soft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon size={19} color={t.text} />
              </View>
              <T v="caption" style={{ textAlign: 'center' }} numberOfLines={2}>
                {CATEGORY_LABELS[category]}
              </T>
            </PressableScale>
          );
        })}
      </ScrollView>
    </View>
  );
}
