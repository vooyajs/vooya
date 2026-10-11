import { hydrate, mount } from "svelte";
import App from "./App-svelte.svelte";
import "./conformance";
const host = document.getElementById("app")!;
(host.dataset.ssr ? hydrate : mount)(App, { target: host });
