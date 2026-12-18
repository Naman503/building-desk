import {
  AI_PROVIDER_LABELS,
  type AiProviderStatus,
  type AiSettings,
  KEYED_PROVIDERS,
  type KeyedProvider,
} from '@building-desk/shared';
import {
  CircleCheck,
  ExternalLink,
  KeyRound,
  LockKeyhole,
  Server,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { SettingsHeader } from '../components/SettingsTabs';
import { Button, Card, ErrorState, inputClass, SkeletonRows } from '../components/ui';
import { ApiError } from '../lib/api';
import { useAiSettings, useRemoveAiKey, useSaveAiKey, useTestAi } from '../lib/queries';

const WHERE_TO_GET: Record<KeyedProvider, { url: string; label: string }> = {
  anthropic: { url: 'https://console.anthropic.com/settings/keys', label: 'Claude Console' },
  openai: { url: 'https://platform.openai.com/api-keys', label: 'OpenAI dashboard' },
  gemini: { url: 'https://aistudio.google.com/apikey', label: 'Google AI Studio' },
};

/** Admins save provider keys here; they are encrypted on the server and never shown again. */
export function AiKeysPage() {
  const settings = useAiSettings();
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader description="Keys for the cloud AI providers. Saved keys are encrypted on the server and never shown again: only their last four characters." />
      {settings.isPending ? (
        <Card className="mt-6">
          <SkeletonRows rows={3} label="Loading keys" />
        </Card>
      ) : settings.isError ? (
        <Card className="mt-6">
          <ErrorState message={settings.error.message} onRetry={() => settings.refetch()} />
        </Card>
      ) : (
        <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_20rem]">
          <div className="space-y-4">
            {!settings.data.keyStorage && (
              <p className="flex gap-2 rounded-2xl border border-hold-soft bg-hold-soft px-4 py-3 text-sm text-hold-text">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  Saving keys here is off: the server needs{' '}
                  <code className="font-mono text-xs">AI_KEYS_SECRET</code> to encrypt them. Keys
                  set in the server&apos;s environment still work.
                </span>
              </p>
            )}
            {settings.data.keyStorageWeak && (
              <p className="flex gap-2 rounded-2xl border border-hold-soft bg-hold-soft px-4 py-3 text-sm text-hold-text">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  The server encrypts keys with the demo secret from the repository. Fine for trying
                  this out; before saving a real key, set your own{' '}
                  <code className="font-mono text-xs">AI_KEYS_SECRET</code> (
                  <code className="font-mono text-xs">openssl rand -base64 48</code>) and restart.
                </span>
              </p>
            )}
            {settings.data.providers
              .filter((p): p is AiProviderStatus & { provider: KeyedProvider } =>
                (KEYED_PROVIDERS as readonly string[]).includes(p.provider),
              )
              .map((p) => (
                <ProviderKey key={p.provider} status={p} settings={settings.data} />
              ))}
          </div>
          <HowKeysAreKept />
        </div>
      )}
    </div>
  );
}

function ProviderKey({
  status: p,
  settings,
}: {
  status: AiProviderStatus & { provider: KeyedProvider };
  settings: AiSettings;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const confirmRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirmRemove) confirmRef.current?.querySelector('button')?.focus();
  }, [confirmRemove]);
  const save = useSaveAiKey();
  const remove = useRemoveAiKey();
  const test = useTestAi();
  const name = AI_PROVIDER_LABELS[p.provider];
  const inputId = `key-${p.provider}`;
  const stopEditing = () => {
    setValue('');
    save.reset();
    setEditing(false);
  };
  const fieldError =
    save.error instanceof ApiError
      ? (save.error.fieldErrors.find((f) => f.path === 'apiKey')?.message ?? save.error.message)
      : null;
  const inUse = settings.provider === p.provider;
  const canEdit = settings.keyStorage && p.keySource !== 'env';
  const showForm = canEdit && (editing || p.keySource === null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    test.reset();
    save.mutate(
      { provider: p.provider, apiKey: value },
      {
        onSuccess: () => {
          stopEditing();
          // Check the key at once with the provider's usual model, without saving any choice.
          test.mutate({ provider: p.provider, model: p.defaultModel, features: settings.features });
        },
      },
    );
  };

  return (
    <Card className="p-5">
      <section aria-labelledby={`${inputId}-title`}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft font-display text-base font-bold text-brand-text">
            {name.charAt(0)}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={`${inputId}-title`} className="text-base font-semibold">
              {name}
              {inUse && (
                <span className="ml-2 rounded-full bg-ok-soft px-2 py-0.5 text-xs font-medium text-ok-text">
                  In use
                </span>
              )}
            </h2>
            <KeyStatus status={p} />
          </div>
          {canEdit && p.keySource === 'saved' && !editing && (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Replace
              </Button>
              <Button variant="quiet" onClick={() => setConfirmRemove(true)}>
                Remove
              </Button>
            </div>
          )}
        </div>

        {confirmRemove && (
          <div
            ref={confirmRef}
            role="alertdialog"
            aria-label={`Remove the ${name} key`}
            className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-alarm-soft bg-alarm-soft/50 px-4 py-3"
          >
            <p className="min-w-0 flex-1 text-sm">
              {inUse
                ? `AI is using ${name}. Choose another provider or switch AI off first.`
                : `Remove the saved ${name} key? Features stop using ${name} until a new key is saved.`}
            </p>
            <Button variant="secondary" onClick={() => setConfirmRemove(false)}>
              Keep it
            </Button>
            {!inUse && (
              <Button
                variant="danger"
                busy={remove.isPending}
                onClick={() =>
                  remove.mutate(p.provider, { onSettled: () => setConfirmRemove(false) })
                }
              >
                Remove key
              </Button>
            )}
          </div>
        )}

        {showForm && (
          <form onSubmit={submit} className="mt-4" noValidate>
            <label htmlFor={inputId} className="text-sm font-medium">
              {p.keySource === 'saved' ? `New ${name} key` : `${name} API key`}
            </label>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <input
                id={inputId}
                type="password"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoComplete="new-password"
                spellCheck={false}
                placeholder="Paste the key"
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={`${inputId}-help`}
                className={`${inputClass} font-mono`}
              />
              <div className="flex shrink-0 gap-2">
                {editing && (
                  <Button variant="quiet" onClick={stopEditing}>
                    Cancel
                  </Button>
                )}
                <Button type="submit" busy={save.isPending} disabled={value.trim().length < 20}>
                  Save and test
                </Button>
              </div>
            </div>
            <p
              id={`${inputId}-help`}
              className={`mt-1.5 text-xs ${fieldError ? 'text-alarm-text' : 'text-muted'}`}
            >
              {fieldError ?? (
                <>
                  Create one in the{' '}
                  <a
                    href={WHERE_TO_GET[p.provider].url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-0.5 font-medium text-brand-text hover:underline"
                  >
                    {WHERE_TO_GET[p.provider].label}
                    <ExternalLink className="size-3" aria-hidden />
                  </a>
                  . It is encrypted before it is stored.
                </>
              )}
            </p>
          </form>
        )}

        {(test.isPending || test.data) && (
          <p
            role="status"
            className={`mt-3 flex items-start gap-1.5 rounded-xl px-3 py-2 text-sm ${
              test.isPending
                ? 'bg-sunken text-muted'
                : test.data?.ok
                  ? 'bg-ok-soft text-ok-text'
                  : 'bg-alarm-soft text-alarm-text'
            }`}
          >
            {test.isPending ? (
              `Checking the key with ${p.defaultModel}…`
            ) : test.data?.ok ? (
              <>
                <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                The key works: {p.defaultModel} answered in {(test.data.ms / 1000).toFixed(1)} s.
              </>
            ) : (
              <>
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                Saved, but the check failed: {test.data?.error}
              </>
            )}
          </p>
        )}
      </section>
    </Card>
  );
}

function KeyStatus({ status: p }: { status: AiProviderStatus }) {
  if (p.keySource === 'env')
    return (
      <p className="mt-0.5 flex items-center gap-1 text-sm text-ok-text">
        <Server className="size-3.5" aria-hidden />
        Set in the server environment ({p.envVar}). It wins over a key saved here.
      </p>
    );
  if (p.keyUnreadable)
    return (
      <p className="mt-0.5 flex items-center gap-1 text-sm text-alarm-text">
        <TriangleAlert className="size-3.5" aria-hidden />
        The saved key can&apos;t be read (the server secret changed). Enter it again.
      </p>
    );
  if (p.keySource === 'saved')
    return (
      <p className="mt-0.5 flex items-center gap-1 text-sm text-ok-text">
        <LockKeyhole className="size-3.5" aria-hidden />
        Saved, encrypted · ends in <span className="font-mono">{p.keyHint}</span>
      </p>
    );
  return (
    <p className="mt-0.5 flex items-center gap-1 text-sm text-muted">
      <KeyRound className="size-3.5" aria-hidden />
      No key yet
    </p>
  );
}

function HowKeysAreKept() {
  const points = [
    'Encrypted with AES-256-GCM before it reaches the database, using a secret that lives only in the server environment (AI_KEYS_SECRET).',
    'Never sent back to any browser. Pages show the last four characters only.',
    'Only admins can save or remove keys. Each change is in Activity, without the key.',
    'A key in the server environment always wins, so operators can lock it.',
    'Running locally, the portal talks to the API over plain HTTP on this computer. On a real server, serve it over HTTPS.',
  ];
  return (
    <Card className="h-fit p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="size-4 text-ok-text" aria-hidden />
        How keys are kept
      </h2>
      <ul className="mt-3 space-y-2.5 text-sm text-muted">
        {points.map((p) => (
          <li key={p} className="flex gap-2">
            <span className="mt-2 size-1 shrink-0 rounded-full bg-faint" aria-hidden />
            {p}
          </li>
        ))}
      </ul>
    </Card>
  );
}
