import {
  CATEGORY_LABELS,
  type RequestSummary,
  STATUS_LABELS,
  statusTone,
} from '@building-desk/shared';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { View } from 'react-native';
import { useUser } from '../lib/auth';
import { repairStage } from '../lib/building';
import { elevation, tenantStatusText, useTheme } from '../lib/theme';
import { Building3D } from './Building3D';
import { DrawnAvatar } from './Drawings';
import { TrackerBar } from './Tracker';
import { Badge, PressableScale, T } from './ui';

/**
 * The request that is moving, at the top of the home screen: the tenant's building with their
 * flat lit up, then where the repair is and who is on it.
 */
export function HeroCard({ request: r }: { request: RequestSummary }) {
  const router = useRouter();
  const theme = useTheme();
  const user = useUser();
  const open = () => router.push({ pathname: '/requests/[id]', params: { id: r.id } });
  return (
    <View
      style={[
        { backgroundColor: theme.c.panel, borderRadius: 28, padding: 8 },
        elevation(theme, 2),
      ]}
    >
      <Building3D
        buildingName={user.unit?.buildingName ?? 'Your building'}
        flatLabel={user.unit?.label}
        stage={repairStage(r.status)}
        category={r.category}
        // The chip names the problem, so the picture is clearly about this request.
        note={`${CATEGORY_LABELS[r.category].toLowerCase()} · ${STATUS_LABELS[r.status].toLowerCase()}`}
      />
      <PressableScale
        scaleTo={0.98}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`${r.title}. ${tenantStatusText[r.status]}${r.assignee ? ` Technician: ${r.assignee.name}.` : ''}`}
        accessibilityHint="Opens the request"
        style={{ padding: 12, paddingTop: 14, gap: 14 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Badge label={STATUS_LABELS[r.status]} tone={statusTone[r.status]} />
          <T v="mono" color="muted" style={{ flex: 1 }} numberOfLines={1}>
            {r.ref} · {CATEGORY_LABELS[r.category].toUpperCase()}
          </T>
          <ChevronRight size={18} color={theme.c.muted} />
        </View>
        <View style={{ gap: 4 }}>
          <T v="title" numberOfLines={2}>
            {r.title}
          </T>
          <T v="small" color="muted">
            {tenantStatusText[r.status]}
          </T>
        </View>
        <TrackerBar status={r.status} />
        {r.assignee ? (
          // Its own button inside the card: the technician's details, not the request.
          <PressableScale
            scaleTo={0.97}
            haptic
            onPress={() => router.push({ pathname: '/technician/[id]', params: { id: r.id } })}
            accessibilityRole="button"
            accessibilityLabel={`${r.assignee.name}, your technician`}
            accessibilityHint="Shows more about your technician"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              padding: 10,
              borderRadius: 18,
              backgroundColor: theme.c.paper,
            }}
          >
            <DrawnAvatar name={r.assignee.name} size={36} technician />
            <View style={{ flex: 1 }}>
              <T v="label">{r.assignee.name}</T>
              <T v="caption" color="muted">
                Your technician
              </T>
            </View>
            <T v="label" color="brandText">
              Details
            </T>
            <ChevronRight size={16} color={theme.c.brandText} />
          </PressableScale>
        ) : null}
      </PressableScale>
    </View>
  );
}
