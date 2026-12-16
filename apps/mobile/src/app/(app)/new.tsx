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
import { Image } from 'expo-image';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { reportSkippedPhotos, useOutbox } from '../../lib/offline';
import { type OutboxPhoto, PhotosNotSent } from '../../lib/outbox';
import {
  deletePhotos,
  type LocalPhoto,
  type PickSource,
  photoLimit,
  pickPhotos,
} from '../../lib/photos';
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
  const outbox = useOutbox();
  const create = useCreateRequest((report) => {
    if (!outbox.ready) return false;
    outbox.add(report.key, report.body, report.photos);
    return true;
  });
  // Every retry of the same report reuses its key, so the server creates it at most once. If the
  // tenant edits the report after a failed attempt it is a different report and gets a new key;
  // reusing the old one would be refused (422 idempotency_key_reused). Photo keys are renewed
  // with it, since a photo key belongs to the report it was first sent with.
  const draft = useRef<{ key: string; sentBody: string | null; photoKeys: Map<string, string> }>({
    key: Crypto.randomUUID(),
    sentBody: null,
    photoKeys: new Map(),
  });
  const keyFor = (body: object) => {
    const json = JSON.stringify(body);
    if (draft.current.sentBody !== null && draft.current.sentBody !== json) {
      draft.current = { key: Crypto.randomUUID(), sentBody: null, photoKeys: new Map() };
    }
    draft.current.sentBody = json;
    return draft.current.key;
  };
  const withKeys = (list: LocalPhoto[]): OutboxPhoto[] =>
    list.map((p) => {
      let key = draft.current.photoKeys.get(p.uri);
      if (!key) {
        key = Crypto.randomUUID();
        draft.current.photoKeys.set(p.uri, key);
      }
      return { uri: p.uri, key };
    });

  const [photos, setPhotos] = useState<LocalPhoto[]>([]);
  const [preparing, setPreparing] = useState(false);
  // Photo files belong to this form until they are sent or handed to the outbox. Whatever is
  // left when the form closes is deleted. While a send is running the files belong to it, so
  // they are never deleted under an upload.
  const owned = useRef<LocalPhoto[]>([]);
  owned.current = photos;
  const handedOff = useRef(false);
  useEffect(
    () => () => {
      if (!handedOff.current) deletePhotos(owned.current.map((p) => p.uri));
    },
    [],
  );

  async function addPhotos(source: PickSource) {
    setPreparing(true);
    try {
      const picked = await pickPhotos(source, photoLimit - photos.length);
      if (picked) setPhotos((current) => [...current, ...picked].slice(0, photoLimit));
    } catch {
      Alert.alert('Could not add that photo', 'Try another one, or take a new photo.');
    } finally {
      setPreparing(false);
    }
  }
  function chooseSource() {
    Alert.alert('Add a photo', undefined, [
      { text: 'Take photo', onPress: () => void addPhotos('camera') },
      { text: 'Choose from library', onPress: () => void addPhotos('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }
  function removePhoto(uri: string) {
    setPhotos((current) => current.filter((p) => p.uri !== uri));
    draft.current.photoKeys.delete(uri);
    deletePhotos([uri]);
  }
  const [checking, setChecking] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState<Category | null>(null);
  const [urgency, setUrgency] = useState<Urgency>('medium');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});

  /** No connection: keep the report on the phone; it sends itself when the phone is back online. */
  function saveForLater(
    idempotencyKey: string,
    body: Parameters<typeof outbox.add>[1],
    photoList: OutboxPhoto[],
  ) {
    handedOff.current = true;
    outbox.add(idempotencyKey, body, photoList);
    savedForLater();
  }
  function savedForLater() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    router.dismiss();
  }

  async function submit() {
    if (checking || preparing || create.isPending) return;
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
    const photoList = withKeys(photos);
    setChecking(true);
    const net = await NetInfo.fetch().finally(() => setChecking(false));
    if (net.isConnected === false && outbox.ready) {
      saveForLater(idempotencyKey, parsed.data, photoList);
      return;
    }
    handedOff.current = true;
    create.mutate(
      { key: idempotencyKey, body: parsed.data, photos: photoList },
      {
        onSuccess: (result) => {
          if (result.status === 'saved' && !result.detail) {
            savedForLater();
            return;
          }
          router.dismiss();
          if (result.detail) {
            router.push({ pathname: '/requests/[id]', params: { id: result.detail.id } });
          }
          if (result.status === 'saved') {
            // The report is in; its photos wait in the outbox and are sent with the same keys.
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            Alert.alert(
              'Report sent',
              'Your photos could not be sent yet. They will be added as soon as the connection allows.',
            );
            void outbox.sendNow();
            return;
          }
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          reportSkippedPhotos(parsed.data.title, result.skipped);
        },
        onError: (err) => {
          // Nothing was created (any partial send went to the outbox): the form owns its
          // photos again and the tenant can resend.
          handedOff.current = false;
          if (err instanceof PhotosNotSent && err.detail) {
            // There is no outbox to finish the photos: the report is in, so leave the form.
            const id = err.detail.id;
            router.dismiss();
            router.push({ pathname: '/requests/[id]', params: { id } });
            Alert.alert('Report sent', 'Your photos could not be sent. Add them from the request.');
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
      {/* No swiping the sheet away mid-send: the tenant would not know whether it went. */}
      <Stack.Screen options={{ gestureEnabled: !create.isPending && !checking }} />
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

        <View>
          <Text style={styles.label}>Photos (optional)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {photos.map((p, i) => (
              <View key={p.uri}>
                <Image
                  source={{ uri: p.uri }}
                  style={{ width: 76, height: 76, borderRadius: 10, backgroundColor: colors.line }}
                  contentFit="cover"
                  accessibilityLabel={`Photo ${i + 1}`}
                />
                <Pressable
                  onPress={() => removePhoto(p.uri)}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove photo ${i + 1}`}
                  hitSlop={8}
                  style={{
                    position: 'absolute',
                    top: -6,
                    right: -6,
                    width: 24,
                    height: 24,
                    borderRadius: 12,
                    backgroundColor: colors.ink,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700', lineHeight: 16 }}>
                    ×
                  </Text>
                </Pressable>
              </View>
            ))}
            {photos.length < photoLimit ? (
              <Pressable
                onPress={chooseSource}
                disabled={preparing}
                accessibilityRole="button"
                accessibilityLabel="Add a photo"
                style={{
                  width: 76,
                  height: 76,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderStyle: 'dashed',
                  borderColor: colors.teal,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.panel,
                }}
              >
                {preparing ? (
                  <ActivityIndicator color={colors.teal} />
                ) : (
                  <Text style={{ color: colors.teal, fontSize: 14, fontWeight: '600' }}>
                    + Photo
                  </Text>
                )}
              </Pressable>
            ) : null}
          </View>
          <Text style={{ marginTop: 6, fontSize: 13, color: colors.muted }}>
            Up to {photoLimit}. Location and camera details are removed before anyone sees them.
          </Text>
        </View>

        {submitError ? (
          <Text style={styles.formError} accessibilityRole="alert">
            {submitError}
          </Text>
        ) : null}
        <Button
          title={create.isPending ? 'Sending…' : 'Send report'}
          busy={create.isPending || checking || preparing}
          onPress={submit}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
