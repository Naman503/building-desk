import NetInfo from '@react-native-community/netinfo';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createMMKV } from 'react-native-mmkv';
import {
  connectionQuality,
  type DataSaverMode,
  type NetSnapshot,
  recentTimings,
  savingData,
  subscribeTimings,
} from './connection';

// The tenant's choice ---------------------------------------------------------------------------

/** Not private, so a plain store: just the data saver choice. */
let settings: ReturnType<typeof createMMKV> | null = null;
const store = () => {
  settings ??= createMMKV({ id: 'building-desk.settings' });
  return settings;
};
const MODE_KEY = 'dataSaver';
const modeListeners = new Set<() => void>();

const readMode = (): DataSaverMode => {
  const value = store().getString(MODE_KEY);
  return value === 'on' || value === 'off' ? value : 'auto';
};

export function setDataSaverMode(mode: DataSaverMode) {
  store().set(MODE_KEY, mode);
  for (const l of modeListeners) l();
}

const subscribeMode = (cb: () => void) => {
  modeListeners.add(cb);
  return () => modeListeners.delete(cb);
};

// The hook ------------------------------------------------------------------------------------------

export function useDataSaver() {
  const [net, setNet] = useState<NetSnapshot | null>(null);
  useEffect(
    () =>
      NetInfo.addEventListener((state) =>
        setNet({
          isConnected: state.isConnected,
          isInternetReachable: state.isInternetReachable,
          type: state.type,
          details:
            state.type === 'cellular'
              ? { cellularGeneration: state.details?.cellularGeneration ?? null }
              : null,
        }),
      ),
    [],
  );
  const timings = useSyncExternalStore(subscribeTimings, recentTimings);
  const mode = useSyncExternalStore(subscribeMode, readMode);
  const quality = connectionQuality(net, timings);
  return { quality, mode, saving: savingData(mode, quality), setMode: setDataSaverMode };
}
