import { useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { Button } from '../../components/ui';
import { useAuth, useUser } from '../../lib/auth';
import { useOutbox } from '../../lib/offline';
import { colors } from '../../lib/theme';

export default function ProfileScreen() {
  const user = useUser();
  const { signOut } = useAuth();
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
      contentContainerStyle={{ padding: 20, gap: 24 }}
    >
      <View
        style={{
          backgroundColor: colors.panel,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: colors.line,
          padding: 16,
          gap: 10,
        }}
      >
        <Text style={{ fontSize: 20, fontWeight: '700', color: colors.ink }}>{user.name}</Text>
        <Text style={{ fontSize: 15, color: colors.muted }}>{user.email}</Text>
        {user.unit ? (
          <Text style={{ fontSize: 15, color: colors.ink }}>
            {user.unit.buildingName}, unit {user.unit.label}
          </Text>
        ) : null}
      </View>
      <Button title="Sign out" variant="danger" busy={busy} onPress={confirmSignOut} />
    </ScrollView>
  );
}
