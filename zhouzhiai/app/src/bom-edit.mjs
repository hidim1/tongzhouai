// The parent serializes writes for the entire checklist. Compare each blur with
// the last queued value for this cell, even when the server still shows an older one.
export function createCellCommit() {
  let pending = null;
  let retry = false;
  return async function commit(draft, saved, write, clear) {
    if (!draft) return;
    const text = draft.text.trim();
    if (pending?.text === text) {
      pending.draft = draft;
      return;
    }
    if (!pending && !retry && text === saved) {
      clear(draft);
      return;
    }
    const request = {text, draft};
    pending = request;
    try {
      await write(text);
    } catch {
      // The parent reports the error and blocks adoption until a successful save.
      if (pending === request) {
        pending = null;
        retry = true;
      }
      return;
    }
    if (pending !== request) return;
    pending = null;
    retry = false;
    clear(request.draft);
  };
}
