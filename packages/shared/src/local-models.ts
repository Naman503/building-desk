import type { LocalModelKind, ResourceTier } from './ai';

const GB = 1_000_000_000;

/**
 * Memory a model needs to run with a short context: its weights plus room for the context
 * cache and the runtime. A rough guide for choosing, not a promise.
 */
export function memoryNeededGb(sizeBytes: number) {
  return Math.ceil(((sizeBytes / GB) * 1.2 + 0.5) * 2) / 2;
}

export function resourceTier(memoryGb: number): ResourceTier {
  if (memoryGb <= 3) return 'light';
  if (memoryGb <= 7) return 'medium';
  if (memoryGb <= 14) return 'heavy';
  return 'very_heavy';
}

export const RESOURCE_TIER_INFO: Record<ResourceTier, { label: string; machine: string }> = {
  light: { label: 'Light', machine: 'Runs on most laptops (8 GB memory)' },
  medium: { label: 'Medium', machine: 'Needs a 16 GB computer' },
  heavy: { label: 'Heavy', machine: 'Needs 32 GB of memory or a large GPU' },
  very_heavy: { label: 'Very heavy', machine: 'Needs a workstation (48 GB or more)' },
};

export const LOCAL_MODEL_KIND_LABELS: Record<LocalModelKind, string> = {
  chat: 'Chat',
  reasoning: 'Reasoning',
  vision: 'Vision',
  tools: 'Tools',
  code: 'Code',
  embedding: 'Embedding',
};

/** "8.0B" → 8, "806M" → 0.806. */
export function parseParameters(text: string | null | undefined) {
  const m = text?.trim().match(/^([\d.]+)\s*([BMK])$/i);
  if (!m?.[1] || !m[2]) return null;
  const n = Number(m[1]);
  return m[2].toUpperCase() === 'B' ? n : m[2].toUpperCase() === 'M' ? n / 1000 : n / 1_000_000;
}

/**
 * What a model is for, from Ollama's capabilities (completion, thinking, vision, tools,
 * embedding) and its name. Older Ollama versions list no capabilities: then it is chat.
 */
export function modelKinds(name: string, capabilities: string[] | undefined): LocalModelKind[] {
  const caps = new Set(capabilities ?? ['completion']);
  if (caps.has('embedding') && !caps.has('completion')) return ['embedding'];
  const kinds: LocalModelKind[] = ['chat'];
  if (caps.has('thinking')) kinds.push('reasoning');
  if (caps.has('vision')) kinds.push('vision');
  if (caps.has('tools')) kinds.push('tools');
  if (/coder|code/i.test(name)) kinds.push('code');
  return kinds;
}

/**
 * Models worth suggesting for this app's short structured answers, smallest first.
 * Sizes and context windows as listed on ollama.com/library (checked 18 Dec 2026).
 */
export const LOCAL_MODEL_CATALOG: {
  name: string;
  sizeBytes: number;
  parameters: number;
  contextLength: number;
  capabilities: string[];
  note: string;
}[] = [
  {
    name: 'gemma3:1b',
    sizeBytes: 806_000_000,
    parameters: 1,
    contextLength: 32_768,
    capabilities: ['completion'],
    note: 'Smallest that answers; categories can be rough.',
  },
  {
    name: 'llama3.2:1b',
    sizeBytes: 1300_000_000,
    parameters: 1.2,
    contextLength: 131_072,
    capabilities: ['completion', 'tools'],
    note: 'Very fast on any laptop.',
  },
  {
    name: 'qwen3:1.7b',
    sizeBytes: 1400_000_000,
    parameters: 1.7,
    contextLength: 40_960,
    capabilities: ['completion', 'tools', 'thinking'],
    note: 'Small, keeps to the answer format well.',
  },
  {
    name: 'llama3.2:3b',
    sizeBytes: 2000_000_000,
    parameters: 3.2,
    contextLength: 131_072,
    capabilities: ['completion', 'tools'],
    note: 'Good balance for older laptops.',
  },
  {
    name: 'qwen3:4b',
    sizeBytes: 2500_000_000,
    parameters: 4,
    contextLength: 262_144,
    capabilities: ['completion', 'tools', 'thinking'],
    note: 'Recommended: reliable triage on a 16 GB laptop.',
  },
  {
    name: 'phi4-mini:3.8b',
    sizeBytes: 2500_000_000,
    parameters: 3.8,
    contextLength: 131_072,
    capabilities: ['completion', 'tools'],
    note: 'Compact and steady on short tasks.',
  },
  {
    name: 'gemma3:4b',
    sizeBytes: 3400_000_000,
    parameters: 4,
    contextLength: 131_072,
    capabilities: ['completion', 'vision'],
    note: 'Also reads images.',
  },
  {
    name: 'mistral:7b',
    sizeBytes: 4400_000_000,
    parameters: 7,
    contextLength: 32_768,
    capabilities: ['completion', 'tools'],
    note: 'Well known all-rounder.',
  },
  {
    name: 'qwen2.5-coder:7b',
    sizeBytes: 4700_000_000,
    parameters: 7.6,
    contextLength: 32_768,
    capabilities: ['completion', 'tools'],
    note: 'Tuned for code; not needed for this app.',
  },
  {
    name: 'llama3.1:8b',
    sizeBytes: 4900_000_000,
    parameters: 8,
    contextLength: 131_072,
    capabilities: ['completion', 'tools'],
    note: 'Better wording for reply drafts.',
  },
  {
    name: 'qwen3:8b',
    sizeBytes: 5200_000_000,
    parameters: 8.2,
    contextLength: 40_960,
    capabilities: ['completion', 'tools', 'thinking'],
    note: 'Best quality that still fits 16 GB.',
  },
  {
    name: 'deepseek-r1:8b',
    sizeBytes: 5200_000_000,
    parameters: 8,
    contextLength: 131_072,
    capabilities: ['completion', 'tools', 'thinking'],
    note: 'Strong reasoning, slower answers.',
  },
  {
    name: 'gemma3:12b',
    sizeBytes: 8200_000_000,
    parameters: 12,
    contextLength: 131_072,
    capabilities: ['completion', 'vision'],
    note: 'High quality with images; needs 32 GB.',
  },
  {
    name: 'qwen3:14b',
    sizeBytes: 9300_000_000,
    parameters: 14.8,
    contextLength: 40_960,
    capabilities: ['completion', 'tools', 'thinking'],
    note: 'Near cloud quality on a strong machine.',
  },
  {
    name: 'gpt-oss:20b',
    sizeBytes: 14000_000_000,
    parameters: 21,
    contextLength: 131_072,
    capabilities: ['completion', 'tools', 'thinking'],
    note: 'Largest suggested; for workstations.',
  },
];
