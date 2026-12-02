import { createElement, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { exercise } from "./exercise";

function App() {
  const [result, setResult] = useState("");
  useEffect(() => {
    void exercise().then(value => setResult(JSON.stringify(value)));
  }, []);
  return createElement("output", { id: "result" }, result);
}

const app = document.getElementById("app");
if (!app) throw new Error("Missing React mount element.");
createRoot(app).render(createElement(App));
