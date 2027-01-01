/**
 * A character in plain words (Chris 2026-11-29: "the save file for a character should be system neutral, and not rely
 * on aurora files or 5e tool files or any files. it should be universally readable"). A saved character is ids and
 * picks; this is what they come to, by name and number, with the text of every feature, spell and item it has: the
 * part of a character file that a person, a spreadsheet or another program can read with no rules content and no
 * knowledge of this app. It is written into every exported character file beside the character itself and the
 * content kept with it (keptContent.ts), which is what lets this app open the file anywhere.
 */
import type { Resolved } from "./engine";
import { buildSheet, stripHtml, type SheetData } from "./sheet";

export interface ReadableCharacter {
  about: string;
  name: string;
  level: number;
  species: string;
  background: string;
  speciesBook: string;
  backgroundBook: string;
  classes: { name: string; book: string; level: number; subclass?: string }[];
  /** How the base scores were made, and the base scores themselves (before any increase). */
  abilityMethod: string;
  baseAbilities: Record<string, number>;
  /**
   * Every choice the character made, by name: where it was made, what was asked, what was picked. With the names
   * above this is enough to build the character again on any content that has things of these names
   * (rebuildFromReadable): the plain words are not only for reading, a character can be repaired from them.
   */
  choices: { from: string; choice: string; kind: string; picked: string[] }[];
  hitPoints: number;
  armorClass: number;
  speed: number;
  otherSpeeds: Record<string, number>;
  initiative: number;
  proficiencyBonus: number;
  passivePerception: number;
  abilities: Record<string, { score: number; modifier: number; save: number; saveProficient: boolean }>;
  skills: Record<string, { bonus: number; training: string }>;
  proficiencies: SheetData["proficiencies"];
  defenses: SheetData["defenses"];
  senses: string[];
  attacks: { name: string; bonus: number; damage: string; damageType: string; properties: string }[];
  spellcasting: {
    name: string;
    ability: string;
    saveDC: number;
    attackBonus: number;
    slots: Record<string, number>;
    spells: { name: string; book: string; level: number; prepared: boolean; always: boolean; text: string }[];
  }[];
  features: { name: string; kind: string; source: string; text: string }[];
  gear: { name: string; book: string; quantity: number; equipped: boolean; attuned: boolean; unlocked?: true; text: string }[];
  notes: string;
  /** Hit points: "average" or "roll", and the roll made at each level from 2 up. */
  hitPointMethod: string;
  hitPointRolls: Record<string, number>;
  coins: Record<string, number>;
  /** Optional rules the player switched on, and what was added by hand outside the rules, each by name. */
  optionsOn: { name: string; book: string }[];
  addedByHand: { name: string; kind: string; book: string }[];
  ownBonuses: { stat: string; value: number; note?: string }[];
}

const isText = (v: unknown): v is string => typeof v === "string";
/** Loosely: something that has the plain words' main parts. A hand-written or cut-down one is taken as far as it goes. */
export function isReadable(v: unknown): v is ReadableCharacter {
  const x = v as ReadableCharacter | undefined;
  return !!x && typeof x === "object" && isText(x.name) && Array.isArray(x.classes) && x.classes.every((c) => c && isText(c.name));
}

const text = (html: string | undefined) => stripHtml(html ?? "").trim();

export function readableCharacter(r: Resolved): ReadableCharacter {
  const { character: ch, reg } = r;
  const sh = buildSheet(r);
  const name = (id?: string) => (id ? (reg.get(id)?.name ?? "") : "");
  const subclassOf = (classId: string) =>
    r.active.find((a) => a.el.type === "Archetype" && r.gained.get(a.el.id)?.root === classId)?.el.name;
  return {
    about:
      "This part is the character in plain words: names, numbers and texts, for anyone or anything to read. Soul Forge itself reads the rest of the file.",
    name: ch.name,
    level: sh.level,
    species: name(ch.race),
    background: name(ch.background),
    speciesBook: (ch.race && reg.get(ch.race)?.source) || "",
    backgroundBook: (ch.background && reg.get(ch.background)?.source) || "",
    classes: ch.classes.map((c) => ({
      name: name(c.classId),
      book: reg.get(c.classId)?.source ?? "",
      level: c.level,
      ...(subclassOf(c.classId) ? { subclass: subclassOf(c.classId) } : {}),
    })),
    abilityMethod: ch.abilityMethod,
    baseAbilities: { ...ch.abilityBase },
    choices: r.slots
      .filter((s) => s.chosen.length)
      .map((s) => ({
        from: s.owner.name,
        choice: s.rule.name,
        kind: s.rule.type,
        picked: s.chosen.map((id) =>
          s.rule.type === "List" ? (s.listItems?.find((x) => x.id === id)?.text ?? id) : (reg.get(id)?.name ?? id),
        ),
      })),
    hitPoints: sh.hp,
    armorClass: sh.ac.value,
    speed: sh.speed,
    otherSpeeds: Object.fromEntries(sh.otherSpeeds.map((s) => [s.kind, s.value])),
    initiative: sh.initiative,
    proficiencyBonus: sh.proficiency,
    passivePerception: sh.passivePerception,
    abilities: Object.fromEntries(
      sh.abilities.map((a) => [a.id, { score: a.score, modifier: a.mod, save: a.save, saveProficient: a.saveProficient }]),
    ),
    skills: Object.fromEntries(sh.skills.map((k) => [k.name, { bonus: k.bonus, training: k.level }])),
    proficiencies: sh.proficiencies,
    defenses: sh.defenses,
    senses: sh.vision,
    attacks: sh.attacks.map((a) => ({
      name: a.name,
      bonus: a.bonus,
      damage: a.damage,
      damageType: a.damageType,
      properties: a.properties,
    })),
    spellcasting: sh.casting.map((c) => ({
      name: c.name,
      ability: c.ability,
      saveDC: c.dc,
      attackBonus: c.attack,
      slots: Object.fromEntries(c.slots.map((s) => [`${s.pact ? "pact " : ""}level ${s.level}`, s.total])),
      spells: [...c.cantripsKnown, ...c.spells, ...c.granted].map((p) => {
        const el = reg.get(p.id);
        return {
          name: el?.name ?? p.id,
          book: el?.source ?? "",
          level: Number(el?.setters.level?.value ?? 0) || 0,
          prepared: p.prepared,
          always: p.granted,
          text: text(el?.description),
        };
      }),
    })),
    features: sh.features.map((f) => ({ name: f.name, kind: f.type, source: f.source, text: text(f.text) })),
    gear: ch.inventory.map((i) => {
      const el = i.id ? reg.get(i.id) : undefined;
      return {
        name: i.label || i.custom?.name || el?.name || "Item",
        book: el?.source ?? "",
        quantity: i.qty,
        equipped: i.equipped,
        attuned: i.attuned,
        ...(i.unlocked ? { unlocked: true as const } : {}),
        text: text(i.custom?.description ?? el?.description),
      };
    }),
    notes: ch.notes ?? "",
    hitPointMethod: ch.hpMode,
    hitPointRolls: { ...ch.hpRolls },
    coins: { ...(ch.coins as unknown as Record<string, number>) },
    optionsOn: ch.options.map((id) => ({ name: reg.get(id)?.name ?? id, book: reg.get(id)?.source ?? "" })),
    addedByHand: ch.extras.map((id) => ({ name: reg.get(id)?.name ?? id, kind: reg.get(id)?.type ?? "", book: reg.get(id)?.source ?? "" })),
    ownBonuses: ch.customStats.map((c) => ({ stat: c.stat, value: c.value, ...(c.note ? { note: c.note } : {}) })),
  };
}
