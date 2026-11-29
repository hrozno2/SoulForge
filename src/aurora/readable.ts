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
  classes: { name: string; level: number; subclass?: string }[];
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
    spells: { name: string; level: number; prepared: boolean; always: boolean; text: string }[];
  }[];
  features: { name: string; kind: string; source: string; text: string }[];
  gear: { name: string; quantity: number; equipped: boolean; attuned: boolean; text: string }[];
  notes: string;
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
    classes: ch.classes.map((c) => ({
      name: name(c.classId),
      level: c.level,
      ...(subclassOf(c.classId) ? { subclass: subclassOf(c.classId) } : {}),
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
        quantity: i.qty,
        equipped: i.equipped,
        attuned: i.attuned,
        text: text(i.custom?.description ?? el?.description),
      };
    }),
    notes: ch.notes ?? "",
  };
}
