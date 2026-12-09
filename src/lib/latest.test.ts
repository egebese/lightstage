import { expect, test } from "bun:test";
import { latest } from "./latest";

/**
 * Work that records what it is given, holds each call until the test lets it finish or fail, and says when a call
 * has started and ended: the tests wait for those, never for time. A value that is lost shows as a call that never
 * starts.
 */
function held() {
  const seen: string[] = [], told: (string | null)[] = [], errors: unknown[] = [];
  const gates: PromiseWithResolvers<void>[] = [], starts: PromiseWithResolvers<void>[] = [], ends: PromiseWithResolvers<void>[] = [];
  const at = (list: PromiseWithResolvers<void>[], n: number) => (list[n] ??= Promise.withResolvers<void>());
  const give = latest<string>(async (value, waiting) => {
    const n = seen.push(value) - 1;
    at(starts, n).resolve();
    try {
      await at(gates, n).promise;
      told.push(waiting());
    } finally {
      at(ends, n).resolve();
    }
  }, (e) => errors.push(e));
  return {
    seen, told, errors, give,
    started: (n: number) => at(starts, n).promise,
    ended: (n: number) => at(ends, n).promise,
    finish: (n: number) => at(gates, n).resolve(),
    fail: (n: number, e: Error) => at(gates, n).reject(e),
  };
}

test("of the values given while one is worked on, the last is worked on and the ones between are skipped", async () => {
  const h = held();
  h.give("a");
  h.give("b");
  h.give("c");
  await h.started(0);
  h.finish(0);
  await h.started(1);
  h.finish(1);
  await h.ended(1);
  // a value given once the runner has gone idle starts it again: had "b" been kept, it would have come before "d"
  h.give("d");
  await h.started(2);
  expect(h.seen).toEqual(["a", "c", "d"]);
});

// The lost update: a value that arrives just as the work on the one before it ends, however many turns of the
// microtask queue later, must not find the runner both busy and finished.
for (const hops of [0, 1, 2, 3, 4, 6, 10]) {
  test(`a value given ${hops} microtasks after the work ends is still worked on`, async () => {
    const h = held();
    h.give("a");
    await h.started(0);
    h.finish(0);
    let late = Promise.resolve();
    for (let i = 0; i < hops; i++) late = late.then(() => {});
    void late.then(() => h.give("b"));
    await h.started(1);
    expect(h.seen).toEqual(["a", "b"]);
  });
}

test("work that throws is reported and does not stop the value waiting behind it, nor the ones after", async () => {
  const h = held(), boom = new Error("boom");
  h.give("a");
  await h.started(0);
  h.give("b");
  h.fail(0, boom);
  await h.started(1);
  expect(h.errors).toEqual([boom]);
  h.finish(1);
  await h.ended(1);
  h.give("c");
  await h.started(2);
  expect(h.seen).toEqual(["a", "b", "c"]);
});

test("the work is told what waits behind it", async () => {
  const h = held();
  h.give("a");
  await h.started(0);
  h.give("b");
  h.finish(0);
  await h.started(1);
  h.finish(1);
  await h.ended(1);
  expect(h.told).toEqual(["b", null]);
});
