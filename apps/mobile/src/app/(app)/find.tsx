import { CATEGORY_LABELS, categoryTone, type RequestSummary } from '@building-desk/shared';
import { useRouter } from 'expo-router';
import { CircleCheck, MessageCircle, Plus, Search, Siren, X } from 'lucide-react-native';
import { type ReactNode, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Spot } from '../../components/Drawings';
import { categoryIcon, type IconComponent } from '../../components/icons';
import { Button, IconTile, PressableScale, StatusBadge, T } from '../../components/ui';
import { useMyRequests } from '../../lib/queries';
import { type FindResult, find, highlight } from '../../lib/search';
import { elevation, type as typeStyles, useTheme } from '../../lib/theme';

const SCOPES = [
  { key: 'all', label: 'All' },
  { key: 'requests', label: 'Requests' },
  { key: 'actions', label: 'Actions' },
  { key: 'problems', label: 'New report' },
] as const;
type Scope = (typeof SCOPES)[number]['key'];

const TRY = ['tap', 'no hot water', 'light', 'lock'];

/** The label with the typed word in bold. */
function Marked({ label, query }: { label: string; query: string }) {
  const [before, hit, after] = highlight(label, query);
  return (
    <T numberOfLines={1} color="muted">
      {before}
      <T v="bodyStrong">{hit}</T>
      <T>{after}</T>
    </T>
  );
}

function Row({
  icon,
  tone,
  title,
  sub,
  query,
  right,
  onPress,
  first,
}: {
  icon: IconComponent;
  tone: Parameters<typeof IconTile>[0]['tone'];
  title: string;
  sub: string;
  query: string;
  right?: ReactNode;
  onPress: () => void;
  first: boolean;
}) {
  const { c } = useTheme();
  return (
    <PressableScale
      scaleTo={0.99}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${sub}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 10,
        paddingHorizontal: 14,
        minHeight: 60,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: c.sunken,
      }}
    >
      <IconTile icon={icon} tone={tone} size={38} />
      <View style={{ flex: 1, gap: 2 }}>
        <Marked label={title} query={query} />
        <T v="caption" color="muted" numberOfLines={1}>
          {sub}
        </T>
      </View>
      {right}
    </PressableScale>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <Animated.View entering={FadeInDown.duration(180)} style={{ gap: 8 }}>
      <T v="caption" color="muted" accessibilityRole="header">
        {title.toUpperCase()}
      </T>
      <View
        style={[
          { backgroundColor: theme.c.panel, borderRadius: 20, overflow: 'hidden' },
          elevation(theme),
        ]}
      >
        {children}
      </View>
    </Animated.View>
  );
}

/**
 * One search for everything: your requests, things to do now and new problems to report,
 * filtered as you type. With nothing typed it suggests what needs you next.
 */
export default function FindScreen() {
  const theme = useTheme();
  const { c } = theme;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const list = useMyRequests('all');
  const requests = list.data?.pages.flatMap((p) => p.items) ?? [];
  const q = query.trim();
  const groups = find(q, requests, CATEGORY_LABELS);

  const openRequest = (r: RequestSummary, compose = false) =>
    router.push({
      pathname: '/requests/[id]',
      params: compose ? { id: r.id, compose: '1' } : { id: r.id },
    });
  const report = (params: Record<string, string>) => router.push({ pathname: '/new', params });

  const renderResult = (item: FindResult, i: number) => {
    switch (item.kind) {
      case 'request':
        return (
          <Row
            key={`r-${item.request.id}`}
            first={i === 0}
            icon={categoryIcon[item.request.category]}
            tone={categoryTone[item.request.category]}
            title={item.request.title}
            sub={`${item.request.ref} · ${CATEGORY_LABELS[item.request.category]}`}
            query={q}
            right={<StatusBadge status={item.request.status} />}
            onPress={() => openRequest(item.request)}
          />
        );
      case 'message':
        return (
          <Row
            key={`m-${item.request.id}`}
            first={i === 0}
            icon={MessageCircle}
            tone="brand"
            title={`Message ${item.person} about ${item.request.title.toLowerCase()}`}
            sub={`${item.request.ref} · opens the message box`}
            query={q}
            onPress={() => openRequest(item.request, true)}
          />
        );
      case 'confirm':
        return (
          <Row
            key={`c-${item.request.id}`}
            first={i === 0}
            icon={CircleCheck}
            tone="ok"
            title={`Is ${item.request.title.toLowerCase()} fixed?`}
            sub="Marked fixed. Confirm it or send it back"
            query={q}
            onPress={() => openRequest(item.request)}
          />
        );
      case 'problem':
        return (
          <Row
            key={`p-${item.problem.title}`}
            first={i === 0}
            icon={Plus}
            tone="brand"
            title={item.problem.title}
            sub={`Report it · ${CATEGORY_LABELS[item.problem.category]}`}
            query={q}
            onPress={() =>
              report({
                title: item.problem.title,
                category: item.problem.category,
                urgency: item.problem.urgency,
              })
            }
          />
        );
    }
  };

  const show = (s: Scope) => scope === 'all' || scope === s;
  const shown = [
    show('requests') && groups.requests.length
      ? { title: 'Your requests', items: groups.requests }
      : null,
    show('actions') && groups.actions.length ? { title: 'Do it now', items: groups.actions } : null,
    show('problems') && groups.problems.length
      ? { title: 'Report something new', items: groups.problems }
      : null,
  ].filter((g) => g !== null);

  // With nothing typed: what needs the tenant next.
  const next = [
    ...requests
      .filter((r) => r.status === 'resolved')
      .map((request) => ({ kind: 'confirm' as const, request })),
    ...requests
      .filter((r) => r.assignee && ['assigned', 'in_progress'].includes(r.status))
      .map((request) => ({
        kind: 'message' as const,
        request,
        person: request.assignee?.name.split(' ')[0] ?? '',
      })),
  ].slice(0, 3);

  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top + 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18 }}>
        <View
          style={{
            flex: 1,
            height: 52,
            borderRadius: 18,
            borderWidth: 1.5,
            borderColor: c.brand,
            backgroundColor: c.panel,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingLeft: 14,
            paddingRight: 6,
          }}
        >
          <Search size={20} color={c.brandText} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            placeholder="Search or describe a problem"
            placeholderTextColor={c.faint}
            selectionColor={c.brand}
            keyboardAppearance={theme.dark ? 'dark' : 'light'}
            accessibilityLabel="Search requests, actions or describe a new problem"
            style={[typeStyles.body, { flex: 1, color: c.ink, paddingVertical: 0 }]}
          />
          {query ? (
            <Pressable
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={6}
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: c.sunken,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={16} color={c.muted} strokeWidth={2.4} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          hitSlop={8}
          style={{ paddingVertical: 12 }}
        >
          <T v="label" color="brandText">
            Cancel
          </T>
        </Pressable>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ padding: 18, gap: 18, paddingBottom: insets.bottom + 24 }}
      >
        <View
          style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}
          accessibilityRole="tablist"
        >
          {SCOPES.map((s) => {
            const on = s.key === scope;
            return (
              <Pressable
                key={s.key}
                onPress={() => setScope(s.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={{
                  height: 36,
                  paddingHorizontal: 14,
                  borderRadius: 18,
                  justifyContent: 'center',
                  backgroundColor: on ? c.brand : c.panel,
                  borderWidth: on ? 0 : 1,
                  borderColor: c.line,
                }}
              >
                <T v="label" color={on ? c.brandInk : 'ink'}>
                  {s.label}
                </T>
              </Pressable>
            );
          })}
        </View>

        {groups.emergency ? (
          <Animated.View
            entering={FadeIn}
            accessibilityRole="alert"
            style={{
              backgroundColor: theme.tone('alarm').soft,
              borderRadius: 20,
              padding: 16,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <IconTile icon={Siren} tone="alarm" size={40} />
              <T v="bodyStrong" color={theme.tone('alarm').text} style={{ flex: 1 }}>
                If anyone is in danger, call the emergency services first.
              </T>
            </View>
            <Button
              compact
              variant="danger"
              title="Report as an emergency"
              onPress={() => report({ title: q, urgency: 'emergency' })}
              style={{ backgroundColor: c.panel }}
            />
          </Animated.View>
        ) : null}

        {q ? (
          shown.length > 0 ? (
            shown.map((g) => (
              <Group key={g.title} title={g.title}>
                {g.items.map(renderResult)}
              </Group>
            ))
          ) : groups.emergency ? null : (
            <View style={{ alignItems: 'center', gap: 6, paddingVertical: 24 }}>
              <Spot kind="search" width={128} />
              <T v="heading">Nothing matches “{q}”</T>
              <T color="muted" style={{ textAlign: 'center' }}>
                Report it and the building team will sort out the details.
              </T>
            </View>
          )
        ) : (
          <>
            {next.length > 0 ? (
              <Group title="Suggested for you">{next.map(renderResult)}</Group>
            ) : null}
            <View style={{ gap: 8 }}>
              <T v="caption" color="muted" accessibilityRole="header">
                TRY
              </T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {TRY.map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => setQuery(t)}
                    accessibilityRole="button"
                    accessibilityLabel={`Search for ${t}`}
                    style={{
                      height: 36,
                      paddingHorizontal: 14,
                      borderRadius: 18,
                      justifyContent: 'center',
                      backgroundColor: c.panel,
                      borderWidth: 1,
                      borderColor: c.line,
                    }}
                  >
                    <T v="small">{t}</T>
                  </Pressable>
                ))}
              </View>
            </View>
          </>
        )}

        {q ? (
          <Button
            title={`Report “${q.length > 28 ? `${q.slice(0, 28)}…` : q}”`}
            icon={Plus}
            onPress={() => report({ title: q })}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}
