import {
  BEST_TIME_LABELS,
  CATEGORY_LABELS,
  categoryTone,
  type RequestDetail,
  type RequestEvent,
  type RequestStatus,
  STATUS_LABELS,
} from '@building-desk/shared';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowUp,
  Building2,
  ChevronRight,
  CircleCheck,
  Clock,
  MapPin,
  RotateCcw,
  TriangleAlert,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { z } from 'zod';
import { DrawnAvatar, Spot, Technician } from '../../../components/Drawings';
import { categoryIcon, type IconComponent, icons } from '../../../components/icons';
import { Photos } from '../../../components/Photos';
import { RefreshNote, usePullRefresh } from '../../../components/Refresh';
import { TrackerSteps } from '../../../components/Tracker';
import {
  Button,
  Card,
  CenterMessage,
  IconTile,
  PressableScale,
  SectionTitle,
  Skeleton,
  StaleNotice,
  StatusBadge,
  T,
  UrgencyBadge,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { timeAgo } from '../../../lib/format';
import { flagFromParam } from '../../../lib/params';
import { useComment, useRequest, useTransition } from '../../../lib/queries';
import { takeCompose, technicianStage } from '../../../lib/technician';
import { elevation, tenantStatusText, type as typeStyles, useTheme } from '../../../lib/theme';

/** What each tenant action is called, and whether it needs a confirmation first. */
const ACTIONS: Partial<
  Record<
    RequestStatus,
    {
      label: string;
      variant: 'primary' | 'secondary' | 'danger';
      icon: IconComponent;
      confirm?: string;
    }
  >
> = {
  closed: { label: 'It is fixed, close it', variant: 'primary', icon: CircleCheck },
  in_progress: { label: 'Not fixed, reopen it', variant: 'secondary', icon: RotateCcw },
  cancelled: {
    label: 'Cancel request',
    variant: 'danger',
    icon: X,
    confirm: 'The building team will stop working on it.',
  },
};

function eventText(e: RequestEvent): string {
  const data = e.data as Record<string, unknown>;
  const who = e.actor?.name ?? 'Building Desk';
  switch (e.type) {
    case 'created':
      return `${who} reported the problem`;
    case 'assigned':
      return `${String(data.assigneeName)} was assigned`;
    case 'status_changed':
      return `${who} moved it to ${STATUS_LABELS[data.to as RequestStatus] ?? String(data.to)}`;
    case 'updated':
      return `${who} updated the details`;
    case 'attachment_added':
      return `${who} added a photo`;
    case 'marked_duplicate':
      return 'Linked to an existing report';
    case 'comment':
      return who;
  }
}

/** The server records an assignment and the status change it causes; show it once. */
function visibleEvents(events: RequestEvent[]) {
  return events.filter(
    (e, i) =>
      !(
        e.type === 'status_changed' &&
        e.data.to === 'assigned' &&
        events[i - 1]?.type === 'assigned'
      ),
  );
}

/** Messages as chat bubbles (the tenant's own on the right), other events as quiet lines. */
function History({ events }: { events: RequestEvent[] }) {
  const { c, tone } = useTheme();
  return (
    <View style={{ gap: 12 }}>
      {visibleEvents(events).map((e) => {
        const note = typeof e.data.note === 'string' ? e.data.note : null;
        if (e.type === 'comment') {
          const mine = e.actor?.role === 'tenant';
          return (
            <Animated.View
              key={e.id}
              entering={FadeIn}
              style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 4 }}
            >
              <View
                style={{
                  maxWidth: '86%',
                  backgroundColor: mine ? c.brand : c.panel,
                  borderRadius: 20,
                  borderBottomRightRadius: mine ? 6 : 20,
                  borderBottomLeftRadius: mine ? 20 : 6,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  borderWidth: mine ? 0 : 1,
                  borderColor: c.line,
                }}
              >
                <T color={mine ? c.brandInk : 'ink'}>{String(e.data.body ?? '')}</T>
              </View>
              <T v="caption" color="muted">
                {mine ? 'You' : (e.actor?.name ?? 'Building team')} · {timeAgo(e.createdAt)}
              </T>
            </Animated.View>
          );
        }
        return (
          <View key={e.id} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                marginTop: 6,
                backgroundColor: tone('brand').solid,
              }}
            />
            <View style={{ flex: 1 }}>
              <T v="small">
                {eventText(e)}{' '}
                <T v="small" color="muted">
                  · {timeAgo(e.createdAt)}
                </T>
              </T>
              {note ? (
                <T v="small" color="muted" style={{ marginTop: 2 }}>
                  “{note}”
                </T>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Actions({ request }: { request: RequestDetail }) {
  const transition = useTransition(request.id);
  const run = (to: RequestStatus) => {
    const action = ACTIONS[to];
    const go = () =>
      transition.mutate(
        { to },
        {
          onError: (err) =>
            Alert.alert(
              'Could not update',
              err instanceof ApiError && err.status === 409
                ? 'This request changed while you were looking at it. Pull down to refresh.'
                : err.message,
            ),
        },
      );
    if (action?.confirm) {
      Alert.alert(`${action.label}?`, action.confirm, [
        { text: 'Keep it', style: 'cancel' },
        { text: action.label, style: 'destructive', onPress: go },
      ]);
    } else go();
  };
  const available = request.allowedTransitions.filter((s) => ACTIONS[s]);
  if (available.length === 0) return null;
  return (
    <View style={{ gap: 10 }}>
      {available.map((s) => {
        const a = ACTIONS[s];
        if (!a) return null;
        return (
          <Button
            key={s}
            title={a.label}
            variant={a.variant}
            icon={a.icon}
            busy={transition.isPending && transition.variables?.to === s}
            disabled={transition.isPending}
            onPress={() => run(s)}
          />
        );
      })}
    </View>
  );
}

/** Messages tenants send most, one tap to put in the box (they can still edit before sending). */
const QUICK_REPLIES = [
  'I’m home all afternoon',
  'Please call before you come',
  'The key is with the concierge',
  'Any update?',
];

/** A message box with a round send button, like a chat, and quick replies above it. */
function Composer({
  id,
  autoFocus,
  onScrollToEnd,
}: {
  id: string;
  autoFocus?: boolean;
  /** Brings the box into view above the keyboard. */
  onScrollToEnd?: () => void;
}) {
  const theme = useTheme();
  const { c } = theme;
  const input = useRef<TextInputInstance>(null);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(scrollTimer.current), []);
  const [body, setBody] = useState('');
  const comment = useComment(id);
  // "Message" in the technician sheet: open the box once the sheet has gone.
  useFocusEffect(
    useCallback(() => {
      if (!takeCompose(id)) return;
      input.current?.focus();
      clearTimeout(scrollTimer.current);
      scrollTimer.current = setTimeout(() => onScrollToEnd?.(), 250);
    }, [id, onScrollToEnd]),
  );
  const canSend = body.trim().length > 0 && !comment.isPending;
  const send = () => {
    const text = body.trim();
    if (!text) return;
    comment.mutate(text, { onSuccess: () => setBody('') });
  };
  return (
    <View style={{ gap: 6 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 8, paddingRight: 20 }}
        style={{ marginRight: -20, marginBottom: 4 }}
        accessibilityLabel="Quick replies"
      >
        {QUICK_REPLIES.map((reply) => (
          <PressableScale
            key={reply}
            haptic
            onPress={() => {
              // Added to what is already typed, never in place of it.
              setBody((b) => (b.trim() ? `${b.trimEnd()} ${reply}` : reply));
              input.current?.focus();
            }}
            accessibilityRole="button"
            accessibilityLabel={reply}
            accessibilityHint="Puts this message in the box, ready to send"
            style={{
              height: 36,
              paddingHorizontal: 14,
              borderRadius: 18,
              justifyContent: 'center',
              backgroundColor: c.panel,
              borderWidth: 1,
              borderColor: c.brandSoft,
            }}
          >
            <T v="label" color="brandText">
              {reply}
            </T>
          </PressableScale>
        ))}
      </ScrollView>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: 8,
          backgroundColor: c.panel,
          borderRadius: 24,
          borderWidth: 1,
          borderColor: c.line,
          padding: 6,
          paddingLeft: 16,
        }}
      >
        <TextInput
          ref={input}
          autoFocus={autoFocus}
          onFocus={() => {
            clearTimeout(scrollTimer.current);
            scrollTimer.current = setTimeout(() => onScrollToEnd?.(), 250);
          }}
          value={body}
          onChangeText={setBody}
          multiline
          maxLength={2000}
          placeholder="Message the building team"
          placeholderTextColor={c.faint}
          selectionColor={c.brand}
          keyboardAppearance={theme.dark ? 'dark' : 'light'}
          accessibilityLabel="Message for the building team"
          style={[typeStyles.body, { flex: 1, color: c.ink, paddingVertical: 8, maxHeight: 140 }]}
        />
        <PressableScale
          onPress={send}
          disabled={!canSend}
          haptic
          accessibilityRole="button"
          accessibilityLabel="Send message"
          accessibilityState={{ disabled: !canSend, busy: comment.isPending }}
          style={{
            width: 38,
            height: 38,
            borderRadius: 19,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: canSend ? c.brand : c.sunken,
          }}
        >
          {comment.isPending ? (
            <ActivityIndicator color={c.brandInk} />
          ) : (
            <ArrowUp size={20} color={canSend ? c.brandInk : c.faint} strokeWidth={2.6} />
          )}
        </PressableScale>
      </View>
      {comment.isError ? (
        <T v="small" color={theme.tone('alarm').text}>
          {comment.error.message}
        </T>
      ) : (
        <T v="caption" color="muted" style={{ paddingHorizontal: 8 }}>
          e.g. when you are home, or how to get in
        </T>
      )}
    </View>
  );
}

function Detail({
  icon: Icon,
  label,
  value,
}: {
  icon: IconComponent;
  label: string;
  value: string;
}) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
      <Icon size={18} color={c.muted} />
      <T v="small" color="muted" style={{ width: 70 }}>
        {label}
      </T>
      <T v="small" style={{ flex: 1 }}>
        {value}
      </T>
    </View>
  );
}

/** The shape of the request screen while it loads. */
function DetailSkeleton() {
  return (
    <View style={{ padding: 20, gap: 20 }} accessibilityLabel="Loading request">
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <Skeleton style={{ width: 48, height: 48, borderRadius: 16 }} />
          <View style={{ gap: 8, flex: 1 }}>
            <Skeleton style={{ width: 80, height: 10 }} />
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Skeleton style={{ width: 86, height: 22, borderRadius: 11 }} />
              <Skeleton style={{ width: 64, height: 22, borderRadius: 11 }} />
            </View>
          </View>
        </View>
        <Skeleton style={{ width: '85%', height: 26 }} />
        <Skeleton style={{ width: '60%' }} />
      </View>
      <Skeleton style={{ height: 150, borderRadius: 22 }} />
      <Skeleton style={{ height: 92, borderRadius: 22 }} />
      <Skeleton style={{ height: 160, borderRadius: 22 }} />
    </View>
  );
}

export default function RequestDetailScreen() {
  // compose=1 (from Quick find's "Message …") opens with the message box ready.
  const { id, compose } = useLocalSearchParams<{ id: string; compose?: string }>();
  const scroll = useRef<ScrollViewInstance>(null);
  const theme = useTheme();
  // The id comes from the route, which a deep link controls: only a UUID reaches the API.
  const validId = z.uuid().safeParse(id).success;
  const query = useRequest(id, validId);
  const pull = usePullRefresh(query.refetch);
  const router = useRouter();

  const notFound = (
    <CenterMessage
      picture={<Spot kind="search" />}
      title="Request not found"
      body="It may have been removed, or it belongs to another account."
    />
  );
  if (!validId) return notFound;
  if (query.isPending) return <DetailSkeleton />;
  if (query.isError && !query.data) {
    if (query.error instanceof ApiError && query.error.status === 404) return notFound;
    return (
      <CenterMessage
        icon={TriangleAlert}
        tone="alarm"
        title="Could not load this request"
        body={query.error.message}
        action={<Button title="Try again" variant="secondary" onPress={() => query.refetch()} />}
      />
    );
  }

  const r = query.data;
  const isOpen = !['closed', 'cancelled'].includes(r.status);
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: r.ref }} />
      <ScrollView
        ref={scroll}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, gap: 20, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
        // iOS keeps the focused message box above the keyboard by itself.
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
        refreshControl={
          <RefreshControl
            refreshing={pull.refreshing}
            onRefresh={pull.onRefresh}
            tintColor={theme.c.brand}
          />
        }
      >
        {query.isError ? <StaleNotice onRetry={() => void query.refetch()} /> : null}

        <Animated.View entering={FadeIn.duration(220)} style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <IconTile icon={categoryIcon[r.category]} tone={categoryTone[r.category]} size={48} />
            <View style={{ gap: 6, flex: 1 }}>
              <T v="caption" color="muted">
                {CATEGORY_LABELS[r.category]}
              </T>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <StatusBadge status={r.status} />
                <UrgencyBadge urgency={r.urgency} />
              </View>
            </View>
          </View>
          <T v="title" accessibilityRole="header">
            {r.title}
          </T>
          <T color="muted">{tenantStatusText[r.status]}</T>
        </Animated.View>

        {r.status !== 'cancelled' ? (
          <Card style={{ paddingBottom: 4 }}>
            <TrackerSteps request={r} />
          </Card>
        ) : null}

        {r.assignee && isOpen ? (
          <PressableScale
            scaleTo={0.98}
            haptic
            onPress={() => router.push({ pathname: '/technician/[id]', params: { id: r.id } })}
            accessibilityRole="button"
            accessibilityLabel={`${r.assignee.name}, your technician, ${technicianStage(r.status).title.toLowerCase()}`}
            accessibilityHint="Shows more about your technician"
            style={[
              {
                backgroundColor: theme.c.panel,
                borderRadius: 22,
                padding: 18,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
              },
              elevation(theme),
            ]}
          >
            <DrawnAvatar name={r.assignee.name} size={44} technician />
            <View style={{ flex: 1, gap: 2 }}>
              <T v="bodyStrong">{r.assignee.name}</T>
              <T v="small" color="muted">
                Your technician · {technicianStage(r.status).title.toLowerCase()}
              </T>
              <T v="caption" color={theme.c.brandText}>
                See details
              </T>
            </View>
            <Technician pose={technicianStage(r.status).pose} height={76} />
            <ChevronRight size={18} color={theme.c.faint} />
          </PressableScale>
        ) : null}

        <Actions request={r} />

        <Card style={{ gap: 14 }}>
          <T>{r.description}</T>
          <View style={{ height: 1, backgroundColor: theme.c.line }} />
          {r.location ? <Detail icon={MapPin} label="Where" value={r.location} /> : null}
          <Detail icon={Building2} label="Home" value={`${r.building.name}, ${r.unit.label}`} />
          {r.access.entryAllowed !== null ? (
            <Detail
              icon={icons.key}
              label="Getting in"
              value={r.access.entryAllowed ? 'Key OK when you are out' : 'Someone lets them in'}
            />
          ) : null}
          {r.access.bestTime ? (
            <Detail
              icon={icons.clock}
              label="Best time"
              value={BEST_TIME_LABELS[r.access.bestTime]}
            />
          ) : null}
          <Detail icon={Clock} label="Reported" value={timeAgo(r.createdAt)} />
        </Card>

        <Photos request={r} />

        <View style={{ gap: 14 }}>
          <SectionTitle title="Messages and updates" />
          <History events={r.events} />
          {isOpen ? (
            <Composer
              id={r.id}
              autoFocus={flagFromParam(compose)}
              onScrollToEnd={() => scroll.current?.scrollToEnd({ animated: true })}
            />
          ) : null}
        </View>
      </ScrollView>
      <RefreshNote outcome={pull.outcome} top={8} />
    </View>
  );
}
