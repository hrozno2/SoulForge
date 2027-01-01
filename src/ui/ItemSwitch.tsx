import { bearerLacks, needsAttunement, type Resolved } from "../aurora/engine";
import type { InvItem } from "../aurora/character";
import type { AElement } from "../aurora/types";

/** The switch for what an item gives only after a deed, on an item that has one: "Helped slay a fire elemental". */
export function ItemSwitch({ it, el, onChange }: { it: InvItem; el?: AElement; onChange: (unlocked: true | undefined) => void }) {
  const deed = el?.setters.unlock?.value;
  if (!deed) return null;
  const waits = needsAttunement(el) && !it.attuned;
  return (
    <label className="check small" title={waits ? "Counts once the item is attuned" : "Turns on what the item gives after this"}>
      <input type="checkbox" checked={!!it.unlocked} disabled={waits} onChange={() => onChange(it.unlocked ? undefined : true)} /> {deed}
    </label>
  );
}

/** Why a benefit of an item in use does not count, when it asks for an alignment or a faith the character lacks. */
export function ItemLacks({ r, it, el }: { r: Resolved; it: InvItem; el?: AElement }) {
  const why = it.equipped && (it.attuned || !needsAttunement(el)) ? bearerLacks(r, el) : undefined;
  return why ? <small className="muted"> {why}</small> : null;
}
