import { renderToString, generateHydrationScript } from "solid-js/web";
import App from "./App-solid";
export function renderApp() {
  return { body: renderToString(() => <App />), head: generateHydrationScript() };
}
