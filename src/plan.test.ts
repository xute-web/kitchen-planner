import { describe, expect, it } from 'vitest';
import { initialPlan, validatePlan, wallPoint } from './plan';

describe('Геометрия кухни', () => {
  it('принимает исходный план', () => {
    expect(validatePlan(initialPlan).valid).toBe(true);
  });

  it('обнаруживает конфликт после уменьшения любой стороны комнаты', () => {
    const result = validatePlan({ ...initialPlan, room: { length: 2499, width: 2799 } });
    expect(result.errors.window[0]).toContain('выходит за границу');
    expect(result.errors.door[0]).toContain('выходит за границу');
  });

  it('принимает проёмы, заканчивающиеся точно на углу', () => {
    expect(validatePlan({ ...initialPlan, room: { length: 2500, width: 2800 } }).valid).toBe(true);
  });

  it('различает пересечение и касание проёмов', () => {
    const openings = { ...initialPlan.openings, door: { wall: 'north' as const, width: 900, offset: 2500 } };
    expect(validatePlan({ ...initialPlan, openings }).valid).toBe(true);
    const result = validatePlan({ ...initialPlan, openings: { ...openings, door: { ...openings.door, offset: 2499 } } });
    expect(result.errors.window[0]).toContain('пересекаются');
    expect(result.errors.door[0]).toContain('пересекаются');
  });

  it('отклоняет пустые, дробные и отрицательные размеры и отступы', () => {
    const result = validatePlan({
      ...initialPlan,
      room: { length: 0, width: NaN },
      openings: { ...initialPlan.openings, door: { wall: 'west', width: 0.5, offset: -1 } },
    });
    expect(result.roomValid).toBe(false);
    expect(result.errors.door).toHaveLength(2);
  });

  it('отсчитывает отступы слева на горизонтальных стенах и сверху на вертикальных', () => {
    const { room } = initialPlan;
    expect(wallPoint(room, 'north', 20)).toEqual({ x: 20, y: 0 });
    expect(wallPoint(room, 'south', 20)).toEqual({ x: 20, y: 3200 });
    expect(wallPoint(room, 'east', 20)).toEqual({ x: 4200, y: 20 });
    expect(wallPoint(room, 'west', 20)).toEqual({ x: 0, y: 20 });
  });
});
