// The AI package calling the helper outside its client: reported.
export const x = (ai: { assistLiveTask: () => void }) => ai.assistLiveTask();
