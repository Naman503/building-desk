import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { AiProvider, AiProviderStatus } from '@building-desk/shared';
import OpenAI from 'openai';
import { zodResponseFormat } from 'openai/helpers/zod';
import type { z } from 'zod';
import type { Env } from '../env';
import type { AiKeyStore } from './keys';

/** One structured question for a model: instructions, the text, and the answer's shape. */
export type AiTask<T> = {
  /** Short snake_case name of the answer, required by OpenAI-style JSON schemas. */
  name: string;
  system: string;
  input: string;
  schema: z.ZodType<T>;
};

/** A provider and model ready to answer. `ask` throws when there is no usable answer. */
export type AiModel = {
  provider: AiProvider;
  model: string;
  ask<T>(task: AiTask<T>): Promise<T>;
};

/** Opens a model, or null when the server lacks what the provider needs (its key or URL). */
export type AiConnector = (provider: AiProvider, model: string) => AiModel | null;

/**
 * How long to wait for an answer of a few short JSON fields. Local models on ordinary
 * hardware are slower; their limit stays under the proxies' 60-second cut-off, so the caller
 * always gets a clear answer rather than a gateway timeout.
 */
export const TIMEOUT_MS: Record<AiProvider, number> = {
  anthropic: 20_000,
  openai: 20_000,
  gemini: 20_000,
  local: 45_000,
};

/** Why a call failed, in words safe to show an admin: never the provider's own message. */
export function failureReason(err: unknown, provider: AiProvider): string {
  const e = err as { name?: string; status?: number; constructor?: { name?: string } };
  const kind = `${e.constructor?.name ?? ''} ${e.name ?? ''}`;
  if (/Timeout/i.test(kind)) {
    return `The model did not answer within ${TIMEOUT_MS[provider] / 1000} seconds.`;
  }
  if (/Connection/i.test(kind))
    return 'Could not reach the provider. Check the address and network.';
  if (e.status === 401 || e.status === 403) return 'The provider refused the API key.';
  if (e.status === 404) return 'The provider does not know this model name.';
  if (e.status === 429) return 'The provider is rate limiting this key. Try again shortly.';
  if (/ZodError|SyntaxError/.test(kind) || /No usable answer|Empty answer/.test(String(err))) {
    return 'The model answered, but not in the expected format. Try a more capable model.';
  }
  return 'No usable answer. Check the model name and the key.';
}

const INFO: Record<
  AiProvider,
  { envVar: keyof Env; defaultModel: string; suggestedModels: string[] }
> = {
  anthropic: {
    envVar: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-haiku-5-5',
    suggestedModels: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
  },
  openai: {
    envVar: 'OPENAI_API_KEY',
    defaultModel: 'gpt-5-mini',
    suggestedModels: ['gpt-5-mini', 'gpt-5'],
  },
  gemini: {
    envVar: 'GEMINI_API_KEY',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  },
  local: {
    envVar: 'LOCAL_AI_BASE_URL',
    defaultModel: 'llama3.2',
    suggestedModels: ['llama3.2', 'qwen2.5', 'mistral'],
  },
};

/** Which providers this server can use, for the admin page. Never includes the keys. */
export function providerStatuses(env: Env, keys: AiKeyStore): AiProviderStatus[] {
  return (Object.keys(INFO) as AiProvider[]).map((provider) => {
    const fromEnv = Boolean(env[INFO[provider].envVar]);
    const saved = provider === 'local' ? null : keys.info(provider);
    const usableSaved = Boolean(saved && !saved.unreadable);
    return {
      provider,
      configured: fromEnv || usableSaved,
      envVar: INFO[provider].envVar,
      keySource: fromEnv ? 'env' : saved ? 'saved' : null,
      keyHint: !fromEnv && saved ? saved.last4 : null,
      keyUnreadable: !fromEnv && Boolean(saved?.unreadable),
      defaultModel: INFO[provider].defaultModel,
      suggestedModels: INFO[provider].suggestedModels,
    };
  });
}

function claude(apiKey: string, model: string): AiModel {
  const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS.anthropic, maxRetries: 1 });
  return {
    provider: 'anthropic',
    model,
    async ask(task) {
      const response = await client.messages.parse({
        model,
        max_tokens: 4000,
        system: task.system,
        messages: [{ role: 'user', content: task.input }],
        output_config: { format: zodOutputFormat(task.schema) },
      });
      if (response.stop_reason === 'refusal' || !response.parsed_output) {
        throw new Error(`No usable answer (stop reason ${response.stop_reason})`);
      }
      return response.parsed_output;
    },
  };
}

/** OpenAI, Gemini's OpenAI-compatible endpoint, and local servers such as Ollama. */
function openAiCompatible(
  provider: AiProvider,
  model: string,
  options: { apiKey: string; baseURL?: string },
): AiModel {
  const local = provider === 'local';
  // Retrying a slow local model only doubles the wait.
  const client = new OpenAI({
    ...options,
    timeout: TIMEOUT_MS[provider],
    maxRetries: local ? 0 : 1,
  });
  return {
    provider,
    model,
    async ask(task) {
      const completion = await client.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: task.system },
          { role: 'user', content: task.input },
        ],
        response_format: zodResponseFormat(task.schema, task.name),
        // Local reasoning models think for a minute before a three-field answer; with thinking
        // off they give the same answer in seconds (measured: 64 s against 2 s on a 9B model).
        // Servers without reasoning ignore it.
        ...(local ? { reasoning_effort: 'none' as const } : {}),
      });
      const content = completion.choices[0]?.message.content;
      if (!content) throw new Error('Empty answer');
      // Validated here too: local models do not always keep to the schema.
      return task.schema.parse(JSON.parse(content));
    },
  };
}

/** Opens providers with the environment's key, or else the key an admin saved. */
export function createConnector(env: Env, keys: AiKeyStore): AiConnector {
  return (provider, model) => {
    switch (provider) {
      case 'anthropic': {
        const apiKey = env.ANTHROPIC_API_KEY ?? keys.get('anthropic');
        return apiKey ? claude(apiKey, model) : null;
      }
      case 'openai': {
        const apiKey = env.OPENAI_API_KEY ?? keys.get('openai');
        return apiKey ? openAiCompatible(provider, model, { apiKey }) : null;
      }
      case 'gemini': {
        const apiKey = env.GEMINI_API_KEY ?? keys.get('gemini');
        return apiKey
          ? openAiCompatible(provider, model, {
              apiKey,
              baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
            })
          : null;
      }
      case 'local':
        return env.LOCAL_AI_BASE_URL
          ? openAiCompatible(provider, model, {
              // Most local servers ignore the key, but the client needs one.
              apiKey: env.LOCAL_AI_API_KEY ?? 'local',
              baseURL: env.LOCAL_AI_BASE_URL,
            })
          : null;
    }
  };
}
