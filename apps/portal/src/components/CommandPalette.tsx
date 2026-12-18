import { CATEGORY_LABELS, type Role } from '@building-desk/shared';
import { Command } from 'cmdk';
import {
  Activity,
  ClipboardList,
  KanbanSquare,
  LayoutDashboard,
  LogOut,
  Monitor,
  Moon,
  Search,
  Settings,
  Sparkles,
  Sun,
  Users,
  UsersRound,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { type NavigateFunction, useNavigate } from 'react-router';
import { useAuth, useUser } from '../lib/auth';
import { useRequestList } from '../lib/queries';
import { useTheme } from '../lib/theme';
import { StatusBadge } from './badges';

/** ⌘K / Ctrl+K: jump to a page, find a request by title or BD number, or switch theme. */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const user = useUser();
  const { logout } = useAuth();
  const { setChoice } = useTheme();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 200);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    if (!open) setText('');
  }, [open]);

  const searching = q.length >= 2;
  const results = useRequestList(searching ? { q } : { status: 'active' }, open);
  const requests = results.data?.pages[0]?.items.slice(0, 8) ?? [];
  // The server already searched titles and descriptions, so cmdk does not filter again;
  // pages and actions are matched here by their words.
  const words = text.trim().toLowerCase();
  const shows = (value: string) => !words || value.toLowerCase().includes(words);

  const groups: {
    heading: string;
    items: { label: string; words: string; icon: typeof Sun; run: () => void }[];
  }[] = [
    {
      heading: 'Go to',
      items: user.role === 'admin' ? adminPages(navigate) : staffPages(navigate, user.role),
    },
    {
      heading: 'Appearance',
      items: [
        {
          label: 'Daylight theme',
          words: 'Theme light daylight',
          icon: Sun,
          run: () => setChoice('light'),
        },
        {
          label: 'Night shift theme',
          words: 'Theme dark night shift',
          icon: Moon,
          run: () => setChoice('dark'),
        },
        {
          label: 'Match my system',
          words: 'Theme system automatic match',
          icon: Monitor,
          run: () => setChoice('system'),
        },
      ],
    },
    {
      heading: 'Account',
      items: [{ label: 'Sign out', words: 'Sign out log out', icon: LogOut, run: logout }],
    },
  ];

  const run = (fn: () => void) => () => {
    onOpenChange(false);
    fn();
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Command menu"
      shouldFilter={false}
      overlayClassName="fixed inset-0 z-40 bg-scrim backdrop-blur-[2px]"
      contentClassName="fixed left-1/2 top-[14vh] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border border-line bg-panel shadow-lift"
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search className="size-4 text-muted" aria-hidden />
        <Command.Input
          value={text}
          onValueChange={setText}
          placeholder="Find a request or jump to a page…"
          className="h-13 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-faint"
        />
      </div>
      <Command.List className="max-h-[min(60vh,26rem)] overflow-y-auto p-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-faint">
        <Command.Empty className="px-3 py-8 text-center text-sm text-muted">
          {results.isFetching ? 'Searching…' : 'Nothing matches that.'}
        </Command.Empty>

        {requests.length > 0 && (
          <Command.Group heading={searching ? 'Requests' : 'Active requests'}>
            {requests.map((r) => (
              <Item
                key={r.id}
                value={`${r.ref} ${r.title} ${r.unit.label}`}
                onSelect={run(() => navigate(`/requests/${r.id}`))}
              >
                <span className="w-16 shrink-0 font-mono text-xs text-muted">{r.ref}</span>
                <span className="min-w-0 flex-1 truncate">
                  {r.title}
                  <span className="ml-2 text-xs text-faint">
                    {CATEGORY_LABELS[r.category]}, {r.unit.label}
                  </span>
                </span>
                <StatusBadge status={r.status} />
              </Item>
            ))}
          </Command.Group>
        )}

        {groups.map((g) => {
          const items = g.items.filter((i) => shows(i.words));
          if (items.length === 0) return null;
          return (
            <Command.Group key={g.heading} heading={g.heading}>
              {items.map((i) => (
                <Item key={i.label} value={i.words} onSelect={run(i.run)}>
                  <i.icon className="size-4 text-muted" aria-hidden /> {i.label}
                </Item>
              ))}
            </Command.Group>
          );
        })}
      </Command.List>
    </Command.Dialog>
  );
}

function Item({
  value,
  onSelect,
  children,
}: {
  value: string;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-ink data-[selected=true]:bg-brand-soft data-[selected=true]:text-brand-text"
    >
      {children}
    </Command.Item>
  );
}

type Page = { label: string; words: string; icon: typeof Sun; run: () => void };

const staffPages = (navigate: NavigateFunction, role: Role): Page[] => [
  {
    label: 'Home',
    words: 'Home dashboard overview',
    icon: LayoutDashboard,
    run: () => navigate('/'),
  },
  {
    label: 'Requests',
    words: 'Requests list',
    icon: ClipboardList,
    run: () => navigate('/requests'),
  },
  { label: 'Board', words: 'Board kanban', icon: KanbanSquare, run: () => navigate('/board') },
  ...(role === 'manager'
    ? [
        {
          label: 'Tenants',
          words: 'Tenants invites units',
          icon: Users,
          run: () => navigate('/tenants'),
        },
      ]
    : []),
];

const adminPages = (navigate: NavigateFunction): Page[] => [
  {
    label: 'Overview',
    words: 'Overview analytics home',
    icon: LayoutDashboard,
    run: () => navigate('/admin'),
  },
  {
    label: 'Requests',
    words: 'Requests list',
    icon: ClipboardList,
    run: () => navigate('/requests'),
  },
  {
    label: 'People',
    words: 'People accounts users tenants staff',
    icon: UsersRound,
    run: () => navigate('/admin/people'),
  },
  {
    label: 'Activity',
    words: 'Activity audit log history',
    icon: Activity,
    run: () => navigate('/admin/activity'),
  },
  {
    label: 'Settings',
    words: 'Settings default building preferences',
    icon: Settings,
    run: () => navigate('/settings'),
  },
  {
    label: 'AI settings',
    words: 'AI settings provider model',
    icon: Sparkles,
    run: () => navigate('/settings/ai'),
  },
];
