import { createElement as h, useState } from "react";
import { createRoot } from "react-dom/client";
import { useStatistics } from "virtual:vooya-go/Statistics";
import "./conformance";
function Consumer() {
  const store = useStatistics();
  return h("section", {}, h("output", { id: "value" }, String(store.state?.value ?? "loading")),
    h("span", { id: "label" }, store.state?.label),
    h("button", { id: "add", disabled: !store.state, onClick: () => store.add(2) }, "Add"));
}
function App() {
  const [mounted, setMounted] = useState(true);
  return h("main", {}, h("button", { id: "toggle", onClick: () => setMounted(!mounted) }, "Toggle"), mounted ? h(Consumer) : null);
}
createRoot(document.getElementById("app")!).render(h(App));
