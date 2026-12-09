/** Copies a master data key (a lower-case id, never personal data) for an operator to paste elsewhere. */
export const copyKey = (key: string) => navigator.clipboard.writeText(key);
