import type { Attachment, RequestDetail } from '@building-desk/shared';
import { Image } from 'expo-image';
import { ImageDown, ImagePlus, X } from 'lucide-react-native';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { currentAccessToken, onSessionChange, refreshSession } from '../lib/api';
import { apiBaseUrl } from '../lib/config';
import { timeAgo } from '../lib/format';
import { useDataSaver } from '../lib/network';
import { type OutboxPhoto, PhotosNotSent } from '../lib/outbox';
import { deletePhotos, type PickSource, photoLimit, pickPhotos } from '../lib/photos';
import { useAddPhotos, withUploadKeys } from '../lib/queries';
import { useTheme } from '../lib/theme';
import { Button, SectionTitle, T } from './ui';

type Size = 'thumb' | 'full';

/** The current access token, updated when the session is refreshed or ends. */
const useAccessToken = () => useSyncExternalStore(onSessionChange, currentAccessToken);

/**
 * A photo from the API. Photos need the access token, so it goes in the image request's
 * headers. They are cached in memory only: nothing private is left in the disk cache.
 * A failed load refreshes the session and tries once more by itself, since the usual cause is
 * a token that expired while the screen was open. Only then does it ask for a tap.
 * With `onPress`, the photo is one button: it opens the photo, or retries if it did not load.
 * With `deferred` (data saver), nothing is downloaded until the tenant taps the tile.
 */
function RemotePhoto({
  requestId,
  photo,
  size,
  style,
  onPress,
  label,
  deferred = false,
}: {
  requestId: string;
  photo: Attachment;
  size: Size;
  style: object;
  onPress?: () => void;
  label?: string;
  deferred?: boolean;
}) {
  const { c } = useTheme();
  const token = useAccessToken();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [wanted, setWanted] = useState(!deferred);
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

  if (photo.status === 'processing') {
    return (
      <View
        accessible
        accessibilityLabel={`${label ? `${label}. ` : ''}Being prepared.`}
        style={[
          style,
          {
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            backgroundColor: c.sunken,
            borderWidth: 1,
            borderColor: c.line,
            borderStyle: 'dashed',
          },
        ]}
      >
        <ActivityIndicator color={c.muted} />
        <T v="caption" color="muted" style={{ textAlign: 'center' }}>
          Preparing…
        </T>
      </View>
    );
  }
  if (!wanted) {
    return (
      <Pressable
        onPress={() => setWanted(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label ? `${label}. ` : ''}Not loaded, to save data. Tap to load.`}
        style={[
          style,
          {
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            backgroundColor: c.sunken,
            borderWidth: 1,
            borderColor: c.line,
            borderStyle: 'dashed',
          },
        ]}
      >
        <ImageDown size={20} color={c.muted} />
        <T v="caption" color="muted" style={{ textAlign: 'center' }}>
          Tap to load
        </T>
      </Pressable>
    );
  }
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
          { alignItems: 'center', justifyContent: 'center', backgroundColor: c.sunken },
        ]}
      >
        <T v="caption" color="muted" style={{ textAlign: 'center' }}>
          Tap to load
        </T>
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
      style={[style, { backgroundColor: size === 'thumb' ? c.sunken : 'transparent' }]}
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
  const { saving } = useDataSaver();
  const theme = useTheme();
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
      picked = await pickPhotos(source, photoLimit - r.attachments.length - unsent.length, saving);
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

  const pickSource = () =>
    Alert.alert('Add a photo', undefined, [
      { text: 'Take photo', onPress: () => void addFrom('camera') },
      { text: 'Choose from library', onPress: () => void addFrom('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  const hold = theme.tone('hold');

  return (
    <View style={{ gap: 12 }}>
      <SectionTitle
        title={`Photos · ${r.attachments.length} of ${photoLimit}`}
        right={
          r.canAddPhotos && r.attachments.length > 0 ? (
            <Button
              compact
              variant="quiet"
              icon={busy ? undefined : ImagePlus}
              title={add.isPending ? 'Sending…' : 'Add photo'}
              busy={preparing}
              disabled={busy}
              onPress={pickSource}
            />
          ) : null
        }
      />

      {unsent.length > 0 && !add.isPending ? (
        <View
          accessibilityLiveRegion="polite"
          style={{ gap: 10, padding: 14, borderRadius: 18, backgroundColor: hold.soft }}
        >
          <T v="small" color={hold.text}>
            {unsent.length === 1 ? 'A photo was' : `${unsent.length} photos were`} not sent. Check
            your connection.
          </T>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button
              compact
              title="Try again"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => send(unsent)}
            />
            <Button
              compact
              title="Discard"
              variant="danger"
              style={{ flex: 1 }}
              onPress={discardUnsent}
              accessibilityLabel={unsent.length === 1 ? 'Discard the photo' : 'Discard the photos'}
            />
          </View>
        </View>
      ) : null}

      {r.attachments.length === 0 ? (
        r.canAddPhotos ? (
          <Pressable
            onPress={pickSource}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Add a photo"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
              padding: 16,
              borderRadius: 20,
              borderWidth: 1.5,
              borderStyle: 'dashed',
              borderColor: theme.c.brand,
              backgroundColor: theme.c.brandSoft,
            }}
          >
            {busy ? (
              <ActivityIndicator color={theme.c.brand} />
            ) : (
              <ImagePlus size={24} color={theme.c.brandText} />
            )}
            <View style={{ flex: 1 }}>
              <T v="bodyStrong" color={theme.c.brandText}>
                {add.isPending ? 'Sending…' : 'Add a photo'}
              </T>
              <T v="small" color="muted">
                It helps the technician bring the right parts.
              </T>
            </View>
          </Pressable>
        ) : null
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {r.attachments.map((a, i) => (
            <RemotePhoto
              key={a.id}
              requestId={r.id}
              photo={a}
              size="thumb"
              style={{ width: 100, height: 100, borderRadius: 18 }}
              onPress={() => setViewing(a)}
              label={`Photo ${i + 1}, added by ${a.uploadedBy.name} ${timeAgo(a.createdAt)}`}
              deferred={saving}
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
            <T v="small" color="#D0D5DC" style={{ flex: 1 }}>
              {viewing ? `Added by ${viewing.uploadedBy.name} ${timeAgo(viewing.createdAt)}` : ''}
            </T>
            <Pressable
              onPress={() => setViewing(null)}
              accessibilityRole="button"
              accessibilityLabel="Close photo"
              hitSlop={12}
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(255,255,255,0.16)',
              }}
            >
              <X size={20} color="#fff" />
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
