import { z } from 'zod';
import { AI_FEATURES, AI_PROVIDERS, CATEGORIES, URGENCIES } from './enums';

const featureFlags = z.object({
  triage: z.boolean(),
  duplicates: z.boolean(),
  helpers: z.boolean(),
}) satisfies z.ZodType<Record<(typeof AI_FEATURES)[number], boolean>>;

// Admin settings ---------------------------------------------------------------------------

/** What the admin chooses. API keys are not here: they come from environment variables. */
export const aiSettingsBodySchema = z
  .object({
    /** null switches AI off: every feature then uses its plain fallback. */
    provider: z.enum(AI_PROVIDERS).nullable(),
    model: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[\w.:/-]+$/, 'Use the model name exactly as the provider spells it'),
    features: featureFlags,
  })
  .meta({ id: 'AiSettingsBody' });
export type AiSettingsBody = z.infer<typeof aiSettingsBodySchema>;

export const aiProviderStatusSchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  /** True when the server has what this provider needs (its key, or the local server URL). */
  configured: z.boolean(),
  /** The environment variable the server reads, so the admin knows what to set. */
  envVar: z.string(),
  /** Where the key comes from: the server's environment (wins), one an admin saved, or none. */
  keySource: z.enum(['env', 'saved']).nullable(),
  /** The last four characters of a saved key, so an admin can tell keys apart. Never more. */
  keyHint: z.string().nullable(),
  /** A saved key the server cannot decrypt any more (its AI_KEYS_SECRET changed). */
  keyUnreadable: z.boolean(),
  defaultModel: z.string(),
  suggestedModels: z.array(z.string()),
});
export type AiProviderStatus = z.infer<typeof aiProviderStatusSchema>;

export const aiUsageSchema = z.object({
  feature: z.enum(AI_FEATURES),
  calls: z.number().int(),
  failed: z.number().int(),
  avgMs: z.number().int().nullable(),
});

export const aiSettingsSchema = aiSettingsBodySchema
  .extend({
    providers: z.array(aiProviderStatusSchema),
    /** Calls in the last 7 days, per feature. */
    usage: z.array(aiUsageSchema),
    /** Whether admins can save keys here: the server needs AI_KEYS_SECRET to encrypt them. */
    keyStorage: z.boolean(),
    /** The secret is the example value from the repository, so saved keys are not really safe. */
    keyStorageWeak: z.boolean(),
    updatedAt: z.iso.datetime().nullable(),
    updatedBy: z.string().nullable(),
  })
  .meta({ id: 'AiSettings' });
export type AiSettings = z.infer<typeof aiSettingsSchema>;

export const aiTestResultSchema = z
  .object({
    ok: z.boolean(),
    ms: z.number().int(),
    /** On success: the suggestion for a sample report. */
    sample: z.string().nullable(),
    /** On failure: a short reason safe to show (never the provider's raw error). */
    error: z.string().nullable(),
  })
  .meta({ id: 'AiTestResult' });
export type AiTestResult = z.infer<typeof aiTestResultSchema>;

/** Providers that take an API key an admin can save. The local server has no key. */
export const KEYED_PROVIDERS = ['anthropic', 'openai', 'gemini'] as const;
export type KeyedProvider = (typeof KEYED_PROVIDERS)[number];

export const aiKeyBodySchema = z
  .object({
    apiKey: z
      .string()
      .trim()
      .min(20, 'This is too short to be an API key')
      .max(300, 'This is too long to be an API key')
      .regex(/^[\w.:+/=~-]+$/, 'Paste the key alone, without spaces or quotes'),
  })
  .meta({ id: 'AiKeyBody' });
export type AiKeyBody = z.infer<typeof aiKeyBodySchema>;

// Local models (Ollama) ---------------------------------------------------------------------

/** An Ollama model name such as "qwen3:4b" or "library/qwen3:4b". */
export const localModelNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(
    /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)?(:[a-zA-Z0-9][\w.-]*)?$/,
    'Use the name as Ollama lists it, for example qwen3:4b',
  );

export const LOCAL_MODEL_KINDS = [
  'chat',
  'reasoning',
  'vision',
  'tools',
  'code',
  'embedding',
] as const;
export type LocalModelKind = (typeof LOCAL_MODEL_KINDS)[number];

/** How much memory a model needs, from its size: what kind of computer runs it well. */
export const RESOURCE_TIERS = ['light', 'medium', 'heavy', 'very_heavy'] as const;
export type ResourceTier = (typeof RESOURCE_TIERS)[number];

const localModelFields = {
  name: z.string(),
  sizeBytes: z.number().int(),
  /** Billions of parameters, when known. */
  parameters: z.number().nullable(),
  contextLength: z.number().int().nullable(),
  kinds: z.array(z.enum(LOCAL_MODEL_KINDS)),
  /** Estimated memory to run it with a short context, in GB. */
  memoryGb: z.number(),
  tier: z.enum(RESOURCE_TIERS),
  /** Can answer the app's questions (an embedding-only model cannot). */
  usable: z.boolean(),
};

export const localModelSchema = z
  .object({
    ...localModelFields,
    family: z.string().nullable(),
    quantization: z.string().nullable(),
    modifiedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'LocalModel' });
export type LocalModel = z.infer<typeof localModelSchema>;

export const catalogModelSchema = z
  .object({ ...localModelFields, note: z.string(), downloaded: z.boolean() })
  .meta({ id: 'CatalogModel' });
export type CatalogModel = z.infer<typeof catalogModelSchema>;

export const modelPullSchema = z
  .object({
    model: z.string(),
    state: z.enum(['downloading', 'done', 'failed', 'cancelled']),
    /** Ollama's step, e.g. "downloading" or "verifying sha256 digest". */
    step: z.string(),
    completedBytes: z.number().int(),
    totalBytes: z.number().int(),
    error: z.string().nullable(),
    startedAt: z.iso.datetime(),
  })
  .meta({ id: 'ModelPull' });
export type ModelPull = z.infer<typeof modelPullSchema>;

export const localAiSchema = z
  .object({
    /** not_configured: no LOCAL_AI_BASE_URL. unreachable: Ollama is not installed or not running. */
    state: z.enum(['not_configured', 'unreachable', 'running']),
    version: z.string().nullable(),
    models: z.array(localModelSchema),
    catalog: z.array(catalogModelSchema),
    pull: modelPullSchema.nullable(),
  })
  .meta({ id: 'LocalAi' });
export type LocalAi = z.infer<typeof localAiSchema>;

export const pullBodySchema = z.object({ model: localModelNameSchema }).meta({ id: 'PullBody' });

/** Which features are on, for the apps to show or hide AI parts. No provider details. */
export const aiFeaturesSchema = featureFlags.meta({ id: 'AiFeatures' });
export type AiFeatures = z.infer<typeof aiFeaturesSchema>;

// Features ---------------------------------------------------------------------------------

export const triageBodySchema = z
  .object({ description: z.string().trim().min(10).max(2000) })
  .meta({ id: 'TriageBody' });

export const triageSchema = z
  .object({
    title: z.string(),
    category: z.enum(CATEGORIES),
    urgency: z.enum(URGENCIES),
    /** `ai` from the provider, `rules` from the keyword list when AI is off or failed. */
    source: z.enum(['ai', 'rules']),
  })
  .meta({ id: 'Triage' });
export type Triage = z.infer<typeof triageSchema>;

/** `suggestion` is null when neither the AI nor the keyword list has a fair guess. */
export const triageResultSchema = z
  .object({ suggestion: triageSchema.nullable() })
  .meta({ id: 'TriageResult' });
export type TriageResult = z.infer<typeof triageResultSchema>;

export const duplicateHintSchema = z
  .object({
    request: z.object({ id: z.uuid(), ref: z.string(), title: z.string(), status: z.string() }),
    /** One sentence on why they look like the same problem. */
    reason: z.string(),
    source: z.enum(['ai', 'similarity']),
  })
  .meta({ id: 'DuplicateHint' });
export type DuplicateHint = z.infer<typeof duplicateHintSchema>;

export const duplicateCheckSchema = z
  .object({ hint: duplicateHintSchema.nullable() })
  .meta({ id: 'DuplicateCheck' });
export type DuplicateCheck = z.infer<typeof duplicateCheckSchema>;

export const requestSummaryTextSchema = z
  .object({ summary: z.string() })
  .meta({ id: 'RequestSummaryText' });

export const replyDraftSchema = z.object({ text: z.string() }).meta({ id: 'ReplyDraft' });
