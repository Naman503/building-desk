import {
  AI_PROVIDER_LABELS,
  type AiFeature,
  type AiProvider,
  type AiSettings,
  type AiSettingsBody,
} from '@building-desk/shared';
import { CircleCheck, CircleSlash, KeyRound, PlugZap, Sparkles, TriangleAlert } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Button, Card, EmptyState, ErrorState, inputClass, SkeletonRows } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { useAiSettings, useSaveAiSettings, useTestAi } from '../lib/queries';

const FEATURES: { key: AiFeature; title: string; detail: string }[] = [
  {
    key: 'triage',
    title: 'Report triage',
    detail:
      'Suggests a title, kind and urgency while a tenant describes a problem. Without AI, a keyword list suggests instead.',
  },
  {
    key: 'duplicates',
    title: 'Duplicate check',
    detail:
      'Picks the earlier report that is really the same problem. Without AI, only near-identical wording is flagged.',
  },
  {
    key: 'helpers',
    title: 'Staff helpers',
    detail: 'A short catch-up on any request, and a draft reply staff edit before sending.',
  },
];

const FEATURE_NAMES: Record<AiFeature, string> = {
  triage: 'Report triage',
  duplicates: 'Duplicate check',
  helpers: 'Staff helpers',
};

export function AiSettingsPage() {
  const settings = useAiSettings();
  return (
    <div className="mx-auto max-w-4xl">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">AI settings</h1>
        <p className="mt-1 text-sm text-muted">
          Choose which AI provider and model Building Desk uses, and which features are on. API keys
          stay in the server's environment and are never shown here.
        </p>
      </header>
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

function SettingsForm({ saved }: { saved: AiSettings }) {
  const [form, setForm] = useState<AiSettingsBody>({
    provider: saved.provider,
    model: saved.model,
    features: saved.features,
  });
  const save = useSaveAiSettings();
  const test = useTestAi();
  const chosen = saved.providers.find((p) => p.provider === form.provider);
  const changed =
    form.provider !== saved.provider ||
    form.model !== saved.model ||
    (Object.keys(form.features) as AiFeature[]).some((k) => form.features[k] !== saved.features[k]);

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

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(form);
  };

  return (
    <form onSubmit={submit} className="mt-6 space-y-6">
      <Card className="p-5">
        <fieldset>
          <legend className="text-sm font-semibold">Provider</legend>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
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
                      <CircleCheck className="size-3.5" aria-hidden /> Ready ({p.envVar} is set)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <KeyRound className="size-3.5" aria-hidden /> Set{' '}
                      <code className="font-mono text-xs">{p.envVar}</code> on the server first
                    </span>
                  )
                }
                icon={<PlugZap className="size-4" aria-hidden />}
                checked={form.provider === p.provider}
                disabled={!p.configured}
                onChange={() => pick(p.provider)}
              />
            ))}
          </div>
        </fieldset>

        {chosen && (
          <div className="mt-5">
            <label htmlFor="model" className="text-sm font-semibold">
              Model
            </label>
            <input
              id="model"
              list="model-suggestions"
              value={form.model}
              onChange={(e) => {
                test.reset();
                setForm((f) => ({ ...f, model: e.target.value }));
              }}
              maxLength={100}
              required
              className={`${inputClass} mt-2 font-mono`}
              aria-describedby="model-help"
            />
            <datalist id="model-suggestions">
              {chosen.suggestedModels.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <p id="model-help" className="mt-1.5 text-xs text-muted">
              Exactly as {AI_PROVIDER_LABELS[chosen.provider]} names it. Suggested:{' '}
              {chosen.suggestedModels.join(', ')}.
              {chosen.provider === 'local' &&
                ' The server URL comes from LOCAL_AI_BASE_URL, e.g. Ollama at http://localhost:11434/v1.'}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                busy={test.isPending}
                disabled={!form.model.trim()}
                onClick={() => test.mutate(form)}
              >
                Test connection
              </Button>
              {test.data && (
                <p
                  role="status"
                  className={`flex items-center gap-1.5 text-sm ${test.data.ok ? 'text-ok-text' : 'text-alarm-text'}`}
                >
                  {test.data.ok ? (
                    <CircleCheck className="size-4" aria-hidden />
                  ) : (
                    <TriangleAlert className="size-4" aria-hidden />
                  )}
                  {test.data.ok
                    ? `Answered in ${(test.data.ms / 1000).toFixed(1)} s: ${test.data.sample}`
                    : test.data.error}
                </p>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <fieldset>
          <legend className="text-sm font-semibold">Features</legend>
          <div className="mt-3 divide-y divide-line">
            {FEATURES.map((f) => (
              <label key={f.key} className="flex cursor-pointer items-start gap-3 py-3">
                <input
                  type="checkbox"
                  checked={form.features[f.key]}
                  onChange={(e) =>
                    setForm((s) => ({
                      ...s,
                      features: { ...s.features, [f.key]: e.target.checked },
                    }))
                  }
                  className="mt-1 accent-brand"
                />
                <span>
                  <span className="text-sm font-medium">{f.title}</span>
                  <span className="mt-0.5 block text-sm text-muted">{f.detail}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {form.provider === null && (
          <p className="mt-2 text-xs text-muted">These take effect once a provider is chosen.</p>
        )}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">
          {saved.updatedAt
            ? `Last changed by ${saved.updatedBy ?? 'an admin'}, ${formatDateTime(saved.updatedAt)}`
            : 'Not changed yet: AI is off.'}
        </p>
        <Button type="submit" busy={save.isPending} disabled={!changed}>
          Save settings
        </Button>
      </div>

      <Usage usage={saved.usage} />
    </form>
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
  detail: React.ReactNode;
  icon: React.ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <label
      className={`flex items-start gap-3 rounded-xl border p-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand ${
        checked ? 'border-brand bg-brand-soft' : 'border-line'
      } ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:border-faint'}`}
    >
      <input
        type="radio"
        name="provider"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="sr-only"
      />
      <span className={`mt-0.5 ${checked ? 'text-brand-text' : 'text-muted'}`}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className="mt-0.5 block text-xs text-muted">{detail}</span>
      </span>
    </label>
  );
}

function Usage({ usage }: { usage: AiSettings['usage'] }) {
  return (
    <Card className="overflow-hidden">
      <h2 className="border-b border-line px-5 py-3 text-sm font-semibold">Last 7 days</h2>
      {usage.length === 0 ? (
        <EmptyState title="No AI calls yet" icon={Sparkles}>
          Calls appear here once a provider is on and people use the features.
        </EmptyState>
      ) : (
        <table className="w-full text-left text-sm">
          <caption className="sr-only">AI calls in the last 7 days</caption>
          <thead className="bg-raise text-xs text-muted">
            <tr>
              <th className="px-5 py-2 font-medium">Feature</th>
              <th className="px-5 py-2 text-right font-medium">Calls</th>
              <th className="px-5 py-2 text-right font-medium">Failed</th>
              <th className="px-5 py-2 text-right font-medium">Average time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {usage.map((u) => (
              <tr key={u.feature}>
                <td className="px-5 py-2.5">{FEATURE_NAMES[u.feature]}</td>
                <td className="px-5 py-2.5 text-right tabular-nums">{u.calls}</td>
                <td className="px-5 py-2.5 text-right tabular-nums">{u.failed}</td>
                <td className="px-5 py-2.5 text-right tabular-nums">
                  {u.avgMs === null ? '–' : `${(u.avgMs / 1000).toFixed(1)} s`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
