import {
  type CatalogModel,
  LOCAL_MODEL_CATALOG,
  type LocalAi,
  type LocalModel,
  type ModelPull,
  memoryNeededGb,
  modelKinds,
  parseParameters,
  resourceTier,
} from '@building-desk/shared';
import { z } from 'zod';
import type { Logger } from '../lib/logger';

/** Ollama's model list (GET /api/tags). Only the fields used here; extra ones are ignored. */
const tagsSchema = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      size: z.number(),
      modified_at: z.string().optional(),
      details: z
        .object({
          family: z.string().optional(),
          parameter_size: z.string().optional(),
          quantization_level: z.string().optional(),
          context_length: z.number().optional(),
        })
        .optional(),
      capabilities: z.array(z.string()).optional(),
    }),
  ),
});

/** One line of Ollama's download progress (POST /api/pull, newline-delimited JSON). */
const pullLineSchema = z.object({
  status: z.string().optional(),
  total: z.number().optional(),
  completed: z.number().optional(),
  error: z.string().optional(),
});

function describe(
  name: string,
  sizeBytes: number,
  parameters: number | null,
  contextLength: number | null,
  capabilities: string[] | undefined,
) {
  const kinds = modelKinds(name, capabilities);
  const memoryGb = memoryNeededGb(sizeBytes);
  return {
    name,
    sizeBytes,
    parameters,
    contextLength,
    kinds,
    memoryGb,
    tier: resourceTier(memoryGb),
    usable: !kinds.includes('embedding'),
  };
}

/** How long a download may go without any progress before it is given up. */
const STALL_MS = 120_000;

/** A failed download, in words safe to show. Never Ollama's raw message. */
function pullFailure(message: string) {
  if (/not found|does not exist|manifest unknown|pull model manifest/i.test(message)) {
    return 'Ollama has no model with this name. Check the spelling on ollama.com/library.';
  }
  if (/no space|disk/i.test(message)) return 'Not enough disk space for this model.';
  if (/network|connection|timeout|dial tcp|EOF/i.test(message)) {
    return 'The download was interrupted. Check the internet connection and try again.';
  }
  return 'The download failed. Ollama’s log has the details.';
}

/**
 * The local model server (Ollama), reached only at LOCAL_AI_BASE_URL from the environment:
 * nothing a user sends decides where the API connects. One download runs at a time; its
 * progress is kept in this process.
 */
export class OllamaClient {
  private pull: (ModelPull & { abort: AbortController }) | null = null;

  constructor(
    /** Ollama's own API root, e.g. http://localhost:11434 (LOCAL_AI_BASE_URL without /v1). */
    private readonly root: string | null,
    private readonly logger: Logger,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  static fromBaseUrl(baseUrl: string | undefined, logger: Logger, fetchFn?: typeof fetch) {
    const root = baseUrl ? baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '') : null;
    return new OllamaClient(root, logger, fetchFn);
  }

  async overview(): Promise<LocalAi> {
    const pull = this.currentPull();
    if (!this.root) {
      return { state: 'not_configured', version: null, models: [], catalog: [], pull };
    }
    try {
      const [version, tags] = await Promise.all([
        this.get('/api/version', z.object({ version: z.string() })),
        this.get('/api/tags', tagsSchema),
      ]);
      const models: LocalModel[] = tags.models.map((m) => ({
        ...describe(
          m.name,
          m.size,
          parseParameters(m.details?.parameter_size),
          m.details?.context_length ?? null,
          m.capabilities,
        ),
        family: m.details?.family ?? null,
        quantization: m.details?.quantization_level ?? null,
        modifiedAt: m.modified_at ? new Date(m.modified_at).toISOString() : null,
      }));
      const have = new Set(models.map((m) => m.name));
      const catalog: CatalogModel[] = LOCAL_MODEL_CATALOG.map((c) => ({
        ...describe(c.name, c.sizeBytes, c.parameters, c.contextLength, c.capabilities),
        note: c.note,
        downloaded: have.has(c.name),
      }));
      return { state: 'running', version: version.version, models, catalog, pull };
    } catch (err) {
      this.logger.debug({ err }, 'Ollama is not reachable');
      return { state: 'unreachable', version: null, models: [], catalog: [], pull };
    }
  }

  /** Starts downloading a model. Throws when one is already downloading. */
  startPull(model: string): ModelPull {
    if (!this.root) throw new Error('No local server');
    if (this.pull?.state === 'downloading') throw new Error('busy');
    const abort = new AbortController();
    this.pull = {
      model,
      state: 'downloading',
      step: 'starting',
      completedBytes: 0,
      totalBytes: 0,
      error: null,
      startedAt: new Date().toISOString(),
      abort,
    };
    void this.runPull(this.pull);
    return this.currentPull() as ModelPull;
  }

  get downloading() {
    return this.pull?.state === 'downloading';
  }

  cancelPull() {
    if (this.pull?.state !== 'downloading') return false;
    this.pull.abort.abort();
    this.pull.state = 'cancelled';
    return true;
  }

  /** Resolves when the current download ends (for tests). */
  async settled() {
    while (this.pull?.state === 'downloading') await new Promise((r) => setTimeout(r, 10));
  }

  private currentPull(): ModelPull | null {
    if (!this.pull) return null;
    const { abort: _abort, ...pull } = this.pull;
    return pull;
  }

  private async runPull(pull: ModelPull & { abort: AbortController }) {
    // Aborts when Ollama goes quiet for too long, so a stalled download cannot block the next.
    let stalled = false;
    let idle: NodeJS.Timeout | undefined;
    const stillAlive = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        stalled = true;
        pull.abort.abort();
      }, STALL_MS);
    };
    stillAlive();
    try {
      const res = await this.fetchFn(`${this.root}/api/pull`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: pull.model, stream: true }),
        signal: pull.abort.signal,
      });
      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => '');
        throw new Error(text || `HTTP ${res.status}`);
      }
      const decoder = new TextDecoder();
      let buffer = '';
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        stillAlive();
        buffer += decoder.decode(chunk, { stream: true });
        if (buffer.length > 64_000) throw new Error('Unexpected answer from Ollama');
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const parsed = pullLineSchema.safeParse(JSON.parse(line));
          if (!parsed.success) continue;
          const p = parsed.data;
          if (p.error) throw new Error(p.error);
          if (p.status) pull.step = p.status;
          // Ollama reports each layer separately; the large weights layer dominates.
          if (p.total && p.total >= pull.totalBytes) {
            pull.totalBytes = p.total;
            pull.completedBytes = p.completed ?? 0;
          }
          if (p.status === 'success') pull.state = 'done';
        }
      }
      // Ollama ends a finished download with "success"; anything else stopped part way.
      if (pull.state === 'downloading') throw new Error('connection closed early');
    } catch (err) {
      if (pull.state === 'cancelled') return;
      pull.state = 'failed';
      pull.error = stalled
        ? 'Ollama stopped sending progress. Check its window or log, then try again.'
        : pullFailure(err instanceof Error ? err.message : String(err));
      this.logger.warn({ model: pull.model, err }, 'Model download failed');
    } finally {
      clearTimeout(idle);
    }
  }

  private async get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const res = await this.fetchFn(`${this.root}${path}`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return schema.parse(await res.json());
  }
}
