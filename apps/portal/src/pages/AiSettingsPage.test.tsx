import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiSettingsPage } from './AiSettingsPage';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const provider = (name: string, configured: boolean, defaultModel: string, envVar: string) => ({
  provider: name,
  configured,
  envVar,
  keySource: configured && name !== 'local' ? 'env' : null,
  keyHint: null,
  keyUnreadable: false,
  defaultModel,
  suggestedModels: [defaultModel],
});

const settings = {
  provider: null,
  model: 'claude-haiku-5-5',
  features: { triage: true, duplicates: true, helpers: true },
  providers: [
    provider('anthropic', true, 'claude-haiku-5-5', 'ANTHROPIC_API_KEY'),
    provider('openai', false, 'gpt-5-mini', 'OPENAI_API_KEY'),
    provider('gemini', false, 'gemini-2.5-flash', 'GEMINI_API_KEY'),
    provider('local', true, 'llama3.2', 'LOCAL_AI_BASE_URL'),
  ],
  usage: [],
  keyStorage: true,
  keyStorageWeak: false,
  updatedAt: null,
  updatedBy: null,
};

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AiSettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AiSettingsPage', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows which providers have keys and keeps the others unselectable', async () => {
    fetchMock.mockResolvedValue(json(200, settings));
    renderPage();
    expect(await screen.findByRole('radio', { name: /Off/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Anthropic/ })).toBeEnabled();
    expect(screen.getByRole('radio', { name: /OpenAI/ })).toBeDisabled();
    expect(screen.getAllByRole('link', { name: 'Add a key first' })[0]).toHaveAttribute(
      'href',
      '/settings/keys',
    );
    expect(screen.getByText('No AI calls yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save settings' })).not.toBeInTheDocument();
  });

  it('fills in the provider default model, tests it, and saves the choice', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/admin/ai/local'))
        return json(200, {
          state: 'running',
          version: '0.40.22',
          models: [],
          catalog: [],
          pull: null,
        });
      if (url.endsWith('/admin/ai/test'))
        return json(200, {
          ok: true,
          ms: 840,
          sample: 'Ceiling leak · Plumbing · high',
          error: null,
        });
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body));
        return json(200, {
          ...settings,
          ...body,
          updatedAt: new Date().toISOString(),
          updatedBy: 'Asha Rao',
        });
      }
      return json(200, settings);
    });
    renderPage();
    fireEvent.click(await screen.findByRole('radio', { name: /Local model/ }));
    expect(screen.getByLabelText('Model')).toHaveValue('llama3.2');

    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText(/Answered in 0.8 s: Ceiling leak/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: /Staff helpers/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/v1/admin/ai',
        expect.objectContaining({ method: 'PUT' }),
      ),
    );
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({
      provider: 'local',
      model: 'llama3.2',
      features: { triage: true, duplicates: true, helpers: false },
    });
    expect(await screen.findByText(/Last changed by Asha Rao/)).toBeInTheDocument();
  });

  it('lists what is unsaved and puts it back on Discard', async () => {
    fetchMock.mockResolvedValue(json(200, settings));
    renderPage();
    fireEvent.click(await screen.findByRole('radio', { name: /Anthropic/ }));
    fireEvent.click(screen.getByRole('switch', { name: /Duplicate check/ }));
    expect(screen.getByText('Unsaved: provider, duplicate check')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByRole('radio', { name: /Off/ })).toBeChecked();
    expect(screen.getByRole('switch', { name: /Duplicate check/ })).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Save settings' })).not.toBeInTheDocument();
  });

  it('sums the week into a status line', async () => {
    fetchMock.mockResolvedValue(
      json(200, {
        ...settings,
        provider: 'local',
        model: 'llama3.2',
        usage: [
          { feature: 'triage', calls: 3, failed: 1, avgMs: 1000 },
          { feature: 'helpers', calls: 1, failed: 0, avgMs: 5000 },
        ],
      }),
    );
    renderPage();
    expect(await screen.findByText('On · Local model')).toBeInTheDocument();
    expect(screen.getByText('1 failed, fell back to rules')).toBeInTheDocument();
    expect(screen.getByText('2.0 s')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'AI calls in the last 7 days' })).toBeInTheDocument();
  });

  it('shows a failed test without saving anything', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).endsWith('/test')
        ? json(200, { ok: false, ms: 300, sample: null, error: 'No usable answer.' })
        : json(200, settings),
    );
    renderPage();
    fireEvent.click(await screen.findByRole('radio', { name: /Anthropic/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('No usable answer.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  });

  it('offers a retry when the settings cannot load', async () => {
    fetchMock.mockResolvedValue(
      json(500, {
        type: 'about:blank',
        title: 'Error',
        status: 500,
        code: 'x',
        detail: 'Server error',
      }),
    );
    renderPage();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
