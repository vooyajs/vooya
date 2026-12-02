import { get } from "svelte/store";
import { createCounterStore as createLight, useCounter as useLight } from "./light/Counter.rs";
import { createCounterStore as createHeavy, useCounter as useHeavy } from "./heavy/Counter.rs";

async function checkArtifactTypes() {
  const light = await createLight();
  const heavy = await createHeavy();
  const lightResult: number = light.add();
  const heavyResult: number = heavy.add();
  const lightFlag: boolean = light.getSnapshot().light;
  const heavyLabel: string = heavy.getSnapshot().heavy;
  const lightState = get(useLight().state);
  const heavyState = get(useHeavy().state);
  const lightReadable: boolean | undefined = lightState?.light;
  const heavyReadable: string | undefined = heavyState?.heavy;
  // @ts-expect-error the heavy snapshot does not belong to the light route
  light.getSnapshot().heavy;
  // @ts-expect-error the light snapshot does not belong to the heavy route
  heavy.getSnapshot().light;
  // @ts-expect-error the generated Svelte Readable keeps its light snapshot shape
  lightState?.heavy;
  // @ts-expect-error the generated Svelte Readable keeps its heavy snapshot shape
  heavyState?.light;
  return [lightResult, heavyResult, lightFlag, heavyLabel, lightReadable, heavyReadable];
}
void checkArtifactTypes;
