import { isRecord, parseGoStoreContract, validateGoArguments, validateGoSnapshot, type GoStoreContract } from "./contract.js";

export interface GoRuntimeStore {
  getSnapshot(): Readonly<Record<string, number | string | boolean>>;
  subscribe(listener: () => void): () => void;
  dispatch(action: string, args: unknown[]): Promise<void>;
  dispose(): void;
  /** Resolves after cooperative Go exit or forced worker termination. */
  readonly closed: Promise<{ graceful: boolean }>;
}
export interface GoStoreOptions { signal?: AbortSignal; timeoutMs?: number }
type WorkerHandle = Pick<Worker, "postMessage" | "terminate" | "addEventListener" | "removeEventListener">;

/** Load one Store in one worker. Importing this module never starts a runtime. */
export function createGoStore(
  factory: () => WorkerHandle,
  contractInput: GoStoreContract,
  options: GoStoreOptions = {},
): Promise<GoRuntimeStore> {
  const contract = parseGoStoreContract(contractInput);
  const timeoutMs = options.timeoutMs ?? 15_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) throw new TypeError("Go timeoutMs must be a positive 32-bit integer.");
  if (options.signal?.aborted) return Promise.reject(options.signal.reason ?? new DOMException("Go Store load aborted.", "AbortError"));
  return new Promise((resolveReady, rejectReady) => {
    const worker = factory();
    let active = true;
    let ready = false;
    let finished = false;
    let snapshot: ReturnType<typeof validateGoSnapshot>;
    let sequence = 0;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    const listeners = new Set<() => void>();
    const pending = new Map<number, { resolve(): void; reject(cause: unknown): void; timer: ReturnType<typeof setTimeout> }>();
    let resolveClosed!: (value: { graceful: boolean }) => void;
    const closed = new Promise<{ graceful: boolean }>((resolve) => { resolveClosed = resolve; });

    const finish = (graceful: boolean): void => {
      if (finished) return;
      finished = true;
      clearTimeout(loadTimer);
      clearTimeout(closeTimer);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      worker.removeEventListener("messageerror", onMessageError);
      options.signal?.removeEventListener("abort", onAbort);
      worker.terminate();
      resolveClosed({ graceful });
    };
    const rejectPending = (cause: unknown): void => {
      for (const request of pending.values()) { clearTimeout(request.timer); request.reject(cause); }
      pending.clear();
    };
    const fail = (cause: unknown): void => {
      active = false;
      rejectReady(cause);
      rejectPending(cause);
      listeners.clear();
      finish(false);
    };
    const assertActive = (): void => {
      if (!active) throw new Error(`${contract.name} Go Store is disposed.`);
    };
    const store: GoRuntimeStore = {
      closed,
      getSnapshot() { assertActive(); return snapshot; },
      subscribe(listener) {
        assertActive();
        if (typeof listener !== "function") throw new TypeError("Go Store listener must be a function.");
        // Separate registrations of the same function unsubscribe independently.
        const subscription = () => listener();
        listeners.add(subscription);
        return () => { listeners.delete(subscription); };
      },
      dispatch(action, args) {
        assertActive();
        validateGoArguments(contract, action, args);
        const id = ++sequence;
        return new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => fail(new Error(`${contract.name}.${action} exceeded ${timeoutMs}ms; its worker was terminated.`)), timeoutMs);
          pending.set(id, { resolve, reject, timer });
          try { worker.postMessage({ type: "action", id, action, args }); } catch (cause) { fail(cause); }
        });
      },
      dispose() {
        if (!active) return;
        active = false;
        const error = new Error(`${contract.name} Go Store is disposed.`);
        rejectReady(error);
        rejectPending(error);
        listeners.clear();
        clearTimeout(loadTimer);
        options.signal?.removeEventListener("abort", onAbort);
        if (!ready) { finish(false); return; }
        // The Go SDK exits main and releases js.Func callbacks before this ack.
        closeTimer = setTimeout(() => finish(false), 500);
        try { worker.postMessage({ type: "dispose" }); } catch { finish(false); }
      },
    };
    const updateSnapshot = (value: unknown): void => {
      const next = validateGoSnapshot(value, contract);
      const changed = !snapshot || Object.keys(contract.snapshot).some((key) => !Object.is(snapshot[key], next[key]));
      if (!changed) return;
      snapshot = next;
      for (const listener of [...listeners]) {
        if (!active) break;
        try { listener(); } catch (cause) {
          // Application listener errors must not strand a request or skip peers.
          queueMicrotask(() => { throw cause; });
        }
      }
    };
    const onMessage = (event: MessageEvent<unknown>): void => {
      const message = event.data;
      if (!isRecord(message)) { fail(new Error("Invalid Go worker response.")); return; }
      if (message.type === "disposed" && !active) { finish(message.graceful === true); return; }
      if (!active) return;
      try {
        if (message.type === "fatal") throw new Error(typeof message.error === "string" ? message.error : "Go worker failed.");
        if (message.type === "ready") {
          if (ready) throw new Error("Go worker sent readiness twice.");
          updateSnapshot(message.snapshot);
          ready = true;
          clearTimeout(loadTimer);
          resolveReady(store);
        } else if (message.type === "result") {
          if (!ready || typeof message.id !== "number" || typeof message.ok !== "boolean") throw new Error("Invalid Go action response.");
          const request = pending.get(message.id);
          if (!request) throw new Error("Unexpected Go action response.");
          if (!message.ok && typeof message.error !== "string") throw new Error("Invalid Go action error.");
          updateSnapshot(message.snapshot);
          pending.delete(message.id);
          clearTimeout(request.timer);
          if (message.ok) request.resolve(); else request.reject(new Error(String(message.error)));
        } else throw new Error("Unknown Go worker response.");
      } catch (cause) { fail(cause); }
    };
    const onError = (event: ErrorEvent): void => fail(new Error(event.message || "Go worker failed to load."));
    const onMessageError = (): void => fail(new Error("Go worker response could not be decoded."));
    const onAbort = (): void => fail(options.signal?.reason ?? new DOMException("Go Store aborted.", "AbortError"));
    const loadTimer = setTimeout(() => fail(new Error(`${contract.name} Go Store did not become ready within ${timeoutMs}ms.`)), timeoutMs);
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.addEventListener("messageerror", onMessageError);
    options.signal?.addEventListener("abort", onAbort, { once: true });
    if (options.signal?.aborted) onAbort();
    else try { worker.postMessage({ type: "init" }); } catch (cause) { fail(cause); }
  });
}
