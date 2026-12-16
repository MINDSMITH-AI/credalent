// The forms feature's public API (ADR-003): the guard every form with unsaved changes shares (AIV-P1-568).
export { LeaveDialog } from './components/LeaveDialog.tsx';
export { useLeaveGuard } from './hooks/useLeaveGuard.ts';
export { guardLeaving } from './services/leaveGuard.ts';
