import {
  CATEGORY_LABELS,
  type RequestDetail,
  type RequestEvent,
  type RequestStatus,
  STATUS_LABELS,
  URGENCY_LABELS,
} from '@building-desk/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { z } from 'zod';
import { Photos } from '../../../components/Photos';
import {
  Button,
  CenterMessage,
  Loading,
  StaleNotice,
  StatusPill,
  styles,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { timeAgo } from '../../../lib/format';
import { useComment, useRequest, useTransition } from '../../../lib/queries';
import { colors, tenantStatusText, urgencyColor } from '../../../lib/theme';

/** What each tenant action is called, and whether it needs a confirmation first. */
const ACTIONS: Partial<
  Record<
    RequestStatus,
    { label: string; variant: 'primary' | 'secondary' | 'danger'; confirm?: string }
  >
> = {
  closed: { label: 'It is fixed, close it', variant: 'primary' },
  in_progress: { label: 'Not fixed, reopen it', variant: 'secondary' },
  cancelled: {
    label: 'Cancel request',
    variant: 'danger',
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

function Timeline({ events }: { events: RequestEvent[] }) {
  const list = visibleEvents(events);
  return (
    <View style={{ gap: 0 }}>
      {list.map((e, i) => {
        const note = typeof e.data.note === 'string' ? e.data.note : null;
        return (
          <View key={e.id} style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ alignItems: 'center', width: 12 }}>
              <View
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 5,
                  marginTop: 5,
                  backgroundColor: e.type === 'comment' ? colors.panel : colors.teal,
                  borderWidth: 2,
                  borderColor: colors.teal,
                }}
              />
              {i < list.length - 1 ? (
                <View style={{ flex: 1, width: 2, backgroundColor: colors.line }} />
              ) : null}
            </View>
            <View style={{ flex: 1, paddingBottom: 18 }}>
              <Text style={{ fontSize: 15, color: colors.ink, fontWeight: '500' }}>
                {eventText(e)}
              </Text>
              {e.type === 'comment' ? (
                <Text
                  style={{
                    marginTop: 6,
                    fontSize: 15,
                    color: colors.ink,
                    backgroundColor: colors.panel,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: 10,
                    padding: 10,
                    lineHeight: 21,
                    overflow: 'hidden',
                  }}
                >
                  {String(e.data.body ?? '')}
                </Text>
              ) : null}
              {note ? (
                <Text style={{ marginTop: 4, fontSize: 14, color: colors.muted }}>“{note}”</Text>
              ) : null}
              <Text style={{ marginTop: 4, fontSize: 13, color: colors.muted }}>
                {timeAgo(e.createdAt)}
              </Text>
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
            busy={transition.isPending && transition.variables?.to === s}
            disabled={transition.isPending}
            onPress={() => run(s)}
          />
        );
      })}
    </View>
  );
}

function CommentBox({ id }: { id: string }) {
  const [body, setBody] = useState('');
  const comment = useComment(id);
  const send = () => {
    const text = body.trim();
    if (!text) return;
    comment.mutate(text, { onSuccess: () => setBody('') });
  };
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.label}>Add a message for the building team</Text>
      <TextInput
        style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
        value={body}
        onChangeText={setBody}
        multiline
        maxLength={2000}
        placeholder="e.g. I will be home after 5pm"
        placeholderTextColor="#98A1AE"
        accessibilityLabel="Message for the building team"
      />
      {comment.isError ? <Text style={styles.fieldError}>{comment.error.message}</Text> : null}
      <Button
        title="Send message"
        variant="secondary"
        busy={comment.isPending}
        disabled={!body.trim()}
        onPress={send}
      />
    </View>
  );
}

export default function RequestDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // The id comes from the route, which a deep link controls: only a UUID reaches the API.
  const validId = z.uuid().safeParse(id).success;
  const query = useRequest(id, validId);

  if (!validId) {
    return (
      <CenterMessage
        title="Request not found"
        body="It may have been removed, or it belongs to another account."
      />
    );
  }
  if (query.isPending) return <Loading label="Loading request" />;
  if (query.isError && !query.data) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <CenterMessage
        title={notFound ? 'Request not found' : 'Could not load this request'}
        body={
          notFound
            ? 'It may have been removed, or it belongs to another account.'
            : query.error.message
        }
        action={
          notFound ? undefined : (
            <Button title="Try again" variant="secondary" onPress={() => query.refetch()} />
          )
        }
      />
    );
  }

  const r = query.data;
  const isOpen = !['closed', 'cancelled'].includes(r.status);
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      <Stack.Screen options={{ title: r.ref }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, gap: 24, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching}
            onRefresh={() => void query.refetch()}
            tintColor={colors.teal}
          />
        }
      >
        {query.isError ? <StaleNotice onRetry={() => void query.refetch()} /> : null}
        <View style={{ gap: 10 }}>
          <StatusPill status={r.status} />
          <Text style={{ fontSize: 24, fontWeight: '700', color: colors.ink }}>{r.title}</Text>
          <Text style={{ fontSize: 16, color: colors.ink, lineHeight: 22 }}>
            {tenantStatusText[r.status]}
          </Text>
          {r.assignee && isOpen ? (
            <Text style={{ fontSize: 15, color: colors.muted }}>Technician: {r.assignee.name}</Text>
          ) : null}
        </View>

        <Actions request={r} />

        <View
          style={{
            backgroundColor: colors.panel,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.line,
            padding: 16,
            gap: 12,
          }}
        >
          <Text style={{ fontSize: 16, color: colors.ink, lineHeight: 22 }}>{r.description}</Text>
          <View style={{ height: 1, backgroundColor: colors.line }} />
          <Detail label="Type" value={CATEGORY_LABELS[r.category]} />
          <Detail label="Urgency" value={URGENCY_LABELS[r.urgency]} dot={urgencyColor[r.urgency]} />
          {r.location ? <Detail label="Where" value={r.location} /> : null}
          <Detail label="Home" value={`${r.building.name}, ${r.unit.label}`} />
          <Detail label="Reported" value={timeAgo(r.createdAt)} />
        </View>

        <Photos request={r} />

        <View style={{ gap: 12 }}>
          <Text style={{ fontSize: 20, fontWeight: '700', color: colors.ink }}>History</Text>
          <Timeline events={r.events} />
        </View>

        {isOpen ? <CommentBox id={r.id} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Detail({ label, value, dot }: { label: string; value: string; dot?: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <Text style={{ width: 84, fontSize: 15, color: colors.muted }}>{label}</Text>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {dot ? (
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
        ) : null}
        <Text style={{ fontSize: 15, color: colors.ink, flexShrink: 1 }}>{value}</Text>
      </View>
    </View>
  );
}
