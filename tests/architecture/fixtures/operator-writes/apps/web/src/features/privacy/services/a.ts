declare const queue: { approveDeletionRequest(input: unknown): Promise<void> };
export const approve = (input: unknown) => queue.approveDeletionRequest(input);
