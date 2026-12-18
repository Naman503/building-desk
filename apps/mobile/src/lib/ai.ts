import type { AiFeatures, Category, Triage, TriageResult, Urgency } from '@building-desk/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from './api';
import { higherUrgency } from './params';

/** Shortest description worth sending: shorter ones rarely say enough to sort. */
export const TRIAGE_MIN_LENGTH = 20;
const TRIAGE_PAUSE_MS = 900;

/** Which AI features the admin has switched on. Rarely changes, so it is kept a while. */
export const useAiFeatures = () =>
  useQuery({
    queryKey: ['ai', 'features'],
    queryFn: () => api<AiFeatures>('/ai/features'),
    staleTime: 10 * 60_000,
  });

/** The text once the tenant has stopped typing for a moment. */
function usePaused(text: string) {
  const [paused, setPaused] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setPaused(text), TRIAGE_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return paused;
}

/**
 * A suggested title, kind and urgency for the description, when the admin has AI triage on.
 * Asked once the tenant pauses, and not at all while saving data: it is only a convenience.
 */
export function useTriage(description: string, saving: boolean) {
  const features = useAiFeatures();
  const text = usePaused(description.trim());
  const query = useQuery({
    queryKey: ['ai', 'triage', text],
    queryFn: () => api<TriageResult>('/ai/triage', { method: 'POST', body: { description: text } }),
    enabled: features.data?.triage === true && !saving && text.length >= TRIAGE_MIN_LENGTH,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  return query.data?.suggestion ?? null;
}

type Choices = { title: string; category: Category | null; urgency: Urgency };

/**
 * What using the suggestion would change. The tenant's own title stays when they wrote one,
 * and an urgency they arrived with (the emergency button) is never lowered.
 */
export function applyTriage(
  suggestion: Triage,
  current: Choices,
  arrivedUrgency: Urgency | null,
): Choices {
  return {
    title: current.title.trim() ? current.title : suggestion.title,
    category: suggestion.category,
    urgency: arrivedUrgency
      ? higherUrgency(suggestion.urgency, arrivedUrgency)
      : suggestion.urgency,
  };
}

/** True when using the suggestion would change anything, so it is worth showing. */
export function triageChanges(
  suggestion: Triage,
  current: Choices,
  arrivedUrgency: Urgency | null,
): boolean {
  const next = applyTriage(suggestion, current, arrivedUrgency);
  return (
    next.title !== current.title ||
    next.category !== current.category ||
    next.urgency !== current.urgency
  );
}
