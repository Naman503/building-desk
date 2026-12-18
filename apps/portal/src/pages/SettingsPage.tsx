import { Building2, Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SettingsHeader } from '../components/SettingsTabs';
import { Card, ErrorState, SkeletonRows } from '../components/ui';
import { useUser } from '../lib/auth';
import { useBuildings, usePreferences, useSavePreferences } from '../lib/queries';

/** General settings for the signed-in admin. */
export function SettingsPage() {
  const user = useUser();
  const buildings = useBuildings();
  const prefs = usePreferences();
  const save = useSavePreferences();
  const saved = prefs.data?.defaultBuildingId ?? null;
  // The radio follows the keyboard at once; the choice is saved when it settles, so arrowing
  // through the list sends one save, not one per building.
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const current = chosen === undefined ? saved : chosen;
  const { mutate } = save;
  useEffect(() => {
    if (chosen === undefined || chosen === saved) return;
    const timer = setTimeout(
      () => mutate({ defaultBuildingId: chosen }, { onSettled: () => setChosen(undefined) }),
      400,
    );
    return () => clearTimeout(timer);
  }, [chosen, saved, mutate]);
  const options = [
    { id: null, name: 'Every building', hint: 'Figures for the whole organisation' },
    ...(buildings.data ?? []).map((b) => ({ id: b.id, name: b.name, hint: null })),
  ];

  return (
    <div className="mx-auto max-w-3xl">
      <SettingsHeader description="How the console opens for you, and who is signed in." />

      <Card className="mt-6 p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
          <Building2 className="size-4 text-brand-text" aria-hidden />
          Building to open first
        </h2>
        <p className="mt-1 text-sm text-muted">
          Overview and Requests open on this building. You can still switch to any building there.
          Saved to your account, so it follows you to any browser.
        </p>
        {buildings.isPending || prefs.isPending ? (
          <SkeletonRows rows={3} label="Loading buildings" />
        ) : buildings.isError || prefs.isError ? (
          <ErrorState
            message="Could not load your settings."
            onRetry={() => {
              buildings.refetch();
              prefs.refetch();
            }}
          />
        ) : (
          <fieldset className="mt-4 grid gap-2 sm:grid-cols-2">
            <legend className="sr-only">Building to open first</legend>
            {options.map((o) => {
              const selected = current === o.id;
              return (
                <label
                  key={o.id ?? 'all'}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand ${
                    selected
                      ? 'border-brand bg-brand-soft'
                      : 'border-line bg-panel hover:border-faint'
                  }`}
                >
                  <input
                    type="radio"
                    name="default-building"
                    checked={selected}
                    onChange={() => setChosen(o.id)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden
                    className={`grid size-5 shrink-0 place-items-center rounded-full border ${
                      selected ? 'border-brand bg-brand text-brand-ink' : 'border-faint'
                    }`}
                  >
                    {selected && <Check className="size-3" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{o.name}</span>
                    {o.hint && <span className="block text-xs text-muted">{o.hint}</span>}
                  </span>
                </label>
              );
            })}
          </fieldset>
        )}
      </Card>

      <Card className="mt-5 p-5">
        <h2 className="font-display text-lg font-semibold">Signed in as</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[8rem_1fr]">
          <dt className="text-muted">Name</dt>
          <dd>{user.name}</dd>
          <dt className="text-muted">Email</dt>
          <dd className="break-all">{user.email}</dd>
          <dt className="text-muted">Role</dt>
          <dd>Admin, the whole organisation</dd>
        </dl>
      </Card>
    </div>
  );
}
