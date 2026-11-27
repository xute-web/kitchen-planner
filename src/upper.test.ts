import { expect, it } from 'vitest';
import { initialPlan } from './plan';
import { defaultHeights, findUpperPosition, hoodAboveCooktop, roomHeightIssue, upperError, upperFootprint } from './upper';
import { makeModule, snapToNeighbors } from './layout';

it('validates ceiling and opening heights independently of any upper modules', () => {
  expect(roomHeightIssue(defaultHeights)).toBe('');
  expect(roomHeightIssue({ ...defaultHeights, ceiling: 2000 })).toContain('потолка');
  expect(roomHeightIssue({ ...defaultHeights, doorHeight: 2700 })).toContain('потолка');
  expect(roomHeightIssue({ ...defaultHeights, windowBase: -1 })).toContain('Проверьте');
});

it('uses adjustable cupboard dimensions for drawing and collision validation', () => {
  const cupboard = { kind: 'cupboard', wall: 'north', offset: 100, base: 1450, width: 700, height: 700, depth: 320 } as const;
  expect(upperFootprint(initialPlan, cupboard)).toMatchObject({ width: 700, height: 320 });
  expect(upperError(initialPlan, defaultHeights, cupboard, [])).toBe('');
  expect(upperError(initialPlan, defaultHeights, { ...cupboard, width: 1100 }, [])).toContain('окно');
});

it('centers the hood on a cooktop against a wall, and rejects an island', () => {
  const cooktop = { ...makeModule('hob', 500), x: 1000 };
  expect(hoodAboveCooktop(initialPlan, cooktop, 1450)).toEqual({ kind: 'hood', wall: 'north', offset: 950, base: 1450 });
  expect(hoodAboveCooktop(initialPlan, { ...cooktop, y: 500 }, 1450)).toBeNull();
  expect(hoodAboveCooktop(initialPlan, {
    ...cooktop, x: 3640, y: 1000, width: 560, height: 500, rotation: 90,
  }, 1450)).toMatchObject({ wall: 'east', offset: 950 });
});

it('suggests free space for a hood when a cupboard occupies its draft position', () => {
  const hood = { kind: 'hood', wall: 'north', offset: 0, base: 1450 } as const;
  const cupboard = { ...hood, kind: 'cupboard' as const };
  const next = findUpperPosition(initialPlan, defaultHeights, hood, [cupboard]);
  expect(next).toMatchObject({ kind: 'hood', offset: 2500, wall: 'north' });
});

it('checks openings and vertical overlap between upper units', () => {
  const unit = { kind: 'hood', wall: 'north', offset: 0, base: 1400 } as const;
  expect(upperError(initialPlan, defaultHeights, unit, [])).toBe('');
  expect(upperError(initialPlan, defaultHeights, { ...unit, offset: 1100 }, [])).toContain('окно');
  expect(upperError(initialPlan, defaultHeights, { ...unit, base: 2400 }, [])).toContain('высоте');
  expect(upperError(initialPlan, defaultHeights, unit, [{ ...unit, base: 1615 }])).toBe('');
  expect(upperError(initialPlan, defaultHeights, unit, [{ ...unit, base: 1614 }])).toContain('пересекается');
});

it('snaps a moving cabinet flush to its neighbor', () => {
  const cabinet = makeModule('cabinet');
  expect(snapToNeighbors({ ...cabinet, x: 618 }, [cabinet]).x).toBe(600);
  expect(snapToNeighbors({ ...cabinet, x: 621 }, [cabinet]).x).toBe(621);
});
