import {
  type CatalogModel,
  LOCAL_MODEL_KIND_LABELS,
  LOCAL_MODEL_KINDS,
  type LocalAi,
  type LocalModel,
  type LocalModelKind,
  localModelNameSchema,
  RESOURCE_TIER_INFO,
  RESOURCE_TIERS,
  type ResourceTier,
} from '@building-desk/shared';
import {
  CircleCheck,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  MemoryStick,
  PlugZap,
  RefreshCw,
  X,
} from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { SettingsHeader } from '../components/SettingsTabs';
import { Button, Card, EmptyState, ErrorState, inputClass, SkeletonRows } from '../components/ui';
import { formatDateTime } from '../lib/format';
import {
  useAiSettings,
  useCancelPull,
  useLocalAi,
  useSaveAiSettings,
  useStartPull,
} from '../lib/queries';

type Sort = 'light' | 'heavy' | 'name' | 'parameters' | 'context' | 'recent';
const SORTS: { value: Sort; label: string }[] = [
  { value: 'light', label: 'Lightest first' },
  { value: 'heavy', label: 'Heaviest first' },
  { value: 'parameters', label: 'Most parameters' },
  { value: 'context', label: 'Longest context' },
  { value: 'name', label: 'Name A–Z' },
  { value: 'recent', label: 'Recently downloaded' },
];

type Listed = (LocalModel | CatalogModel) & { modifiedAt?: string | null };

function sortModels<T extends Listed>(list: T[], sort: Sort) {
  const by: Record<Sort, (a: T, b: T) => number> = {
    light: (a, b) => a.memoryGb - b.memoryGb || a.name.localeCompare(b.name),
    heavy: (a, b) => b.memoryGb - a.memoryGb || a.name.localeCompare(b.name),
    name: (a, b) => a.name.localeCompare(b.name),
    parameters: (a, b) => (b.parameters ?? 0) - (a.parameters ?? 0),
    context: (a, b) => (b.contextLength ?? 0) - (a.contextLength ?? 0),
    recent: (a, b) => (b.modifiedAt ?? '').localeCompare(a.modifiedAt ?? ''),
  };
  return [...list].sort(by[sort]);
}

const TIER_TONE: Record<ResourceTier, string> = {
  light: 'bg-ok-soft text-ok-text',
  medium: 'bg-brand-soft text-brand-text',
  heavy: 'bg-hold-soft text-hold-text',
  very_heavy: 'bg-alarm-soft text-alarm-text',
};

const gb = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
const contextText = (n: number | null) =>
  n === null ? null : n >= 1000 ? `${Math.round(n / 1024)}K context` : `${n} context`;

/** Ollama on this computer: what is downloaded, what each needs, and more to download. */
export function LocalModelsPage() {
  const local = useLocalAi();
  const settings = useAiSettings();
  const [sort, setSort] = useState<Sort>('light');
  const [kind, setKind] = useState<LocalModelKind | 'all'>('all');
  const [tier, setTier] = useState<ResourceTier | 'all'>('all');
  useDownloadToasts(local.data);

  const keep = (m: Listed) =>
    (kind === 'all' || m.kinds.includes(kind)) && (tier === 'all' || m.tier === tier);

  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader description="Run AI on this computer with Ollama: no key, and reports never leave the building's network. Compare what each model needs, download one, and use it." />
      {local.isPending ? (
        <Card className="mt-6">
          <SkeletonRows rows={4} label="Checking for Ollama" />
        </Card>
      ) : local.isError ? (
        <Card className="mt-6">
          <ErrorState message={local.error.message} onRetry={() => local.refetch()} />
        </Card>
      ) : (
        <div className="mt-6 space-y-5">
          <ServerStatus
            local={local.data}
            refreshing={local.isFetching}
            onRefresh={() => local.refetch()}
          />
          {local.data.pull && <PullProgress local={local.data} />}
          {local.data.state === 'running' && (
            <>
              <Controls
                sort={sort}
                setSort={setSort}
                kind={kind}
                setKind={setKind}
                tier={tier}
                setTier={setTier}
              />
              <Downloaded
                models={sortModels(local.data.models.filter(keep), sort)}
                total={local.data.models.length}
                current={settings.data?.provider === 'local' ? settings.data.model : null}
              />
              <Catalog
                models={sortModels(local.data.catalog.filter(keep), sort)}
                busy={local.data.pull?.state === 'downloading'}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** A toast when a download ends, once per download. */
function useDownloadToasts(local: LocalAi | undefined) {
  const last = useRef<string | null>(null);
  const pull = local?.pull;
  useEffect(() => {
    if (!pull) return;
    const id = `${pull.model}@${pull.startedAt}:${pull.state}`;
    if (last.current === null) {
      last.current = id;
      return;
    }
    if (id === last.current) return;
    last.current = id;
    if (pull.state === 'done') toast.success(`${pull.model} is downloaded and ready to use`);
    if (pull.state === 'failed') toast.error(pull.error ?? 'The download failed');
  }, [pull]);
}

function ServerStatus({
  local,
  refreshing,
  onRefresh,
}: {
  local: LocalAi;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const running = local.state === 'running';
  return (
    <Card className="flex flex-wrap items-start gap-4 p-5">
      <span
        className={`grid size-11 shrink-0 place-items-center rounded-xl ${
          running ? 'bg-ok-soft text-ok-text' : 'bg-hold-soft text-hold-text'
        }`}
      >
        {running ? (
          <Cpu className="size-5" aria-hidden />
        ) : (
          <PlugZap className="size-5" aria-hidden />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold">
          {running
            ? `Ollama ${local.version} is running`
            : local.state === 'unreachable'
              ? 'Ollama is not running'
              : 'No local model server is set up'}
        </h2>
        {running ? (
          <p className="mt-0.5 text-sm text-muted">
            {local.models.length === 1
              ? '1 model downloaded.'
              : `${local.models.length} models downloaded.`}{' '}
            Memory needs are estimates from each model&apos;s size.
          </p>
        ) : local.state === 'unreachable' ? (
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted">
            <li>
              Install it from{' '}
              <a
                href="https://ollama.com/download"
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-0.5 font-medium text-brand-text hover:underline"
              >
                ollama.com/download <ExternalLink className="size-3" aria-hidden />
              </a>{' '}
              (Mac, Windows or Linux).
            </li>
            <li>
              Open the Ollama app, or run <code className="font-mono text-xs">ollama serve</code>.
            </li>
            <li>Check again here. Then download a model below.</li>
          </ol>
        ) : (
          <p className="mt-0.5 text-sm text-muted">
            Set <code className="font-mono text-xs">LOCAL_AI_BASE_URL</code> on the server, for
            example <code className="font-mono text-xs">http://localhost:11434/v1</code> (with
            Docker: <code className="font-mono text-xs">http://host.docker.internal:11434/v1</code>
            ), then restart the API.
          </p>
        )}
      </div>
      <Button variant="secondary" busy={refreshing} onClick={onRefresh}>
        <RefreshCw className="size-4" aria-hidden />
        Check again
      </Button>
    </Card>
  );
}

function PullProgress({ local }: { local: LocalAi }) {
  const cancel = useCancelPull();
  const pull = local.pull;
  if (!pull || pull.state === 'cancelled') return null;
  const pct = pull.totalBytes ? Math.round((pull.completedBytes / pull.totalBytes) * 100) : 0;
  const downloading = pull.state === 'downloading';
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-3">
        <Download className="size-5 text-brand-text" aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-mono font-medium">{pull.model}</span>{' '}
          {downloading
            ? `· ${pull.step}`
            : pull.state === 'done'
              ? '· downloaded'
              : `· ${pull.error ?? 'failed'}`}
        </p>
        {downloading && (
          <Button variant="quiet" busy={cancel.isPending} onClick={() => cancel.mutate()}>
            <X className="size-4" aria-hidden />
            Stop
          </Button>
        )}
      </div>
      {downloading && (
        <>
          <div
            role="progressbar"
            aria-label={`Downloading ${pull.model}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            className="mt-3 h-2 overflow-hidden rounded-full bg-sunken"
          >
            <div
              className="h-full rounded-full bg-brand transition-[width] duration-700"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-muted">
            {pull.totalBytes
              ? `${gb(pull.completedBytes)} of ${gb(pull.totalBytes)} · ${pct}%`
              : 'Starting…'}
          </p>
        </>
      )}
    </Card>
  );
}

function Controls(props: {
  sort: Sort;
  setSort: (s: Sort) => void;
  kind: LocalModelKind | 'all';
  setKind: (k: LocalModelKind | 'all') => void;
  tier: ResourceTier | 'all';
  setTier: (t: ResourceTier | 'all') => void;
}) {
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs transition-colors ${
      active
        ? 'border-brand bg-brand-soft font-medium text-brand-text'
        : 'border-line bg-panel text-muted hover:border-faint hover:text-ink'
    }`;
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
      <div className="space-y-2">
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">What it is for</legend>
          {(['all', ...LOCAL_MODEL_KINDS] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={props.kind === k}
              onClick={() => props.setKind(k)}
              className={chip(props.kind === k)}
            >
              {k === 'all' ? 'Any use' : LOCAL_MODEL_KIND_LABELS[k]}
            </button>
          ))}
        </fieldset>
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Memory needed</legend>
          {(['all', ...RESOURCE_TIERS] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={props.tier === t}
              onClick={() => props.setTier(t)}
              className={chip(props.tier === t)}
            >
              {t === 'all' ? 'Any size' : RESOURCE_TIER_INFO[t].label}
            </button>
          ))}
        </fieldset>
      </div>
      <label className="flex items-center gap-2 text-sm text-muted">
        Sort
        <select
          value={props.sort}
          onChange={(e) => props.setSort(e.target.value as Sort)}
          className={`${inputClass} w-auto`}
        >
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function ModelFacts({ m }: { m: Listed }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
      <span
        className={`rounded-full px-2 py-0.5 font-medium ${TIER_TONE[m.tier]}`}
        title={RESOURCE_TIER_INFO[m.tier].machine}
      >
        {RESOURCE_TIER_INFO[m.tier].label}
      </span>
      <span className="inline-flex items-center gap-1">
        <MemoryStick className="size-3.5" aria-hidden />
        Needs about {m.memoryGb} GB memory
      </span>
      <span className="inline-flex items-center gap-1">
        <HardDrive className="size-3.5" aria-hidden />
        {gb(m.sizeBytes)} on disk
      </span>
      {m.parameters !== null && (
        <span>
          {m.parameters < 1 ? `${Math.round(m.parameters * 1000)}M` : `${m.parameters}B`} parameters
        </span>
      )}
      {contextText(m.contextLength) && <span>{contextText(m.contextLength)}</span>}
    </div>
  );
}

function Kinds({ kinds }: { kinds: LocalModelKind[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {kinds.map((k) => (
        <span
          key={k}
          className="rounded-md bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-muted"
        >
          {LOCAL_MODEL_KIND_LABELS[k]}
        </span>
      ))}
    </span>
  );
}

function Downloaded({
  models,
  total,
  current,
}: {
  models: LocalModel[];
  total: number;
  current: string | null;
}) {
  const settings = useAiSettings();
  const save = useSaveAiSettings();
  const use = (model: string) => {
    if (!settings.data) return;
    save.mutate({ provider: 'local', model, features: settings.data.features });
  };
  return (
    <section aria-labelledby="downloaded-title">
      <h2 id="downloaded-title" className="mb-2.5 text-sm font-semibold">
        On this computer
      </h2>
      <Card className="overflow-hidden">
        {total === 0 ? (
          <EmptyState icon={Download} title="No models downloaded yet">
            Pick one below. Lighter models answer faster; qwen3:4b is a good start.
          </EmptyState>
        ) : models.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">No downloaded model matches these filters.</p>
        ) : (
          <ul className="divide-y divide-line">
            {models.map((m) => {
              const inUse = current === m.name;
              return (
                <li key={m.name} className="flex flex-wrap items-start gap-3 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold">{m.name}</span>
                      <Kinds kinds={m.kinds} />
                      {inUse && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-0.5 text-xs font-medium text-ok-text">
                          <CircleCheck className="size-3" aria-hidden />
                          In use
                        </span>
                      )}
                    </div>
                    <ModelFacts m={m} />
                    <p className="mt-1 text-xs text-faint">
                      {[
                        m.family,
                        m.quantization,
                        m.modifiedAt && `added ${formatDateTime(m.modifiedAt)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  {m.usable ? (
                    <Button
                      variant={inUse ? 'quiet' : 'secondary'}
                      disabled={inUse || !settings.data}
                      busy={save.isPending && save.variables?.model === m.name}
                      onClick={() => use(m.name)}
                    >
                      {inUse ? 'In use' : 'Use this model'}
                    </Button>
                  ) : (
                    <span className="text-xs text-muted">Embeddings only: can&apos;t answer</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}

function Catalog({ models, busy }: { models: CatalogModel[]; busy: boolean }) {
  const start = useStartPull();
  const [custom, setCustom] = useState('');
  const customError = custom.trim()
    ? localModelNameSchema.safeParse(custom).error?.issues[0]?.message
    : undefined;
  const submitCustom = (e: FormEvent) => {
    e.preventDefault();
    if (customError || !custom.trim()) return;
    start.mutate(custom.trim(), { onSuccess: () => setCustom('') });
  };
  return (
    <section aria-labelledby="catalog-title">
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="catalog-title" className="text-sm font-semibold">
          Download more
        </h2>
        <p className="text-xs text-muted">Sizes from ollama.com/library. One download at a time.</p>
      </div>
      <Card className="overflow-hidden">
        {models.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">No suggested model matches these filters.</p>
        ) : (
          <ul className="divide-y divide-line">
            {models.map((m) => (
              <li key={m.name} className="flex flex-wrap items-start gap-3 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold">{m.name}</span>
                    <Kinds kinds={m.kinds} />
                  </div>
                  <ModelFacts m={m} />
                  <p className="mt-1 text-xs text-faint">
                    {m.note} {RESOURCE_TIER_INFO[m.tier].machine}.
                  </p>
                </div>
                {m.downloaded ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-ok-text">
                    <CircleCheck className="size-3.5" aria-hidden />
                    Downloaded
                  </span>
                ) : (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    busy={start.isPending && start.variables === m.name}
                    onClick={() => start.mutate(m.name)}
                    aria-label={`Download ${m.name}, ${gb(m.sizeBytes)}`}
                  >
                    <Download className="size-4" aria-hidden />
                    {gb(m.sizeBytes)}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <form
          onSubmit={submitCustom}
          className="border-t border-line bg-raise px-5 py-4"
          noValidate
        >
          <label htmlFor="custom-model" className="text-sm font-medium">
            Another model from the Ollama library
          </label>
          <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
            <input
              id="custom-model"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="e.g. qwen3:4b"
              spellCheck={false}
              autoComplete="off"
              aria-invalid={customError ? true : undefined}
              aria-describedby="custom-model-help"
              className={`${inputClass} font-mono`}
            />
            <Button
              type="submit"
              variant="secondary"
              disabled={busy || !custom.trim() || Boolean(customError)}
            >
              <Download className="size-4" aria-hidden />
              Download
            </Button>
          </div>
          <p
            id="custom-model-help"
            className={`mt-1.5 text-xs ${customError ? 'text-alarm-text' : 'text-muted'}`}
          >
            {customError ?? 'The exact name and tag from ollama.com/library. Check its size first.'}
          </p>
        </form>
      </Card>
    </section>
  );
}
