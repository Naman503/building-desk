import { type RequestSummary, withinReopenWindow } from '@building-desk/shared';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { CircleCheck, Plus, RotateCcw, Sparkles } from 'lucide-react-native';
import { Alert, View } from 'react-native';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { ApiError } from '../lib/api';
import { useUser } from '../lib/auth';
import { timeAgo } from '../lib/format';
import { useTransition } from '../lib/queries';
import { useTheme } from '../lib/theme';
import { Building3D } from './Building3D';
import { Button, IconTile, PressableScale, T } from './ui';

/** A repair fixed this recently gets its moment: the green window and a little confetti. */
const FRESH_MS = 2 * 86_400_000;

/**
 * Asks the tenant, right on the home screen, whether a repair the team marked fixed really is.
 * One tap closes it or sends it back to the team.
 */
export function ConfirmFixCard({ request: r }: { request: RequestSummary }) {
  const theme = useTheme();
  const router = useRouter();
  const ok = theme.tone('ok');
  const transition = useTransition(r.id);
  // After the reopen window the team will not take it back; a new report is the way.
  const canReopen = withinReopenWindow(r.resolvedAt);
  const fixedAgo = timeAgo(r.resolvedAt ?? r.updatedAt);
  const user = useUser();
  const fresh = r.resolvedAt !== null && Date.now() - new Date(r.resolvedAt).getTime() < FRESH_MS;

  const answer = (to: 'closed' | 'in_progress') =>
    transition.mutate(
      { to },
      {
        onSuccess: () =>
          void Haptics.notificationAsync(
            to === 'closed'
              ? Haptics.NotificationFeedbackType.Success
              : Haptics.NotificationFeedbackType.Warning,
          ),
        onError: (err) =>
          Alert.alert(
            'Could not update',
            err instanceof ApiError && (err.status === 409 || err.status === 403)
              ? 'This request can no longer be changed from here. Open it to see why.'
              : err.message,
          ),
      },
    );

  return (
    <Animated.View
      entering={FadeInDown.springify()}
      exiting={FadeOutUp}
      style={{
        backgroundColor: theme.c.panel,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: ok.soft,
        padding: 16,
        gap: 14,
      }}
    >
      {fresh && user.unit ? (
        <Building3D
          buildingName={user.unit.buildingName}
          buildingStyle={user.unit.buildingStyle}
          flatLabel={user.unit.label}
          note="fixed"
          stage="fixed"
          category={r.category}
          height={170}
        />
      ) : null}
      <PressableScale
        scaleTo={0.99}
        onPress={() => router.push({ pathname: '/requests/[id]', params: { id: r.id } })}
        accessibilityRole="button"
        accessibilityLabel={`${r.title}, marked fixed ${fixedAgo}. Open the request`}
        style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}
      >
        <IconTile icon={Sparkles} tone="ok" />
        <View style={{ flex: 1, gap: 3 }}>
          <T v="caption" color={ok.text}>
            Marked fixed {fixedAgo}
          </T>
          <T v="bodyStrong" numberOfLines={2}>
            Is “{r.title}” fixed?
          </T>
        </View>
      </PressableScale>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button
          compact
          title="Yes, all good"
          icon={CircleCheck}
          style={{ flex: 1 }}
          busy={transition.isPending && transition.variables?.to === 'closed'}
          disabled={transition.isPending}
          onPress={() => answer('closed')}
        />
        {canReopen ? (
          <Button
            compact
            title="Still broken"
            variant="secondary"
            icon={RotateCcw}
            style={{ flex: 1 }}
            busy={transition.isPending && transition.variables?.to === 'in_progress'}
            disabled={transition.isPending}
            onPress={() => answer('in_progress')}
          />
        ) : (
          <Button
            compact
            title="Report again"
            variant="secondary"
            icon={Plus}
            style={{ flex: 1 }}
            disabled={transition.isPending}
            onPress={() => router.push({ pathname: '/new', params: { category: r.category } })}
          />
        )}
      </View>
    </Animated.View>
  );
}
