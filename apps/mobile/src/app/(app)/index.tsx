import { CATEGORY_LABELS, categoryTone, type RequestSummary } from '@building-desk/shared';
import { useRouter } from 'expo-router';
import { Plus, Search, TriangleAlert } from 'lucide-react-native';
import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import Animated, {
  FadeInDown,
  interpolate,
  LinearTransition,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmFixCard } from '../../components/ConfirmFixCard';
import { DataSaverNotice } from '../../components/DataSaver';
import { DrawnAvatar, Spot } from '../../components/Drawings';
import { HeroCard } from '../../components/HeroCard';
import { categoryIcon } from '../../components/icons';
import { QuickReport } from '../../components/QuickReport';
import { RefreshNote, usePullRefresh } from '../../components/Refresh';
import {
  Button,
  Card,
  CenterMessage,
  IconTile,
  Loading,
  PressableScale,
  Segmented,
  Skeleton,
  StaleNotice,
  StatusBadge,
  T,
} from '../../components/ui';
import { useUser } from '../../lib/auth';
import { timeAgo } from '../../lib/format';
import { buildingCardId, homeSections } from '../../lib/home';
import { useOutbox } from '../../lib/offline';
import type { OutboxItem } from '../../lib/outbox';
import { useAwaitingConfirmation, useMyRequests } from '../../lib/queries';
import { elevation, useTheme } from '../../lib/theme';

const SCOPES = [
  { key: 'active', label: 'Active' },
  { key: 'all', label: 'All requests' },
] as const;

function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function RequestRow({ item, index }: { item: RequestSummary; index: number }) {
  const router = useRouter();
  const theme = useTheme();
  return (
    <Animated.View entering={FadeInDown.delay(Math.min(index, 6) * 45).springify()}>
      <PressableScale
        scaleTo={0.98}
        onPress={() => router.push({ pathname: '/requests/[id]', params: { id: item.id } })}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${item.status.replace('_', ' ')}, ${item.ref}`}
        style={[
          {
            backgroundColor: theme.c.panel,
            borderRadius: 22,
            padding: 14,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 14,
          },
          elevation(theme),
        ]}
      >
        <IconTile icon={categoryIcon[item.category]} tone={categoryTone[item.category]} />
        <View style={{ flex: 1, gap: 3 }}>
          <T v="bodyStrong" numberOfLines={2}>
            {item.title}
          </T>
          <T v="caption" color="muted">
            {item.ref} · {CATEGORY_LABELS[item.category]} · {timeAgo(item.updatedAt)}
          </T>
        </View>
        <StatusBadge status={item.status} />
      </PressableScale>
    </Animated.View>
  );
}

/** A report saved on the phone that has not reached the building team yet. */
function OutboxRow({ item, outbox }: { item: OutboxItem; outbox: ReturnType<typeof useOutbox> }) {
  const theme = useTheme();
  const failed = item.status === 'failed';
  const t = theme.tone(failed ? 'alarm' : 'hold');
  const photos = item.photos?.length ?? 0;
  return (
    <Card style={{ gap: 12, borderWidth: 1, borderColor: t.soft }}>
      <View
        style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}
        accessible
        accessibilityLabel={`${item.body.title}, ${failed ? 'could not be sent' : 'waiting to send'}`}
      >
        {failed ? (
          <IconTile icon={TriangleAlert} tone="alarm" />
        ) : (
          <Spot kind="offline" width={64} />
        )}
        <View style={{ flex: 1, gap: 3 }}>
          <T v="bodyStrong" numberOfLines={2}>
            {item.body.title}
          </T>
          <T v="small" color={t.text}>
            {failed
              ? `Not sent: ${item.error ?? 'the building team could not accept it'}`
              : `Waiting to send${photos ? ` with ${photos} photo${photos > 1 ? 's' : ''}` : ''}. It goes out by itself when you are back online.`}
          </T>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button
          compact
          title={failed ? 'Try again' : 'Send now'}
          variant="secondary"
          style={{ flex: 1 }}
          onPress={() => (failed ? outbox.retry(item.key) : void outbox.sendNow())}
        />
        <Button
          compact
          title="Discard"
          variant="danger"
          style={{ flex: 1 }}
          onPress={() => outbox.discard(item.key)}
        />
      </View>
    </Card>
  );
}

/** The shape of the home screen while it loads. */
function ListSkeleton() {
  const theme = useTheme();
  return (
    <View style={{ gap: 12 }} accessibilityLabel="Loading your requests">
      <Skeleton style={{ height: 210, borderRadius: 28 }} />
      {[0, 1, 2].map((i) => (
        <View
          key={i}
          style={[
            {
              backgroundColor: theme.c.panel,
              borderRadius: 22,
              padding: 14,
              flexDirection: 'row',
              gap: 14,
              alignItems: 'center',
            },
            elevation(theme),
          ]}
        >
          <Skeleton style={{ width: 44, height: 44, borderRadius: 14 }} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton style={{ width: '70%' }} />
            <Skeleton style={{ width: '45%', height: 10 }} />
          </View>
        </View>
      ))}
    </View>
  );
}

export default function MyRequestsScreen() {
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const query = useMyRequests(scope);
  const router = useRouter();
  const user = useUser();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const outbox = useOutbox();
  const awaiting = useAwaitingConfirmation();
  const toConfirm = awaiting.data?.items ?? [];
  const { hero, rest } = homeSections(query.data?.pages.flatMap((p) => p.items) ?? [], toConfirm);
  const buildingCard = buildingCardId(hero, toConfirm);
  const firstName = user.name.split(' ')[0] ?? user.name;
  const pull = usePullRefresh(query.refetch, awaiting.refetch);
  // Behind the clock and the camera: clear at rest (and while pulling), so it never hides the
  // refresh spinner, then paper-coloured once content scrolls under it.
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  const topShade = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, 24], [0, 1], 'clamp'),
  }));

  return (
    <View style={{ flex: 1, backgroundColor: theme.c.paper }}>
      <Animated.FlatList
        data={rest}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyExtractor={(r) => r.id}
        // The header is drawn by this screen, so the list pads for the notch itself.
        contentInsetAdjustmentBehavior="never"
        renderItem={({ item, index }) => <RequestRow item={item} index={index} />}
        contentContainerStyle={{
          paddingHorizontal: 18,
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 110,
          gap: 12,
          flexGrow: 1,
        }}
        refreshControl={
          <RefreshControl
            refreshing={pull.refreshing}
            onRefresh={pull.onRefresh}
            tintColor={theme.c.brand}
          />
        }
        onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && query.fetchNextPage()}
        ListHeaderComponent={
          <Animated.View layout={LinearTransition.springify()} style={{ gap: 16, marginBottom: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <T v="caption" color="muted">
                  {user.unit ? `${user.unit.buildingName} · ${user.unit.label}` : 'Building Desk'}
                </T>
                <T v="display" accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
                  {greeting()}, {firstName}
                </T>
              </View>
              <PressableScale
                onPress={() => router.push('/profile')}
                accessibilityRole="button"
                accessibilityLabel="Account"
                hitSlop={8}
              >
                <DrawnAvatar name={user.name} size={44} />
              </PressableScale>
            </View>
            <PressableScale
              scaleTo={0.98}
              onPress={() => router.push('/find')}
              accessibilityRole="button"
              accessibilityHint="Opens search for your requests and common problems"
              accessibilityLabel="Search requests, actions or describe a new problem"
              style={[
                {
                  height: 52,
                  borderRadius: 18,
                  backgroundColor: theme.c.panel,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 14,
                },
                elevation(theme),
              ]}
            >
              <Search size={20} color={theme.c.brandText} />
              <T color="muted" style={{ flex: 1 }} numberOfLines={1}>
                Search or describe a problem
              </T>
            </PressableScale>
            {query.isError && (hero !== null || rest.length > 0) ? (
              <StaleNotice onRetry={() => void query.refetch()} />
            ) : (
              <DataSaverNotice />
            )}
            {outbox.items.map((item) => (
              <OutboxRow key={item.key} item={item} outbox={outbox} />
            ))}
            {toConfirm.map((r) => (
              <ConfirmFixCard key={r.id} request={r} withBuilding={r.id === buildingCard} />
            ))}
            {hero ? (
              <Animated.View entering={FadeInDown.springify()}>
                <HeroCard request={hero} />
              </Animated.View>
            ) : null}
            {query.isPending ? null : <QuickReport />}
            {hero !== null || rest.length > 0 || scope === 'all' ? (
              <Segmented options={SCOPES} value={scope} onChange={setScope} />
            ) : null}
          </Animated.View>
        }
        ListEmptyComponent={
          query.isPending ? (
            <ListSkeleton />
          ) : query.isError ? (
            <CenterMessage
              icon={TriangleAlert}
              tone="alarm"
              title="Could not load your requests"
              body={query.error.message}
              action={
                <Button title="Try again" variant="secondary" onPress={() => query.refetch()} />
              }
            />
          ) : hero || outbox.items.length > 0 || toConfirm.length > 0 ? undefined : scope ===
            'active' ? (
            <CenterMessage
              picture={<Spot kind="fixed" />}
              title="All quiet at home"
              body="Nothing is waiting to be fixed. If something breaks, report it and the building team will pick it up."
            />
          ) : (
            <CenterMessage
              picture={<Spot kind="search" />}
              title="No requests yet"
              body="Requests you report are kept here, including the ones that are fixed."
            />
          )
        }
        ListFooterComponent={
          query.isFetchingNextPage ? <Loading label="Loading more" /> : undefined
        }
      />
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: insets.top + 4,
            backgroundColor: theme.c.paper,
          },
          topShade,
        ]}
      />
      <RefreshNote outcome={pull.outcome} top={insets.top + 6} />
      <View style={{ position: 'absolute', left: 18, right: 18, bottom: insets.bottom + 12 }}>
        <Button title="Report a problem" icon={Plus} onPress={() => router.push('/new')} />
      </View>
    </View>
  );
}
