import { useUser } from '../lib/auth';
import { shortcutsFor } from '../lib/shortcuts';
import { Dialog } from './Dialog';
import { Kbd } from './ui';

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const user = useUser();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Keyboard shortcuts"
      description="Single keys work when you are not typing in a field."
    >
      <dl className="divide-y divide-line text-sm">
        {shortcutsFor(user.role).map((s) => (
          <div key={s.keys.join('+') + s.label} className="flex items-center justify-between py-2">
            <dt>{s.label}</dt>
            <dd className="flex gap-1">
              {s.keys.map((k, i) => (
                <span key={`${k}-${i === 0 ? 'a' : 'b'}`} className="flex items-center gap-1">
                  {i > 0 && s.keys[0] === 'G' && <span className="text-xs text-faint">then</span>}
                  <Kbd>{k}</Kbd>
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
