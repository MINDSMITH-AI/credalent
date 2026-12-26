import { describe, expect, it } from 'vitest';
import { hasColumns } from './columns.ts';
import type { TextBox } from './readDocument.ts';

const box = (x0: number, x1: number, y0: number, t = 'line'): TextBox => ({ x0, x1, y0, y1: y0 + 10, text: t });
const page = (boxes: TextBox[]) => ({ width: 600, height: 800, boxes });

describe('the column check (AIV-P3-010)', () => {
  it('finds a gutter between two columns, but not dates aligned on the right', () => {
    const left = [box(40, 200, 100), box(40, 180, 130), box(40, 190, 160), box(40, 150, 190)];
    const sidebar = [box(320, 500, 100), box(320, 420, 130), box(320, 470, 160), box(320, 440, 190)];
    const dates = [box(500, 560, 100), box(510, 560, 130), box(505, 559, 160)];
    expect(hasColumns(page([...left, ...sidebar]))).toBe(true);
    expect(hasColumns(page([...left, ...dates]))).toBe(false);
    expect(hasColumns(page([...left, box(40, 560, 220), ...sidebar.slice(0, 2)]))).toBe(false);
  });
});
