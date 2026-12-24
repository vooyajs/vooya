---
"@vooya/core": patch
---

Keep every child when an `rsx!` element mixes text with elements or expressions. Text and `{expression}` children are now appended as text nodes; previously each one replaced the element's whole content, so `<p>"Clicked " <b>{count.get()}</b> " times"</p>` rendered only `times`. A `{signal.get()}` child updates its own text node and leaves its siblings in place.
