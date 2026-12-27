// The worker's operator emails read the news, never the log with its notes (AIV-P2-231).
export const news = () => audit.listPlatformNews(actions, since);
export const log = () => audit.listPlatformEntries({});
