/**
 * A runner that works on the newest value it is given. While one value is being worked on, later ones wait in a
 * single slot and replace each other, so the ones between are skipped and the last is never lost. `waiting()` tells
 * the work what is in the slot, so it can drop a result nobody wants any more. Work that throws is reported to
 * `failed` and the next value is worked on all the same.
 */
export function latest<T>(work: (value: T, waiting: () => T | null) => Promise<void>, failed: (error: unknown) => void): (value: T) => void {
  let slot: { value: T } | null = null, busy = false;
  const waiting = () => slot?.value ?? null;
  const drain = async () => {
    busy = true;
    try {
      for (let next = slot; next; next = slot) {
        slot = null;
        try {
          await work(next.value, waiting);
        } catch (e) {
          failed(e);
        }
      }
    } finally {
      // Nothing is awaited between finding the slot empty and giving up `busy`: no value can arrive in between and
      // find the runner busy with nobody left to work on it.
      busy = false;
    }
  };
  return (value) => {
    slot = { value };
    if (!busy) void drain();
  };
}
