// Fixture: another server file deciding a request through the web app's handle, with no rights stated.
declare const getApprovals: () => { refuse(input: unknown): Promise<void> };
export const refuse = (requestId: string) => getApprovals().refuse({ actorId: 'someone', requestId });
