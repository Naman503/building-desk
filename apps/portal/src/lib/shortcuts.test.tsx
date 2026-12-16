import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { useShortcuts } from './shortcuts';

function Harness({ isManager = true, onPalette = () => {} }) {
  useShortcuts({ openPalette: onPalette, openHelp: () => {}, isManager });
  const location = useLocation();
  return (
    <>
      <p data-testid="path">{location.pathname}</p>
      <input aria-label="Field" />
    </>
  );
}

function setup(props: { isManager?: boolean; onPalette?: () => void } = {}) {
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="*" element={<Harness {...props} />} />
      </Routes>
    </MemoryRouter>,
  );
}

const press = (key: string, target: Element | Window = window) =>
  fireEvent.keyDown(target, { key });
const path = () => screen.getByTestId('path').textContent;

describe('useShortcuts', () => {
  it('moves between pages with G then a letter', () => {
    setup();
    press('g');
    press('r');
    expect(path()).toBe('/requests');
    press('g');
    press('b');
    expect(path()).toBe('/board');
  });

  it('forgets G after any other key', () => {
    setup();
    press('g');
    press('x');
    press('r');
    expect(path()).toBe('/');
  });

  it('ignores keys typed into a field', () => {
    setup();
    const field = screen.getByLabelText('Field');
    press('g', field);
    press('r', field);
    expect(path()).toBe('/');
  });

  it('does not offer the tenants page to technicians', () => {
    setup({ isManager: false });
    press('g');
    press('t');
    expect(path()).toBe('/');
  });

  it('opens search with / or Cmd+K', () => {
    const onPalette = vi.fn();
    setup({ onPalette });
    press('/');
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(onPalette).toHaveBeenCalledTimes(2);
  });
});
