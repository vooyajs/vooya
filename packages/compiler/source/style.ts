import postcss from "postcss";
import parser from "postcss-selector-parser";

import { generatedScopeId } from "./scope.js";
import type { ComponentStyleInput } from "./types.js";

export function compileComponentStyle(component: ComponentStyleInput): string {
  if (!component.style) return "";
  const root = postcss.parse(component.style.content, { from: component.id });
  if (!component.style.scoped) return root.toString();

  const scope = `[data-voo-scope="${generatedScopeId(component)}"]`;
  root.walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes$/i.test(rule.parent.name)) return;
    rule.selectors = rule.selectors.map((selector, index) => {
      if (!hasHostPseudo(selector)) return `${scope} ${selector}`;
      return scopeHostSelector(selector, scope, component, rule, index);
    });
  });
  return root.toString();
}

function isNestedPseudo(pseudo: parser.Pseudo): boolean {
  for (let parent = pseudo.parent; parent; parent = parent.parent) {
    if (parent.type === "pseudo") return true;
  }
  return false;
}

function isHostPseudo(node: parser.Node): boolean {
  return node.type === "pseudo" && (node.value === ":host" || node.value === ":host-context");
}

function hasHostPseudo(selector: string): boolean {
  let found = false;
  parser((root) => {
    root.walkPseudos((pseudo) => {
      if (isHostPseudo(pseudo)) found = true;
    });
  }).processSync(selector);
  return found;
}

function originalSelectorIndex(rule: postcss.Rule, index: number, selectorEnd: number): number | undefined {
  if (!rule.raws.selector) return index;
  const { raw, value } = rule.raws.selector;
  // Treat retained comments as whole tokens, even next to a removed comment
  // with the same prefix. Later selectors may be malformed.
  const comments = new Map<number, string>();
  try {
    parser().astSync(value.slice(0, selectorEnd)).walkComments((comment) => {
      comments.set(comment.sourceIndex, comment.value);
    });
  } catch {
    return undefined;
  }

  let removed = 0;
  for (let i = 0; i <= index;) {
    const source = i + removed;
    const token = comments.get(i) ?? value[i];
    if (raw.startsWith(token, source)) {
      i += token.length;
      continue;
    }
    if (!raw.startsWith("/*", source)) return undefined;
    const end = raw.indexOf("*/", source + 2);
    if (end < 0) return undefined;
    removed += end + 2 - source;
  }
  return index + removed;
}

function repeatedHostLine(
  rule: postcss.Rule,
  selectorIndex: number,
  pseudo: parser.Pseudo,
): number | undefined {
  // Skip complete earlier branches, including any matching text inside attributes.
  let cursor = 0;
  for (const [index, selector] of rule.selectors.entries()) {
    const start = rule.selector.indexOf(selector, cursor);
    if (start < 0) break;
    if (index === selectorIndex) {
      const offset = originalSelectorIndex(rule, start + pseudo.sourceIndex, start + selector.length);
      if (offset !== undefined && rule.source?.start) return rule.positionInside(offset).line;
      break;
    }
    cursor = start + selector.length;
  }
  return rule.source?.start?.line;
}

function scopeHostSelector(
  selector: string,
  scope: string,
  component: ComponentStyleInput,
  rule: postcss.Rule,
  selectorIndex: number,
): string {
  return parser((root) => {
    let seenHost = false;
    root.walkPseudos((pseudo) => {
      if (!isHostPseudo(pseudo)) return;
      const line = seenHost ? repeatedHostLine(rule, selectorIndex, pseudo) : rule.source?.start?.line;
      const location = `${component.id}${line === undefined ? "" : `:${line}`}`;
      const target = seenHost ? selector : pseudo.toString();
      const unsupported = new Error(`Unsupported :host selector "${target}" in ${location}.`);

      if (seenHost || isNestedPseudo(pseudo)) throw unsupported;
      seenHost = true;

      if (pseudo.value === ":host-context") {
        const params = pseudo.nodes?.map((node) => node.toString()) ?? [];
        if (params.length !== 1 || !params[0].trim()) throw unsupported;
        replacePseudo(pseudo, `${params[0]} ${scope}`);
        return;
      }
      if (!pseudo.nodes || pseudo.nodes.length === 0) {
        replacePseudo(pseudo, scope);
        return;
      }
      const params = pseudo.nodes.map((node) => node.toString());
      if (params.length !== 1 || !params[0].trim()) throw unsupported;
      replacePseudo(pseudo, `${scope}${params[0]}`);
    });
  }).processSync(selector);
}

function replacePseudo(pseudo: parser.Pseudo, replacement: string): void {
  const nodes = parser().astSync(replacement).nodes[0]?.nodes ?? [];
  pseudo.replaceWith(...nodes.map((node) => node.clone()));
}
