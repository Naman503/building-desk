import type { Unit } from '@building-desk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';
import { Dialog } from '../components/Dialog';
import { Button, EmptyState, ErrorState, inputClass, SkeletonRows } from '../components/ui';
import { ApiError, api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { keys, useUnits } from '../lib/queries';

type CreatedInvite = { id: string; code: string; name: string; email: string; expiresAt: string };

export function TenantsPage() {
  const units = useUnits();
  const [inviteFor, setInviteFor] = useState<Unit | null>(null);
  const [moveOut, setMoveOut] = useState<Unit | null>(null);

  return (
    <div className="mx-auto max-w-5xl">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">Tenants</h1>
        <p className="mt-1 text-sm text-muted">
          Invite tenants to their unit. They sign up in the mobile app with the code you give them.
        </p>
      </header>

      <div className="mt-6 overflow-hidden rounded-2xl border border-line bg-panel shadow-card">
        {units.isPending ? (
          <SkeletonRows label="Loading units" />
        ) : units.isError ? (
          <ErrorState message={units.error.message} onRetry={() => units.refetch()} />
        ) : units.data.length === 0 ? (
          <EmptyState title="No units yet">
            Units appear here once your building is set up.
          </EmptyState>
        ) : (
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Units and tenants</caption>
            <thead className="border-b border-line bg-raise text-xs text-muted">
              <tr>
                <th scope="col" className="py-2.5 pl-4 pr-2 font-medium">
                  Unit
                </th>
                <th scope="col" className="px-2 font-medium">
                  Tenant
                </th>
                <th scope="col" className="hidden px-2 font-medium md:table-cell">
                  Contact
                </th>
                <th scope="col" className="py-2.5 pl-2 pr-4 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {units.data.map((u) => (
                <tr key={u.id} className="border-b border-line last:border-0">
                  <td className="py-3 pl-4 pr-2">
                    <div className="font-medium">{u.label}</div>
                    <div className="text-xs text-muted">{u.building.name}</div>
                  </td>
                  <td className="px-2">
                    {u.tenant ? (
                      u.tenant.name
                    ) : u.pendingInvite ? (
                      <span className="text-muted">
                        Invited {u.pendingInvite.name}, waiting for sign-up
                      </span>
                    ) : (
                      <span className="text-muted">Vacant</span>
                    )}
                  </td>
                  <td className="hidden px-2 text-muted md:table-cell">
                    {u.tenant ? (
                      <>
                        <div>{u.tenant.email}</div>
                        {u.tenant.phone && <div className="text-xs">{u.tenant.phone}</div>}
                      </>
                    ) : (
                      u.pendingInvite?.email
                    )}
                  </td>
                  <td className="py-2 pl-2 pr-4 text-right">
                    {u.tenant ? (
                      <Button variant="quiet" onClick={() => setMoveOut(u)}>
                        Move out
                      </Button>
                    ) : (
                      <Button
                        variant={u.pendingInvite ? 'quiet' : 'secondary'}
                        onClick={() => setInviteFor(u)}
                      >
                        {u.pendingInvite ? 'New code' : 'Invite tenant'}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {inviteFor && <InviteDialog unit={inviteFor} onClose={() => setInviteFor(null)} />}
      {moveOut && <MoveOutDialog unit={moveOut} onClose={() => setMoveOut(null)} />}
    </div>
  );
}

function InviteDialog({ unit, onClose }: { unit: Unit; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(unit.pendingInvite?.name ?? '');
  const [email, setEmail] = useState(unit.pendingInvite?.email ?? '');
  const [phone, setPhone] = useState('');
  const [copied, setCopied] = useState(false);
  const create = useMutation({
    mutationFn: () =>
      api<CreatedInvite>('/invites', {
        method: 'POST',
        body: { unitId: unit.id, name, email, phone: phone.trim() || undefined },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.units }),
  });
  const fieldError = (path: string) =>
    create.error instanceof ApiError
      ? create.error.fieldErrors.find((f) => f.path === path)?.message
      : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={create.data ? 'Invite ready' : `Invite a tenant to ${unit.label}`}
      description={
        create.data
          ? `Give this code to ${create.data.name}. It works once, with ${create.data.email}, until ${formatDateTime(create.data.expiresAt)}.`
          : unit.pendingInvite
            ? 'This replaces the earlier code, which stops working.'
            : `${unit.building.name}. You will get a one-time sign-up code to share.`
      }
    >
      {create.data ? (
        <div>
          <p className="rounded-xl border border-dashed border-brand/40 bg-brand-soft py-5 text-center font-mono text-3xl font-semibold tracking-[0.25em] text-brand-text">
            <span className="sr-only">Invite code: </span>
            {create.data.code}
          </p>
          <p className="mt-2 text-xs text-muted">
            For security the code is shown only now. If it is lost, create a new one.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(create.data.code);
                setCopied(true);
              }}
            >
              {copied ? (
                <Check className="size-4" aria-hidden />
              ) : (
                <Copy className="size-4" aria-hidden />
              )}
              {copied ? 'Copied' : 'Copy code'}
            </Button>
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          {create.error && !fieldError('name') && !fieldError('email') && !fieldError('phone') && (
            <p role="alert" className="text-sm text-alarm-text">
              {create.error.message}
            </p>
          )}
          <Field
            label="Full name"
            id="name"
            value={name}
            onChange={setName}
            error={fieldError('name')}
            autoComplete="off"
          />
          <Field
            label="Email"
            id="email"
            type="email"
            value={email}
            onChange={setEmail}
            error={fieldError('email')}
            autoComplete="off"
          />
          <Field
            label="Phone (optional)"
            id="phone"
            type="tel"
            value={phone}
            onChange={setPhone}
            error={fieldError('phone')}
            autoComplete="off"
          />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" busy={create.isPending} disabled={!name.trim() || !email.trim()}>
              Create invite
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function Field(props: {
  label: string;
  id: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <div>
      <label htmlFor={props.id} className="block text-sm font-medium">
        {props.label}
      </label>
      <input
        id={props.id}
        type={props.type ?? 'text'}
        value={props.value}
        autoComplete={props.autoComplete}
        onChange={(e) => props.onChange(e.target.value)}
        aria-invalid={Boolean(props.error)}
        aria-describedby={props.error ? `${props.id}-error` : undefined}
        className={`${inputClass} mt-1.5 ${props.error ? 'border-alarm' : ''}`}
      />
      {props.error && (
        <p id={`${props.id}-error`} className="mt-1 text-xs text-alarm-text">
          {props.error}
        </p>
      )}
    </div>
  );
}

function MoveOutDialog({ unit, onClose }: { unit: Unit; onClose: () => void }) {
  const qc = useQueryClient();
  const tenant = unit.tenant;
  const moveOut = useMutation({
    mutationFn: () => api<void>(`/tenants/${tenant?.id}/deactivate`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.units });
      toast.success(`${tenant?.name} moved out`);
      onClose();
    },
    onError: (err) => toast.error(err.message),
  });
  if (!tenant) return null;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Move ${tenant.name} out of ${unit.label}?`}
      description="Their account is disabled and they are signed out on every device. Their past requests stay on record."
    >
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Keep tenant
        </Button>
        <Button variant="danger" busy={moveOut.isPending} onClick={() => moveOut.mutate()}>
          Move out
        </Button>
      </div>
    </Dialog>
  );
}
