import { createJournalStore, type JournalDomainEvent } from "./Journal.rs";
import { createPlainCounterStore } from "./PlainCounter.rs";

export async function exercise() {
  const store = await createJournalStore();
  const sibling = await createJournalStore();
  const plain = await createPlainCounterStore();
  let siblingDisposed = false;
  try {
    const deliveries: Array<
      { source: "snapshot"; revision: number } |
      { source: "domain"; revision: number; event: JournalDomainEvent }
    > = [];
    const initial = store.getSnapshot();
    store.subscribe(() => {
      deliveries.push({ source: "snapshot", revision: store.getSnapshot().revision });
    });
    const stop = store.subscribeDomain(event => {
      deliveries.push({ source: "domain", revision: store.getSnapshot().revision, event });
    });
    let siblingDeliveries = 0;
    const stopSibling = sibling.subscribeDomain(() => siblingDeliveries++);

    const saveResult = store.save("draft", false, false);
    const stableSnapshot = initial === store.getSnapshot();
    const saveFailure = errorMessage(() => store.save("revised", true, true));

    let selfDeliveries = 0;
    const stopSelf = store.subscribeDomain(() => {
      selfDeliveries++;
      stopSelf();
    });
    store.discard(7);
    store.discard(9);
    stop();
    stop();
    store.save("unobserved", false, false);

    stopSibling();
    let staleDeliveries = 0;
    sibling.subscribeDomain(() => {
      siblingDisposed = true;
      sibling.dispose();
    });
    sibling.subscribeDomain(() => staleDeliveries++);
    sibling.discard(11);
    const disposedAction = errorMessage(() => sibling.discard(12));
    const disposedSubscription = errorMessage(() => sibling.subscribeDomain(() => {}));

    let plainDeliveries = 0;
    const stopPlain = plain.subscribe(() => plainDeliveries++);
    plain.increment();
    stopPlain();
    plain.increment();

    return {
      saveResult, stableSnapshot, saveFailure, deliveries, selfDeliveries,
      siblingDeliveries, staleDeliveries, disposedAction, disposedSubscription,
      plain: {
        snapshot: plain.getSnapshot(),
        deliveries: plainDeliveries,
        hasDomainSubscription: "subscribeDomain" in plain,
      },
    };
  } finally {
    plain.dispose();
    if (!siblingDisposed) sibling.dispose();
    store.dispose();
  }
}

function errorMessage(callback: () => unknown) {
  try {
    callback();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
