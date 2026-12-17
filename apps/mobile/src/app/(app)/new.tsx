import {
  CATEGORIES,
  CATEGORY_LABELS,
  type Category,
  categoryTone,
  createRequestBodySchema,
  URGENCIES,
  URGENCY_LABELS,
  type Urgency,
  urgencyTone,
} from '@building-desk/shared';
import NetInfo from '@react-native-community/netinfo';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Camera, Send, X } from 'lucide-react-native';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedKeyboard,
  useAnimatedStyle,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { categoryIcon } from '../../components/icons';
import { ProblemHelp } from '../../components/ProblemHelp';
import { Button, FormError, PressableScale, T, TextField } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { reportSkippedPhotos, useOutbox } from '../../lib/offline';
import { type OutboxPhoto, PhotosNotSent } from '../../lib/outbox';
import {
  categoryFromParam,
  higherUrgency,
  titleFromParam,
  urgencyFromParam,
} from '../../lib/params';
import {
  deletePhotos,
  type LocalPhoto,
  type PickSource,
  photoLimit,
  pickPhotos,
} from '../../lib/photos';
import { useCreateRequest, useMyRequests } from '../../lib/queries';
import { likelyDuplicate, type Problem, suggestProblems } from '../../lib/search';
import { useTheme } from '../../lib/theme';

type Field = 'title' | 'description' | 'category' | 'urgency' | 'location';

const URGENCY_HINTS: Record<Urgency, string> = {
  low: 'Whenever convenient',
  medium: 'Within a few days',
  high: 'Affecting daily life',
  emergency: 'Water, gas, power or safety risk now',
};

/** A big tappable tile for one kind of problem. */
function CategoryTile({
  category,
  selected,
  onPress,
}: {
  category: Category;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const { c } = theme;
  const t = theme.tone(categoryTone[category]);
  const Icon = categoryIcon[category];
  return (
    <PressableScale
      onPress={onPress}
      haptic
      accessibilityRole="radio"
      accessibilityLabel={CATEGORY_LABELS[category]}
      accessibilityState={{ selected }}
      style={{
        flex: 1,
        minHeight: 92,
        borderRadius: 20,
        borderWidth: 1.5,
        borderColor: selected ? c.brand : c.line,
        backgroundColor: selected ? c.brandSoft : c.panel,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 8,
        gap: 8,
      }}
    >
      <View
        style={{
          width: 38,
          height: 38,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: selected ? c.brand : t.soft,
        }}
      >
        <Icon size={20} color={selected ? c.brandInk : t.text} />
      </View>
      <T
        v="caption"
        color={selected ? c.brandText : 'ink'}
        style={{ textAlign: 'center' }}
        numberOfLines={2}
      >
        {CATEGORY_LABELS[category]}
      </T>
    </PressableScale>
  );
}

function UrgencyChip({
  urgency,
  selected,
  onPress,
}: {
  urgency: Urgency;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const t = theme.tone(urgencyTone[urgency]);
  return (
    <PressableScale
      onPress={onPress}
      haptic
      accessibilityRole="radio"
      accessibilityLabel={`${URGENCY_LABELS[urgency]}: ${URGENCY_HINTS[urgency]}`}
      accessibilityState={{ selected }}
      style={{
        flex: 1,
        paddingVertical: 12,
        borderRadius: 14,
        borderWidth: 1.5,
        borderColor: selected ? t.solid : theme.c.line,
        backgroundColor: selected ? t.soft : theme.c.panel,
        alignItems: 'center',
        gap: 6,
      }}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.solid }} />
      <T v="label" color={selected ? t.text : 'ink'} numberOfLines={1} adjustsFontSizeToFit>
        {URGENCY_LABELS[urgency]}
      </T>
    </PressableScale>
  );
}

function Group({ title, error, children }: { title: string; error?: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <T v="heading" accessibilityRole="header">
        {title}
      </T>
      {children}
      {error ? (
        <T v="small" color={theme.tone('alarm').text}>
          {error}
        </T>
      ) : null}
    </View>
  );
}

export default function NewRequestScreen() {
  const theme = useTheme();
  const { c } = theme;
  const insets = useSafeAreaInsets();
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
  // Shortcuts on the home screen and Quick find can open the form partly filled in.
  const params = useLocalSearchParams<{ category?: string; title?: string; urgency?: string }>();
  const [title, setTitle] = useState(() => titleFromParam(params.title));
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState<Category | null>(() =>
    categoryFromParam(params.category),
  );
  const [urgency, setUrgency] = useState<Urgency>(
    () => urgencyFromParam(params.urgency) ?? 'medium',
  );
  const arrivedUrgency = urgencyFromParam(params.urgency);
  const [picked, setPicked] = useState<Problem | null>(null);
  const active = useMyRequests('active').data?.pages.flatMap((p) => p.items) ?? [];
  // Nothing to suggest once the title is one of the common problems word for word.
  const suggestions = suggestProblems(title).filter(
    (p) => p.title.toLowerCase() !== title.trim().toLowerCase(),
  );
  const duplicate = likelyDuplicate(title, active);
  function pick(p: Problem) {
    setPicked(p);
    setTitle(p.title);
    setCategory(p.category);
    // An urgency the tenant arrived with (the emergency button) is never lowered by a pick.
    setUrgency(arrivedUrgency ? higherUrgency(p.urgency, arrivedUrgency) : p.urgency);
    setErrors((e) => ({ ...e, title: undefined, category: undefined }));
  }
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

  const busy = create.isPending || checking || preparing;
  // The sheet reaches the bottom of the screen, so lifting it by the keyboard's height keeps the
  // Send button just above the keyboard, moving with it.
  const keyboard = useAnimatedKeyboard();
  const keyboardSpace = useAnimatedStyle(() => ({
    paddingBottom: Math.max(0, keyboard.height.value - insets.bottom),
  }));
  // Three tiles a row; the last row is padded so every tile keeps the same width.
  const rows: (Category | null)[][] = [];
  for (let i = 0; i < CATEGORIES.length; i += 3) {
    const row: (Category | null)[] = CATEGORIES.slice(i, i + 3);
    while (row.length < 3) row.push(null);
    rows.push(row);
  }

  return (
    <Animated.View style={[{ flex: 1, backgroundColor: c.paper }, keyboardSpace]}>
      {/* No swiping the sheet away mid-send: the tenant would not know whether it went. */}
      <Stack.Screen options={{ gestureEnabled: !create.isPending && !checking }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, gap: 28, paddingBottom: 32 }}
        keyboardShouldPersistTaps="handled"
      >
        <Group title="What's wrong?">
          <TextField
            label="In a few words"
            value={title}
            onChangeText={setTitle}
            placeholder="e.g. Kitchen tap is leaking"
            maxLength={120}
            error={errors.title}
            returnKeyType="next"
          />
          <ProblemHelp
            query={title}
            suggestions={suggestions}
            duplicate={duplicate}
            picked={
              picked?.title === title && picked.category === category && picked.urgency === urgency
                ? picked
                : null
            }
            onPick={pick}
            duplicateDisabled={busy}
            onOpenDuplicate={(r) => {
              const open = () => {
                router.dismiss();
                router.push({ pathname: '/requests/[id]', params: { id: r.id } });
              };
              if (photos.length === 0 && !description.trim()) return open();
              Alert.alert(
                'Leave this report?',
                'What you have written and any photos here will not be kept. You can add them to the open request instead.',
                [
                  { text: 'Stay', style: 'cancel' },
                  { text: 'Open request', style: 'destructive', onPress: open },
                ],
              );
            }}
          />
        </Group>

        <Group title="What kind of problem?" error={errors.category}>
          <View style={{ gap: 8 }} accessibilityRole="radiogroup">
            {rows.map((row) => (
              <View key={row.join()} style={{ flexDirection: 'row', gap: 8 }}>
                {row.map((cat, i) =>
                  cat ? (
                    <CategoryTile
                      key={cat}
                      category={cat}
                      selected={category === cat}
                      onPress={() => {
                        setCategory(cat);
                        setErrors((e) => ({ ...e, category: undefined }));
                      }}
                    />
                  ) : (
                    // biome-ignore lint/suspicious/noArrayIndexKey: empty spacer cells
                    <View key={i} style={{ flex: 1 }} />
                  ),
                )}
              </View>
            ))}
          </View>
        </Group>

        <Group title="How urgent is it?">
          <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
            {URGENCIES.map((u) => (
              <UrgencyChip
                key={u}
                urgency={u}
                selected={urgency === u}
                onPress={() => setUrgency(u)}
              />
            ))}
          </View>
          <Animated.View key={urgency} entering={FadeIn} exiting={FadeOut}>
            <T v="small" color={urgency === 'emergency' ? theme.tone('alarm').text : 'muted'}>
              {URGENCY_HINTS[urgency]}
              {urgency === 'emergency'
                ? '. If anyone is in danger, call the emergency services first.'
                : ''}
            </T>
          </Animated.View>
        </Group>

        <Group title="Tell us more">
          <TextField
            label="Details"
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={2000}
            placeholder="When did it start? How bad is it? Anything the technician should know?"
            error={errors.description}
          />
          <TextField
            label="Where in your home? (optional)"
            value={location}
            onChangeText={setLocation}
            maxLength={120}
            placeholder="e.g. Kitchen, under the sink"
          />
        </Group>

        <Group title={`Photos (${photos.length} of ${photoLimit})`}>
          <Animated.View
            layout={LinearTransition.springify()}
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}
          >
            {photos.map((p, i) => (
              <Animated.View
                key={p.uri}
                entering={FadeIn}
                exiting={FadeOut}
                layout={LinearTransition}
              >
                <Image
                  source={{ uri: p.uri }}
                  style={{ width: 84, height: 84, borderRadius: 18, backgroundColor: c.sunken }}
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
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    backgroundColor: c.ink,
                    borderWidth: 2,
                    borderColor: c.paper,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={14} color={c.paper} strokeWidth={3} />
                </Pressable>
              </Animated.View>
            ))}
            {photos.length < photoLimit ? (
              <PressableScale
                onPress={chooseSource}
                disabled={preparing}
                accessibilityRole="button"
                accessibilityLabel="Add a photo"
                style={{
                  width: 84,
                  height: 84,
                  borderRadius: 18,
                  borderWidth: 1.5,
                  borderStyle: 'dashed',
                  borderColor: c.brand,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  backgroundColor: c.brandSoft,
                }}
              >
                {preparing ? (
                  <ActivityIndicator color={c.brand} />
                ) : (
                  <>
                    <Camera size={22} color={c.brandText} />
                    <T v="caption" color={c.brandText}>
                      Add
                    </T>
                  </>
                )}
              </PressableScale>
            ) : null}
          </Animated.View>
          <T v="small" color="muted">
            A photo helps the technician bring the right parts. Location and camera details are
            removed before anyone sees it.
          </T>
        </Group>

        {submitError ? <FormError>{submitError}</FormError> : null}
      </ScrollView>
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: Math.max(insets.bottom, 12),
          borderTopWidth: 1,
          borderTopColor: c.line,
          backgroundColor: c.paper,
        }}
      >
        <Button
          title={create.isPending ? 'Sending…' : 'Send report'}
          icon={Send}
          busy={busy}
          onPress={submit}
        />
      </View>
    </Animated.View>
  );
}
