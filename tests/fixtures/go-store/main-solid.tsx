import { hydrate, render } from "solid-js/web";
import App from "./App-solid";
import "./conformance";
const host = document.getElementById("app")!;
(host.dataset.ssr ? hydrate : render)(() => <App />, host);
