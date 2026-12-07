import type { ARegistry } from "./registry";
import type { AElement } from "./types";

/**
 * Companion stat blocks keep their traits, actions and reactions as lists of element ids.
 * This turns such a value into readable HTML: one paragraph per entry, led by its name.
 */
export function companionHtml(value: string | undefined, reg: ARegistry | undefined): string {
  if (!value) return "";
  const parts = value
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (!parts.some((p) => /^ID_[A-Z0-9_]+$/.test(p))) return value;
  return parts
    .map((p) => {
      if (!/^ID_[A-Z0-9_]+$/.test(p)) return `<p>${p}</p>`;
      const el = reg?.get(p);
      if (!el) return "";
      const body = el.description.replace(/^\s*<p[^>]*>/i, "").replace(/<\/p>\s*$/i, "");
      return `<p><b>${el.name}.</b> ${body}</p>`;
    })
    .join("");
}

/**
 * What the character's features add to a companion: the content's "companion:..." statistics (Ranger's Companion:
 * attacks and damage +proficiency; Soul Bond: saving throws), worked out for this character. "Attacks +3",
 * "Dexterity saves +2".
 */
export function companionBonuses(stats: { names(): string[]; get(n: string): number }): string[] {
  const out: string[] = [];
  const label = (rest: string) => {
    const save = /^(\w+):save(?::misc)?$/.exec(rest);
    if (save) return `${save[1].charAt(0).toUpperCase()}${save[1].slice(1)} saves`;
    const skill = /^(.+?):(?:misc|proficiency)$/.exec(rest);
    if (skill)
      return `${skill[1].replace(/s$/, "").replace(/^./, (c) => c.toUpperCase())}${/proficiency$/.test(rest) ? " (proficient)" : ""}`;
    return rest === "attack" ? "Attacks" : rest === "damage" ? "Damage" : rest === "ac" ? "AC" : rest.replace(/^./, (c) => c.toUpperCase());
  };
  for (const n of stats
    .names()
    .filter((x) => x.startsWith("companion:"))
    .sort()) {
    const v = stats.get(n);
    if (v) out.push(`${label(n.slice(10))} ${v >= 0 ? "+" : ""}${v}`);
  }
  return out;
}

/** Tack and services: sold beside mounts, and nothing that travels with the character as a companion does. */
const TACK = /\b(saddle|saddlebags|bridle|barding|feed|stabling)\b/i;

/**
 * The mounts and vehicles to offer as a companion: the items of that kind, less the tack and services sold with them
 * (a saddle, barding, a day's feed were listed as companions), and less a mount the content also has as a creature
 * with its numbers (a Camel was listed twice: the creature is the one to add).
 */
export function mountsToOffer(reg: ARegistry): AElement[] {
  const creatures = new Set(reg.ofType("Companion").map((c) => c.name.toLowerCase()));
  return reg
    .ofType("Item")
    .filter((i) => /mount/i.test(i.setters.category?.value ?? "") && !TACK.test(i.name) && !creatures.has(i.name.toLowerCase()));
}
