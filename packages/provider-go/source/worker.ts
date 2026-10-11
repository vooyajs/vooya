import { isRecord, parseGoStoreContract, validateGoArguments, validateGoSnapshot, type GoStoreContract } from "./contract.js";

interface GoRuntime {
  importObject: WebAssembly.Imports;
  exit(code: number): void;
  run(instance: WebAssembly.Instance): Promise<void>;
}
interface GoBridge { snapshot(): string; dispatch(action: string, args: string): string; dispose(): void }
type GoScope = typeof globalThis & {
  Go: new () => GoRuntime;
  __vooyaGoReady?: () => void;
  __vooyaGoBridge?: GoBridge;
};

/** Invoked by the generated worker after importing version-matched wasm_exec.js. */
export function runGoWorker(wasmUrl: URL, contractInput: GoStoreContract): void {
  const contract = parseGoStoreContract(contractInput);
  const scope = globalThis as GoScope;
  let started = false;
  let ready = false;
  let disposing = false;
  let failed = false;
  let exitCode = 0;
  const fatal = (cause: unknown): void => {
    if (failed) return;
    failed = true;
    scope.postMessage({ type: "fatal", error: cause instanceof Error ? cause.message : String(cause) });
  };
  const response = (encoded: unknown): { snapshot: unknown; error?: string } => {
    if (typeof encoded !== "string") throw new Error("Go bridge must return JSON.");
    const value: unknown = JSON.parse(encoded);
    if (!isRecord(value)) throw new Error("Invalid Go bridge response.");
    if (!Object.hasOwn(value, "snapshot")) throw new Error(typeof value.error === "string" ? value.error : "Go bridge omitted its snapshot.");
    validateGoSnapshot(value.snapshot, contract);
    if (value.error !== undefined && typeof value.error !== "string") throw new Error("Invalid Go bridge error.");
    return { snapshot: value.snapshot, error: value.error as string | undefined };
  };
  const load = async (): Promise<void> => {
    if (typeof scope.Go !== "function") throw new Error("Go support script did not provide its runtime.");
    const go = new scope.Go();
    go.exit = (code) => { exitCode = code; };
    scope.__vooyaGoReady = () => {
      if (ready || !scope.__vooyaGoBridge) throw new Error("Go Store registered an invalid bridge.");
      const result = response(scope.__vooyaGoBridge.snapshot());
      if (result.error) throw new Error(result.error);
      ready = true;
      scope.postMessage({ type: "ready", snapshot: result.snapshot });
    };
    const fetched = await fetch(wasmUrl, { cache: "no-store" });
    if (!fetched.ok) throw new Error(`Could not load Go WASM (${fetched.status}).`);
    // ArrayBuffer instantiation also works on hosts without application/wasm MIME.
    const { instance } = await WebAssembly.instantiate(await fetched.arrayBuffer(), go.importObject);
    await go.run(instance);
    delete scope.__vooyaGoReady;
    if (disposing && exitCode === 0) scope.postMessage({ type: "disposed", graceful: true });
    else throw new Error(`Go runtime exited ${ready ? "unexpectedly" : "before Store readiness"} (code ${exitCode}).`);
  };
  scope.addEventListener("message", (event: MessageEvent<unknown>) => {
    const message = event.data;
    if (failed || !isRecord(message)) return;
    try {
      if (message.type === "init") {
        if (started) throw new Error("Go worker initialized twice.");
        started = true;
        void load().catch(fatal);
      } else if (message.type === "dispose") {
        disposing = true;
        scope.__vooyaGoBridge?.dispose();
      } else if (message.type === "action") {
        if (!ready || disposing || !scope.__vooyaGoBridge || typeof message.action !== "string" ||
            !Number.isInteger(message.id) || !Array.isArray(message.args)) throw new Error("Invalid Go worker action.");
        validateGoArguments(contract, message.action, message.args);
        const result = response(scope.__vooyaGoBridge.dispatch(message.action, JSON.stringify(message.args)));
        scope.postMessage({ type: "result", id: message.id, ok: result.error === undefined, ...result });
      } else throw new Error("Unknown Go worker request.");
    } catch (cause) { fatal(cause); }
  });
}
