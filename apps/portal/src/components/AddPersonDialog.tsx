import { type AdminInviteBody, ROLE_LABELS, type Role } from '@building-desk/shared';
import { Check, Copy } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';
import { ApiError } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { useAdminUnits, useBuildings, useCreateAdminInvite } from '../lib/queries';
import { Dialog } from './Dialog';
import { Button, inputClass } from './ui';

const ROLES: { role: Role; hint: string }[] = [
  { role: 'tenant', hint: 'Lives in one unit and reports problems in the app.' },
  { role: 'technician', hint: 'Fixes the jobs a manager assigns in their buildings.' },
  { role: 'manager', hint: 'Runs repairs, assigns work and invites tenants in their buildings.' },
  { role: 'admin', hint: 'Oversees every building, manages people and settings.' },
];

/** Invite a person of any role. The code is shown once, with where to use it. */
export function AddPersonDialog({ onClose }: { onClose: () => void }) {
  const [role, setRole] = useState<Role>('technician');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [unitId, setUnitId] = useState('');
  const [buildingIds, setBuildingIds] = useState<string[]>([]);
  const [copied, setCopied] = useState<'code' | 'message' | null>(null);
  const buildings = useBuildings();
  const units = useAdminUnits(role === 'tenant');
  const create = useCreateAdminInvite();

  const fieldError = (path: string) =>
    create.error instanceof ApiError
      ? create.error.fieldErrors.find((f) => f.path === path)?.message
      : undefined;
  const known = ['name', 'email', 'phone', 'unitId', 'buildingIds'];
  const generalError =
    create.error && !known.some((k) => fieldError(k)) ? create.error.message : null;

  const body = (): AdminInviteBody => {
    const base = { name, email, phone: phone.trim() || undefined };
    if (role === 'tenant') return { ...base, role, unitId };
    if (role === 'admin') return { ...base, role };
    return { ...base, role, buildingIds };
  };
  const ready =
    name.trim() &&
    email.trim() &&
    (role === 'tenant' ? unitId : role === 'admin' ? true : buildingIds.length > 0);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(body());
  };

  const invite = create.data;
  const where =
    invite?.role === 'tenant'
      ? 'in the Building Desk app, under "I have an invite code"'
      : `at ${window.location.origin}/join`;
  const message = invite
    ? `Hi ${invite.name}, you are invited to Building Desk as ${ROLE_LABELS[invite.role].toLowerCase()}. Sign up ${where} with ${invite.email} and the code ${invite.code}. It works once, until ${formatDateTime(invite.expiresAt)}.`
    : '';
  const copy = async (what: 'code' | 'message', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      toast.error('Copying is blocked in this browser. Select the code and copy it by hand.');
    }
  };

  return (
    <Dialog
      open
      wide={!invite}
      onOpenChange={(o) => !o && onClose()}
      title={invite ? 'Invite ready' : 'Add a person'}
      description={
        invite
          ? `Give this code to ${invite.name}. They sign up ${where}, with ${invite.email}.`
          : 'They get a one-time code and choose their own password. Nobody else ever sees it.'
      }
    >
      {invite ? (
        <div>
          <p className="rounded-xl border border-dashed border-brand/40 bg-brand-soft py-5 text-center font-mono text-3xl font-semibold tracking-[0.25em] text-brand-text">
            <span className="sr-only">Invite code: </span>
            {invite.code}
          </p>
          <p className="mt-2 text-xs text-muted">
            {ROLE_LABELS[invite.role]} · {invite.place} · works until{' '}
            {formatDateTime(invite.expiresAt)}. Shown only now; if it is lost, invite them again.
          </p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => copy('message', message)}>
              {copied === 'message' ? (
                <Check className="size-4" aria-hidden />
              ) : (
                <Copy className="size-4" aria-hidden />
              )}
              {copied === 'message' ? 'Copied' : 'Copy message'}
            </Button>
            <Button variant="secondary" onClick={() => copy('code', invite.code)}>
              {copied === 'code' ? (
                <Check className="size-4" aria-hidden />
              ) : (
                <Copy className="size-4" aria-hidden />
              )}
              {copied === 'code' ? 'Copied' : 'Copy code'}
            </Button>
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-5">
          {generalError && (
            <p role="alert" className="text-sm text-alarm-text">
              {generalError}
            </p>
          )}
          <fieldset>
            <legend className="text-sm font-medium">Role</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {ROLES.map((r) => (
                <label
                  key={r.role}
                  className={`cursor-pointer rounded-xl border px-3.5 py-2.5 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand ${
                    role === r.role
                      ? 'border-brand bg-brand-soft'
                      : 'border-line hover:border-faint'
                  }`}
                >
                  <input
                    type="radio"
                    name="role"
                    value={r.role}
                    checked={role === r.role}
                    onChange={() => setRole(r.role)}
                    className="sr-only"
                  />
                  <span className="block text-sm font-medium">{ROLE_LABELS[r.role]}</span>
                  <span className="block text-xs text-muted">{r.hint}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Full name"
              id="person-name"
              value={name}
              onChange={setName}
              error={fieldError('name')}
            />
            <Field
              label="Email"
              id="person-email"
              type="email"
              value={email}
              onChange={setEmail}
              error={fieldError('email')}
            />
            <Field
              label="Phone (optional)"
              id="person-phone"
              type="tel"
              value={phone}
              onChange={setPhone}
              error={fieldError('phone')}
            />
            {role === 'tenant' && (
              <div>
                <label htmlFor="person-unit" className="block text-sm font-medium">
                  Unit
                </label>
                <select
                  id="person-unit"
                  value={unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                  className={`${inputClass} mt-1.5`}
                  disabled={units.isPending}
                >
                  <option value="" disabled>
                    {units.isPending
                      ? 'Loading units…'
                      : units.isError
                        ? 'Could not load units'
                        : 'Choose an empty unit'}
                  </option>
                  {byBuilding(units.data ?? []).map(([building, list]) => (
                    <optgroup key={building} label={building}>
                      {list.map((u) => (
                        <option key={u.id} value={u.id} disabled={u.tenant !== null}>
                          {u.label}
                          {u.tenant
                            ? ` · ${u.tenant.name} lives here`
                            : u.pendingInvite
                              ? ' · invite pending'
                              : ''}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            )}
          </div>

          {(role === 'technician' || role === 'manager') && (
            <fieldset>
              <legend className="text-sm font-medium">Works in</legend>
              <BuildingChecks
                buildings={buildings.data ?? []}
                selected={buildingIds}
                onChange={setBuildingIds}
              />
              {fieldError('buildingIds') && (
                <p className="mt-1 text-xs text-alarm-text">{fieldError('buildingIds')}</p>
              )}
            </fieldset>
          )}
          {role === 'admin' && (
            <p className="rounded-xl bg-hold-soft px-3.5 py-2.5 text-sm text-hold-text">
              Admins see every building and every person, and can add or suspend accounts. Invite
              only people who run the organisation.
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" busy={create.isPending} disabled={!ready}>
              Create invite
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** Units grouped by building name, keeping the server's order. */
function byBuilding<T extends { building: { name: string } }>(list: T[]) {
  const groups = new Map<string, T[]>();
  for (const u of list) groups.set(u.building.name, [...(groups.get(u.building.name) ?? []), u]);
  return [...groups.entries()];
}

/** A checkbox per building, as chips. */
export function BuildingChecks({
  buildings,
  selected,
  onChange,
}: {
  buildings: { id: string; name: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {buildings.map((b) => {
        const on = selected.includes(b.id);
        return (
          <label
            key={b.id}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand ${
              on
                ? 'border-brand bg-brand-soft text-brand-text'
                : 'border-line text-muted hover:border-faint hover:text-ink'
            }`}
          >
            <input
              type="checkbox"
              checked={on}
              onChange={() =>
                onChange(on ? selected.filter((id) => id !== b.id) : [...selected, b.id])
              }
              className="sr-only"
            />
            {on && <Check className="size-3.5" aria-hidden />}
            {b.name}
          </label>
        );
      })}
    </div>
  );
}

function Field(props: {
  label: string;
  id: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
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
        autoComplete="off"
        onChange={(e) => props.onChange(e.target.value)}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? `${props.id}-error` : undefined}
        className={`${inputClass} mt-1.5`}
      />
      {props.error && (
        <p id={`${props.id}-error`} className="mt-1 text-xs text-alarm-text">
          {props.error}
        </p>
      )}
    </div>
  );
}
