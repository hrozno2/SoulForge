/**
 * The attacks an item that is no weapon of the weapon list gives its bearer, read from its text, the same for both
 * content sets: one that makes its attack roll with a number of its own (Ring of the Ram, +7), a weapon that is worn
 * (Arcane Propulsion Arm, Claws of the Umber Hulk), and a shield or a card that is thrown.
 *
 * Left as text: what deals no damage of its own (Iron Bands of Bilarro), what changes another attack (Demon Armor's
 * unarmed strikes, Hand of Vecna), a vehicle's (Apparatus of Kwalish) and flasks that are used up. The artificer's
 * armor models have their weapons from the class feature.
 */
import type { AElement } from "./types";

type Attack = NonNullable<AElement["attacks"]>[number];

const DAMAGE = "acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder";
const HIT = new RegExp(`\\b(?:deals|takes) (\\d+d\\d+(?: ?\\+ ?\\d+)?) (${DAMAGE}) damage\\b`, "i");
const RANGES = /\bnormal range of (\d+) feet and a long range of (\d+) feet\b/i;

export function itemAttacks(el: AElement): Attack[] {
  if (!/^(?:Magic Item|Item|Armor)$/.test(el.type) || el.supports.includes("opt-AI")) return [];
  if (!/\battack/i.test(el.description) && !/\bmelee weapon\b/i.test(el.description)) return [];
  const text = el.description
    .replace(/<[^>]+>/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ");
  /** The damage stated in the four sentences from `at` on. */
  const from = (at: number) =>
    text
      .slice(at)
      .split(/(?<=\.) /)
      .slice(0, 4)
      .join(" ");
  const line = (at: number, more: Partial<Attack>): Attack[] => {
    const hit = HIT.exec(from(at));
    return hit
      ? [{ name: el.name, die: hit[1].replace(/ /g, ""), damageType: hit[2].toLowerCase(), ability: "str", ranged: false, ...more }]
      : [];
  };

  // "Makes its attack roll with a +7 bonus", "with an attack bonus of +9". Aurora's 2014 feather token is every token at
  // once: whoever has it may have the anchor.
  const fixed = /\battack roll with a \+(\d+) bonus\b|\battack bonus of \+(\d+)\b/i.exec(text);
  if (fixed && !/^quaal.s feather token$/i.test(el.name)) {
    const before = text.slice(0, fixed.index);
    const ranged = /\branged (?:spell|weapon) attack\b/i.test(before);
    const far = [...before.matchAll(/\bwithin (\d+) feet\b/gi)].pop()?.[1];
    const charges = /\bexpend (\d) to (\d) (?:of its )?charges\b/i.exec(text);
    const push = /\bfor each charge you spend\b[^.]*\bpushed (\d+) feet\b/i.exec(text);
    return line(fixed.index, {
      bonus: Number(fixed[1] ?? fixed[2]),
      ability: "",
      ranged,
      properties: far ? `${ranged ? "range" : "reach"} ${far}` : "",
      notes: charges
        ? `${charges[1]} to ${charges[2]} charges: the damage${push ? ` and a push of ${push[1]} feet` : ""} for each`
        : /\bthree (?:\w+ )?tentacles\b/i.test(text)
          ? "three tentacles, an attack with each"
          : "",
    });
  }

  // "Is a magic melee weapon with which you're proficient", "considered a simple melee weapon with the finesse and light
  // properties", "use a claw as a melee weapon", "each of which is a magic melee weapon".
  const worn =
    /\b(?:is a magic|considered an?|use an? \w+ as a) ((?:simple |martial )?)melee weapon\b(?: with the ([a-z, ]+?) propert(?:y|ies))?/i.exec(
      text,
    );
  if (worn) {
    const kind = worn[1].trim().toLowerCase();
    const props = (worn[2] ?? "").toLowerCase().split(/, and |, | and /);
    const range = /\bthrown property\b/i.test(from(worn.index)) ? RANGES.exec(text) : undefined;
    return line(worn.index, {
      ability: props.includes("finesse") ? "" : "str",
      properties: [kind, ...props, range ? `thrown (${range[1]}/${range[2]})` : ""].filter(Boolean).join(", "),
      ...(kind ? { needs: `weapon:${kind}` } : {}),
    });
  }

  // "You can make a ranged weapon attack with this magic shield ... your Strength or Dexterity (your choice)."
  const shield = /\bmake a ranged weapon attack with this magic shield\b/i.exec(text);
  const range = RANGES.exec(text);
  if (shield && range)
    return line(shield.index, { ranged: true, orAbility: "dex", properties: `range ${range[1]}/${range[2]}`, needs: "armor:shield" });

  // "To make a ranged spell attack by throwing a spectral card and using Dexterity for the attack roll."
  const card = /\bmake a ranged spell attack\b[^.]*\busing dexterity for the attack roll\b/i.exec(text);
  const far = /\bhas a range of (\d+) feet\b/i.exec(text);
  if (card && far) return line(card.index, { ability: "dex", ranged: true, spell: true, properties: `range ${far[1]}` });
  return [];
}
