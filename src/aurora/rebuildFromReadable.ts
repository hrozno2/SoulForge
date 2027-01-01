/**
 * A character built again from its plain words (Chris 2026-11-29: plain text "seems like something you cant repair a
 * character file from": now it is). The `readable` part of a character file (readable.ts) names what the character
 * is and every choice it made. This builds it on whatever content is loaded: the class, species and background of
 * those names (the same book where it is loaded, else the newest that has the name), the levels, the base scores,
 * and each choice filled with the options of the names that were picked. Gear and notes come across as they are
 * written; an item nothing loaded knows is kept as a custom item with its text. What finds no place is listed.
 *
 * Used when the rest of the file cannot be read (damaged, cut down by hand, from a format this version does not
 * know) and by anything outside Soul Forge that writes plain words of this shape.
 */
import { BookIndex } from "./books";
import { newCharacter, uid, type AbilityId, type Character, type InvItem } from "./character";
import { resolve, type Resolved } from "./engine";
import type { ReadableCharacter } from "./readable";
import type { ARegistry } from "./registry";
import type { AElement } from "./types";

/** Names an earlier version wrote, and what the same thing is called now (the 2014 Rogue's Expertise, until 0.32). */
const RENAMED: Record<string, string> = {
  anyproficientskill: "two of your skill proficiencies",
  "anyproficientskill and thieves' tools": "one of your skill proficiencies and thieves' tools",
};
const key = (s: string) => {
  const k = s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  return RENAMED[k] ?? k;
};
const ABILITIES: AbilityId[] = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];

export interface Rebuilt {
  character: Character;
  /** What the plain words name that the loaded content has no place for. */
  notPlaced: string[];
}

export function rebuildFromReadable(plain: ReadableCharacter, reg: ARegistry): Rebuilt {
  const notPlaced: string[] = [];
  const books = new BookIndex(reg);
  const release = (e: AElement) => books.info(e.source).release ?? 0;
  /** The element of this kind and name: from the named book where it is loaded, else the newest. */
  const find = (type: string, name: unknown, book?: unknown): AElement | undefined => {
    if (typeof name !== "string" || !name) return undefined;
    const all = reg.ofType(type).filter((e) => key(e.name) === key(name) && !e.compendiumHidden);
    return all.find((e) => typeof book === "string" && e.source === book) ?? [...all].sort((a, b) => release(b) - release(a))[0];
  };
  let ch: Character = { ...newCharacter(), name: plain.name, notes: typeof plain.notes === "string" ? plain.notes : "" };
  const species = find("Race", plain.species, plain.speciesBook);
  if (species) ch.race = species.id;
  else if (plain.species) notPlaced.push(`species: ${plain.species}`);
  const background = find("Background", plain.background, plain.backgroundBook);
  if (background) ch.background = background.id;
  else if (plain.background) notPlaced.push(`background: ${plain.background}`);
  for (const c of plain.classes) {
    const el = find("Class", c.name, c.book);
    const level = Math.max(1, Math.min(20, Math.round(Number(c.level)) || 1));
    if (el) ch.classes = [...ch.classes, { classId: el.id, level }];
    else notPlaced.push(`class: ${c.name} ${level}`);
  }
  const base = plain.baseAbilities;
  if (base && ABILITIES.every((a) => Number.isFinite(Number(base[a])))) {
    ch.abilityBase = Object.fromEntries(ABILITIES.map((a) => [a, Math.round(Number(base[a]))])) as Record<AbilityId, number>;
    ch.abilityMethod = plain.abilityMethod === "standard" || plain.abilityMethod === "pointbuy" ? plain.abilityMethod : "manual";
  } else if (plain.abilities) {
    // No base scores written: the final scores stand as the base, and the increases are the player's to take off.
    ch.abilityBase = Object.fromEntries(ABILITIES.map((a) => [a, Math.round(Number(plain.abilities[a]?.score)) || 10])) as Record<
      AbilityId,
      number
    >;
    ch.abilityMethod = "manual";
  }

  // Gear, as written, before the choices: an item may ask one (the Living Gloves' proficiency).
  const gear: InvItem[] = [];
  for (const g of Array.isArray(plain.gear) ? plain.gear : []) {
    if (!g || typeof g.name !== "string") continue;
    // The item of that name: from the named book where it is loaded (both editions of the free rules have a Dagger),
    // else the newest.
    const named = reg.all().filter((e) => /^(item|armor|weapon|magic item|ammunition|tool)/i.test(e.type) && key(e.name) === key(g.name));
    const el =
      named.find((e) => typeof g.book === "string" && e.source === g.book) ?? [...named].sort((a, b) => release(b) - release(a))[0];
    gear.push({
      uid: uid(),
      id: el?.id ?? "",
      qty: Math.max(1, Math.round(Number(g.quantity)) || 1),
      equipped: !!g.equipped,
      attuned: !!g.attuned,
      ...(g.unlocked ? { unlocked: true } : {}),
      ...(el ? {} : { custom: { name: g.name, description: typeof g.text === "string" ? g.text : "" } }),
    });
  }
  ch = { ...ch, inventory: gear };

  // The choices, by name. A pick opens further choices (a subclass, a feat), so this goes round until nothing lands.
  const wanted = (Array.isArray(plain.choices) ? plain.choices : [])
    .filter((c) => c && Array.isArray(c.picked))
    .map((c) => ({
      from: key(String(c.from ?? "")),
      choice: key(String(c.choice ?? "")),
      kind: String(c.kind ?? ""),
      left: c.picked.map(String),
    }));
  // A subclass named with its class counts as a pick wherever a subclass is asked.
  for (const c of plain.classes) if (c.subclass) wanted.push({ from: key(c.name), choice: "", kind: "Archetype", left: [c.subclass] });
  // A pick goes to its own place first. Only when nothing more lands there may a choice take a pick of the same kind
  // written under another place: a Warlock's known spells took another choice's spell before the patron was chosen,
  // and Scorching Ray, which only the patron's list offers, then had no room (2026-12-04).
  let loose = false;
  // Of several options of one name, the one not taken yet anywhere: a thing that can be taken more than once has a
  // copy for each time (a 2014 class's "Ability Score Improvement"), and the same copy in two places counts once, so
  // the second score increase had nowhere to go. A choice shows the next free copy only once the one before is taken,
  // so a pick whose only option is taken elsewhere waits for the next round; it lands as it is when nothing else does
  // (the same language or score from two places is one option, rightly taken twice).
  let allowTaken = false;
  let waited = false;
  // The picks of each choice already struck off the list of what is wanted. Two places can be worded alike (the same
  // increase in two improvements): struck off again each round, one place's pick took the other's too.
  const counted = new Map<string, Set<string>>();
  const named = (s: Resolved["slots"][number], name: string, picks: string[]) => {
    const open = s.options.filter(
      (o) => key(o.name) === key(name) && !s.blocked.has(o.id) && !s.chosen.includes(o.id) && !picks.includes(o.id),
    );
    const taken = new Set(Object.values(ch.selections).flat());
    const free = open.find((o) => !taken.has(o.id));
    if (free || allowTaken || !open.length) return (free ?? open[0])?.id;
    waited = true;
    return undefined;
  };
  for (let round = 0; round < 60; round++) {
    let landed = false;
    waited = false;
    const r = resolve(ch, reg);
    for (const s of r.slots) {
      // Best first: the same place and the same question; then the same kind of thing anywhere.
      const here = (w: (typeof wanted)[number]) => w.from === key(s.owner.name) && w.choice === key(s.rule.name);
      // What the choice holds already (a default the content sets, a pick of an earlier round) is in place.
      const before = counted.get(s.key) ?? new Set<string>();
      const has = new Set(
        s.chosen
          .filter((id) => !before.has(id))
          .map((id) => key(s.rule.type === "List" ? (s.listItems?.find((x) => x.id === id)?.text ?? id) : (reg.get(id)?.name ?? id))),
      );
      for (const w of wanted.filter(here)) w.left = w.left.filter((n) => !has.has(key(n)) || (has.delete(key(n)), false));
      counted.set(s.key, new Set([...before, ...s.chosen]));
      const room = s.rule.number - s.chosen.length;
      if (room <= 0) continue;
      const lists = [...wanted.filter(here), ...(loose ? wanted.filter((w) => w.kind === s.rule.type && !here(w)) : [])];
      const picks: string[] = [];
      for (const w of lists)
        for (const name of [...w.left]) {
          if (picks.length >= room) break;
          const id = s.rule.type === "List" ? s.listItems?.find((x) => key(x.text) === key(name))?.id : named(s, name, picks);
          if (!id) continue;
          picks.push(id);
          w.left.splice(w.left.indexOf(name), 1);
        }
      if (picks.length) {
        counted.set(s.key, new Set([...before, ...s.chosen, ...picks]));
        ch = { ...ch, selections: { ...ch.selections, [s.key]: [...s.chosen, ...picks] } };
        landed = true;
      }
    }
    if (!landed && waited && !allowTaken) {
      allowTaken = true;
      continue;
    }
    allowTaken = false;
    if (!landed && loose) break;
    loose = !landed;
  }
  for (const w of wanted) for (const name of w.left) notPlaced.push(`${w.choice || w.kind}: ${name}`);

  // Prepared spells, by the spellcasting they are prepared with; a spell that is always prepared comes by itself.
  const prepared: Record<string, string[]> = {};
  for (const c of Array.isArray(plain.spellcasting) ? plain.spellcasting : []) {
    if (!c || typeof c.name !== "string" || !Array.isArray(c.spells)) continue;
    const ids: string[] = [];
    for (const sp of c.spells) {
      if (!sp || !sp.prepared || sp.always) continue;
      const el = find("Spell", sp.name, sp.book);
      if (el) ids.push(el.id);
      else notPlaced.push(`spell: ${String(sp.name)}`);
    }
    if (ids.length) prepared[c.name] = ids;
  }
  // What was switched on or added by hand.
  const byName = (list: unknown, type: (x: { kind?: unknown }) => string | undefined, what: string): string[] =>
    (Array.isArray(list) ? list : []).flatMap((x: { name?: unknown; kind?: unknown; book?: unknown }) => {
      const t = type(x);
      const el = t ? find(t, x?.name, x?.book) : undefined;
      if (!el && typeof x?.name === "string") notPlaced.push(`${what}: ${x.name}`);
      return el ? [el.id] : [];
    });
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
  ch = {
    ...ch,
    prepared,
    options: byName(plain.optionsOn, () => "Option", "option"),
    extras: byName(plain.addedByHand, (x) => (typeof x.kind === "string" ? x.kind : undefined), "added by hand"),
    hpMode: plain.hitPointMethod === "roll" ? "roll" : ch.hpMode,
    hpRolls: Object.fromEntries(
      Object.entries(plain.hitPointRolls ?? {}).flatMap(([k, v]) => (num(v) === undefined ? [] : [[k, num(v)!]])),
    ),
    customStats: (Array.isArray(plain.ownBonuses) ? plain.ownBonuses : []).flatMap((b) =>
      b && typeof b.stat === "string" && num(b.value) !== undefined
        ? [{ id: uid(), stat: b.stat, value: num(b.value)!, ...(b.note ? { note: String(b.note) } : {}) }]
        : [],
    ),
    coins: {
      ...ch.coins,
      ...Object.fromEntries(
        Object.entries(plain.coins ?? {}).flatMap(([k, v]) => (k in ch.coins && num(v) !== undefined ? [[k, num(v)!]] : [])),
      ),
    },
  };
  return { character: ch, notPlaced: [...new Set(notPlaced)] };
}
