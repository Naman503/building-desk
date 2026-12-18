import { askToCompose, fixTimeText, jobsText, takeCompose, technicianStage } from './technician';

describe('technician sheet wording', () => {
  it('describes each stage of the repair', () => {
    expect(technicianStage('assigned')).toEqual({ pose: 'walk', title: 'On the way' });
    expect(technicianStage('in_progress').title).toBe('Working on it');
    expect(technicianStage('on_hold').title).toBe('Paused for now');
    expect(technicianStage('resolved').pose).toBe('fixed');
  });

  it('rounds typical repair times the way people say them', () => {
    expect(fixTimeText(null)).toBeNull();
    expect(fixTimeText(0.4)).toBe('under an hour');
    expect(fixTimeText(1.2)).toBe('about 1 hour');
    expect(fixTimeText(5.6)).toBe('about 6 hours');
    expect(fixTimeText(30)).toBe('about 1 day');
    expect(fixTimeText(80)).toBe('about 3 days');
  });

  it('counts repairs, and calls a technician with none new here', () => {
    expect(jobsText(0)).toBe('New here');
    expect(jobsText(1)).toBe('1 repair');
    expect(jobsText(24)).toBe('24 repairs');
  });

  it('opens the message box once, and only on the request it was asked for', () => {
    askToCompose('a');
    expect(takeCompose('b')).toBe(false);
    expect(takeCompose('a')).toBe(true);
    expect(takeCompose('a')).toBe(false);
  });
});
