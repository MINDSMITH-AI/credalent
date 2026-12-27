/** Copies an invitation's single-use link for the operator to send themselves, where Credalent sends no email (AIV-P2-202). */
export const copyLink = (link: string) => navigator.clipboard.writeText(link);
