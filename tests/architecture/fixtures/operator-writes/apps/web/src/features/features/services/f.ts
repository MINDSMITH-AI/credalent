// A feature master write outside server/operator.ts (AIV-P5-039).
export const add = (master: { addFeature(input: unknown): Promise<void> }) => master.addFeature({});
export const edit = (master: { editFeature(input: unknown): Promise<void> }) => master.editFeature({});
