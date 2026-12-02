import { createCounter } from "./store";

export const languages = {
  go: () => import("./go/loader").then(module => module.loadCounter()),
  tinygo: () => import("./tinygo/loader").then(module => module.loadCounter()),
  c: () => import("./native/loader").then(module => module.loadNative("c")),
  cpp: () => import("./native/loader").then(module => module.loadNative("cpp")),
  zig: () => import("./native/loader").then(module => module.loadNative("zig")),
};

export type Language = keyof typeof languages;

export function counterFactory(language: Language) {
  return () => createCounter(languages[language]);
}
