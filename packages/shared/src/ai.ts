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
