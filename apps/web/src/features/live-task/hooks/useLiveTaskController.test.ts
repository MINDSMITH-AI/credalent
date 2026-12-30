// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { revealSchema, type LiveTaskPanelData } from '../domain/liveTask.ts';

// AIV-P2-103: "Explain your own code" from the button to what the server is sent. Synthetic values only.
const [INTERVIEW, ITEM] = ['0190d4a2-0000-7000-9000-000000000060', '0190d4a2-0000-7000-9000-000000000070'];
const file = {
  itemId: ITEM,
  finding: 1,
  competencyId: 'c1',
  path: 'eval/grader.py',
  startLine: 40,
  endLine: 41,
  excerpt: 'a = 1\nb = 2',
  question: 'Why does the grader keep both?',
};
const server = vi.hoisted(() => ({
  ownCodeFiles: vi.fn(),
  sendTask: vi.fn(async (_input: unknown) => ({ tasks: [] })),
}));
vi.mock('../services/liveTasks.ts', () => server);
const { useLiveTaskController } = await import('./useLiveTaskController.ts');

const data: LiveTaskPanelData = {
  interviewId: INTERVIEW,
  canReveal: true,
  mode: 'send',
  sendTo: { tasks: 'agreed', longer: false },
  competencies: [{ competencyId: 'c1', name: 'Debugging', guideTask: null }],
  tasks: [],
};

describe('Scenario: Send a file from the candidate’s own evidence', () => {
  it('lists the files, previews the one chosen, and sends its evidence item and the question previewed, never its text', async () => {
    server.ownCodeFiles.mockResolvedValue({ files: [file] });
    const { result } = renderHook(() => useLiveTaskController(data));
    await act(() => result.current.onOwnCode());
    expect(server.ownCodeFiles).toHaveBeenCalledExactlyOnceWith(INTERVIEW);
    expect(result.current.ownCode).toEqual([file]);

    act(() => result.current.onExplain(file, 'Explain your own code'));
    expect(result.current.preview).toMatchObject({
      scenario: file.question,
      code: { path: 'eval/grader.py', startLine: 40, endLine: 41, excerpt: file.excerpt },
    });
    expect(server.sendTask).not.toHaveBeenCalled();

    await act(() => result.current.onConfirm());
    const sent = server.sendTask.mock.calls[0]?.[0];
    // As the server action takes it: a field more or fewer is refused.
    expect(revealSchema.parse(sent)).toEqual({
      interviewId: INTERVIEW,
      source: { kind: 'explain_own_code', itemId: ITEM, finding: 1, question: file.question },
      title: 'Explain your own code',
      aiPolicy: 'not_allowed',
      minutes: 5,
    });
    expect(result.current.ownCode).toBeNull();
  });
});

// AIV-P1-784, F125.
describe('Scenario: no matching live task, so the interviewer writes one', () => {
  it('starts empty on a competency of the round, and sends the words, the competency and nothing else', async () => {
    server.sendTask.mockClear();
    const planned = '0190d4a2-0000-7000-9000-0000000000c1';
    const { result } = renderHook(() =>
      useLiveTaskController({
        ...data,
        competencies: [
          { competencyId: 'c-other', name: 'Not planned', other: true, guideTask: null },
          { competencyId: 'c-first', name: 'Debugging', guideTask: null },
          { competencyId: planned, name: 'Caching', guideTask: null },
        ],
      }),
    );
    act(() => result.current.onWrite());
    expect(result.current.preview).toMatchObject({ scenario: '', source: { kind: 'own', competencyId: 'c-first' } });
    act(() => result.current.onChange({ competencyId: planned }));
    act(() => result.current.onChange({ title: 'Cache it', scenario: 'Sketch how you would cache this query.' }));
    expect(server.sendTask).not.toHaveBeenCalled();
    await act(() => result.current.onConfirm());
    expect(revealSchema.parse(server.sendTask.mock.calls[0]?.[0])).toEqual({
      interviewId: INTERVIEW,
      source: { kind: 'own', competencyId: planned, scenario: 'Sketch how you would cache this query.' },
      title: 'Cache it',
      aiPolicy: 'not_allowed',
      minutes: 10,
    });
  });
});
