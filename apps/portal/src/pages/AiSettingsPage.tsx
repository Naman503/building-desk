import {
  AI_PROVIDER_LABELS,
  type AiFeature,
  type AiProvider,
  type AiSettings,
  type AiSettingsBody,
} from '@building-desk/shared';
import {
  CircleCheck,
  CircleSlash,
  Copy,
  Cpu,
  KeyRound,
  MessageSquareText,
  Sparkles,
  TriangleAlert,
  Wand2,
} from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { SettingsHeader } from '../components/SettingsTabs';
import { Button, Card, EmptyState, ErrorState, inputClass, SkeletonRows } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { useAiSettings, useLocalAi, useSaveAiSettings, useTestAi } from '../lib/queries';

const FEATURES: {
  key: AiFeature;
  title: string;
  who: string;
  detail: string;
  without: string;
  icon: typeof Wand2;
}[] = [
  {
    key: 'triage',
    title: 'Report triage',
    who: 'Tenants',
    detail: 'Suggests a title, kind and urgency while a tenant describes the problem.',
    without: 'a keyword list suggests the kind.',
    icon: Wand2,
  },
  {
    key: 'duplicates',
    title: 'Duplicate check',
    who: 'Managers',
    detail: 'Points at the earlier report that is really the same problem.',
    without: 'only near-identical wording is flagged.',
    icon: Copy,
  },
  {
    key: 'helpers',
    title: 'Staff helpers',
    who: 'Managers and technicians',
    detail: 'A short catch-up on any request, and a reply draft staff edit before sending.',
    without: 'the catch-up and draft buttons are hidden.',
    icon: MessageSquareText,
  },
];

const FEATURE_NAMES: Record<AiFeature, string> = {
  triage: 'Report triage',
  duplicates: 'Duplicate check',
  helpers: 'Staff helpers',
};

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export function AiSettingsPage() {
  const settings = useAiSettings();
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader description="Pick who answers, which features use it, and see how it is doing. Keys are added under API keys; local models under Local models." />
      {settings.isPending ? (
        <Card className="mt-6">
          <SkeletonRows rows={4} label="Loading AI settings" />
        </Card>
      ) : settings.isError ? (
        <Card className="mt-6">
          <ErrorState message={settings.error.message} onRetry={() => settings.refetch()} />
        </Card>
      ) : (
        // Re-mounted after each save, so the form starts from what the server stored.
        <SettingsForm key={settings.data.updatedAt ?? 'new'} saved={settings.data} />
      )}
    </div>
  );
}

function Section({
  step,
  title,
  hint,
  children,
}: {
  step?: number;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  const id = `section-${title.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <Card className="p-5 sm:p-6">
      <section aria-labelledby={id}>
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          {step ? (
            <span className="rounded-md bg-brand-soft px-1.5 py-0.5 font-mono text-xs text-brand-text">
              {step}
            </span>
          ) : null}
          <h2 id={id} className="text-base font-semibold">
            {title}
          </h2>
          {hint ? <span className="text-sm text-muted">{hint}</span> : null}
        </div>
        {children}
      </section>
    </Card>
  );
}

function SettingsForm({ saved }: { saved: AiSettings }) {
  const initial: AiSettingsBody = {
    provider: saved.provider,
    model: saved.model,
    features: saved.features,
  };
  const [form, setForm] = useState<AiSettingsBody>(initial);
  const save = useSaveAiSettings();
  const test = useTestAi();
  const chosen = saved.providers.find((p) => p.provider === form.provider);
  const local = useLocalAi(form.provider === 'local');
  const downloaded = local.data?.models.filter((m) => m.usable).map((m) => m.name);
  const suggestions =
    chosen?.provider === 'local' && downloaded?.length
      ? downloaded
      : (chosen?.suggestedModels ?? []);

  const changes = [
    form.provider !== saved.provider && 'provider',
    form.provider !== null && form.model !== saved.model && 'model',
    ...(Object.keys(form.features) as AiFeature[])
      .filter((k) => form.features[k] !== saved.features[k])
      .map((k) => FEATURE_NAMES[k].toLowerCase()),
  ].filter((c): c is string => Boolean(c));
  const changed = changes.length > 0;

  const pick = (provider: AiProvider | null) => {
    const info = saved.providers.find((p) => p.provider === provider);
    test.reset();
    setForm((f) => ({
      ...f,
      provider,
      // A model name only means something to its own provider.
      model: provider === saved.provider ? saved.model : (info?.defaultModel ?? f.model),
    }));
  };
  const setModel = (model: string) => {
    test.reset();
    setForm((f) => ({ ...f, model }));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(form);
  };

  return (
    <form onSubmit={submit} className="mt-6 space-y-5">
      <Status saved={saved} />

      <Section
        step={1}
        title="Who answers"
        hint="Only providers set up on the server can be picked."
      >
        <fieldset className="mt-4">
          <legend className="sr-only">Provider</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <ProviderOption
              label="Off"
              detail="No AI. Every feature uses its plain fallback."
              icon={<CircleSlash className="size-4" aria-hidden />}
              checked={form.provider === null}
              onChange={() => pick(null)}
            />
            {saved.providers.map((p) => (
              <ProviderOption
                key={p.provider}
                label={AI_PROVIDER_LABELS[p.provider]}
                detail={
                  p.configured ? (
                    <span className="inline-flex items-center gap-1 text-ok-text">
                      <CircleCheck className="size-3.5" aria-hidden />
                      {p.provider === 'local'
                        ? 'Ready: local server set'
                        : p.keySource === 'saved'
                          ? `Ready: saved key …${p.keyHint}`
                          : 'Ready: key from the server'}
                    </span>
                  ) : (
                    <span>
                      <KeyRound className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
                      {p.provider === 'local' ? (
                        <>
                          Set <code className="font-mono text-xs">{p.envVar}</code> on the server
                        </>
                      ) : (
                        <Link
                          to="/settings/keys"
                          className="font-medium text-brand-text hover:underline"
                        >
                          Add a key first
                        </Link>
                      )}
                    </span>
                  )
                }
                icon={
                  p.provider === 'local' ? (
                    <Cpu className="size-4" aria-hidden />
                  ) : (
                    <span className="font-display text-sm font-bold" aria-hidden>
                      {AI_PROVIDER_LABELS[p.provider].charAt(0)}
                    </span>
                  )
                }
                checked={form.provider === p.provider}
                disabled={!p.configured}
                onChange={() => pick(p.provider)}
              />
            ))}
          </div>
        </fieldset>

        {chosen && (
          <div className="mt-5 grid animate-rise gap-5 rounded-2xl border border-line bg-raise p-4 sm:p-5 md:grid-cols-2">
            <div>
              <label htmlFor="model" className="text-sm font-semibold">
                Model
              </label>
              <input
                id="model"
                list="model-suggestions"
                value={form.model}
                onChange={(e) => setModel(e.target.value)}
                maxLength={100}
                required
                className={`${inputClass} mt-2 font-mono`}
                aria-describedby="model-help"
              />
              <datalist id="model-suggestions">
                {suggestions.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {suggestions.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setModel(m)}
                    aria-pressed={form.model === m}
                    className={`rounded-full border px-2.5 py-1 font-mono text-xs transition-colors ${
                      form.model === m
                        ? 'border-brand bg-brand-soft text-brand-text'
                        : 'border-line bg-panel text-muted hover:border-faint'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <p id="model-help" className="mt-2 text-xs text-muted">
                Exactly as {AI_PROVIDER_LABELS[chosen.provider]} names it.
                {chosen.provider === 'local' && (
                  <>
                    {' '}
                    These are the models downloaded on this computer.{' '}
                    <Link
                      to="/settings/models"
                      className="font-medium text-brand-text hover:underline"
                    >
                      Compare or download models
                    </Link>
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <p className="text-sm font-semibold">Try it before saving</p>
              <p className="text-sm text-muted">
                Sends one made-up report about a ceiling leak and shows what came back.
              </p>
              <div>
                <Button
                  variant="secondary"
                  busy={test.isPending}
                  disabled={!form.model.trim()}
                  onClick={() => test.mutate(form)}
                >
                  Test connection
                </Button>
              </div>
              {test.data && (
                <p
                  role="status"
                  className={`flex animate-rise items-start gap-1.5 rounded-xl border px-3 py-2 text-sm ${
                    test.data.ok
                      ? 'border-ok-soft bg-ok-soft text-ok-text'
                      : 'border-alarm-soft bg-alarm-soft text-alarm-text'
                  }`}
                >
                  {test.data.ok ? (
                    <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                  ) : (
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  )}
                  {test.data.ok
                    ? `Answered in ${seconds(test.data.ms)}: ${test.data.sample}`
                    : test.data.error}
                </p>
              )}
            </div>
          </div>
        )}
      </Section>

      <Section
        step={2}
        title="What it helps with"
        hint="Each keeps working without AI, more simply."
      >
        <fieldset className="mt-2">
          <legend className="sr-only">Features</legend>
          <div className="divide-y divide-line">
            {FEATURES.map((f) => (
              <label
                key={f.key}
                className="flex cursor-pointer items-center gap-4 py-4 has-[:focus-visible]:rounded-xl has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-text">
                  <f.icon className="size-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-semibold">{f.title}</span>
                    <span className="text-xs text-muted">{f.who}</span>
                  </span>
                  <span className="mt-0.5 block text-sm">{f.detail}</span>
                  <span className="mt-0.5 block text-xs text-muted">Without AI: {f.without}</span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-checked={form.features[f.key]}
                  checked={form.features[f.key]}
                  onChange={(e) =>
                    setForm((s) => ({
                      ...s,
                      features: { ...s.features, [f.key]: e.target.checked },
                    }))
                  }
                  className="peer sr-only"
                />
                <span
                  aria-hidden
                  className="flex h-7 w-12 shrink-0 items-center rounded-full bg-line p-0.5 transition-colors duration-200 peer-checked:bg-brand peer-checked:[&>span]:translate-x-5"
                >
                  <span className="size-6 rounded-full bg-white shadow transition-transform duration-200 ease-[var(--ease-spring)]" />
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {form.provider === null && (
          <p className="mt-1 text-xs text-muted">These take effect once a provider is chosen.</p>
        )}
      </Section>

      <Usage usage={saved.usage} />

      <p className="text-xs text-muted">
        {saved.updatedAt
          ? `Last changed by ${saved.updatedBy ?? 'an admin'}, ${formatDateTime(saved.updatedAt)}`
          : 'Not changed yet: AI is off.'}
      </p>

      {/* Only there while something is unsaved, so it never covers the page otherwise. */}
      {changed && (
        <div className="sticky bottom-4 z-10 flex animate-rise flex-wrap items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-paper shadow-lift">
          <span className="size-2 rounded-full bg-glow" aria-hidden />
          <p className="min-w-0 flex-1 text-sm" aria-live="polite">
            Unsaved: {changes.join(', ')}
          </p>
          <button
            type="button"
            onClick={() => {
              test.reset();
              setForm(initial);
            }}
            className="rounded-lg px-3 py-2 text-sm opacity-80 hover:opacity-100"
          >
            Discard
          </button>
          <Button type="submit" busy={save.isPending}>
            Save settings
          </Button>
        </div>
      )}
    </form>
  );
}

function Status({ saved }: { saved: AiSettings }) {
  const on = saved.provider !== null;
  const calls = saved.usage.reduce((n, u) => n + u.calls, 0);
  const failed = saved.usage.reduce((n, u) => n + u.failed, 0);
  const timed = saved.usage.filter((u) => u.avgMs !== null);
  const timedCalls = timed.reduce((n, u) => n + u.calls, 0);
  const avgMs = timedCalls
    ? timed.reduce((n, u) => n + (u.avgMs ?? 0) * u.calls, 0) / timedCalls
    : null;
  return (
    <Card className="grid animate-rise gap-4 p-5 sm:grid-cols-2 sm:p-6 xl:grid-cols-4">
      <div className="flex min-w-0 items-center gap-4 sm:col-span-2">
        <span
          className={`grid size-14 shrink-0 place-items-center rounded-2xl ${on ? 'bg-ok-soft' : 'bg-sunken'}`}
          aria-hidden
        >
          <span
            className={`size-3.5 rounded-full ${on ? 'animate-pulse-soft bg-ok ring-6 ring-ok/20' : 'bg-faint'}`}
          />
        </span>
        <div className="min-w-0">
          <p className="text-sm text-muted">Right now</p>
          <p className="font-display text-2xl font-bold">
            {on && saved.provider ? `On · ${AI_PROVIDER_LABELS[saved.provider]}` : 'AI is off'}
          </p>
          <p className="text-sm text-muted">
            {on ? (
              <span className="font-mono text-xs">{saved.model}</span>
            ) : (
              'Every feature uses its plain fallback.'
            )}
          </p>
        </div>
      </div>
      <Stat label="Calls this week" value={String(calls)}>
        {calls === 0 ? (
          'None yet'
        ) : failed === 0 ? (
          <span className="text-ok-text">None failed</span>
        ) : (
          `${failed} failed, fell back to rules`
        )}
      </Stat>
      <Stat label="Typical answer" value={avgMs === null ? '–' : seconds(avgMs)}>
        Averaged over this week's calls
      </Stat>
    </Card>
  );
}

function Stat({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <div className="rounded-xl bg-raise px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted">{children}</p>
    </div>
  );
}

function ProviderOption({
  label,
  detail,
  icon,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  detail: ReactNode;
  icon: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <label
      className={`flex min-h-28 flex-col gap-2.5 rounded-2xl border-[1.5px] p-3.5 transition-[border-color,background-color,transform] duration-150 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand ${
        checked ? 'border-brand bg-brand-soft/60' : 'border-line bg-panel'
      } ${disabled ? 'cursor-not-allowed opacity-65' : 'cursor-pointer hover:-translate-y-0.5 hover:border-faint'}`}
    >
      <input
        type="radio"
        name="provider"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="sr-only"
      />
      <span className="flex items-center justify-between">
        <span
          className={`grid size-9 place-items-center rounded-xl ${checked ? 'bg-brand text-brand-ink' : 'bg-sunken text-muted'}`}
        >
          {icon}
        </span>
        <span
          className={`grid size-[18px] place-items-center rounded-full border-2 ${checked ? 'border-brand' : 'border-line'}`}
          aria-hidden
        >
          <span className={`size-2 rounded-full ${checked ? 'bg-brand' : ''}`} />
        </span>
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="mt-0.5 block text-xs text-muted">{detail}</span>
      </span>
    </label>
  );
}

function Usage({ usage }: { usage: AiSettings['usage'] }) {
  const most = Math.max(1, ...usage.map((u) => u.calls));
  return (
    <Section title="Last 7 days">
      {usage.length === 0 ? (
        <EmptyState title="No AI calls yet" icon={Sparkles}>
          Calls appear here once a provider is on and people use the features.
        </EmptyState>
      ) : (
        <>
          <div className="mt-2 flex gap-4 text-xs text-muted" aria-hidden>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-brand" />
              Answered
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-alarm" />
              Failed, used the fallback
            </span>
          </div>
          <ul className="mt-4 space-y-3.5" aria-hidden>
            {usage.map((u) => (
              <li
                key={u.feature}
                className="grid grid-cols-[8rem_minmax(0,1fr)_6.5rem] items-center gap-3 sm:grid-cols-[10rem_minmax(0,1fr)_7rem]"
                title={`${u.calls} calls, ${u.failed} failed`}
              >
                <span className="truncate text-sm font-medium">{FEATURE_NAMES[u.feature]}</span>
                <span className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-sunken">
                  <span
                    className="rounded-full bg-brand transition-[width] duration-500"
                    style={{ width: `${((u.calls - u.failed) / most) * 100}%` }}
                  />
                  {u.failed > 0 && (
                    <span
                      className="rounded-full bg-alarm"
                      style={{ width: `${(u.failed / most) * 100}%` }}
                    />
                  )}
                </span>
                <span className="text-right text-sm tabular-nums">
                  <span className="font-semibold">{u.calls}</span>
                  <span className="text-muted"> · {u.avgMs === null ? '–' : seconds(u.avgMs)}</span>
                </span>
              </li>
            ))}
          </ul>
          <table className="sr-only">
            <caption>AI calls in the last 7 days</caption>
            <thead>
              <tr>
                <th>Feature</th>
                <th>Calls</th>
                <th>Failed</th>
                <th>Average time</th>
              </tr>
            </thead>
            <tbody>
              {usage.map((u) => (
                <tr key={u.feature}>
                  <td>{FEATURE_NAMES[u.feature]}</td>
                  <td>{u.calls}</td>
                  <td>{u.failed}</td>
                  <td>{u.avgMs === null ? '–' : seconds(u.avgMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 text-xs text-faint">
            Prompts carry roles, never names, and no message text is kept with a call.
          </p>
        </>
      )}
    </Section>
  );
}
