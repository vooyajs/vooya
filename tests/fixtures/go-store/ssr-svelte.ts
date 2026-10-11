import { render } from "svelte/server";
import App from "./App-svelte.svelte";
export function renderApp() { return render(App); }
