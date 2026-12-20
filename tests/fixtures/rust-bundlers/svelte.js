import { mount, unmount } from "svelte";
import App from "./App.svelte";

const target = document.createElement("main");
const toggle = document.createElement("button");
toggle.id = "toggle";
toggle.textContent = "Toggle";
target.append(toggle);
document.getElementById("app").append(target);

let island = mount(App, { target });
toggle.onclick = () => {
  if (island) {
    unmount(island);
    island = undefined;
  } else {
    island = mount(App, { target });
  }
};
