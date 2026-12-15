import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Button } from '../../components/ui';
import { useAuth, useUser } from '../../lib/auth';
import { colors } from '../../lib/theme';

export default function ProfileScreen() {
  const user = useUser();
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);

  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 24 }}>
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
      <Button
        title="Sign out"
        variant="danger"
        busy={busy}
        onPress={async () => {
          setBusy(true);
          await signOut();
        }}
      />
    </ScrollView>
  );
}
