import type { RequestDetail } from '@building-desk/shared';
import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { Alert, AppState } from 'react-native';
import { createMMKV } from 'react-native-mmkv';
import { api } from './api';
import { useAuth, useUser } from './auth';
import {
  createOutbox,
  type Outbox,
  type OutboxItem,
  type OutboxPhoto,
  referencedPhotos,
  sendReport,
} from './outbox';
import { deletePhotos, sweepPhotos, uploadPhoto } from './photos';

const KEY_NAME = 'bd.outboxKey';

/**
 * Drafts hold the tenant's own words about their home, so the store is encrypted with a
 * random key that lives in the Keychain/Keystore, not next to the data. One key per install;
 * each tenant's drafts sit under their own user id and are only ever read for that user.
 * The key is 32 base64 characters from 24 random bytes (192 bits), the 32-byte key AES-256 takes.
 */
async function openOutbox(): Promise<Outbox> {
  const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
  let key = await SecureStore.getItemAsync(KEY_NAME, options);
  if (!key) {
    key = btoa(String.fromCharCode(...Crypto.getRandomBytes(24)));
    await SecureStore.setItemAsync(KEY_NAME, key, options);
  }
  const storage = createMMKV({
    id: 'building-desk.outbox',
    encryptionKey: key,
    encryptionType: 'AES-256',
  });
  // Nothing else holds photos yet, so any file no saved report needs is left over.
  try {
    sweepPhotos(referencedPhotos(storage));
  } catch {
    // Cleaning up must never stop the outbox from opening.
  }
  return createOutbox(storage, deletePhotos);
}

let opening: Promise<Outbox> | null = null;
const getOutbox = () => {
  opening ??= openOutbox();
  return opening;
};

const createReport = (item: OutboxItem) =>
  api<RequestDetail>('/requests', {
    method: 'POST',
    body: item.body,
    headers: { 'idempotency-key': item.key },
  });

/** Sends a report and its photos; safe to repeat after any failure. */
export const send = (item: OutboxItem) =>
  sendReport(item, { create: createReport, upload: uploadPhoto });

/** Tells the tenant which photos of a report the server would not take. */
export function reportSkippedPhotos(title: string, skipped: string[]) {
  if (skipped.length === 0) return;
  Alert.alert(
    skipped.length === 1 ? 'A photo was not added' : `${skipped.length} photos were not added`,
    `Your report "${title}" was sent, but ${skipped.length === 1 ? 'one photo was' : 'some photos were'} refused: ${[...new Set(skipped)].join(' ')}`,
  );
}

/** Sends a saved report and tells the tenant about any photo that was refused. */
const sendSaved = async (item: OutboxItem) => {
  const result = await send(item);
  reportSkippedPhotos(item.body.title, result.skipped);
  return result;
};

type OutboxContext = { outbox: Outbox | null; flush: () => Promise<void> };
const Context = createContext<OutboxContext>({ outbox: null, flush: async () => {} });

/** Sends saved reports when the app starts, comes back to the foreground or goes back online. */
export function OutboxProvider({ children }: { children: ReactNode }) {
  const userId = useAuth().user?.id ?? null;
  const queryClient = useQueryClient();
  const [outbox, setOutbox] = useState<Outbox | null>(null);

  useEffect(() => {
    getOutbox().then(setOutbox, () => setOutbox(null));
  }, []);

  const flush = useCallback(async () => {
    if (!outbox || !userId) return;
    const sent = await outbox.flush(userId, sendSaved);
    if (sent > 0) queryClient.invalidateQueries({ queryKey: ['requests', 'list'] });
  }, [outbox, userId, queryClient]);

  useEffect(() => {
    if (!outbox || !userId) return;
    void flush();
    const net = NetInfo.addEventListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) void flush();
    });
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active') void flush();
    });
    return () => {
      net();
      app.remove();
    };
  }, [outbox, userId, flush]);

  return <Context.Provider value={{ outbox, flush }}>{children}</Context.Provider>;
}

const EMPTY: OutboxItem[] = [];

/** The signed-in tenant's saved reports and actions on them. */
export function useOutbox() {
  const user = useUser();
  const { outbox, flush } = useContext(Context);
  const subscribe = useCallback((cb: () => void) => outbox?.subscribe(cb) ?? (() => {}), [outbox]);
  const items = useSyncExternalStore(subscribe, () => outbox?.read(user.id) ?? EMPTY);
  return {
    items,
    ready: outbox !== null,
    add: (key: string, body: OutboxItem['body'], photos?: OutboxPhoto[]) =>
      outbox?.add(user.id, key, body, photos),
    discard: (key: string) => outbox?.discard(user.id, key),
    retry: (key: string) => {
      outbox?.retry(user.id, key);
      void flush();
    },
    sendNow: flush,
    clear: () => outbox?.clear(user.id),
  };
}
