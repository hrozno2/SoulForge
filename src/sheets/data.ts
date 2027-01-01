import { isModern } from "../aurora/edition";
import { companionHtml } from "../aurora/companion";
import { needsAttunement, type Resolved } from "../aurora/engine";
import { grantSource, headerInfo, preparePool, readySpells, type FeatureLine, type SheetData, featureTypesOf } from "../aurora/sheet";
import { usageText } from "../aurora/counters";
import { hitDiceLeft, hitDicePools } from "../aurora/rest";
import { senseRange } from "../aurora/senses";
import { ABILITY_IDS, ABILITY_LABEL, SKILL_ABILITY, itemLabel, type AbilityId, type InvItem } from "../aurora/character";

export interface SpellRow {
  level: string;
  name: string;
  school: string;
  time: string;
  range: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  v: boolean;
  s: boolean;
  m: boolean;
  notes: string;
  /** Prepared or always prepared. Kept apart from the notes, which may be translated. */
  prepared?: boolean;
}

export interface CompanionFill {
  name: string;
  type: string;
  creature: string;
  size: string;
  alignment: string;
  cr: string;
  ac: string;
  speed: string;
  hp: string;
  hitDice: string;
  abilities: Record<string, string>;
  traits: string;
  actions: { name: string; bonus: string; damage: string }[];
  skills: string;
  senses: string;
  languages: string;
}

/** The class as the sheets write it: its name, or for a multiclass every class with its level. */
export function classLine(classes: { name: string; level: number }[]): string {
  return classes.length > 1 ? classes.map((c) => `${c.name} ${c.level}`.trim()).join(" / ") : (classes[0]?.name ?? "");
}
/** Class and level in one box: "Wizard 4"; a multiclass's line holds its levels already. */
export function classAndLevel(d: { className: string; level: number | string }): string {
  return d.className.includes(" / ") ? d.className : [d.className, d.level].filter(Boolean).join(" ");
}

export interface FillData {
  name: string;
  background: string;
  className: string;
  species: string;
  subclass: string;
  level: number;
  xp: number;
  ac: number;
  shield: boolean;
  hpMax: number;
  hpCurrent: number;
  hpTemp: number;
  hdSpent: number;
  hdMax: string;
  /** Hit dice left to spend, by size ("1d6+1d8"); for a multiclass a single number does not say which dice are left. */
  hdLeft: string;
  /** What is spent by size ("4d6+2d8") for a character with dice of several sizes; the plain count otherwise. */
  hdSpentText: string;
  speed: string;
  size: string;
  darkvision: string;
  inspiration: boolean;
  conditions: string;
  exhaustion: string;
  deathSuccess: number;
  deathFail: number;
  profBonus: string;
  initiative: string;
  /** Passive Perception as the sheet works it out, including feats and other bonuses. */
  passive: string;
  abilities: Record<AbilityId, { score: string; mod: string; save: string; saveProf: boolean }>;
  skills: Record<string, { bonus: string; prof: boolean; expert: boolean }>;
  armorTraining: { light: boolean; medium: boolean; heavy: boolean; shield: boolean };
  weaponTraining: { simple: boolean; martial: boolean; improvised: boolean };
  /** Tools, plus single weapons a character is trained with, for sheets that have one box for both. */
  tools: string;
  /** Tools and other proficiencies only. */
  toolsOnly: string;
  /** Single weapons a character is trained with, beyond simple and martial. */
  weaponsOther: string;
  languages: string;
  traits: string[];
  feats: string[];
  classFeatures: string[];
  weapons: { name: string; bonus: string; damage: string; notes: string }[];
  /**
   * `slots` and `used` are the sheet's row of spell slots, levels 1 to 9. Pact Magic's slots are in it only for a
   * character who has no others: beside a Spellcasting class they are slots of their own (PHB 2014 p. 164 and the 2024
   * multiclassing rules), and `otherCasting` names them.
   */
  casting?: { ability: string; mod: string; dc: string; attack: string; focus: string; slots: number[]; used: number[] };
  /** Spellcasting with its own DC besides the main one: "Rune Shaper: save DC 14, attack +6 (Intelligence)". */
  otherCasting: string[];
  /** "Resistances: necrotic, radiant. Immunities: poison." Empty when there are none. */
  defenses: string;
  spells: SpellRow[];
  /** Every known spell, prepared or not, with `prepared` set; for sheets that mark prepared spells. */
  spellbook?: SpellRow[];
  armorWorn: string;
  weaponsText: string;
  otherGear: string;
  /** Attuned items first. `listed`: the item is also in the armor, weapons or gear text. */
  magicItems: { name: string; attuned: boolean; listed?: boolean }[];
  coins: { cp: string; sp: string; ep: string; gp: string; pp: string };
  carryCapacity: string;
  pushDrag: string;
  backstory: string;
  personality: string;
  appearance: string;
  alignment: string;
  notes: string;
  /** Features that did not fit the first page, for the "additional features" box. */
  portrait?: string;
  companion?: CompanionFill;
  /** Every feature with its full text, grouped, for sheets with room to print it. */
  /** Details a sheet may have its own boxes for. */
  body: {
    age: string;
    height: string;
    weight: string;
    eyes: string;
    hair: string;
    skin: string;
    gender: string;
    deity: string;
    allies: string;
    player: string;
  };
  featureList: { group: string; name: string; usage: string; text: string }[];
}

/** Pulls attack lines out of a stat block's action text: name, to-hit and damage. */
export function parseActions(html: string): { name: string; bonus: string; damage: string }[] {
  const out: { name: string; bonus: string; damage: string }[] = [];
  for (const m of html.matchAll(/<p>\s*<b>([^<]+?)\.?<\/b>\.?\s*([\s\S]*?)<\/p>/g)) {
    const body = m[2].replace(/<[^>]+>/g, " ");
    const hit = body.match(/([+-]\d+)\s*to hit/);
    const dmg = body.match(/\((\d+d\d+(?:\s*[+-]\s*\d+)?)\)\s*([a-z]+)\s+damage/i);
    if (hit || dmg) out.push({ name: m[1].trim(), bonus: hit?.[1] ?? "", damage: dmg ? `${dmg[1].replace(/\s+/g, "")} ${dmg[2]}` : "" });
  }
  return out;
}

const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));

const TIME: [RegExp, string][] = [
  [/^(1 )?action$/i, "1A"],
  [/^(1 )?bonus action$/i, "1BA"],
  [/^(1 )?reaction$/i, "1R"],
  [/^1 minute$/i, "1m"],
  [/^(\d+) minutes?$/i, "$1m"],
  [/^1 hour$/i, "1h"],
  [/^(\d+) hours?$/i, "$1h"],
];
/** Casting times as the sheets print them: "1BA" for "Bonus Action, which you take immediately after...", "1A/R" for "Action or Ritual". */
export const shortTime = (raw: string) => {
  const s = raw.trim();
  const ritual = /\bor ritual\b/i.test(s);
  // Keep the first part: the trigger text after the comma belongs in the description, not the box.
  const head = s
    .replace(/\s+or ritual\b.*/i, "")
    .split(/,|;| which /i)[0]
    .trim();
  const t = TIME.reduce((v, [re, to]) => (re.test(v) ? v.replace(re, to) : v), head);
  return ritual ? `${t}/R` : t;
};
/** Ranges as the sheets print them: "Self (15-foot Cone)" becomes "15ft cone". */
export const shortRange = (s: string) => {
  const self = s.trim().match(/^Self\s*\((\d+)[-\s]*(?:foot|feet|ft)\.?[-\s]*(?:radius\s+)?(\w+)?\)$/i);
  const SHAPE: Record<string, string> = { radius: "rad", sphere: "sph", emanation: "eman", cylinder: "cyl", hemisphere: "hemi" };
  if (self) {
    const shape = (self[2] ?? "").toLowerCase();
    return `${self[1]}ft ${SHAPE[shape] ?? shape}`.trim();
  }
  return s
    .replace(/\s*feet\b/i, " ft")
    .replace(/\s*mile(s)?\b/i, " mi")
    .replace(/^Self \((.*)\)$/i, "S ($1)")
    .trim();
};
export function shortDuration(s: string): { text: string; conc: boolean } {
  const conc = /concentration/i.test(s);
  const t = s
    .replace(/concentration,?\s*(up to)?\s*/i, "")
    .replace(/instantaneous/i, "Inst")
    .replace(/\s*minutes?\b/i, " min")
    .replace(/\s*hours?\b/i, " hr")
    .replace(/\s*rounds?\b/i, " rd")
    .trim();
  return { text: t, conc };
}

const sentence = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return stop > max * 0.5 ? cut.slice(0, stop + 1) : `${cut.trimEnd()}...`;
};

const has = (r: Resolved, id: string) => r.ids.has(id);

/** A companion's stat block in the shape the sheets use. */
export function companionFill(
  el: import("../aurora/types").AElement,
  name: string,
  reg?: import("../aurora/registry").ARegistry,
): CompanionFill {
  const s = el.setters;
  const v = (k: string) => s[k]?.value ?? "";
  const strip = (h: string) =>
    h
      .replace(/<\/p>/g, "\n")
      .replace(/<[^>]+>/g, "")
      .trim();
  const dice = v("hp").match(/\((\d+d\d+)/)?.[1] ?? "";
  return {
    name,
    type: el.name,
    creature: v("type"),
    size: v("size"),
    alignment: v("alignment"),
    cr: v("challenge"),
    ac: v("ac"),
    speed: v("speed"),
    hp: v("hp"),
    hitDice: dice,
    skills: v("skills"),
    senses: v("senses"),
    languages: v("languages"),
    abilities: Object.fromEntries(ABILITY_IDS.map((a) => [a, v(a)])),
    traits: strip(companionHtml(v("traits"), reg) + companionHtml(v("actions"), reg)),
    actions: parseActions(companionHtml(v("actions"), reg)),
  };
}

/**
 * `allSpells`: the spell table lists every spell the character can prepare (a cleric's whole class list up to the
 * highest slot, a wizard's whole spellbook) with the prepared boxes left blank, so the player marks each day's
 * choice by hand. Always-prepared spells stay marked. Off, it lists what is known and prepared.
 */
export function buildFillData(r: Resolved, sh: SheetData, opts: { allSpells?: boolean } = {}): FillData {
  const ch = r.character;
  const head = headerInfo(r);
  const abilities = {} as FillData["abilities"];
  for (const a of sh.abilities)
    abilities[a.id] = { score: String(a.score), mod: signed(a.mod), save: signed(a.save), saveProf: a.saveProficient };
  const skills: FillData["skills"] = {};
  for (const s of sh.skills) skills[s.name] = { bonus: signed(s.bonus), prof: s.level !== "none", expert: s.level === "expertise" };

  const profText = [...sh.proficiencies.armor, ...sh.proficiencies.weapons].join(" ").toLowerCase();
  const armorTraining = {
    light: /light armor|all armor/.test(profText),
    medium: /medium armor|all armor/.test(profText),
    heavy: /heavy armor|all armor/.test(profText),
    shield: /shield/.test(profText),
  };
  const weaponTraining = { simple: /simple/.test(profText), martial: /martial/.test(profText), improvised: false };
  const specificWeapons = sh.proficiencies.weapons
    .filter((w) => !/simple|martial/i.test(w))
    .map((w) => w.replace(/^Weapon Proficiency \((.*)\)$/, "$1"));
  const toolList = [...sh.proficiencies.tools.map((t) => t.replace(/^Tool Proficiency \((.*)\)$/, "$1")), ...sh.proficiencies.other];
  const other = [...specificWeapons, ...toolList];

  // A background feature that only offers a feat in its place (the 2024 "Origin Feat" option) is not a feat itself:
  // the feat chosen through it is listed instead.
  const onlyOffersFeat = (id?: string) => {
    const el = id ? r.reg.get(id) : undefined;
    return !!el && el.type === "Background Feature" && el.rules.some((x) => x.kind === "select" && x.type === "Feat");
  };
  const feat = (types: string[]) => sh.features.filter((f) => types.includes(f.type) && !onlyOffersFeat(f.id));
  const line = (f: FeatureLine, max: number) =>
    `${f.name}${f.usage ? ` (${usageText(f)})` : ""}${f.text ? `: ${sentence(f.text, max)}` : ""}`;

  // Spells: cantrips first, then by level. Prepare casters list what is prepared plus what is always prepared
  // (or everything they know when nothing is prepared yet); `spellbook` has every known spell, prepared or not,
  // for sheets that mark prepared spells with a bubble.
  // A line that does not prepare: a feat's or species' spells are always prepared; a class that knows its spells
  // (a 2014 Bard) has nothing to prepare, so neither says "prepared" (issue #3: Magic Initiate's Ice Knife).
  let fixedLine: "always" | "known" | null = null;
  const row = (p: { id: string; granted?: boolean; from?: string }, prepared: boolean): SpellRow | undefined => {
    const el = r.reg.get(p.id);
    if (!el) return undefined;
    const set = (k: string) => el.setters[k]?.value ?? "";
    const dur = shortDuration(set("duration"));
    const cantrip = (set("level") || "0") === "0";
    return {
      level: set("level") || "0",
      name: el.name,
      school: set("school").slice(0, 4),
      time: shortTime(set("time")),
      range: shortRange(set("range")),
      duration: dur.text,
      concentration: dur.conc || set("isConcentration") === "true",
      ritual: set("isRitual") === "true",
      v: set("hasVerbalComponent") === "true",
      s: set("hasSomaticComponent") === "true",
      m: set("hasMaterialComponent") === "true",
      // Always prepared says where from, in brackets (C6.5): "always prepared (Life Domain)".
      notes: cantrip
        ? ""
        : p.granted || fixedLine === "always"
          ? p.granted && grantSource(r, p)
            ? `always prepared (${grantSource(r, p)})`
            : "always prepared"
          : fixedLine === "known"
            ? ""
            : prepared
              ? "prepared"
              : "",
      prepared: !cantrip && prepared,
    };
  };
  const spells: SpellRow[] = [];
  const spellbook: SpellRow[] = [];
  const seen = new Set<string>();
  const seenBook = new Set<string>();
  const rowOf = new Map<string, SpellRow>();
  const main = sh.casting[0];
  // A line with its own DC (a feat's spells cast with another ability) says so on each of its spells.
  const ownDc = (c: (typeof sh.casting)[number]) =>
    main && c !== main && (c.dc !== main.dc || c.attack !== main.attack) ? `DC ${c.dc}` : "";
  for (const c of sh.casting) {
    // 2024 classes all prepare spells, whether or not the content says so.
    const lineClass = ch.classes.map((k) => r.reg.get(k.classId)).find((e) => e?.name === c.name);
    fixedLine = c.prepare || (lineClass && isModern(lineClass)) ? null : lineClass ? "known" : "always";
    const list = readySpells(c);
    // One line per spell name: the 2014 and 2024 versions of a spell (one from a domain, one chosen) are the same spell.
    const nameOf = (id: string) => (r.reg.get(id)?.name ?? id).toLowerCase().replace(/[’']/g, "'");
    const byGrantFirst = [...list].sort((a, b) => Number(!!b.granted) - Number(!!a.granted));
    for (const p of byGrantFirst) {
      if (seen.has(nameOf(p.id))) {
        // The same spell from a second giver with another DC (a species' and a feat's Minor Illusion): the one row
        // names both, "DC 9 or 12".
        const had = rowOf.get(nameOf(p.id));
        const dc = ownDc(c);
        const m = had && dc ? /^DC ([\d or]+)/.exec(had.notes) : null;
        if (had && dc && m && !m[1].split(" or ").includes(String(c.dc))) had.notes = had.notes.replace(m[0], `${m[0]} or ${c.dc}`);
        continue;
      }
      seen.add(nameOf(p.id));
      // The entire spellbook printed: every prepare box blank but the always-prepared ones, to mark each day (C7.9).
      const x = row(p, !!p.granted || !c.prepare || (!opts.allSpells && !!(p as { prepared?: boolean }).prepared));
      if (x && ownDc(c)) x.notes = [ownDc(c), x.notes].filter(Boolean).join(", ");
      if (x) {
        spells.push(x);
        rowOf.set(nameOf(p.id), x);
      }
    }
    // Everything the line can prepare from, every box blank, when the whole list is wanted.
    const pool = opts.allSpells && c.prepare ? preparePool(r, c).map((e) => ({ id: e.id, granted: false, prepared: false })) : [];
    if (opts.allSpells) {
      for (const p of pool) {
        if (seen.has(nameOf(p.id))) continue;
        seen.add(nameOf(p.id));
        const x = row(p, false);
        if (x) spells.push(x);
      }
    }
    for (const p of [...c.cantripsKnown, ...c.granted, ...c.spells, ...pool]) {
      if (seenBook.has(nameOf(p.id))) continue;
      seenBook.add(nameOf(p.id));
      const x = row(p, !!p.granted || !c.prepare || !!(p as { prepared?: boolean }).prepared);
      if (x) spellbook.push(x);
    }
  }
  const byLevelName = (a: SpellRow, b: SpellRow) => Number(a.level) - Number(b.level) || a.name.localeCompare(b.name);
  spells.sort(byLevelName);
  spellbook.sort(byLevelName);

  const first = sh.casting[0];
  const slots = Array(9).fill(0) as number[];
  const used = Array(9).fill(0) as number[];
  const slotRows = sh.casting.flatMap((c) => c.slots);
  const ordinary = slotRows.filter((s) => !s.pact);
  for (const s of ordinary.length ? ordinary : slotRows) {
    slots[s.level - 1] = Math.max(slots[s.level - 1], s.total);
    used[s.level - 1] = Math.max(used[s.level - 1], s.used);
  }
  // Pact Magic beside another class's slots: a line of its own, so neither count is lost in the other.
  const pactLines = ordinary.length
    ? slotRows
        .filter((s) => s.pact && s.total > 0)
        .map((s) => `Pact Magic: ${s.total} slot${s.total === 1 ? "" : "s"} of level ${s.level}, ${Math.min(s.used, s.total)} spent`)
    : [];
  const casting = first
    ? {
        ability: first.ability ? `${first.ability.charAt(0).toUpperCase()}${first.ability.slice(1)}` : "",
        mod: signed(sh.abilities.find((a) => a.id === first.ability)?.mod ?? 0),
        dc: String(first.dc),
        attack: signed(first.attack),
        focus:
          r.character.inventory
            .map((i) => (i.id ? r.reg.get(i.id) : undefined))
            .find((e) => e && /focus|holy symbol|amulet|emblem|reliquary|component pouch|spellbook/i.test(e.name))?.name ?? "",
        slots,
        used,
      }
    : undefined;

  // What is used up (none left of it: Play counts potions, rations and ammunition down) is not carried.
  const inv = ch.inventory.filter((i) => i.qty !== 0).map((i) => ({ i, el: i.id ? r.reg.get(i.id) : undefined }));
  const nm = (x: { i: InvItem; el?: { name: string } }) =>
    `${x.i.qty > 1 ? `${x.i.qty} ` : ""}${listName(itemLabel(x.i, x.el?.name) || "?")}`;
  const armor = inv.find((x) => x.i.equipped && x.el?.type === "Armor" && !/shield/i.test(x.el.name));
  const weaponsText = inv
    .filter((x) => x.el?.type === "Weapon")
    .map(nm)
    .join("\n");
  const gear = inv
    .filter((x) => !(x.el?.type === "Weapon") && !(x.el?.type === "Armor" && x.i.equipped))
    .filter((x) => !(x.el && /magic/i.test(x.el.type) && x.i.equipped))
    .map(nm)
    .join("\n");
  // The sheets have a few rows for magic items, headed "attunement": the attuned ones come first.
  const magic = inv
    .filter((x) => x.el?.type === "Magic Item" || needsAttunement(x.el))
    .map((x) => ({ name: nm(x), attuned: x.i.attuned, listed: !(x.el && /magic/i.test(x.el.type) && x.i.equipped) }))
    .sort((a, b) => Number(b.attuned) - Number(a.attuned));
  // Hit dice by size, in the order the maximum lists them.
  const pools = hitDicePools(sh);
  const dieOrder = sh.hitDice.map((h) => h.die);
  const dice = hitDiceLeft(ch.play, pools).sort((a, b) => dieOrder.indexOf(a.die) - dieOrder.indexOf(b.die));
  const diceText = (count: (d: (typeof dice)[number]) => number) =>
    dice
      .filter((d) => count(d) > 0)
      .map((d) => `${count(d)}d${d.die}`)
      .join("+");

  const firstComp = r.active.find((a) => a.el.type === "Companion")?.el ?? (ch.companions[0] ? r.reg.get(ch.companions[0].id) : undefined);
  const comp = firstComp
    ? companionFill(firstComp, ch.companions.find((c) => c.id === firstComp.id)?.name ?? firstComp.name, r.reg)
    : undefined;

  return {
    name: ch.name,
    background: head.background,
    // A multiclass carries each class's level ("Cleric 3 / Fighter 1"): the sheets read "Cleric / Fighter" and, where
    // class and level share a box, "Cleric / Fighter 4" (play-test, 2026-12-04).
    className: classLine(ch.classes.map((c) => ({ name: r.reg.get(c.classId)?.name ?? "", level: c.level }))),
    species: head.species,
    subclass: head.subclass === "-" ? "" : head.subclass,
    level: sh.level,
    xp: ch.xp,
    ac: sh.ac.value,
    shield: inv.some((x) => x.i.equipped && x.el?.type === "Armor" && /shield/i.test(x.el.name)),
    hpMax: sh.hp,
    hpCurrent: ch.play.hp ?? sh.hp,
    hpTemp: ch.play.tempHp,
    hdSpent: ch.play.hitDiceUsed,
    hdMax: sh.hitDice.map((h) => `${h.count}d${h.die}`).join("+"),
    hdLeft: diceText((d) => d.left) || (dice.length ? `0d${dice[0].die}` : ""),
    hdSpentText: dice.length > 1 ? diceText((d) => d.total - d.left) : String(ch.play.hitDiceUsed || ""),
    speed: String(sh.speed),
    size: head.size,
    darkvision: (() => {
      const v = r.active.find((a) => a.el.type === "Vision" && /darkvision/i.test(a.el.name));
      if (!v) return "";
      const ft = senseRange("darkvision", r.active, (n) => r.stats.get(n));
      if (ft > 0) return `${ft} ft`;
      const m = `${v.el.name} ${v.el.description}`.match(/(\d+)\s*(?:ft|feet)/i);
      return m ? `${m[1]} ft` : "60 ft";
    })(),
    inspiration: ch.play.inspiration,
    conditions: ch.play.conditions.join(", "),
    // The level lives in play.exhaustion; a condition of that name can only come from elsewhere, and means one level.
    exhaustion: ch.play.exhaustion ? String(ch.play.exhaustion) : ch.play.conditions.some((c) => /exhaustion/i.test(c)) ? "1" : "",
    deathSuccess: ch.play.deathSaves.success,
    deathFail: ch.play.deathSaves.fail,
    profBonus: signed(sh.proficiency),
    initiative: signed(sh.initiative) + (sh.initiativeDice ? `+${sh.initiativeDice}` : ""),
    passive: String(sh.passivePerception),
    abilities,
    skills,
    armorTraining,
    weaponTraining,
    tools: other.join(", "),
    toolsOnly: toolList.join(", "),
    weaponsOther: specificWeapons.join(", "),
    languages: sh.proficiencies.languages.join(", "),
    traits: feat(featureTypesOf("Species traits")).map((f) => line(f, 160)),
    feats: feat(featureTypesOf("Feats", "Background")).map((f) => line(f, 160)),
    classFeatures: feat(featureTypesOf("Class features", "Subclass features")).map((f) => line(f, 260)),
    // With nothing equipped, the sheet lists what the character carries rather than an empty table.
    // Every weapon the character carries, equipped or not (a Longbow on the back is still an attack, issue #3).
    weapons: sh.attacksCarried.map((a) => ({
      name: a.name,
      bonus: signed(a.bonus),
      damage: `${a.damage} ${a.damageType}`.trim(),
      notes: [a.properties, a.notes].filter(Boolean).join("; "),
    })),
    defenses: [
      sh.defenses.resistances.length && `Resistances: ${sh.defenses.resistances.join(", ")}.`,
      sh.defenses.immunities.length && `Immunities: ${sh.defenses.immunities.join(", ")}.`,
      sh.defenses.vulnerabilities.length && `Vulnerabilities: ${sh.defenses.vulnerabilities.join(", ")}.`,
      sh.defenses.conditions.length && `Condition immunities: ${sh.defenses.conditions.join(", ")}.`,
      // The armor table's Stealth column, said on the paper too (audit 2026-12-24).
      ...sh.skills.filter((k) => k.disadvantage).map((k) => `Disadvantage on Stealth checks (${k.disadvantage}).`),
    ]
      .filter(Boolean)
      .join(" "),
    casting,
    otherCasting: [
      ...pactLines,
      ...sh.casting
        .slice(1)
        .filter((c) => main && (c.dc !== main.dc || c.attack !== main.attack))
        .map(
          (c) =>
            `${c.name}: save DC ${c.dc}, attack ${signed(c.attack)}${c.ability ? ` (${c.ability.charAt(0).toUpperCase()}${c.ability.slice(1)})` : ""}`,
        ),
      // How many to prepare, where the whole spellbook is printed with blank boxes (C7.9).
      ...(opts.allSpells
        ? sh.casting
            .filter((c) => c.prepare && c.prepareMax > 0)
            .map((c) => `${c.name}: prepare ${c.prepareMax} spells each day (mark them in the spell list)`)
        : []),
    ],
    spells,
    spellbook, // The shield worn by name beside the armor: as a ticked box alone, a magic shield's name never reached the paper.
    armorWorn: [armor ? nm(armor) : "", ...inv.filter((x) => x.i.equipped && x.el?.type === "Armor" && /shield/i.test(x.el.name)).map(nm)]
      .filter(Boolean)
      .join(", "),
    weaponsText,
    otherGear: gear,
    magicItems: magic,
    coins: { cp: String(ch.coins.cp), sp: String(ch.coins.sp), ep: String(ch.coins.ep), gp: String(ch.coins.gp), pp: String(ch.coins.pp) },
    carryCapacity: String(sh.weight.capacity),
    pushDrag: String(sh.weight.capacity * 2),
    backstory: [ch.info.backstory, ch.info.allies && `Allies: ${ch.info.allies}`].filter(Boolean).join("\n\n"),
    personality: [
      ...sh.lists.map((l) => `${l.name}: ${l.texts.join(" ")}`),
      ch.info.traits && `Traits: ${ch.info.traits}`,
      ch.info.ideals && `Ideals: ${ch.info.ideals}`,
      ch.info.bonds && `Bonds: ${ch.info.bonds}`,
      ch.info.flaws && `Flaws: ${ch.info.flaws}`,
    ]
      .filter(Boolean)
      .join("\n"),
    appearance: [
      ch.info.gender,
      ch.info.age && `Age ${ch.info.age}`,
      ch.info.height,
      ch.info.weight,
      ch.info.eyes && `${ch.info.eyes} eyes`,
      ch.info.hair && `${ch.info.hair} hair`,
      ch.info.skin && `${ch.info.skin} skin`,
    ]
      .filter(Boolean)
      .join(", "),
    alignment: ch.info.alignment,
    notes: ch.notes,
    portrait: ch.portrait,
    companion: comp,
    body: {
      age: ch.info.age ?? "",
      height: ch.info.height ?? "",
      weight: ch.info.weight ?? "",
      eyes: ch.info.eyes ?? "",
      hair: ch.info.hair ?? "",
      skin: ch.info.skin ?? "",
      gender: ch.info.gender ?? "",
      deity: ch.info.deity ?? "",
      allies: ch.info.allies ?? "",
      player: ch.playerName ?? "",
    },
    featureList: mergeSameName(
      (
        [
          ["Class features", featureTypesOf("Class features", "Subclass features")],
          ["Species traits", featureTypesOf("Species traits")],
          ["Feats", featureTypesOf("Feats", "Background")],
        ] as [string, string[]][]
      ).flatMap(([group, types]) =>
        feat(types).map((f) => ({ group, name: f.name, usage: usageText(f), text: f.text.replace(/\s+/g, " ").trim() })),
      ),
    ),
  };
}

/**
 * One entry per name within a group: a feat and the feature it grants can share a name (Telekinetic and its shove,
 * Telepathic), which printed the name twice. Their texts are joined (an identical text once), usages kept.
 */
function mergeSameName(list: { group: string; name: string; usage: string; text: string }[]): typeof list {
  const out: typeof list = [];
  const at = new Map<string, number>();
  for (const f of list) {
    const k = `${f.group}|${f.name.toLowerCase()}`;
    const i = at.get(k);
    if (i === undefined) {
      at.set(k, out.length);
      out.push({ ...f });
      continue;
    }
    const into = out[i];
    if (f.text && !into.text.includes(f.text)) into.text = into.text ? `${into.text} ${f.text}` : f.text;
    // Two classes' features of one name are counted apart (Harness Divine Power of a Cleric and of a Paladin): both are
    // printed, each with its class (sheet.ts, countPoolsOnce).
    if (f.usage && !into.usage.split(" and ").includes(f.usage)) into.usage = into.usage ? `${into.usage} and ${f.usage}` : f.usage;
  }
  return out;
}

export { ABILITY_LABEL, SKILL_ABILITY, has };

/** Personality text split into the four boxes the sheets have. Labels may be singular or plural ("Ideal:" or "Ideals:"). */
export function splitPersonality(text: string): { traits: string; ideals: string; bonds: string; flaws: string; found: boolean } {
  const out = { traits: [] as string[], ideals: [] as string[], bonds: [] as string[], flaws: [] as string[] };
  let found = false;
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*([^:]{2,30}):\s*(.*)$/);
    const label = m?.[1].toLowerCase() ?? "";
    const key = /^(personality|traits?)\b/.test(label)
      ? "traits"
      : /^ideals?$/.test(label)
        ? "ideals"
        : /^bonds?$/.test(label)
          ? "bonds"
          : /^flaws?$/.test(label)
            ? "flaws"
            : undefined;
    if (key && m) {
      out[key].push(m[2].trim());
      found = true;
    }
  }
  return { traits: out.traits.join("\n"), ideals: out.ideals.join("\n"), bonds: out.bonds.join("\n"), flaws: out.flaws.join("\n"), found };
}

/** The magic items a sheet's `rows` item rows cannot hold and no other box names: "Boots of Elvenkind", "Ring of Protection (attuned)". */
export function magicBeyond(d: FillData, rows: number): string[] {
  return d.magicItems
    .slice(rows)
    .filter((m) => !m.listed || m.attuned)
    .map((m) => `${m.name}${m.attuned ? " (attuned)" : ""}`);
}

/** Catalog names read naturally in a comma-separated list: "Clothes, Traveler's" is "Traveler's Clothes", "Rope, Hempen (50 feet)" is "Hempen Rope (50 feet)". */
export function listName(name: string): string {
  const m = /^([^,()]+), ([^,()\d][^,()]*?)(\s*\(.*\))?$/.exec(name);
  if (!m) return name;
  if (/^ammunition$/i.test(m[1].trim())) return `${m[2]}${m[3] ?? ""}`;
  return `${m[2]} ${m[1].trim()}${m[3] ?? ""}`;
}
