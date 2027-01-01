/**
 * Corrections to the content, applied when the registry is built (plan principle P3: fix data in data). Each one
 * says what is wrong in AuroraLegacy and why the fix is right. The content linter finds these; the lint test fails
 * on any new finding that is neither fixed here nor accepted in LINT_ACCEPTED.
 */
import { ITEM_UNLOCKED } from "./bearer";
import { giantsBane } from "./giantsBane";
import { itemAttacks } from "./itemAttacks";
import type { AElement, ARule } from "./types";

/** IDs written wrongly where a requirement names them: the wrong ID never matches, so the rule silently fails. */
export const ID_TYPOS: Record<string, string> = {
  // "DEXTERIY": increasing and decreasing the same ability (DMG adjusted scores) was not excluded for Dexterity.
  ID_WOTC_DMG_ADJUSTED_ABILITY_SCORE_DECREASE_DEXTERIY: "ID_WOTC_DMG_ADJUSTED_ABILITY_SCORE_DECREASE_DEXTERITY",
  ID_WOTC_DMG24_ADJUSTED_ABILITY_SCORE_DECREASE_DEXTERIY: "ID_WOTC_DMG24_ADJUSTED_ABILITY_SCORE_DECREASE_DEXTERITY",
  // Martial Adept gives an extra superiority die to a character who already has Combat Superiority (PHB p.168).
  ID_ARCHETYPE_FEATURE_BATTLE_MASTER_COMBAT_SUPERIORITY: "ID_WOTC_PHB_ARCHETYPE_FEATURE_BATTLE_MASTER_COMBAT_SUPERIORITY",
  // "ARCANA_EYE": the Theurgy wizard's Arcana Domain spell is Arcane Eye.
  ID_PHB_SPELL_ARCANA_EYE: "ID_PHB_SPELL_ARCANE_EYE",
  ID_WOTC_PHB24_SPELL_ARCANA_EYE: "ID_WOTC_PHB24_SPELL_ARCANE_EYE",
  // "VULNERAILITY": a damage vulnerability that never showed.
  ID_INTERNAL_CONDITION_DAMAGE_VULNERAILITY_BLUDGEONING: "ID_INTERNAL_CONDITION_DAMAGE_VULNERABILITY_BLUDGEONING",
  // "WOCT": the Initiate background's dissenter variant.
  ID_WOCT_PSA_BACKGROUND_FEATURE_DISSENTER_SHELTER_OF_DISSENTERS: "ID_WOTC_PSA_BACKGROUND_FEATURE_DISSENTER_SHELTER_OF_DISSENTERS",
};

/** Class spell lists missing a class the rules give (found by the 5e.tools spell list cross-check). */
/**
 * Wrong words in a description, fixed in place: [what the content says, what the book says]. The 2024 Ranger's,
 * Criminal's and Hermit's starting gold is in GP in the Player's Handbook; the content has CP, which put 7 copper on
 * the sheet where 7 gold belongs (GitHub issue #3).
 */
export const TEXT_FIXES: Record<string, [string, string][]> = {
  ID_WOTC_PHB24_CLASS_RANGER: [["Explorer's Pack, and 7 CP;", "Explorer's Pack, and 7 GP;"]],
  ID_WOTC_PHB24_BACKGROUND_CRIMINAL: [["Traveler's Clothes, 16 CP;", "Traveler's Clothes, 16 GP;"]],
  ID_WOTC_PHB24_BACKGROUND_HERMIT: [["Traveler's Clothes, 16 CP;", "Traveler's Clothes, 16 GP;"]],
  // Tactical Shift (Fighter 5): the book says half your Speed; the content printed the whole Speed.
  ID_WOTC_PHB24_CLASS_FEATURE_FIGHTER_SECOND_WIND: [["can move up to {{speed}} without", "can move up to half your Speed without"]],
};

/**
 * Wrong stat values: [stat name, what the content says, what the rules say]. The Giant Soul Sorcerer's Jotun
 * Resilience adds 1 hit point per sorcerer level, the content adds the total level.
 */
export const STAT_FIXES: Record<string, [string, string, string][]> = {
  ID_WOTC_UA_ARCHETYPE_FEATURE_GIANT_SOUL_JOTUN_RESILIENCE: [["hp", "level", "level:sorcerer"]],
};

/**
 * Statistics an element states and does not add where the rules put them. Aura of the Sentinel (Oath of the Watchers,
 * Tasha's): "you all gain a bonus to initiative equal to your proficiency bonus"; Aurora's copy keeps the number for the
 * text only ("aura of the sentinel:initiative"), and the paladin's initiative lacked it (found 2026-11-17 by the rules
 * check's own initiative).
 */
/** Aurora keeps the aura's number for the text only ("aura of protection:save bonus": the Charisma modifier, at least 1). */
const AURA_OF_PROTECTION = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"].map((a) => ({
  name: `${a}:save:misc`,
  value: "aura of protection:save bonus",
}));
export const STATS_ADD: Record<string, { name: string; value: string; bonus?: string }[]> = {
  // "The shard can't raise your Strength score above 22": past 20, as Aurora's own entry has it.
  ID_5ET_ITEM_KFTGV_SHARD_OF_XELUAN: [{ name: "strength:max:extra", value: "2" }],
  // "You add a d10 to your initiative" (2014), "1d10 to your Initiative rolls" (2024): the content has the text only.
  ID_WOTC_DMG_MAGIC_ITEM_SWORD_OF_KAS: [{ name: "initiative:d10", value: "1" }],
  ID_WOTC_DMG24_MAGIC_ITEM_SWORD_OF_KAS: [{ name: "initiative:d10", value: "1" }],
  // "+3 bonus to any spell attack rolls and spell saving throw DCs that use Charisma": the content has the text only.
  ID_WOTC_BOMT_MAGIC_ITEM_JESTERS_MASK: ["attack", "dc"].map((x) => ({ name: `spellcasting:${x}:charisma`, value: "3" })),
  ID_WOTC_TCOE_ARCHETYPE_FEATURE_OATH_OF_THE_WATCHERS_AURA_OF_THE_SENTINEL: [{ name: "initiative", value: "proficiency" }],
  // Aura of Protection: "whenever you or a friendly creature within 10 feet of you must make a saving throw, the
  // creature gains a bonus to the saving throw equal to your Charisma modifier (with a minimum bonus of +1)" (PHB 2014
  // p.85; PHB 2024 the same for "you and your allies"). The paladin's own saves lacked it (audit 2026-12-24).
  ID_WOTC_PHB_CLASS_FEATURE_PALADIN_AURA_OF_PROTECTION: AURA_OF_PROTECTION,
  ID_WOTC_PHB24_CLASS_FEATURE_PALADIN_AURA_OF_PROTECTION: AURA_OF_PROTECTION,
};

/**
 * A grant at the wrong level. The 2024 Circle of the Moon Spells: Fount of Moonlight at Druid level 7 (PHB 2024, the
 * Circle of the Moon Spells table); Aurora's copy gives it at 9. Found 2026-11-17 by the rules check's subclass-spell
 * check, then every Aurora subclass's spells were swept against the rules reference (only this one has an effect).
 */
export const GRANT_LEVEL_FIX: Record<string, [string, number][]> = {
  ID_WOTC_PHB24_ARCHETYPE_FEATURE_DRUID_MOON_CIRCLE_OF_MOON_SPELLS: [["ID_WOTC_PHB24_SPELL_FOUNT_OF_MOONLIGHT", 7]],
};

export const SPELL_LIST_ADD: Record<string, string[]> = {
  // Tasha's artificer spell list includes Frostbite (Xanathar's); the other Xanathar's cantrips already have it.
  ID_XGTE_SPELL_FROSTBITE: ["Artificer"],
};

const SPELLCASTING_OR_PACT = "ID_INTERNAL_GRANTS_SPELLCASTING_FEATURE||ID_INTERNAL_GRANTS_PACT_MAGIC_FEATURE";

/** Feat prerequisites the content leaves out (found by the 5e.tools feat prerequisite probe). */
export const REQUIREMENTS_SET: Record<string, string> = {
  // Tasha's: "Prerequisite: Spellcasting or Pact Magic feature" (TCE p.79, p.80); the content has none.
  ID_WOTC_TCOE_FEAT_ELDRITCH_ADEPT: SPELLCASTING_OR_PACT,
  ID_WOTC_TCOE_FEAT_METAMAGIC_ADEPT: SPELLCASTING_OR_PACT,
  // 2014 War Caster: "Prerequisite: The ability to cast at least one spell" (PHB p.170); the content had only the
  // rule against taking both versions. [type:spell] is how the content says it for Spell Sniper.
  ID_PHB_FEAT_WARCASTER: "([type:spell],!ID_WOTC_PHB24_FEAT_WAR_CASTER)||ID_WOTC_PHB_GRANTS_FEAT_UNLOCKER",
};

/** What a dragon mask gives one who resists its damage already ("you instead have immunity"), which the content has as a comment. */
const maskImmunity = (damage: string) => ({
  type: "Condition",
  id: `ID_INTERNAL_CONDITION_DAMAGE_IMMUNITY_${damage}`,
  requirements: `ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_${damage}`,
});
const MASKS = { BLACK: "ACID", BLUE: "LIGHTNING", GREEN: "POISON", RED: "FIRE", WHITE: "COLD" };
/**
 * Grants the content forgets: the artificer's Spellcasting is a Spellcasting feature too (a marker other rules ask
 * for), and the 2024 druid is trained in the Herbalism Kit (PHB 2024 p.78; the class text says so, no rule gives it;
 * found by the class training cross-check).
 */
export const GRANTS_ADD: Record<string, { type: string; id: string; requirements?: string }[]> = {
  ...Object.fromEntries(Object.entries(MASKS).map(([c, damage]) => [`ID_WOTC_HOTDQ_MAGIC_ITEM_${c}_DRAGON_MASK`, [maskImmunity(damage)]])),
  // "You gain the Damage Absorption from each of the five dragon masks."
  ID_WOTC_ROT_MAGIC_ITEM_MASK_OF_THE_DRAGON_QUEEN: Object.values(MASKS).flatMap((d) => [
    { type: "Condition", id: `ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_${d}` },
    maskImmunity(d),
  ]),
  // The 2014 Ring of Fire Elemental Command resists fire from the start; its immunity comes after the deed.
  ID_WOTC_DMG_MAGIC_ITEM_RING_OF_FIRE_ELEMENTAL_COMMAND: [{ type: "Condition", id: "ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_FIRE" }],
  ID_WOTC_ERLW_CLASS_FEATURE_ARTIFICER_SPELLCASTING: [{ type: "Grants", id: "ID_INTERNAL_GRANTS_SPELLCASTING_FEATURE" }],
  ID_WOTC_TCOE_CLASS_FEATURE_ARTIFICER_SPELLCASTING: [{ type: "Grants", id: "ID_INTERNAL_GRANTS_SPELLCASTING_FEATURE" }],
  ID_WOTC_UA_CLASS_FEATURE_ARTIFICER_SPELLCASTING: [{ type: "Grants", id: "ID_INTERNAL_GRANTS_SPELLCASTING_FEATURE" }],
  ID_WOTC_PHB24_CLASS_DRUID: [
    { type: "Proficiency", id: "ID_PROFICIENCY_TOOL_PROFICIENCY_HERBALISM_KIT", requirements: "!ID_WOTC_PHB24_MULTICLASS_DRUID" },
  ],
  // Gunner (TCE p.80) grants proficiency with firearms outright. The content grants the DMG's firearms group, which
  // only applies with the DMG's optional Firearms rule switched on (right for the Eberron Artificer, whose firearms are
  // the DM's call), so a Gunner was proficient with none. Found by the class audit (src/aurora/classAudit.test.ts).
  ID_WOTC_TCOE_FEAT_GUNNER: [
    "RENAISSANCE_FIREARMS_PISTOL",
    "RENAISSANCE_FIREARMS_MUSKET",
    "MODERN_FIREARMS_PISTOL_AUTOMATIC",
    "MODERN_FIREARMS_REVOLVER",
    "MODERN_FIREARMS_RIFLE_HUNTING",
    "MODERN_FIREARMS_RIFLE_AUTOMATIC",
    "MODERN_FIREARMS_SHOTGUN",
    "FUTURISTIC_FIREARMS_LASER_PISTOL",
    "FUTURISTIC_FIREARMS_ANTIMATTER_RIFLE",
    "FUTURISTIC_FIREARMS_LASER_RIFLE",
  ].map((w) => ({ type: "Proficiency", id: `ID_WOTC_DMG_PROFICIENCY_WEAPON_${w}` })),
};

/**
 * Items whose every rule waits for a deed the text asks first, and the deed (the switch on the item): the four 2014
 * Rings of Elemental Command gave at once what comes only "if you help slay" an elemental (DMG p.190).
 */
export const AFTER_DEED: Record<string, string> = Object.fromEntries(
  (["an AIR", "an EARTH", "a FIRE", "a WATER"] as const).map((x) => {
    const [article, kind] = x.split(" ");
    return [
      `ID_WOTC_DMG_MAGIC_ITEM_RING_OF_${kind}_ELEMENTAL_COMMAND`,
      `Helped slay ${article} ${kind.toLowerCase()} elemental while attuned`,
    ];
  }),
);

/**
 * Grants the content gets wrong: [what it grants, what the rules grant]. The Monsters of the Multiverse Deep Gnome
 * is Small (MotM p.12); the content makes it Medium (found by the Aurora / 5e.tools cross-check).
 */
export const GRANTS_REPLACE: Record<string, [string, string][]> = {
  ID_WOTC_MOTM_RACE_DEEP_GNOME: [["ID_SIZE_MEDIUM", "ID_SIZE_SMALL"]],
};

/**
 * Choices the content leaves out. The Witherbloom Student speaks one language of the player's choice (Strixhaven: A
 * Curriculum of Chaos p.34, "Languages: One of your choice"); the content has the skills and the herbalism kit only
 * (found by "Training by source", 2026-11-19).
 */
export const SELECTS_ADD: Record<string, { type: string; name: string; supports: string; number: number }[]> = {
  ID_WOTC_SCOC_BACKGROUND_WITHERBLOOM_STUDENT: [
    { type: "Language", name: "Language (Witherbloom Student)", supports: "Standard||Exotic", number: 1 },
  ],
};

/**
 * Choices in a class's multiclass block that draw on the wrong list: [what the content offers, what the rules offer].
 * A character multiclassing into the 2024 Rogue takes one skill from the 2024 Rogue's list (PHB 2024 p.45 and p.129);
 * the content offers the 2014 list, which also has Performance (found by "Training by source", 2026-11-19).
 */
export const MULTICLASS_SUPPORTS_FIX: Record<string, [string, string][]> = {
  ID_WOTC_PHB24_CLASS_ROGUE: [["Skill,Rogue", "Skill,PHB24 Rogue"]],
};

/** Linter findings that are right as they are (a requirement ruling out content that is not part of AuroraLegacy). */
export const LINT_ACCEPTED = [
  "ID_KBP_DMBD_CLASS_FEATURE_ANTIPALADIN_UNHOLY_SMITE", // homebrew Antipaladin, ruled out by Divine Smite
  "ID_KBP_DMBD_CLASS_FEATURE_ANTIPALADIN_IMPROVED_UNHOLY_SMITE",
  "ID_WOTC_PHB_CLASS_FEATURE_ELDRITCH_INVOCATION_ELDRITCH_SPEAR", // the 2024 Eldritch Spear rules out a 2014 one
];

/**
 * A table's own entry. The tables are plain objects and the keys come from content: an id that is "__proto__",
 * "constructor" or "toString" (a damaged or hostile file) must find nothing, not what every object inherits. Found by
 * the nightly run of 2026-11-28: a grant of "__proto__" came out with an object for its id and broke the engine.
 */
const own = <T>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

const fixReq = (req: string | undefined) => (req ? req.replace(/ID_[A-Z0-9_]+/g, (id) => own(ID_TYPOS, id) ?? id) : req);

/** Applies the corrections to one element, in place. */
export function applyContentFixes(el: AElement): void {
  el.requirements = fixReq(el.requirements);
  // Mistyped IDs in grants too (a damage vulnerability spelled "VULNERAILITY").
  if (el.rules.some((r) => r.kind === "grant" && own(ID_TYPOS, r.id)))
    el.rules = el.rules.map((r) => (r.kind === "grant" && own(ID_TYPOS, r.id) ? { ...r, id: own(ID_TYPOS, r.id) ?? r.id } : r));
  if (own(REQUIREMENTS_SET, el.id)) el.requirements = own(REQUIREMENTS_SET, el.id);
  for (const [from, to] of own(TEXT_FIXES, el.id) ?? []) {
    el.description = el.description.split(from).join(to);
    // The sheet's own copies of the text (one per level) get the same fix.
    if (el.sheet?.descriptions)
      el.sheet = {
        ...el.sheet,
        descriptions: el.sheet.descriptions.map((d) => (d.text ? { ...d, text: d.text.split(from).join(to) } : d)),
      };
  }
  for (const [name, from, to] of own(STAT_FIXES, el.id) ?? [])
    el.rules = el.rules.map((r) => (r.kind === "stat" && r.name === name && r.value === from ? { ...r, value: to } : r));
  for (const sel of own(SELECTS_ADD, el.id) ?? [])
    if (!el.rules.some((r) => r.kind === "select" && r.type === sel.type)) el.rules = [...el.rules, { kind: "select", ...sel } as ARule];
  if (el.multiclass)
    for (const [from, to] of own(MULTICLASS_SUPPORTS_FIX, el.id) ?? [])
      el.multiclass = {
        ...el.multiclass,
        rules: el.multiclass.rules.map((r) => (r.kind === "select" && r.supports === from ? { ...r, supports: to } : r)),
      };
  for (const [from, to] of own(GRANTS_REPLACE, el.id) ?? [])
    el.rules = el.rules.map((r) => (r.kind === "grant" && r.id === from ? { ...r, id: to } : r));
  for (const st of own(STATS_ADD, el.id) ?? [])
    if (!el.rules.some((r) => r.kind === "stat" && r.name === st.name)) el.rules = [...el.rules, { kind: "stat", ...st }];
  for (const [id, level] of own(GRANT_LEVEL_FIX, el.id) ?? [])
    el.rules = el.rules.map((r) => (r.kind === "grant" && r.id === id ? { ...r, level } : r));
  const deed = own(AFTER_DEED, el.id);
  if (deed && !el.setters.unlock) {
    el.rules = el.rules.map((r) => ({ ...r, requirements: r.requirements ? `${r.requirements},${ITEM_UNLOCKED}` : ITEM_UNLOCKED }));
    el.setters = { ...el.setters, unlock: { value: deed, attrs: {} } };
  }
  for (const g of own(GRANTS_ADD, el.id) ?? [])
    if (!el.rules.some((r) => r.kind === "grant" && r.id === g.id)) el.rules = [...el.rules, { kind: "grant", ...g }];
  if (/^(?:Magic Item|Weapon)$/.test(el.type)) el.rules = giantsBane(el.description, el.rules);
  if (!el.attacks?.length) {
    const attacks = itemAttacks(el);
    if (attacks.length) el.attacks = attacks;
  }
  const add = own(SPELL_LIST_ADD, el.id);
  if (add) el.supports = [...el.supports, ...add.filter((c) => !el.supports.includes(c))];
  el.rules = el.rules.map((r) => ("requirements" in r && r.requirements ? { ...r, requirements: fixReq(r.requirements) } : r));
  // A weapon is covered by training with its kind: martial weapons training covers every martial weapon. Aurora's
  // kinds grant each weapon's own training one by one, from a list that misses weapons from later books (the Hoopak:
  // a Fighter was untrained with it, found by the rules check 2026-11-11). Each weapon now also accepts its kind's
  // training. Firearms stay by name: the Dungeon Master's Guide leaves training with them to the table.
  if (
    el.type === "Weapon" &&
    el.setters.proficiency?.value &&
    !el.id.startsWith("ID_5ET_") &&
    !el.supports.some((t) => /WEAPON_CATEGORY_FIREARM/i.test(t))
  ) {
    const kind = el.supports.some((t) => /WEAPON_CATEGORY_MARTIAL/i.test(t))
      ? "MARTIAL"
      : el.supports.some((t) => /WEAPON_CATEGORY_SIMPLE/i.test(t))
        ? "SIMPLE"
        : "";
    const id = `ID_PROFICIENCY_WEAPON_PROFICIENCY_${kind}_WEAPONS`;
    if (
      kind &&
      !el.setters.proficiency.value
        .split(",")
        .map((x) => x.trim())
        .includes(id)
    )
      el.setters = { ...el.setters, proficiency: { ...el.setters.proficiency, value: `${el.setters.proficiency.value},${id}` } };
  }
}
