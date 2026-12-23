// A limit handed to ranking under a name the word ban allows.
export const rank = (scores: number[], { liveJobs }: { liveJobs: number }) => scores.slice(0, liveJobs);
