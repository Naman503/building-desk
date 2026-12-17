import {
  FLOORS,
  FRONT_COLUMNS,
  flatSpot,
  frontWindows,
  isNight,
  liftCar,
  sideWindows,
} from './building';

describe('flatSpot', () => {
  it('reads the floor and window from a flat label', () => {
    expect(flatSpot('3B')).toEqual({ floor: 3, column: 1 });
    expect(flatSpot('Flat 2A')).toEqual({ floor: 2, column: 0 });
    expect(flatSpot('101')).toEqual({ floor: 1, column: 0 });
    expect(flatSpot('204')).toEqual({ floor: 2, column: 3 });
  });

  it('wraps high floors onto the five drawn', () => {
    expect(flatSpot('7C')?.floor).toBe(2);
  });

  it('gives up on labels without a number', () => {
    expect(flatSpot('Penthouse')).toBeNull();
    expect(flatSpot(undefined)).toBeNull();
  });
});

describe('windows', () => {
  it('draws a full grid on each wall', () => {
    expect(frontWindows(null)).toHaveLength(FLOORS * FRONT_COLUMNS);
    expect(sideWindows).toHaveLength(FLOORS * 3);
  });

  it('marks exactly the tenant’s window', () => {
    const grid = frontWindows({ floor: 3, column: 1 });
    expect(grid.filter((w) => w.mine)).toHaveLength(1);
    // Rows run from the ground up, four windows a row: floor 3, window 2 is index 9.
    expect(grid.findIndex((w) => w.mine)).toBe(9);
  });

  it('keeps every window inside the drawing', () => {
    for (const w of [...frontWindows(null), ...sideWindows]) {
      for (const pair of w.points.split(' ')) {
        const [x, y] = pair.split(',').map(Number);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(340);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(210);
      }
    }
  });
});

describe('liftCar', () => {
  it('moves up the wall as the height grows', () => {
    const firstY = (d: string) => Number(d.slice(1).split(' ')[0]?.split(',')[1]);
    const lowY = firstY(liftCar(0.1));
    const highY = firstY(liftCar(0.7));
    expect(highY).toBeLessThan(lowY);
  });
});

describe('isNight', () => {
  it('follows the clock in light mode', () => {
    expect(isNight(new Date('2026-12-17T21:00:00'), false)).toBe(true);
    expect(isNight(new Date('2026-12-17T13:00:00'), false)).toBe(false);
    expect(isNight(new Date('2026-12-17T05:30:00'), false)).toBe(true);
  });

  it('is always night in dark mode', () => {
    expect(isNight(new Date('2026-12-17T13:00:00'), true)).toBe(true);
  });
});
