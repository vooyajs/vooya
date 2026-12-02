import { useCart } from "./Store.rs";

const { add_with_receipt } = useCart();
const result: bigint | undefined = add_with_receipt(1);
// @ts-expect-error u64 must not be widened to an assignable numeric result.
const incompatible: number | undefined = add_with_receipt(1);
void result;
void incompatible;
