// Whether a trial past its end day pauses a workspace (AIV-P5-057): only where the pilot is switched off by name, so an
// unset PILOT_MODE (the worker has none until AIV-P5-042, #1356) pauses nobody (ADR-023 point 1).
export const trials = { trialsEnd: process.env['PILOT_MODE'] === 'off' };
