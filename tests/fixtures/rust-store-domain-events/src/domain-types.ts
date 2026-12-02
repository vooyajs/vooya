import { useJournal, type JournalStore } from "./Journal.rs";
import type { PlainCounterStore } from "./PlainCounter.rs";

declare const store: JournalStore;
declare const plain: PlainCounterStore;

const unsubscribe: () => void = store.subscribeDomain(event => {
  switch (event.name) {
    case "saved": {
      const title: string = event.payload.title;
      const revision: number = event.payload.revision;
      // @ts-expect-error payload fields retain their value types
      const wrongRevision: string = event.payload.revision;
      // @ts-expect-error a saved event has no discarded payload fields
      event.payload.draft_id;
      return [title, revision];
    }
    case "discarded": {
      const draftId: number = event.payload.draft_id;
      // @ts-expect-error a discarded event has no saved payload fields
      event.payload.title;
      return draftId;
    }
    default: {
      const unexpected: never = event;
      return unexpected;
    }
  }
});
unsubscribe();

const saved: number = store.save("draft", true, false);
void saved;
// @ts-expect-error the injected sink is not a host parameter
store.save({}, "draft", true, false);
// @ts-expect-error a Store without declared events has no domain subscription
plain.subscribeDomain(() => {});
// @ts-expect-error the generated hook has no direct Store subscription method
useJournal().subscribeDomain(() => {});
