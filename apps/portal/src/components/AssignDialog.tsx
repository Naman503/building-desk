import type { RequestSummary } from '@building-desk/shared';
import { useState } from 'react';
import { useStaff } from '../lib/queries';
import { Dialog } from './Dialog';
import { Button, inputClass } from './ui';

/** Asks which technician should take a request; used by the board and the dashboard. */
export function AssignDialog({
  request,
  onClose,
  onAssign,
}: {
  request: RequestSummary | null;
  onClose: () => void;
  onAssign: (assigneeId: string) => void;
}) {
  const staff = useStaff(request !== null);
  const [choice, setChoice] = useState('');
  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) {
          setChoice('');
          onClose();
        }
      }}
      title="Who should fix it?"
      description={request ? `${request.ref}: ${request.title}` : undefined}
    >
      {staff.isPending ? (
        <p className="text-sm text-muted">Loading technicians…</p>
      ) : staff.isError ? (
        <p className="text-sm text-alarm-text">Could not load technicians.</p>
      ) : staff.data.length === 0 ? (
        <p className="text-sm text-muted">No technicians work in this building yet.</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (choice) onAssign(choice);
            setChoice('');
          }}
          className="flex gap-2"
        >
          <select
            aria-label="Technician"
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
            className={inputClass}
          >
            <option value="" disabled>
              Choose…
            </option>
            {staff.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.activeAssignments} active)
              </option>
            ))}
          </select>
          <Button type="submit" disabled={!choice}>
            Assign
          </Button>
        </form>
      )}
    </Dialog>
  );
}
