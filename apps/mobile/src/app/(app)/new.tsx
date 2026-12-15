import {
  CATEGORIES,
  CATEGORY_LABELS,
  type Category,
  createRequestBodySchema,
  URGENCIES,
  URGENCY_LABELS,
  type Urgency,
} from '@building-desk/shared';
import NetInfo from '@react-native-community/netinfo';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Button, styles } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { useOutbox } from '../../lib/offline';
import { useCreateRequest } from '../../lib/queries';
import { colors, urgencyColor } from '../../lib/theme';

type Field = 'title' | 'description' | 'category' | 'urgency' | 'location';

const URGENCY_HINTS: Record<Urgency, string> = {
  low: 'Whenever convenient',
  medium: 'Within a few days',
  high: 'Affecting daily life',
  emergency: 'Water, gas, power or safety risk now',
};

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 9,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: selected ? colors.teal : colors.line,
        backgroundColor: selected ? colors.tealSoft : colors.panel,
      }}
    >
      <Text
        style={{
          fontSize: 15,
          color: selected ? '#0A5254' : colors.ink,
          fontWeight: selected ? '600' : '400',
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export default function NewRequestScreen() {
  const router = useRouter();
  const create = useCreateRequest();
  const outbox = useOutbox();
  // Every retry of the same report reuses its key, so the server creates it at most once. If the
  // tenant edits the report after a failed attempt it is a different report and gets a new key;
  // reusing the old one would be refused (422 idempotency_key_reused).
  const draft = useRef<{ key: string; sentBody: string | null }>({
    key: Crypto.randomUUID(),
    sentBody: null,
  });
  const keyFor = (body: object) => {
    const json = JSON.stringify(body);
    if (draft.current.sentBody !== null && draft.current.sentBody !== json) {
      draft.current = { key: Crypto.randomUUID(), sentBody: null };
    }
    draft.current.sentBody = json;
    return draft.current.key;
  };
  const [checking, setChecking] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState<Category | null>(null);
  const [urgency, setUrgency] = useState<Urgency>('medium');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});

  /** No connection: keep the report on the phone; it sends itself when the phone is back online. */
  function saveForLater(idempotencyKey: string, body: Parameters<typeof outbox.add>[1]) {
    outbox.add(idempotencyKey, body);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    router.dismiss();
  }

  async function submit() {
    if (checking || create.isPending) return;
    const parsed = createRequestBodySchema.safeParse({
      title,
      description,
      category: category ?? undefined,
      urgency,
      location: location.trim() || undefined,
    });
    if (!parsed.success) {
      const next: Partial<Record<Field, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as Field;
        next[key] ??= key === 'category' ? 'Choose what kind of problem it is.' : issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    const idempotencyKey = keyFor(parsed.data);
    setChecking(true);
    const net = await NetInfo.fetch().finally(() => setChecking(false));
    if (net.isConnected === false && outbox.ready) {
      saveForLater(idempotencyKey, parsed.data);
      return;
    }
    create.mutate(
      { body: parsed.data, idempotencyKey },
      {
        onSuccess: (detail) => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          router.dismiss();
          router.push({ pathname: '/requests/[id]', params: { id: detail.id } });
        },
        onError: (err) => {
          if (err instanceof ApiError && err.isNetwork && outbox.ready) {
            saveForLater(idempotencyKey, parsed.data);
            return;
          }
          if (err instanceof ApiError && err.fieldErrors.length > 0) {
            const next: Partial<Record<Field, string>> = {};
            for (const e of err.fieldErrors) next[e.path as Field] ??= e.message;
            setErrors(next);
          }
        },
      },
    );
  }

  const submitError =
    create.error instanceof ApiError && create.error.fieldErrors.length === 0
      ? create.error.message
      : null;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, gap: 22, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
      >
        <View>
          <Text style={styles.label}>What is the problem?</Text>
          <TextInput
            style={[styles.input, errors.title && { borderColor: colors.alarm }]}
            value={title}
            onChangeText={setTitle}
            placeholder="e.g. Kitchen tap is leaking"
            placeholderTextColor="#98A1AE"
            maxLength={120}
            accessibilityLabel="What is the problem?"
          />
          {errors.title ? <Text style={styles.fieldError}>{errors.title}</Text> : null}
        </View>

        <View>
          <Text style={styles.label}>Details</Text>
          <TextInput
            style={[
              styles.input,
              { minHeight: 120, textAlignVertical: 'top' },
              errors.description && { borderColor: colors.alarm },
            ]}
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={2000}
            placeholder="When did it start? How bad is it? Anything the technician should know?"
            placeholderTextColor="#98A1AE"
            accessibilityLabel="Details"
          />
          {errors.description ? <Text style={styles.fieldError}>{errors.description}</Text> : null}
        </View>

        <View>
          <Text style={styles.label}>Type</Text>
          <View
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
            accessibilityRole="radiogroup"
          >
            {CATEGORIES.map((c) => (
              <Chip
                key={c}
                label={CATEGORY_LABELS[c]}
                selected={category === c}
                onPress={() => setCategory(c)}
              />
            ))}
          </View>
          {errors.category ? <Text style={styles.fieldError}>{errors.category}</Text> : null}
        </View>

        <View>
          <Text style={styles.label}>How urgent?</Text>
          <View style={{ gap: 8 }} accessibilityRole="radiogroup">
            {URGENCIES.map((u) => (
              <Pressable
                key={u}
                onPress={() => setUrgency(u)}
                accessibilityRole="radio"
                accessibilityState={{ selected: urgency === u }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 14,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: urgency === u ? colors.teal : colors.line,
                  backgroundColor: urgency === u ? colors.tealSoft : colors.panel,
                }}
              >
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: urgencyColor[u],
                  }}
                />
                <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink, width: 92 }}>
                  {URGENCY_LABELS[u]}
                </Text>
                <Text style={{ fontSize: 14, color: colors.muted, flex: 1 }}>
                  {URGENCY_HINTS[u]}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View>
          <Text style={styles.label}>Where in your home? (optional)</Text>
          <TextInput
            style={styles.input}
            value={location}
            onChangeText={setLocation}
            maxLength={120}
            placeholder="e.g. Kitchen, under the sink"
            placeholderTextColor="#98A1AE"
            accessibilityLabel="Where in your home?"
          />
        </View>

        {submitError ? (
          <Text style={styles.formError} accessibilityRole="alert">
            {submitError}
          </Text>
        ) : null}
        <Button
          title={create.isPending ? 'Sending…' : 'Send report'}
          busy={create.isPending || checking}
          onPress={submit}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
