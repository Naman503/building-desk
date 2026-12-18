import { CATEGORY_LABELS, type TechnicianCard } from '@building-desk/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Award,
  Clock,
  MessageCircle,
  ShieldCheck,
  TriangleAlert,
  Wrench,
} from 'lucide-react-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { z } from 'zod';
import { DrawnAvatar, Technician } from '../../../components/Drawings';
import type { IconComponent } from '../../../components/icons';
import { Button, CenterMessage, Skeleton, T } from '../../../components/ui';
import { timeAgo } from '../../../lib/format';
import { useRequest, useTechnician } from '../../../lib/queries';
import { askToCompose, fixTimeText, jobsText, technicianStage } from '../../../lib/technician';
import { useTheme } from '../../../lib/theme';

/** One fact about the technician, as a small tile. */
function Fact({ icon: Icon, label, value }: { icon: IconComponent; label: string; value: string }) {
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      style={{ flex: 1, gap: 6, backgroundColor: theme.c.panel, borderRadius: 18, padding: 12 }}
    >
      <Icon size={18} color={theme.c.brandText} />
      <T v="caption" color="muted">
        {label}
      </T>
      <T v="bodyStrong" numberOfLines={2}>
        {value}
      </T>
    </View>
  );
}

/** A step of this repair: done steps are filled, the next one is an outline. */
function Step({ done, title, when }: { done: boolean; title: string; when: string | null }) {
  const theme = useTheme();
  const ok = theme.tone('ok');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View
        style={{
          width: 12,
          height: 12,
          borderRadius: 6,
          backgroundColor: done ? ok.text : 'transparent',
          borderWidth: 2,
          borderColor: done ? ok.text : theme.c.line,
        }}
      />
      <T v="small" color={done ? 'ink' : 'muted'} style={{ flex: 1 }}>
        {title}
      </T>
      <T v="caption" color="muted">
        {when ?? 'Not yet'}
      </T>
    </View>
  );
}

function Sheet({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ padding: 20, paddingTop: 28, paddingBottom: Math.max(insets.bottom - 8, 16) }}>
      {children}
    </View>
  );
}

function Loaded({ requestId, tech }: { requestId: string; tech: TechnicianCard }) {
  const router = useRouter();
  const theme = useTheme();
  const request = useRequest(requestId);
  const status = request.data?.status ?? 'assigned';
  const stage = technicianStage(status);
  const firstName = tech.name.split(' ')[0] ?? tech.name;
  const fixedYet = status === 'resolved' || status === 'closed';
  const typical = fixTimeText(tech.typicalFixHours);
  const canMessage = !['closed', 'cancelled'].includes(status);

  return (
    <Animated.View entering={FadeIn.duration(200)} style={{ gap: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <DrawnAvatar name={tech.name} size={64} technician />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="title" accessibilityRole="header" numberOfLines={1}>
            {tech.name}
          </T>
          <T v="small" color="muted" numberOfLines={1}>
            Technician · {tech.buildingName}
          </T>
        </View>
      </View>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          backgroundColor: theme.c.panel,
          borderRadius: 22,
          padding: 14,
        }}
      >
        <View style={{ flex: 1, gap: 10 }}>
          <T v="bodyStrong">{stage.title}</T>
          <Step
            done={tech.assignedAt !== null}
            title="Took on your request"
            when={tech.assignedAt ? timeAgo(tech.assignedAt) : null}
          />
          <Step
            done={tech.startedAt !== null}
            title="Started work"
            when={tech.startedAt ? timeAgo(tech.startedAt) : null}
          />
          <Step
            done={fixedYet}
            title="Fixed"
            when={fixedYet && request.data?.resolvedAt ? timeAgo(request.data.resolvedAt) : null}
          />
        </View>
        <Technician pose={stage.pose} height={96} />
      </View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Fact icon={Wrench} label="Repairs done" value={jobsText(tech.jobsFinished)} />
        <Fact icon={Clock} label="Usually takes" value={typical ?? 'Too early to say'} />
      </View>
      {tech.strengths.length > 0 ? (
        <Fact
          icon={Award}
          label="Most often fixes"
          value={tech.strengths.map((c) => CATEGORY_LABELS[c]).join(', ')}
        />
      ) : null}

      {canMessage ? (
        <Button
          title={`Message ${firstName}`}
          icon={MessageCircle}
          onPress={() => {
            askToCompose(requestId);
            router.back();
          }}
        />
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
        <ShieldCheck size={16} color={theme.c.muted} />
        <T v="caption" color="muted" style={{ flex: 1 }}>
          Phone numbers stay private. Messages go to {firstName} and the building team, and are kept
          with this request.
        </T>
      </View>
    </Animated.View>
  );
}

/** The technician on a request, opened from its technician card as a sheet. */
export default function TechnicianSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // The id comes from the route, which a deep link controls: only a UUID reaches the API.
  const validId = z.uuid().safeParse(id).success;
  const query = useTechnician(id, validId);

  if (!validId || (query.isSuccess && !query.data.technician)) {
    return (
      <Sheet>
        <CenterMessage
          icon={Wrench}
          title="No technician yet"
          body="The building team will choose someone soon. You will see them here."
        />
      </Sheet>
    );
  }
  if (query.isPending) {
    return (
      <Sheet>
        <View style={{ gap: 18 }} accessibilityLabel="Loading technician">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Skeleton style={{ width: 64, height: 64, borderRadius: 32 }} />
            <View style={{ flex: 1, gap: 8 }}>
              <Skeleton style={{ width: '60%', height: 20 }} />
              <Skeleton style={{ width: '45%', height: 12 }} />
            </View>
          </View>
          <Skeleton style={{ height: 124, borderRadius: 22 }} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Skeleton style={{ flex: 1, height: 92, borderRadius: 18 }} />
            <Skeleton style={{ flex: 1, height: 92, borderRadius: 18 }} />
          </View>
          <Skeleton style={{ height: 52, borderRadius: 17 }} />
        </View>
      </Sheet>
    );
  }
  if (query.isError || !query.data.technician) {
    return (
      <Sheet>
        <CenterMessage
          icon={TriangleAlert}
          tone="alarm"
          title="Could not load the technician"
          body={query.error?.message ?? 'Please try again.'}
          action={<Button title="Try again" variant="secondary" onPress={() => query.refetch()} />}
        />
      </Sheet>
    );
  }
  return (
    <Sheet>
      <Loaded requestId={id} tech={query.data.technician} />
    </Sheet>
  );
}
