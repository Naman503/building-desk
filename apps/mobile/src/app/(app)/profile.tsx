import Constants from 'expo-constants';
import { Building2, Gauge, LogOut, Mail, Moon } from 'lucide-react-native';
import { type ReactNode, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { DrawnAvatar } from '../../components/Drawings';
import { Button, Card, IconTile, Segmented, T } from '../../components/ui';
import { useAuth, useUser } from '../../lib/auth';
import { useDataSaver } from '../../lib/network';
import { useOutbox } from '../../lib/offline';
import { useTheme } from '../../lib/theme';

function Row({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      {icon}
      <View style={{ flex: 1 }}>
        <T v="caption" color="muted">
          {label}
        </T>
        <T v="bodyStrong">{value}</T>
      </View>
    </View>
  );
}

const DATA_SAVER = [
  { key: 'auto', label: 'Auto' },
  { key: 'on', label: 'On' },
  { key: 'off', label: 'Off' },
] as const;

export default function ProfileScreen() {
  const dataSaver = useDataSaver();
  const user = useUser();
  const { signOut } = useAuth();
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const outbox = useOutbox();

  const doSignOut = async () => {
    setBusy(true);
    // Unsent reports are deleted with the session, so they never sit on a shared phone.
    outbox.clear();
    await signOut();
  };
  const confirmSignOut = () => {
    const waiting = outbox.items.length;
    if (waiting === 0) return void doSignOut();
    Alert.alert(
      'Delete unsent reports?',
      `${waiting === 1 ? '1 report has' : `${waiting} reports have`} not been sent yet. Signing out deletes ${waiting === 1 ? 'it' : 'them'} from this phone.`,
      [
        { text: 'Stay signed in', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: () => void doSignOut() },
      ],
    );
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 20, gap: 20 }}
    >
      <View style={{ alignItems: 'center', gap: 10, paddingVertical: 12 }}>
        <DrawnAvatar name={user.name} size={84} />
        <T v="title" accessibilityRole="header">
          {user.name}
        </T>
      </View>
      <Card style={{ gap: 18 }}>
        <Row
          icon={<IconTile icon={Mail} tone="neutral" size={40} />}
          label="Email"
          value={user.email}
        />
        {user.unit ? (
          <Row
            icon={<IconTile icon={Building2} tone="brand" size={40} />}
            label="Home"
            value={`${user.unit.buildingName}, unit ${user.unit.label}`}
          />
        ) : null}
        <Row
          icon={<IconTile icon={Moon} tone="neutral" size={40} />}
          label="Appearance"
          value={`${theme.dark ? 'Night shift (dark)' : 'Daylight (light)'}, follows your phone`}
        />
      </Card>
      <Card style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <IconTile icon={Gauge} tone="neutral" size={40} />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="bodyStrong" accessibilityRole="header">
              Data saver
            </T>
            <T v="small" color="muted">
              {dataSaver.mode === 'auto'
                ? `Turns on by itself on a slow connection${dataSaver.saving ? ' (on now)' : ''}.`
                : dataSaver.mode === 'on'
                  ? 'Photos load when you tap them and are sent smaller.'
                  : 'Everything loads as usual, even on a slow connection.'}
            </T>
          </View>
        </View>
        <Segmented options={DATA_SAVER} value={dataSaver.mode} onChange={dataSaver.setMode} />
      </Card>
      <Button
        title="Sign out"
        variant="danger"
        icon={LogOut}
        busy={busy}
        onPress={confirmSignOut}
      />
      <T v="caption" color="faint" style={{ textAlign: 'center' }}>
        Building Desk {Constants.expoConfig?.version ?? ''}
      </T>
    </ScrollView>
  );
}
