type Draft = {text: string};
export function createCellCommit(): (
  draft: Draft | null, saved: string, write: (text: string) => Promise<void>,
  clear: (completed: Draft) => void
) => Promise<void>;
