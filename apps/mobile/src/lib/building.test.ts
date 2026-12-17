import { BUILDING_STYLES } from '@building-desk/shared';
import {
  buildingShape,
  flatSpot,
  isEvening,
  LIFT_TRAVEL,
  liftCar,
  MODELS,
  repairStage,
  timeOfDay,
  VIEW,
} from './building';

describe('flatSpot', () => {
  it('reads the floor and window from a flat label', () => {
    expect(flatSpot('3B')).toEqual({ floor: 3, column: 1 });
    expect(flatSpot('Flat 2A')).toEqual({ floor: 2, column: 0 });
    expect(flatSpot('101')).toEqual({ floor: 1, column: 0 });
    expect(flatSpot('204')).toEqual({ floor: 2, column: 3 });
  });

  it('wraps floors and windows onto the ones the building has', () => {
    expect(flatSpot('7C')?.floor).toBe(2);
    expect(flatSpot('5A', MODELS.lowrise)).toEqual({ floor: 2, column: 0 });
    expect(flatSpot('9D', MODELS.tower)).toEqual({ floor: 9, column: 0 });
  });

  it('gives up on labels without a number', () => {
    expect(flatSpot('Penthouse')).toBeNull();
    expect(flatSpot(undefined)).toBeNull();
  });
});

describe('buildingShape', () => {
  it.each(BUILDING_STYLES)('draws a full window grid for %s', (style) => {
    const m = MODELS[style];
    const shape = buildingShape(m, null);
    expect(shape.frontWindows).toHaveLength(m.floors * m.columns);
    expect(shape.sideWindows).toHaveLength(m.floors * m.sideColumns);
  });

  it('marks exactly the tenant’s window', () => {
    const grid = buildingShape(MODELS.block, { floor: 3, column: 1 }).frontWindows;
    expect(grid.filter((w) => w.mine)).toHaveLength(1);
    // Rows run from the ground up, four windows a row: floor 3, window 2 is index 9.
    expect(grid.findIndex((w) => w.mine)).toBe(9);
  });

  it.each(BUILDING_STYLES)('keeps every window of %s inside the drawing', (style) => {
    const shape = buildingShape(MODELS[style], null);
    for (const w of [...shape.frontWindows, ...shape.sideWindows]) {
      for (const pair of w.points.split(' ')) {
        const [x, y] = pair.split(',').map(Number);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(VIEW.width);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(VIEW.height);
      }
    }
  });

  it('gives the glass tower no lift shaft', () => {
    expect(buildingShape(MODELS.tower, null).shaft).toBeNull();
    expect(buildingShape(MODELS.block, null).shaft).not.toBeNull();
  });
});

describe('liftCar', () => {
  it('moves up the wall as the height grows', () => {
    const g = buildingShape(MODELS.block, null).lift;
    const firstY = (d: string) => Number(d.slice(1).split(' ')[0]?.split(',')[1]);
    expect(firstY(liftCar(LIFT_TRAVEL.to, g))).toBeLessThan(firstY(liftCar(LIFT_TRAVEL.from, g)));
  });
});

describe('timeOfDay', () => {
  it('follows the clock in light mode', () => {
    expect(timeOfDay(new Date('2026-12-17T06:30:00'), false)).toBe('sunrise');
    expect(timeOfDay(new Date('2026-12-17T13:00:00'), false)).toBe('day');
    expect(timeOfDay(new Date('2026-12-17T19:00:00'), false)).toBe('dusk');
    expect(timeOfDay(new Date('2026-12-17T21:00:00'), false)).toBe('night');
    expect(timeOfDay(new Date('2026-12-17T05:30:00'), false)).toBe('night');
  });

  it('is always night in dark mode', () => {
    expect(timeOfDay(new Date('2026-12-17T13:00:00'), true)).toBe('night');
  });

  it('lights windows in the evening only', () => {
    expect(isEvening('dusk')).toBe(true);
    expect(isEvening('sunrise')).toBe(false);
  });
});

describe('repairStage', () => {
  it('follows the four steps of the progress bar', () => {
    expect(repairStage('open')).toBe('reported');
    expect(repairStage('assigned')).toBe('coming');
    expect(repairStage('in_progress')).toBe('working');
    expect(repairStage('on_hold')).toBe('working');
    expect(repairStage('resolved')).toBe('fixed');
    expect(repairStage('cancelled')).toBeNull();
  });
});
