import type { Attachment, RequestDetail } from '@building-desk/shared';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { currentAccessToken, onSessionChange, refreshSession } from '../lib/api';
import { apiBaseUrl } from '../lib/config';
import { timeAgo } from '../lib/format';
import { type OutboxPhoto, PhotosNotSent } from '../lib/outbox';
import { deletePhotos, type PickSource, photoLimit, pickPhotos } from '../lib/photos';
import { useAddPhotos, withUploadKeys } from '../lib/queries';
import { colors } from '../lib/theme';

type Size = 'thumb' | 'full';

/** The current access token, updated when the session is refreshed or ends. */
const useAccessToken = () => useSyncExternalStore(onSessionChange, currentAccessToken);

/**
 * A photo from the API. Photos need the access token, so it goes in the image request's
 * headers. They are cached in memory only: nothing private is left in the disk cache.
 * A failed load refreshes the session and tries once more by itself, since the usual cause is
 * a token that expired while the screen was open. Only then does it ask for a tap.
 * With `onPress`, the photo is one button: it opens the photo, or retries if it did not load.
 */
function RemotePhoto({
  requestId,
  photo,
  size,
  style,
  onPress,
  label,
}: {
  requestId: string;
  photo: Attachment;
  size: Size;
  style: object;
  onPress?: () => void;
  label?: string;
}) {
  const token = useAccessToken();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const retriedOnce = useRef(false);

  useEffect(() => {
    // No token yet (a cold start): get one instead of waiting for a tap.
    if (!token) void refreshSession().catch(() => null);
  }, [token]);

  const retry = async () => {
    await refreshSession().catch(() => null);
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  const onError = () => {
    if (retriedOnce.current) {
      setFailed(true);
      return;
    }
    retriedOnce.current = true;
    void retry();
  };

  if (failed || !token) {
    return (
      <Pressable
        onPress={() => {
          retriedOnce.current = false;
          void retry();
        }}
        accessibilityRole="button"
        accessibilityLabel={`${label ? `${label}. ` : ''}Could not load. Tap to try again.`}
        style={[
          style,
          { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.line },
        ]}
      >
        <Text style={{ fontSize: 12, color: colors.muted, textAlign: 'center' }}>Tap to load</Text>
      </Pressable>
    );
  }
  const image = (
    <Image
      key={attempt}
      source={{
        uri: `${apiBaseUrl()}/v1/requests/${encodeURIComponent(requestId)}/attachments/${encodeURIComponent(photo.id)}?size=${size}`,
        headers: { authorization: `Bearer ${token}` },
        cacheKey: `${photo.id}-${size}`,
      }}
      cachePolicy="memory"
      contentFit={size === 'thumb' ? 'cover' : 'contain'}
      transition={150}
      onError={onError}
      style={[style, { backgroundColor: size === 'thumb' ? colors.line : 'transparent' }]}
      accessible={!onPress}
    />
  );
  if (!onPress) return image;
  return (
    <Pressable onPress={onPress} accessibilityRole="imagebutton" accessibilityLabel={label}>
      {image}
    </Pressable>
  );
}

export function Photos({ request: r }: { request: RequestDetail }) {
  const add = useAddPhotos(r.id);
  const [preparing, setPreparing] = useState(false);
  const [viewing, setViewing] = useState<Attachment | null>(null);
  // Photos whose upload failed for now, with their keys, so "Try again" cannot store them twice.
  const [unsent, setUnsent] = useState<OutboxPhoto[]>([]);
  const insets = useSafeAreaInsets();

  // Leaving the screen gives up on unsent photos. Files under a running upload are left to
  // it; anything it leaves behind is swept at the next start.
  const leftOver = useRef<OutboxPhoto[]>([]);
  leftOver.current = unsent;
  const uploading = useRef(false);
  uploading.current = add.isPending;
  useEffect(
    () => () => {
      if (!uploading.current) deletePhotos(leftOver.current.map((p) => p.uri));
    },
    [],
  );

  if (r.attachments.length === 0 && !r.canAddPhotos) return null;
  const busy = preparing || add.isPending;

  function send(photos: OutboxPhoto[]) {
    setUnsent([]);
    add.mutate(photos, {
      onSuccess: ({ skipped }) => {
        if (skipped.length > 0) {
          Alert.alert(
            skipped.length === 1 ? 'Photo not added' : 'Photos not added',
            [...new Set(skipped)].join(' '),
          );
        }
      },
      onError: (err) => {
        if (err instanceof PhotosNotSent) {
          setUnsent(err.remaining);
          return;
        }
        Alert.alert('Photo not added', 'Something went wrong. Try again.');
      },
    });
  }

  async function addFrom(source: PickSource) {
    setPreparing(true);
    let picked: Awaited<ReturnType<typeof pickPhotos>> = null;
    try {
      picked = await pickPhotos(source, photoLimit - r.attachments.length - unsent.length);
    } catch {
      Alert.alert('Could not add that photo', 'Try another one, or take a new photo.');
    } finally {
      setPreparing(false);
    }
    if (!picked || picked.length === 0) return;
    send([...unsent, ...withUploadKeys(picked)]);
  }

  function discardUnsent() {
    deletePhotos(unsent.map((p) => p.uri));
    setUnsent([]);
  }

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: colors.ink }}>
          Photos{' '}
          <Text style={{ fontSize: 15, fontWeight: '400', color: colors.muted }}>
            {r.attachments.length} of {photoLimit}
          </Text>
        </Text>
        {r.canAddPhotos ? (
          <Pressable
            disabled={busy}
            onPress={() =>
              Alert.alert('Add a photo', undefined, [
                { text: 'Take photo', onPress: () => void addFrom('camera') },
                { text: 'Choose from library', onPress: () => void addFrom('library') },
                { text: 'Cancel', style: 'cancel' },
              ])
            }
            accessibilityRole="button"
            accessibilityLabel="Add a photo"
            hitSlop={8}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            {busy ? <ActivityIndicator color={colors.teal} /> : null}
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.teal }}>
              {add.isPending ? 'Sending…' : 'Add photo'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {unsent.length > 0 && !add.isPending ? (
        <View
          accessibilityLiveRegion="polite"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            padding: 12,
            borderRadius: 10,
            backgroundColor: colors.panel,
            borderWidth: 1,
            borderColor: colors.line,
          }}
        >
          <Text style={{ flex: 1, fontSize: 15, color: colors.ink }}>
            {unsent.length === 1 ? 'A photo was' : `${unsent.length} photos were`} not sent. Check
            your connection.
          </Text>
          <Pressable onPress={() => send(unsent)} accessibilityRole="button" hitSlop={8}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.teal }}>Try again</Text>
          </Pressable>
          <Pressable
            onPress={discardUnsent}
            accessibilityRole="button"
            accessibilityLabel={unsent.length === 1 ? 'Discard the photo' : 'Discard the photos'}
            hitSlop={8}
          >
            <Text style={{ fontSize: 16, color: colors.muted }}>Discard</Text>
          </Pressable>
        </View>
      ) : null}

      {r.attachments.length === 0 ? (
        <Text style={{ fontSize: 15, color: colors.muted }}>
          A photo helps the technician bring the right parts.
        </Text>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {r.attachments.map((a, i) => (
            <RemotePhoto
              key={a.id}
              requestId={r.id}
              photo={a}
              size="thumb"
              style={{ width: 96, height: 96, borderRadius: 10 }}
              onPress={() => setViewing(a)}
              label={`Photo ${i + 1}, added by ${a.uploadedBy.name} ${timeAgo(a.createdAt)}`}
            />
          ))}
        </View>
      )}

      <Modal
        visible={viewing !== null}
        animationType="fade"
        presentationStyle="fullScreen"
        onRequestClose={() => setViewing(null)}
      >
        <View style={{ flex: 1, backgroundColor: '#000', paddingTop: insets.top }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: 16,
            }}
          >
            <Text style={{ color: '#D0D5DC', fontSize: 14, flex: 1 }}>
              {viewing ? `Added by ${viewing.uploadedBy.name} ${timeAgo(viewing.createdAt)}` : ''}
            </Text>
            <Pressable
              onPress={() => setViewing(null)}
              accessibilityRole="button"
              accessibilityLabel="Close photo"
              hitSlop={12}
            >
              <Text style={{ color: '#fff', fontSize: 17, fontWeight: '600' }}>Done</Text>
            </Pressable>
          </View>
          {viewing ? (
            <RemotePhoto
              requestId={r.id}
              photo={viewing}
              size="full"
              style={{ flex: 1, marginBottom: insets.bottom }}
            />
          ) : null}
        </View>
      </Modal>
    </View>
  );
}
