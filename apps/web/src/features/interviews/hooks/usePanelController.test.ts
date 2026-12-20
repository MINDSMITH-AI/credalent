// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InterviewRow } from '../domain/interviews.ts';
import type { InterviewerOption } from '../domain/schedule.ts';
import { usePanelController } from './usePanelController.ts';

// AIV-P1-486: "Add interviewer" posts a guest who has not accepted yet by their invitation, a member by their user id.
const [LINA, INVITATION] = ['0190d4a2-0000-7000-8000-0000000011aa', '0190d4a2-0000-7000-8000-0000000011bb'];
const options: InterviewerOption[] = [
  { value: LINA, label: 'Lina Haddad', jobIds: ['j1'] },
  { value: INVITATION, label: 'Daniel Reyes', jobIds: ['j1'], pending: true },
];
const row = { id: '0190d4a2-0000-7000-9000-000000000060', jobId: 'j1' } as InterviewRow;

const add = async (value: string) => {
  const changePanel = vi.fn(async () => ({ ok: true as const }));
  const { result } = renderHook(() => usePanelController(options, { changePanel }));
  act(() => result.current.onOpen(row, 'add'));
  act(() => result.current.onInterviewerChange(value));
  act(() => result.current.onReasonChange('Client engineer on the panel'));
  await act(() => result.current.onConfirm());
  return changePanel;
};

describe('usePanelController', () => {
  // AIV-P1-E19: removing a waiting guest posts their invitation as removeInvitationId, with the reason.
  it('removes a waiting guest by invitation id', async () => {
    const changePanel = vi.fn(async () => ({ ok: true as const }));
    const { result } = renderHook(() => usePanelController(options, { changePanel }));
    act(() => result.current.onOpen(row, 'removeGuest', { invitationId: INVITATION, name: 'Daniel Reyes' }));
    expect(result.current.canConfirm).toBe(false);
    act(() => result.current.onReasonChange('Invited the wrong person'));
    expect(result.current.canConfirm).toBe(true);
    await act(() => result.current.onConfirm());
    expect(changePanel).toHaveBeenCalledWith({
      interviewId: row.id,
      removeInvitationId: INVITATION,
      reason: 'Invited the wrong person',
    });
  });

  // SAFETY: mutation check: always posted interviewerUserId -> this test failed (the invitation id sent as a user id)
  it('posts a guest not yet accepted by their invitation id', async () => {
    expect(await add(INVITATION)).toHaveBeenCalledWith({
      interviewId: row.id,
      invitationId: INVITATION,
      reason: 'Client engineer on the panel',
    });
  });

  it('posts a member by their user id', async () => {
    expect(await add(LINA)).toHaveBeenCalledWith({
      interviewId: row.id,
      interviewerUserId: LINA,
      reason: 'Client engineer on the panel',
    });
  });
});
