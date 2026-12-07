/**
 * The name a choice or a casting line is shown under. The converter names a subrace's choices and its spellcasting by
 * the subrace's bare name ("High spell", "High language", "Spellcasting: High", "Lightfoot: customized increase"),
 * and that name is part of the key a saved pick is kept under (`choiceKey`), so it cannot change. What the player
 * reads is the owner's full name: "High Elf spell".
 */
import type { AElement } from "./types";

export function ownerTitle(text: string, owner: Pick<AElement, "name" | "type"> | undefined): string {
  if (!owner || owner.type !== "Sub Race" || text.startsWith(owner.name)) return text;
  const words = owner.name.split(" ");
  for (let k = words.length - 1; k >= 1; k--) {
    const bare = words.slice(0, k).join(" ");
    if (text === bare || text.startsWith(`${bare} `) || text.startsWith(`${bare}:`)) return owner.name + text.slice(bare.length);
  }
  return text;
}
