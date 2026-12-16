import { CATEGORY_LABELS, type RequestSummary } from '@building-desk/shared';
import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, CenterMessage, Loading, StaleNotice, StatusPill } from '../../components/ui';
import { timeAgo } from '../../lib/format';
import { useOutbox } from '../../lib/offline';
import type { OutboxItem } from '../../lib/outbox';
import { useMyRequests } from '../../lib/queries';
import { colors, urgencyColor } from '../../lib/theme';

const SCOPES = [
  { key: 'active', label: 'Active' },
  { key: 'all', label: 'All' },
] as const;

function RequestRow({ item }: { item: RequestSummary }) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/requests/[id]', params: { id: item.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${item.status.replace('_', ' ')}`}
      style={({ pressed }) => ({
        backgroundColor: pressed ? '#EEF1F5' : colors.panel,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.line,
        padding: 16,
        flexDirection: 'row',
        gap: 12,
      })}
    >
      <View style={{ width: 4, borderRadius: 2, backgroundColor: urgencyColor[item.urgency] }} />
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={{ fontSize: 17, fontWeight: '600', color: colors.ink }} numberOfLines={2}>
          {item.title}
        </Text>
        <Text style={{ fontSize: 14, color: colors.muted }}>
          {item.ref} · {CATEGORY_LABELS[item.category]} · {timeAgo(item.updatedAt)}
        </Text>
        <StatusPill status={item.status} />
      </View>
    </Pressable>
  );
}

/** A report saved on the phone that has not reached the building team yet. */
function OutboxRow({ item, outbox }: { item: OutboxItem; outbox: ReturnType<typeof useOutbox> }) {
  const failed = item.status === 'failed';
  return (
    <View
      style={{
        backgroundColor: failed ? '#FBEDEC' : '#FBF3DC',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: failed ? '#E8B4AF' : '#EBD596',
        padding: 16,
        gap: 6,
      }}
      accessibilityLabel={`${item.body.title}, ${failed ? 'could not be sent' : 'waiting to send'}`}
    >
      <Text style={{ fontSize: 17, fontWeight: '600', color: colors.ink }} numberOfLines={2}>
        {item.body.title}
      </Text>
      <Text style={{ fontSize: 14, color: failed ? colors.alarm : '#7A5B00' }}>
        {failed
          ? `Not sent: ${item.error ?? 'the building team could not accept it'}`
          : `Waiting to send${
              item.photos?.length
                ? ` with ${item.photos.length} photo${item.photos.length > 1 ? 's' : ''}`
                : ''
            }. It goes out by itself when you are back online.`}
      </Text>
      <View style={{ flexDirection: 'row', gap: 16, marginTop: 4 }}>
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => (failed ? outbox.retry(item.key) : void outbox.sendNow())}
        >
          <Text style={{ color: colors.teal, fontSize: 15, fontWeight: '600' }}>
            {failed ? 'Try again' : 'Send now'}
          </Text>
        </Pressable>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => outbox.discard(item.key)}>
          <Text style={{ color: colors.alarm, fontSize: 15 }}>Discard</Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function MyRequestsScreen() {
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const query = useMyRequests(scope);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const outbox = useOutbox();

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => router.push('/profile')}
            >
              <Text style={{ color: colors.teal, fontSize: 17 }}>Account</Text>
            </Pressable>
          ),
        }}
      />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        data={items}
        keyExtractor={(r) => r.id}
        renderItem={({ item }) => <RequestRow item={item} />}
        contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 120, flexGrow: 1 }}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching}
            onRefresh={() => void query.refetch()}
            tintColor={colors.teal}
          />
        }
        onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && query.fetchNextPage()}
        ListHeaderComponent={
          <View style={{ gap: 10 }}>
            <View
              style={{
                flexDirection: 'row',
                backgroundColor: '#E8EBF0',
                borderRadius: 10,
                padding: 3,
                marginBottom: 6,
              }}
            >
              {SCOPES.map((s) => (
                <Pressable
                  key={s.key}
                  onPress={() => setScope(s.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: scope === s.key }}
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    borderRadius: 8,
                    alignItems: 'center',
                    backgroundColor: scope === s.key ? colors.panel : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 15,
                      fontWeight: '600',
                      color: scope === s.key ? colors.ink : colors.muted,
                    }}
                  >
                    {s.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            {query.isError && items.length > 0 ? (
              <StaleNotice onRetry={() => void query.refetch()} />
            ) : null}
            {outbox.items.map((item) => (
              <OutboxRow key={item.key} item={item} outbox={outbox} />
            ))}
          </View>
        }
        ListEmptyComponent={
          query.isPending ? (
            <Loading label="Loading your requests" />
          ) : query.isError ? (
            <CenterMessage
              title="Could not load your requests"
              body={query.error.message}
              action={
                <Button title="Try again" variant="secondary" onPress={() => query.refetch()} />
              }
            />
          ) : outbox.items.length > 0 ? undefined : (
            <CenterMessage
              title={scope === 'active' ? 'Nothing open right now' : 'No requests yet'}
              body="If something in your home needs fixing, report it and the building team will pick it up."
            />
          )
        }
        ListFooterComponent={
          query.isFetchingNextPage ? <Loading label="Loading more" /> : undefined
        }
      />
      <View
        style={{
          position: 'absolute',
          left: 16,
          right: 16,
          bottom: insets.bottom + 12,
        }}
      >
        <Button title="Report a problem" onPress={() => router.push('/new')} />
      </View>
    </View>
  );
}
