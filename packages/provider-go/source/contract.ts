export type GoFramework = "vue" | "react" | "solid" | "svelte";

export type GoValueType = "i32" | "f64" | "bool" | "string";
export interface GoParameter { name: string; type: GoValueType }
export interface GoStoreContract {
  schemaVersion: 1;
  name: string;
  snapshot: Record<string, GoValueType>;
  actions: Record<string, GoParameter[]>;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const types = new Set(["i32", "f64", "bool", "string"]);
const reserved = new Set(["__proto__", "prototype", "constructor", "getSnapshot", "subscribe", "dispose", "dispatch", "closed", "state", "then"]);
function identifier(value: string): boolean {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value) && !reserved.has(value);
}
function valueType(value: unknown): value is GoValueType {
  return typeof value === "string" && types.has(value);
}

/** Parse the Go-specific experimental sidecar, not the proposed neutral ABI. */
export function parseGoStoreContract(value: unknown): GoStoreContract {
  if (!isRecord(value) || value.schemaVersion !== 1 || typeof value.name !== "string" ||
      !/^[A-Z][A-Za-z0-9]*$/.test(value.name) || !isRecord(value.snapshot) || !isRecord(value.actions)) {
    throw new Error("Invalid Go Store contract: expected schemaVersion 1, a PascalCase name, snapshot and actions.");
  }
  for (const key of Object.keys(value)) {
    if (!["schemaVersion", "name", "snapshot", "actions"].includes(key)) throw new Error(`Unknown Go Store contract field ${key}.`);
  }
  const snapshot: Record<string, GoValueType> = Object.create(null);
  for (const [name, type] of Object.entries(value.snapshot)) {
    if (!identifier(name) || !valueType(type)) throw new Error(`Unsupported Go snapshot field ${name}.`);
    snapshot[name] = type;
  }
  if (!Object.keys(snapshot).length) throw new Error("Go snapshot must have at least one field.");
  const actions: Record<string, GoParameter[]> = Object.create(null);
  for (const [name, parameters] of Object.entries(value.actions)) {
    if (!identifier(name) || !Array.isArray(parameters)) throw new Error(`Invalid Go action ${name}.`);
    const seen = new Set<string>();
    actions[name] = parameters.map((parameter: unknown) => {
      if (!isRecord(parameter) || typeof parameter.name !== "string" || !identifier(parameter.name) ||
          !valueType(parameter.type) || Object.keys(parameter).some((key) => !["name", "type"].includes(key)) || seen.has(parameter.name)) {
        throw new Error(`Invalid parameter in Go action ${name}.`);
      }
      seen.add(parameter.name);
      return { name: parameter.name, type: parameter.type };
    });
  }
  return { schemaVersion: 1, name: value.name, snapshot, actions };
}

export function validateGoValue(value: unknown, type: GoValueType, path: string): void {
  const valid = type === "i32" ? typeof value === "number" && Number.isInteger(value) && value >= -2147483648 && value <= 2147483647
    : type === "f64" ? typeof value === "number" && Number.isFinite(value)
    : type === "bool" ? typeof value === "boolean" : typeof value === "string";
  if (!valid) throw new TypeError(`${path} must be ${type}; values are not coerced.`);
}

export function validateGoSnapshot(value: unknown, contract: GoStoreContract): Readonly<Record<string, number | string | boolean>> {
  if (!isRecord(value) || Object.keys(value).length !== Object.keys(contract.snapshot).length) {
    throw new TypeError(`${contract.name} returned an invalid snapshot.`);
  }
  const entries = Object.entries(contract.snapshot).map(([name, type]) => {
    if (!Object.hasOwn(value, name)) throw new TypeError(`${contract.name} snapshot is missing ${name}.`);
    validateGoValue(value[name], type, `${contract.name}.${name}`);
    return [name, value[name]] as [string, number | string | boolean];
  });
  return Object.freeze(Object.fromEntries(entries));
}

export function validateGoArguments(contract: GoStoreContract, action: string, args: unknown[]): void {
  const parameters = Object.hasOwn(contract.actions, action) ? contract.actions[action] : undefined;
  if (!parameters) throw new Error(`Unknown ${contract.name} action ${action}.`);
  if (parameters.length !== args.length) throw new TypeError(`${contract.name}.${action} expects ${parameters.length} arguments.`);
  parameters.forEach((parameter, index) => validateGoValue(args[index], parameter.type, `${contract.name}.${action}.${parameter.name}`));
}

export function generateGoDeclaration(contract: GoStoreContract, framework: GoFramework): string {
  const tsType = (type: GoValueType): string => type === "bool" ? "boolean" : type === "string" ? "string" : "number";
  const actions = Object.entries(contract.actions).map(([name, params]) =>
    `  ${JSON.stringify(name)}(${params.map((param, index) => `arg${index}: ${tsType(param.type)}`).join(", ")}): Promise<void>;`).join("\n");
  const snapshot = Object.entries(contract.snapshot).map(([name, type]) => `  readonly ${JSON.stringify(name)}: ${tsType(type)};`).join("\n");
  const snapshotType = `${contract.name}Snapshot | undefined`;
  const state = framework === "vue" ? `Readonly<import("vue").Ref<${snapshotType}>>`
    : framework === "solid" ? `import("solid-js").Accessor<${snapshotType}>`
    : framework === "svelte" ? `import("svelte/store").Readable<${snapshotType}>` : snapshotType;
  const hookActions = (framework === "react" || framework === "solid") ? actions.replaceAll("Promise<void>;", "Promise<void> | undefined;") : actions;
  return `// Generated by @vooya/provider-go. Do not edit.\ndeclare module "virtual:vooya-go/${contract.name}" {\n` +
    `export interface ${contract.name}Snapshot {\n${snapshot}\n}\n` +
    `export interface ${contract.name}Store {\n  getSnapshot(): ${contract.name}Snapshot;\n  subscribe(listener: () => void): () => void;\n  dispose(): void;\n  readonly closed: Promise<{ graceful: boolean }>;\n${actions}\n}\n` +
    `export function create${contract.name}Store(options?: { signal?: AbortSignal; timeoutMs?: number }): Promise<${contract.name}Store>;\n` +
    `export function use${contract.name}(options?: import("@vooya/${framework}").VooyaStoreOptions): { state: ${state};\n${hookActions}\n};\n` +
    `export default create${contract.name}Store;\n}\n`;
}
