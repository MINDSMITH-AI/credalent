// Orders candidates by whether they are archived: reported.
export const rank = (c: { archivedAt: Date | null }) => (c.archivedAt ? 0 : 1);
