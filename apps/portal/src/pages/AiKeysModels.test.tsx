import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiKeysPage } from './AiKeysPage';
import { LocalModelsPage } from './LocalModelsPage';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const status = (provider: string, over: Record<string, unknown> = {}) => ({
  provider,
  configured: false,
  envVar: `${provider.toUpperCase()}_API_KEY`,
  keySource: null,
  keyHint: null,
  keyUnreadable: false,
  defaultModel: `${provider}-small`,
  suggestedModels: [`${provider}-small`],
  ...over,
});

const settings = (providers: ReturnType<typeof status>[], keyStorage = true) => ({
  provider: null,
  model: 'x',
  features: { triage: true, duplicates: true, helpers: true },
  providers,
  usage: [],
  keyStorage,
  keyStorageWeak: false,
  updatedAt: null,
  updatedBy: null,
});

function renderPage(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const sectionOf = (heading: HTMLElement) => {
  const section = heading.closest('section');
  if (!section) throw new Error('No section around this heading');
  return section;
};

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
const bodyOf = (path: string, method: string) => {
  const call = fetchMock.mock.calls.find(
    ([input, init]) => String(input).endsWith(path) && init?.method === method,
  );
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

describe('AiKeysPage', () => {
  it('saves a key, clears the field, and checks it with the provider', async () => {
    let current = settings([
      status('anthropic', { configured: true, keySource: 'env' }),
      status('openai'),
      status('gemini', { configured: true, keySource: 'saved', keyHint: 'WXYZ' }),
      status('local', { envVar: 'LOCAL_AI_BASE_URL' }),
    ]);
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/admin/ai/keys/openai') && init?.method === 'PUT') {
        current = settings([
          ...current.providers.slice(0, 1),
          status('openai', { configured: true, keySource: 'saved', keyHint: '7890' }),
          ...current.providers.slice(2),
        ]);
        return json(200, current);
      }
      if (url.endsWith('/admin/ai/test'))
        return json(200, { ok: true, ms: 900, sample: 'ok', error: null });
      return json(200, current);
    });
    renderPage(<AiKeysPage />);
    const anthropic = sectionOf(await screen.findByRole('heading', { name: /^Anthropic/ }));
    expect(within(anthropic).getByText(/Set in the server environment/)).toBeInTheDocument();
    expect(within(anthropic).queryByRole('textbox')).not.toBeInTheDocument();
    const gemini = sectionOf(screen.getByRole('heading', { name: /Gemini/ }));
    expect(within(gemini).getByText('WXYZ')).toBeInTheDocument();
    // The local server takes no key, so it has no card here.
    expect(screen.queryByRole('heading', { name: /Local/ })).not.toBeInTheDocument();

    const field = screen.getByLabelText('OpenAI API key');
    expect(field).toHaveAttribute('type', 'password');
    fireEvent.change(field, { target: { value: 'sk-proj-abcdefghijklmnop7890' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and test' }));
    expect(await screen.findByText(/The key works/)).toBeInTheDocument();
    expect(bodyOf('/admin/ai/keys/openai', 'PUT')).toEqual({
      apiKey: 'sk-proj-abcdefghijklmnop7890',
    });
    expect(bodyOf('/admin/ai/test', 'POST')).toMatchObject({
      provider: 'openai',
      model: 'openai-small',
    });
    expect(screen.queryByDisplayValue('sk-proj-abcdefghijklmnop7890')).not.toBeInTheDocument();
  });

  it('explains when the server cannot store keys', async () => {
    fetchMock.mockResolvedValue(json(200, settings([status('openai')], false)));
    renderPage(<AiKeysPage />);
    expect(await screen.findByText(/Saving keys here is off/)).toBeInTheDocument();
    expect(screen.queryByLabelText('OpenAI API key')).not.toBeInTheDocument();
  });
});

const model = (name: string, memoryGb: number, tier: string, kinds: string[], extra = {}) => ({
  name,
  sizeBytes: memoryGb * 0.8e9,
  parameters: 4,
  contextLength: 32_768,
  kinds,
  memoryGb,
  tier,
  usable: !kinds.includes('embedding'),
  ...extra,
});

describe('LocalModelsPage', () => {
  const local = {
    state: 'running',
    version: '0.40.22',
    models: [
      model('qwen3:8b', 6.5, 'medium', ['chat', 'reasoning'], {
        family: 'qwen3',
        quantization: 'Q4',
        modifiedAt: null,
      }),
      model('gemma3:1b', 1.5, 'light', ['chat'], {
        family: 'gemma3',
        quantization: 'Q4',
        modifiedAt: null,
      }),
      model('nomic-embed-text', 1, 'light', ['embedding'], {
        family: null,
        quantization: null,
        modifiedAt: null,
      }),
    ],
    catalog: [
      model('gpt-oss:20b', 17.5, 'very_heavy', ['chat', 'reasoning'], {
        note: 'Big.',
        downloaded: false,
      }),
      model('qwen3:4b', 3.5, 'medium', ['chat', 'reasoning'], {
        note: 'Good start.',
        downloaded: false,
      }),
    ],
    pull: null,
  };

  it('sorts by memory, filters by use, and puts a model to use', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/admin/ai/local')) return json(200, local);
      if (url.endsWith('/admin/ai') && init?.method === 'PUT') return json(200, settings([]));
      return json(200, settings([status('local', { configured: true })]));
    });
    renderPage(<LocalModelsPage />);
    expect(await screen.findByText('Ollama 0.40.22 is running')).toBeInTheDocument();
    const downloaded = sectionOf(screen.getByRole('heading', { name: 'On this computer' }));
    const names = () =>
      within(downloaded)
        .getAllByText(/^(qwen3:8b|gemma3:1b|nomic-embed-text)$/)
        .map((e) => e.textContent);
    expect(names()).toEqual(['nomic-embed-text', 'gemma3:1b', 'qwen3:8b']);
    fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'heavy' } });
    expect(names()).toEqual(['qwen3:8b', 'gemma3:1b', 'nomic-embed-text']);
    expect(within(downloaded).getByText(/Embeddings only/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reasoning' }));
    expect(names()).toEqual(['qwen3:8b']);

    fireEvent.click(within(downloaded).getByRole('button', { name: 'Use this model' }));
    await waitFor(() =>
      expect(bodyOf('/admin/ai', 'PUT')).toMatchObject({ provider: 'local', model: 'qwen3:8b' }),
    );
  });

  it('downloads a suggested model and shows its progress', async () => {
    let pull: unknown = null;
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/admin/ai/local/pull') && init?.method === 'POST') {
        pull = {
          model: 'qwen3:4b',
          state: 'downloading',
          step: 'downloading',
          completedBytes: 1_250_000_000,
          totalBytes: 2_500_000_000,
          error: null,
          startedAt: '2026-12-18T10:00:00Z',
        };
        return json(202, { ...local, pull });
      }
      if (url.endsWith('/admin/ai/local')) return json(200, { ...local, pull });
      return json(200, settings([]));
    });
    renderPage(<LocalModelsPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Download qwen3:4b/ }));
    const bar = await screen.findByRole('progressbar', { name: 'Downloading qwen3:4b' });
    expect(bar).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByRole('button', { name: /Download gpt-oss:20b/ })).toBeDisabled();
    expect(bodyOf('/admin/ai/local/pull', 'POST')).toEqual({ model: 'qwen3:4b' });
  });

  it('says how to install Ollama when it is not running', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).endsWith('/admin/ai/local')
        ? json(200, { state: 'unreachable', version: null, models: [], catalog: [], pull: null })
        : json(200, settings([])),
    );
    renderPage(<LocalModelsPage />);
    expect(await screen.findByText('Ollama is not running')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /ollama.com\/download/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Download more' })).not.toBeInTheDocument();
  });

  it('rejects a model name Ollama would not accept', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).endsWith('/admin/ai/local') ? json(200, local) : json(200, settings([])),
    );
    renderPage(<LocalModelsPage />);
    fireEvent.change(await screen.findByLabelText(/Another model/), {
      target: { value: 'http://evil.example/model' },
    });
    expect(screen.getByText(/Use the name as Ollama lists it/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
  });
});
