/**
 * Before and after a move to 5e.tools ids (D6): what a player reads off the sheet, what is gone and why, and whether
 * the moved character keeps the rules. Shared by the test tier (migrate.test.ts) and Soul Forge Test's "Move
 * characters to 5e.tools" action, so both say the same thing.
 */
import type { Character } from "../aurora/character";
import { isModern } from "../aurora/edition";
import { resolve } from "../aurora/engine";
import type { ARegistry } from "../aurora/registry";
import { checkCharacter, type RefClass } from "../aurora/rulesCheck";
import { buildSheet, grantSource } from "../aurora/sheet";
import { nameKey } from "./concepts";
import { migrateToFiveTools, type Migration, type MoveOptions } from "./migrate";

/**
 * The spell a "Prepared spell ..." finding names, without the book beside it ("Wizard: Shield (Player's Handbook)"), as
 * nameKey writes it. By its first words alone, a wrong Shield would excuse a Shield of Faith.
 */
export const spellInFinding = (detail: string) =>
  nameKey(detail.slice(detail.indexOf(": ") + 2).replace(/ \([^()]*(?:\([^()]*\)[^()]*)*\)$/, ""));

/** The numbers and names a player reads off the sheet. Names as either provider writes them (nameKey). */
export function sheetFacts(r: ReturnType<typeof resolve>, reg: ARegistry) {
  const sh = buildSheet(r);
  const names = (t: RegExp) => [...new Set(r.active.filter((a) => t.test(a.el.type)).map((a) => nameKey(a.el.name)))].sort();
  return {
    hp: sh.hp,
    ac: sh.ac.value,
    prof: sh.proficiency,
    speed: sh.speed,
    init: sh.initiative,
    scores: sh.abilities.map((a) => a.score),
    saves: sh.abilities.map((a) => a.save),
    skills: sh.skills.map((k) => k.bonus),
    // A feat by its name alone ("Magic Initiate (Cleric)" is 5e.tools' Magic Initiate), and the 2024 Ability Score
    // Improvement is no feat in Aurora's copy: neither is a change a player sees.
    feats: [
      ...new Set(
        r.active
          .filter((a) => a.el.type === "Feat")
          .map((a) => nameKey(a.el.name.replace(/\s*\(.*\)$/, "")))
          .filter((n) => !/^ability score improvement/.test(n)),
      ),
    ].sort(),
    spells: [
      ...new Set(
        sh.casting.flatMap((c) => [...c.cantripsKnown, ...c.spells, ...c.granted]).map((p) => nameKey(reg.get(p.id)?.name ?? p.id)),
      ),
    ].sort(),
    languages: names(/^Language$/),
    // Gear as a count of entries that are on the sheet: the providers name items differently ("Rope, Hempen (50 feet)",
    // "Hempen Rope (50 feet)"); an item with no 5e.tools version is listed as dropped from the migration itself.
    gear: r.character.inventory.filter((it) => !it.id || !!reg.get(it.id)).length,
    companions: [...new Set(r.character.companions.map((c) => nameKey(c.id ? (reg.get(c.id)?.name ?? c.name) : c.name)))].sort(),
  };
}
export type SheetFacts = ReturnType<typeof sheetFacts>;

export interface MoveResult {
  name: string;
  migration: Migration;
  /** Fields that changed, as "field: before -> after" or "field: lost [..] gained [..]". */
  changed: string[];
  /** What the sheet had and no longer has, with why when the migration knows. */
  dropped: string[];
  /** Rules findings on the moved character (the app's rules check), each marked "(new)" or "(already before the move)". */
  rules: string[];
  /** How many of `rules` the original did not have. */
  newRules: number;
  /**
   * Differences that are 5e.tools being right where Aurora's data was silent, not the move's doing: a spell a feature
   * of the moved character lets it cast (the 2024 Druid's Wild Companion: Find Familiar; the 2024 Tiefling's
   * Thaumaturgy). Listed, not counted as a changed sheet.
   */
  explained: string[];
  /**
   * Losses the move cannot avoid: content 5e.tools does not have (a spell or an item only Aurora's files hold). Listed
   * and told to the player, counted apart from the move's own changes.
   */
  unavailable: string[];
}

/**
 * The move of a character whose old content is known by names only (nothing of it on the computer, nothing kept with
 * the character). There is no old sheet to compare with: the result says what could be placed and what could not, and
 * tells the player to check the rest by eye.
 */
function moveByNames(ch: Character, from: ARegistry, to: ARegistry, ref: RefClass[]): MoveResult {
  const migration = migrateToFiveTools(ch, from, to, { namesOnly: true });
  const r1 = resolve(migration.ch, to);
  const rules = checkCharacter(r1, buildSheet(r1), ref).map((f) => `${f.rule}: ${f.detail}`);
  return {
    name: ch.name,
    migration,
    changed: [],
    dropped: [],
    rules,
    newRules: rules.length,
    explained: [
      "Rebuilt from names alone: the content this character was built on is not on this computer and none was kept with it. Its class, species, background, levels and every pick that has a version in the loaded content are in place. What its old content gave by itself could not be read: check the ability scores (a species' own increases are not known), hit points and anything listed below as not placed.",
    ],
    unavailable: migration.unplaced.map((u) => `${u.name} (${u.choice})`),
  };
}

/** Moves one character and compares it. `from` holds both providers, `to` 5e.tools alone; `ref` is the rules reference. */
export function moveAndCompare(ch: Character, from: ARegistry, to: ARegistry, ref: RefClass[], opts: MoveOptions = {}): MoveResult {
  if (opts.namesOnly) return moveByNames(ch, from, to, ref);
  const r0 = resolve(ch, from);
  const before = sheetFacts(r0, from);
  const migration = migrateToFiveTools(ch, from, to);
  const r1 = resolve(migration.ch, to);
  const after = sheetFacts(r1, to);
  const changed: string[] = [];
  const dropped: string[] = [];
  const why = new Map<string, string>();
  for (const x of migration.noTwin) why.set(nameKey(x.name), `no 5e.tools version (${x.type})`);
  for (const x of migration.noTwin) if (/item|armor|weapon/i.test(x.type)) dropped.push(`gear: ${nameKey(x.name)} (no 5e.tools version)`);
  // A pick with no place: content 5e.tools has under no name of its kind (an old playtest spell, kept with its text) is
  // unavailable, not a change; otherwise no choice takes it.
  // The kinds of place left open for the player because the pick there has no 5e.tools version: "subclass",
  // "cantrip", "spell" (said so on the rules findings that follow from them).
  const openForPlayer = new Set<string>();
  for (const x of migration.unplaced) {
    const old = from.get(x.id);
    const none = !to.get(x.id) && !!old && !to.ofType(old.type).some((e) => nameKey(e.name) === nameKey(old.name));
    why.set(nameKey(x.name), none ? `no 5e.tools version (kept with its text)` : `no 5e.tools choice takes it (was in ${x.choice})`);
    if (none && old)
      openForPlayer.add(
        old.type === "Archetype"
          ? "subclass"
          : old.type === "Spell"
            ? Number(old.setters.level?.value ?? 1) === 0
              ? "cantrip"
              : "spell"
            : old.type,
      );
  }
  const explained: string[] = [];
  // The species or background has no 5e.tools version (Secret Identity, Cormanthor Refugee).
  const rootGone = migration.noTwin.some((x) => /^(Race|Background|Sub Race)$/.test(x.type));
  const unavailable: string[] = [];
  // Gear counted by entries: an item with no 5e.tools version is one fewer, and that is all.
  const gearGone = migration.noTwin.filter((x) => /item|armor|weapon/i.test(x.type)).length;
  // Spells a feature grants on the moved character (always prepared or cast through the feature), by name.
  const sh1 = buildSheet(r1);
  // Only where the feature that grants it was on the original too (by name): a grant from a choice the move made
  // itself (a Strixhaven college the auto-fill picked) is the move's doing and stays a change.
  const hadBefore = new Set(r0.active.map((x) => nameKey(x.el.name.replace(/^level \d+:\s*/i, ""))));
  // The sub race the original had is a species of its own on 5e.tools ("Halfling (Mark of Healing)"): what that
  // species grants (Healing Touch's Cure Wounds and Lesser Restoration) is the original's own sub race's.
  if (migration.speciesSwitched) hadBefore.add(nameKey(to.get(migration.speciesSwitched.to)?.name ?? ""));
  const species = r1.active.filter((x) => x.el.type === "Race").map((x) => x.el.name);
  const grantedNow = new Set(
    sh1.casting
      .flatMap((c) => [...c.granted, ...c.spells.filter((p) => p.granted)])
      .filter((p) => {
        const src = grantSource(r1, p);
        // A sub race is named with its species on 5e.tools ("Mark of Healing Halfling" for the original's "Mark of
        // Healing"): the same sub race.
        return !!src && (hadBefore.has(nameKey(src)) || species.some((sp) => hadBefore.has(nameKey(src.replace(sp, "").trim()))));
      })
      .map((p) => nameKey(to.get(p.id)?.name ?? p.id)),
  );
  for (const k of Object.keys(before) as (keyof SheetFacts)[]) {
    const a = before[k],
      b = after[k];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if ((k === "skills" || k === "ac") && rootGone) {
      unavailable.push(`${k}: changed with content 5e.tools does not have`);
      continue;
    }
    // Aura of Protection covers the paladin too: every save up by the same number (Aurora's data left the paladin out).
    if (
      k === "saves" &&
      Array.isArray(a) &&
      Array.isArray(b) &&
      r1.active.some((x) => /^aura of protection$/i.test(x.el.name.replace(/^level \d+:\s*/i, "")))
    ) {
      const d = (b as number[]).map((v, i) => v - (a as number[])[i]);
      if (d.every((v) => v === d[0] && v > 0)) {
        explained.push(`saves: +${d[0]} from Aura of Protection, which includes the paladin`);
        continue;
      }
    }
    // A Siren walks at 25 feet (Plane Shift: Ixalan, "Your base walking speed is 25 feet"); Aurora's copy said 30.
    if (k === "speed" && a === 30 && b === 25 && r1.active.some((x) => x.el.type === "Race" && /^siren$/i.test(x.el.name))) {
      explained.push("speed: a Siren walks at 25 feet (Plane Shift: Ixalan)");
      continue;
    }
    // The species changed to the one 5e.tools files the sub race under: its scores, speed and what follows from them
    // are that book's (Plane Shift: Zendikar's elf: Wisdom +2, the Joraga Dexterity +1, where Aurora's copy hung the
    // Joraga under the Player's Handbook Elf's Dexterity +2).
    if (migration.speciesSwitched && /^(scores|saves|skills|speed|ac|init|hp)$/.test(k)) {
      explained.push(`${k}: the species is ${to.get(migration.speciesSwitched.to)?.name}, as 5e.tools files the sub race`);
      continue;
    }
    if (k === "gear" && typeof a === "number" && typeof b === "number" && a - b === gearGone) {
      unavailable.push(`gear: ${gearGone} item(s) with no 5e.tools version`);
      continue;
    }
    if (k === "spells") {
      const lost = (a as string[]).filter((x) => !(b as string[]).includes(x));
      const got = (b as string[]).filter((x) => !(a as string[]).includes(x));
      const byFeature = got.filter((x) => grantedNow.has(x));
      for (const x of byFeature) explained.push(`spells: ${x} (a feature of the character grants it on 5e.tools content)`);
      // Filled by the move where the original had a place 5e.tools counts and the original did not fill (the same
      // cantrip twice in one choice, a choice Aurora's copy did not ask): listed for the player under "Chosen for you".
      const filledNames = new Set(migration.filled.map((f) => nameKey(f.replace(/^[^:]*:\s*/, ""))));
      const byFill = got.filter((x) => !grantedNow.has(x) && filledNames.has(x));
      for (const x of byFill)
        explained.push(`spells: ${x} (filled where the original repeated a pick or left a place open; listed for the player)`);
      const lostGone = lost.filter((x) => /no 5e\.tools version/.test(why.get(x) ?? ""));
      for (const x of lostGone) {
        unavailable.push(`spells: ${x}`);
        dropped.push(`spells: ${x} (${why.get(x)})`);
      }
      if (lostGone.length === lost.length && byFeature.length + byFill.length === got.length) continue;
    }
    // A skill, save or language gained only through a choice the move filled (5e.tools asks it, Aurora's copy did not,
    // or the original left it open): listed for the player under "Chosen for you", so explained, not a change.
    const filledText = ` ${nameKey(migration.filled.join(" | "))} `;
    if ((k === "skills" || k === "saves") && Array.isArray(a) && Array.isArray(b) && typeof a[0] === "number") {
      const names = k === "skills" ? sh1.skills.map((x) => nameKey(x.name)) : sh1.abilities.map((x) => nameKey(x.id));
      const idx = (a as number[]).flatMap((v, i) => (v !== (b as number[])[i] ? [i] : []));
      if (idx.length && idx.every((i) => (b as number[])[i] > (a as number[])[i] && filledText.includes(` ${names[i]}`))) {
        explained.push(`${k}: ${idx.map((i) => names[i]).join(", ")} (a choice the move filled; listed for the player)`);
        continue;
      }
    }
    if (k === "languages" && Array.isArray(a) && Array.isArray(b)) {
      const lost = (a as string[]).filter((x) => !(b as string[]).includes(x));
      const got = (b as string[]).filter((x) => !(a as string[]).includes(x));
      if (!lost.length && got.length && got.every((x) => filledText.includes(` ${x}`))) {
        explained.push(`languages: ${got.join(", ")} (a choice the move filled; listed for the player)`);
        continue;
      }
    }
    // Every 2024 character knows Common ("Common plus two languages", PHB 2024, chapter 2). Aurora's 2024 copy asks
    // three picks and lets Common go unpicked; 5e.tools gives it, and the three picks stay.
    if (
      k === "languages" &&
      Array.isArray(a) &&
      Array.isArray(b) &&
      (b as string[]).filter((x) => !(a as string[]).includes(x)).join() === "common" &&
      (a as string[]).every((x) => (b as string[]).includes(x)) &&
      r1.active.some((x) => x.el.type === "Class" && isModern(x.el))
    ) {
      explained.push("languages: common (every 2024 character knows Common; the original's picks left it out)");
      continue;
    }
    if (Array.isArray(a) && Array.isArray(b) && (typeof a[0] === "string" || typeof b[0] === "string")) {
      const lost = (a as string[]).filter((x) => !(b as string[]).includes(x));
      const got = (b as string[]).filter((x) => !(a as string[]).includes(x));
      const gone = (x: string) => /no 5e\.tools version/.test(why.get(x) ?? "");
      if (!got.length && lost.length && lost.every(gone)) {
        for (const x of lost) {
          unavailable.push(`${k}: ${x}`);
          dropped.push(`${k}: ${x} (${why.get(x)})`);
        }
        continue;
      }
      // The 2024 rules fold the elemental languages into Primordial (the converter points them there).
      // Or the character speaks Primordial already, which the elemental tongues are dialects of (PHB 2014, chapter 4:
      // "Primordial ... Auran, Aquan, Ignan, and Terran"); the place the dialect had is filled and listed for the player.
      if (
        k === "languages" &&
        lost.length &&
        lost.every((x) => /^(auran|aquan|ignan|terran)$/.test(x)) &&
        (b as string[]).includes("primordial") &&
        got.every((x) => x === "primordial" || filledText.includes(` ${x}`))
      ) {
        explained.push(`languages: ${lost.join(", ")} is a dialect of Primordial, which the character speaks`);
        continue;
      }
      if (k === "languages" && got.every((x) => x === "primordial") && lost.every((x) => /^(auran|aquan|ignan|terran)$/.test(x))) {
        explained.push(`languages: ${lost.join(", ")} is Primordial`);
        continue;
      }
      // What a species or background gave, where it has no 5e.tools version: the move cannot know it.
      if (k === "languages" && rootGone) {
        unavailable.push(`languages: ${lost.join(", ")} (from content 5e.tools does not have)`);
        continue;
      }
      // A feat the original had without listing it as one (Aurora's 2024 backgrounds give Magic Initiate as a feature
      // whose choices say "(Magic Initiate)").
      const hadAsChoices = (x: string) => r0.slots.some((sl) => nameKey(sl.rule.name).includes(x));
      if (k === "feats" && !lost.length && got.every(hadAsChoices)) {
        for (const x of got) explained.push(`feats: ${x} (the original had its choices, not listed as a feat)`);
        continue;
      }
      // The same option filed as another kind (College of Swords' Dueling: a feat in Aurora, a fighting style in 5e.tools).
      const stillHas = (x: string) => r1.active.some((y) => nameKey(y.el.name) === x);
      if (k === "feats" && !got.length && lost.every(stillHas)) {
        for (const x of lost)
          explained.push(`feats: ${x} (still had, as a ${r1.active.find((y) => nameKey(y.el.name) === x)!.el.type.toLowerCase()})`);
        continue;
      }
      changed.push(`${k}: lost [${lost.join(", ")}] gained [${got.join(", ")}]`);
      for (const x of lost) dropped.push(`${k}: ${x}${why.has(x) ? ` (${why.get(x)})` : ""}`);
    } else changed.push(`${k}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
  }
  // The original's findings too, so a finding the move brought is told from one the character already had (Aurora let
  // through what 5e.tools' rules do not, such as a feat taken without its prerequisite).
  // "Class not in the rules reference" is about the reference (not loaded, or a class it lacks), not the character.
  const about = (f: { rule: string }) => !/Class not in the rules reference/.test(f.rule);
  const foundBefore = checkCharacter(r0, buildSheet(r0), ref).filter(about);
  const was = new Set(foundBefore.map((f) => f.rule));
  // The spells whose pick was against the rules on the original ("Spell (Bard): False Life", a 2014 spell in a 2024
  // class's choice). Where 5e.tools has the class prepare from its list, that pick is a prepared spell now, and the
  // rules check names it as one ("Prepared spell from the other edition's rules"): the same fault, not a new one.
  const wrongPickBefore = foundBefore
    .filter((f) => /does not offer|does not meet its requirements/.test(f.rule))
    .map((f) => nameKey(f.detail.slice(f.detail.lastIndexOf(": ") + 2)))
    .filter(Boolean);
  const samePickBefore = (f: { rule: string; detail: string }) => {
    if (!/^Prepared spell /.test(f.rule)) return false;
    return wrongPickBefore.includes(spellInFinding(f.detail));
  };
  const found = checkCharacter(r1, buildSheet(r1), ref).filter(about);
  let newRules = 0;
  // A subclass kept as built for the player's decision is against the newer rules until they decide: said as such,
  // not counted as a finding the move brought.
  const pending = new Set(migration.decisions.map((d) => nameKey(to.get(d.older)?.name ?? "")));
  const rules = found.map((f) => {
    const pendingHere = [...pending].some((p) => p && ` ${nameKey(f.detail)} `.includes(` ${p} `));
    if (/does not offer|does not meet its requirements|repeats something/.test(f.rule) && pendingHere)
      return `${f.rule}: ${f.detail} (kept as built: the player's decision on Build)`;
    const isNew = !was.has(f.rule) && !samePickBefore(f);
    // Findings that are not the move's doing, said as such (and not counted as brought by it): content 5e.tools does
    // not have; a choice left open because the original's pick there has no 5e.tools version; the player's own pick
    // against a rule 5e.tools states and Aurora's data did not (the move keeps picks as built; the auto-fill never
    // picks against the rules).
    if (isNew && /Content refers to something missing/.test(f.rule)) return `${f.rule}: ${f.detail} (content 5e.tools does not have)`;
    if (isNew && /A required choice is not made/.test(f.rule) && (migration.noTwin.length || migration.unplaced.length))
      return `${f.rule}: ${f.detail} (left open: the original's pick has no 5e.tools version)`;
    // The counts that follow from such a place: no subclass yet, a cantrip or spell short of the class table.
    const shortOf =
      f.rule === "Subclass" && /has 0$/.test(f.detail)
        ? "subclass"
        : /^Cantrips known/.test(f.rule)
          ? "cantrip"
          : /^Spells known/.test(f.rule)
            ? "spell"
            : "";
    if (isNew && shortOf && openForPlayer.has(shortOf))
      return `${f.rule}: ${f.detail} (left open: the original's pick has no 5e.tools version)`;
    if (isNew && /repeats something/.test(f.rule) && (migration.ownRepeats ?? []).some((n) => f.detail.includes(`: ${n} (`)))
      return `${f.rule}: ${f.detail} (kept as built: the original made this pick twice)`;
    if (isNew && /does not meet its requirements|Feat requirements not met|does not offer/.test(f.rule))
      return `${f.rule}: ${f.detail} (the player's pick, against a rule 5e.tools states and Aurora's data did not)`;
    if (isNew) newRules++;
    return `${f.rule}: ${f.detail} (${isNew ? "new" : "already before the move"})`;
  });
  // The picks kept against the 5e.tools rules are the rules check's "does not meet its requirements" findings already;
  // the character's notes list them (moveNote).
  return { name: ch.name || "(unnamed)", migration, changed, dropped, rules, newRules, explained, unavailable };
}

/** A readable report over many moved characters: totals first, then each character with anything to say. */
export function moveReport(results: MoveResult[]): string {
  const count = (pick: (r: MoveResult) => string[]) => {
    const m = new Map<string, number>();
    for (const r of results) for (const x of new Set(pick(r).map((s) => s.replace(/ \(.*$/, "")))) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40)
      .map(([k, v]) => `- ${k} (${v})`);
  };
  const fieldOf = (s: string) => s.replace(/:.*$/, "");
  const decided = (x: string) => /kept as built/.test(x);
  const notMove = (x: string) =>
    /\((content 5e\.tools does not have|left open: the original's pick|the player's pick, against a rule)/.test(x);
  const clean = results.filter((r) => !r.changed.length && !r.rules.some((x) => !decided(x))).length;
  const waiting = results.filter((r) => r.migration.decisions.length).length;
  const onlyUnavailable = results.filter((r) => !r.changed.length && r.unavailable.length).length;
  const lines = [
    "# Characters moved to 5e.tools",
    "",
    `${results.length} characters: ${clean} unchanged and within the rules (${waiting} with a subclass decision waiting on Build; ${onlyUnavailable} of them losing only content 5e.tools does not have), ${results.filter((r) => r.changed.length).length} with a changed sheet, ${results.filter((r) => r.dropped.length).length} with something dropped, ${results.filter((r) => r.rules.some((x) => !decided(x))).length} with a rules finding (${results.filter((r) => r.newRules > 0).length} with one the move brought; ${results.filter((r) => r.rules.some(notMove)).length} with the original's own: a pick against a rule 5e.tools states, or content it does not have).`,
    "",
    "The originals are untouched; each moved character is a new copy.",
    "",
    "## Changed fields",
    ...count((r) => r.changed.map(fieldOf)),
    "",
    "## Dropped",
    ...count((r) => r.dropped),
    "",
    "## Explained (5e.tools right where Aurora's data was silent; not counted as changes)",
    ...count((r) => r.explained),
    "",
    "## Rules findings",
    ...count((r) =>
      r.rules.filter((x) => !decided(x)).map((x) => `${x.replace(/: .*$/, "")} ${/\(new\)$/.test(x) ? "[new]" : "[already before]"}`),
    ),
    "",
    "## Subclass decisions waiting on Build",
    ...count((r) => r.migration.decisions.map((d) => d.what)),
    "",
    "## Each character",
    "",
  ];
  for (const r of results) {
    if (!r.changed.length && !r.rules.length) continue;
    lines.push(`### ${r.name}`);
    if (r.dropped.length) lines.push("Dropped:", ...r.dropped.map((x) => `- ${x}`));
    if (r.changed.length) lines.push("Changed:", ...r.changed.map((x) => `- ${x}`));
    if (r.rules.length) lines.push("Rules:", ...r.rules.map((x) => `- ${x}`));
    lines.push("");
  }
  return lines.join("\n");
}

/** What a moved character's notes say about the move: the older-build notice's "what moved". */
export function moveNote(r: MoveResult): string {
  const parts = [`Moved to 5e.tools content (${new Date().toISOString().slice(0, 10)}).`];
  if (r.migration.moved) parts.push(`${r.migration.moved} entries now point at their 5e.tools versions.`);
  if (r.dropped.length) parts.push("No longer on the sheet:", ...r.dropped.map((x) => `- ${x}`));
  const other = r.changed.filter((c) => !/^(feats|spells|languages|gear|companions):/.test(c));
  if (other.length) parts.push("Numbers that changed:", ...other.map((x) => `- ${x}`));
  if (r.migration.unplaced.length)
    parts.push("Earlier picks no choice takes now:", ...r.migration.unplaced.map((u) => `- ${u.choice}: ${u.name}`));
  if (r.migration.customItems.length)
    parts.push("Gear 5e.tools has no version of, kept as custom items (Equipment):", ...r.migration.customItems.map((x) => `- ${x}`));
  if (r.migration.textKept.length)
    parts.push(
      "Content 5e.tools has no version of, kept in the file and written out here so nothing is lost:",
      ...r.migration.textKept.map((x) => `- ${x.name} (${x.type}): ${x.text}`),
    );
  if (r.migration.kept.length)
    parts.push("Your picks 5e.tools has no choice for, kept all the same:", ...r.migration.kept.map((x) => `- ${x}`));
  if (r.migration.decisions.length)
    parts.push(
      "For you to decide (on Build): subclasses kept as built where the newer rules have their own version:",
      ...r.migration.decisions.map((d) => `- ${d.what}`),
    );
  if (r.migration.filled.length)
    parts.push("Chosen for you, to look over (change them on Build):", ...r.migration.filled.map((x) => `- ${x}`));
  if (r.migration.againstRules.length)
    parts.push("Your picks the 5e.tools rules rule out, kept as you made them:", ...r.migration.againstRules.map((x) => `- ${x}`));
  if (r.rules.length) parts.push("Rules to check:", ...r.rules.map((x) => `- ${x}`));
  return parts.join("\n");
}
