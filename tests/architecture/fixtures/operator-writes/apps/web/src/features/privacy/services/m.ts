declare const queue: { markDeletionRequest(input: unknown): Promise<void> };
export const mark = (input: unknown) => queue.markDeletionRequest(input);
