// @vitest-environment jsdom
import type { RequestQuestion } from '@credalent/evidence';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRequestFormController, type FormServices } from './useRequestFormController.ts';

// AIV-P2-163: one person's draft as a form. The server's checks and the audit are proven against PostgreSQL in
// tests/integration/src/request-questions.test.ts.
const REQUEST = '0190d4a2-0000-7000-8000-0000000000d1';
const services = (over: Partial<FormServices> = {}): FormServices => ({
  saveEvidenceRequestQuestions: vi.fn(async ({ questions }: { questions: unknown[] }) => ({
    ok: true as const,
    questions: questions as RequestQuestion[],
  })) as unknown as FormServices['saveEvidenceRequestQuestions'],
  saveEvidenceRequestItemWording: vi.fn(async ({ wording }: { wording: string }) => ({
    ok: true as const,
    wording: wording.trim(),
  })) as unknown as FormServices['saveEvidenceRequestItemWording'],
  saveEvidenceRequestItemAsk: vi.fn(async () => ({ ok: true as const })),
  saveEvidenceRequestFacts: vi.fn(async ({ facts }: { facts: string[] }) => ({
    ok: true as const,
    facts,
  })) as unknown as FormServices['saveEvidenceRequestFacts'],
  ...over,
});
afterEach(cleanup);

/** The controller with real fields registered, as the editor renders them (no UI library in hooks/). */
function Fields({
  services: s,
  onReady,
}: {
  services: FormServices;
  onReady: (form: ReturnType<typeof useRequestFormController>) => void;
}) {
  const form = useRequestFormController(s);
  onReady(form);
  const { register } = form.editor.form;
  return form.editor.editing ? (
    <>
      <select aria-label="Type" {...register('type')}>
        <option value="short_text">short</option>
        <option value="work_sample">work</option>
      </select>
      <select aria-label="Competency" {...register('competencyId')}>
        <option value="">none</option>
        <option value="0190d4a2-0000-7000-8000-0000000c0e01">LLM</option>
      </select>
      <input aria-label="Label" {...register('label')} />
      <textarea aria-label="Task" {...register('task')} />
    </>
  ) : null;
}

const items = [{ key: 'c1', kind: 'ask' as const, name: 'LLM evaluation', text: 'An eval.', worded: false }];

describe('useRequestFormController', () => {
  it('a work sample written in the fields is saved on the draft as the whole list, with 30 minutes by default', async () => {
    const s = services();
    let form: ReturnType<typeof useRequestFormController> | undefined;
    render(<Fields services={s} onReady={(f) => (form = f)} />);
    act(() => form?.load({ requestId: REQUEST, items, questions: [], competencies: [] }));
    act(() => form?.editor.onAdd());
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'work_sample' } });
    fireEvent.change(screen.getByLabelText('Competency'), {
      target: { value: '0190d4a2-0000-7000-8000-0000000c0e01' },
    });
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Design an eval for a merchant assistant' } });
    fireEvent.change(screen.getByLabelText('Task'), { target: { value: 'Write the first ten cases.' } });
    await act(async () => form?.editor.form.onSubmit());
    await vi.waitFor(() => expect(form?.editor.status).toBe('saved'));
    expect(s.saveEvidenceRequestQuestions).toHaveBeenCalledWith({
      requestId: REQUEST,
      questions: [
        expect.objectContaining({
          type: 'work_sample',
          label: 'Design an eval for a merchant assistant',
          minutes: 30,
          aiPolicy: 'allowed_with_disclosure',
          options: [],
          help: null,
        }),
      ],
    });
    expect(form?.editor.editing).toBeNull();
    expect(form?.editor.questions).toHaveLength(1);
  });

  it('an empty question is refused in the form, and nothing is saved', async () => {
    const s = services();
    const { result } = renderHook(() => useRequestFormController(s));
    act(() => result.current.load({ requestId: REQUEST }));
    act(() => result.current.editor.onAdd());
    await act(async () => result.current.editor.form.onSubmit());
    await vi.waitFor(() => expect(result.current.editor.form.errors.label?.message).toBe('label_required'));
    expect(s.saveEvidenceRequestQuestions).not.toHaveBeenCalled();
  });

  it("the server's refusal is shown by its code, and the list stays as it was", async () => {
    const q = { id: crypto.randomUUID(), label: 'Q' } as RequestQuestion;
    const s = services({
      saveEvidenceRequestQuestions: vi.fn(async () => ({ ok: false as const, error: 'questions_max' as const })),
    });
    const { result } = renderHook(() => useRequestFormController(s));
    act(() => result.current.load({ requestId: REQUEST, questions: [q] }));
    await act(async () => result.current.editor.onRemove(q.id));
    expect(result.current.editor.status).toBe('questions_max');
    expect(result.current.editor.questions).toEqual([q]);
  });

  it('a reworded item is saved, and shows its new words as the candidate will see them', async () => {
    const s = services();
    const { result } = renderHook(() => useRequestFormController(s));
    act(() => result.current.load({ requestId: REQUEST, items }));
    act(() => result.current.wording.onEdit('c1', 'An eval.'));
    act(() => result.current.wording.onChange('  A link to your eval set. '));
    await act(async () => result.current.wording.onSave());
    expect(s.saveEvidenceRequestItemWording).toHaveBeenCalledWith({
      requestId: REQUEST,
      competencyId: 'c1',
      wording: '  A link to your eval set. ',
    });
    expect(result.current.items).toEqual([{ ...items[0], text: 'A link to your eval set.', worded: true }]);
    expect(result.current.wording.status).toBe('saved');
  });
});

describe('the "Practical facts" block (AIV-P2-163)', () => {
  it('each tick saves the parts chosen, in the block order; a refusal keeps what was saved', async () => {
    const saveEvidenceRequestFacts = vi.fn(async ({ facts }: { facts: string[] }) => ({ ok: true as const, facts }));
    const { result } = renderHook(() =>
      useRequestFormController(services({ saveEvidenceRequestFacts } as unknown as Partial<FormServices>)),
    );
    act(() => result.current.load({ requestId: REQUEST, facts: ['shifts'] }));
    await act(async () => result.current.facts.onToggle('notice', true));
    expect(saveEvidenceRequestFacts).toHaveBeenLastCalledWith({ requestId: REQUEST, facts: ['notice', 'shifts'] });
    expect(result.current.facts).toMatchObject({ chosen: ['notice', 'shifts'], status: 'saved' });
    saveEvidenceRequestFacts.mockResolvedValueOnce({ ok: false, error: 'alreadySent' } as never);
    await act(async () => result.current.facts.onToggle('shifts', false));
    expect(result.current.facts).toMatchObject({ chosen: ['notice', 'shifts'], status: 'alreadySent' });
  });

  // SAFETY: mutation check: returned from onToggle while a save runs -> this test failed (only salary was stored)
  it('Scenario: Two quick ticks are both kept (AIV-P1-783): shown at once, and both stored', async () => {
    let stored: string[] = [];
    const landings: (() => void)[] = [];
    const saveEvidenceRequestFacts = vi.fn(async ({ facts }: { facts: string[] }) => {
      await new Promise<void>((land) => landings.push(land));
      stored = facts;
      return { ok: true as const, facts };
    });
    const { result } = renderHook(() =>
      useRequestFormController(services({ saveEvidenceRequestFacts } as unknown as Partial<FormServices>)),
    );
    act(() => result.current.load({ requestId: REQUEST }));
    // Both in one tick, before the page draws the first.
    act(() => {
      result.current.facts.onToggle('salary', true);
      result.current.facts.onToggle('notice', true);
    });
    expect(result.current.facts).toMatchObject({ chosen: ['salary', 'notice'], status: 'saving' });
    await act(async () => landings.shift()?.());
    expect(result.current.facts.status).toBe('saving');
    await act(async () => landings.shift()?.());
    expect(stored).toEqual(['salary', 'notice']);
    expect(result.current.facts).toMatchObject({ chosen: ['salary', 'notice'], status: 'saved' });
    expect(saveEvidenceRequestFacts).toHaveBeenCalledTimes(2);
  });

  it('a save still running when another request opens touches neither its ticks nor its draft', async () => {
    const landings: (() => void)[] = [];
    const saveEvidenceRequestFacts = vi.fn(async ({ facts }: { facts: string[] }) => {
      await new Promise<void>((land) => landings.push(land));
      return { ok: true as const, facts };
    });
    const { result } = renderHook(() =>
      useRequestFormController(services({ saveEvidenceRequestFacts } as unknown as Partial<FormServices>)),
    );
    act(() => result.current.load({ requestId: REQUEST }));
    act(() => void result.current.facts.onToggle('salary', true));
    act(() => result.current.load({ requestId: 'another', facts: ['shifts'] }));
    await act(async () => landings.shift()?.());
    expect(result.current.facts).toMatchObject({ chosen: ['shifts'], status: null });
    expect(saveEvidenceRequestFacts).toHaveBeenCalledExactlyOnceWith({ requestId: REQUEST, facts: ['salary'] });
  });
});
