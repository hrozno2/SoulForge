# Rules read from prose (audit E2)

Written by `RULES_TIER=text-rules` (src/engine/textRules.test.ts) from the 5e.tools data: 13764 elements converted.
Each reader of a feature's text, how many elements its reading went into ("from the text"), and how many
already held the same fact from data, 5e.tools' own fields or its Foundry side data ("the data had it").

| Reader (src/aurora/textMechanics.ts) | From the text | The data had it | Examples |
| --- | ---: | ---: | --- |
| limited uses and their rest | 627 | 35 | Agent of Order (Feat); Arcane Artist (Feat); Arcane Infiltrator (Feat); Arcane Omens (Feat) |
| speeds | 52 | 1 | Athlete (Feat); Mark of Passage (Feat); Transmuted Anatomy (Feat); Gift of the Depths (Optional Feature) |
| a feature's save DC | 18 | 33 | Actor (Feat); Boon of Terror (Feat); Cult of the Dragon Initiate (Feat); Greater Mark of Handling (Feat) |
| skill training | 38 | 4 | Beguiling Influence (Optional Feature); Menacing (Racial Trait); Keen Senses (Racial Trait); Hawkeyed (Racial Trait) |
| a pool the text sizes elsewhere (default use taken back) | 30 | 0 |  |
| armor training | 2 | 24 | Dwarven Armor Training (Racial Trait); Martial Prodigy (Racial Trait) |
| an attack of the feature's own | 24 | 0 | Dragon Hide (Feat); Talons (Racial Trait); Talons (Racial Trait); Hooves (Racial Trait) |
| an armor class formula | 19 | 0 | Dragon Hide (Feat); Armored Casing (Racial Trait); Grit (Racial Trait); Natural Armor (Racial Trait) |
| weapon training | 3 | 13 | Tavern Brawler (Feat); Tavern Brawler (Feat); Bonus Proficiency (Archetype Feature) |
| tool training | 4 | 10 | Tuktuk Cunning (Racial Trait); Water Creed Navigation (Racial Trait); Poison Affinity (Racial Trait); Implements of Mercy (Archetype Feature) |
| score maximums and other limits | 12 | 0 | Medium Armor Master (Feat); Medium Armor Master (Feat); Magic Item Adept (Class Feature); Magic Item Savant (Class Feature) |
| initiative bonuses | 10 | 0 | Alert (Feat); Alert (Feat); Hare-Trigger (Racial Trait); Hare-Trigger (Racial Trait) |
| languages | 1 | 6 | Primal Lore (Archetype Feature) |
| senses | 5 | 0 | Blind Fighting (Optional Feature); Eyes of Night (Archetype Feature); Ascendant Aspect (Archetype Feature); Umbral Sight (Archetype Feature) |
| hit points for each level | 3 | 2 | Dwarven Toughness (Racial Trait); Tough (Racial Trait); Immortal Durability (Archetype Feature) |
| saving throw proficiency | 3 | 2 | Keldon Resilience (Racial Trait); Diamond Soul (Class Feature); Disciplined Survivor (Class Feature) |
| uses a later feature adds to an earlier one | 5 | 0 |  |
| half proficiency on checks | 4 | 0 | Kefnet's Blessing (Racial Trait); Jack of All Trades (Class Feature); Jack of All Trades (Class Feature); Remarkable Athlete (Archetype Feature) |
| a bonus to armor class under a condition | 3 | 0 |  |
| bonuses to checks | 2 | 1 | Elegant Courtier (Archetype Feature); Otherworldly Glamour (Archetype Feature) |
| a later feature changes an earlier one's rest | 3 | 0 |  |
| a count on a use limited per creature | 1 | 0 |  |
| a companion's armor class bonus | 1 | 0 |  |
| bonuses to passive scores | 1 | 0 | Observant (Feat) |

## Readers elsewhere

Counted over the same converted elements, each by the function the app itself asks.

| What is read | Where | From the text | The data had it | The same fact as data | Examples |
| --- | --- | ---: | ---: | --- | --- |
| a spell's casting ability from a feature's text | `src/aurora/sheet.ts`, `castingAbilityInText` (`buildCasting`) | 138 | 0 | 5e.tools `additionalSpells.ability`, as an ability element under the giver, which is asked first | Artificer Initiate (Feat); Blessed Warrior (Feat); Drow High Magic (Feat); Druidic Warrior (Feat) |
| which ability a weapon may use (Hexblade, Pact of the Blade, Battle Smith) | `src/aurora/sheet.ts`, `weaponAbilityOf` | 5 | 0 | none | Pact of the Blade (Optional Feature); Battle Ready (Archetype Feature); Battle Ready (Archetype Feature); Hex Warrior (Archetype Feature) |
| darkvision a feature gives and its text does not state (the sheet adds the line) | `src/aurora/sheet.ts`, `withSenses` | 3 | 8 | 5e.tools `senses`, `darkvision`: the data gives the sense, the text is only checked so the sheet says it once | Devil's Sight (Optional Feature); Devil's Sight (Optional Feature); Transmuter's Stone (Archetype Feature) |
| an item's attunement | `src/aurora/engine.ts`, `attunementFrom` | 0 | 3015 | 5e.tools `reqAttune` |  |
| armor a feature rules out (Unarmored Defense) | `src/aurora/rulesCheck.ts`, `unarmoredOnlyCalc` (`noBodyArmor`) | 1 | 0 | none | Natural Armor (Racial Trait) |
| feats that may be taken more than once | `src/aurora/rulesCheck.ts`, `featRepeatFrom` | 0 | 39 | 5e.tools `repeatable` |  |
| a school limit on a subclass's spells | `src/aurora/fivetools.ts`, `schoolLimit` | 4 | 0 | none | Eldritch Knight (Archetype); Eldritch Knight (Archetype); Arcane Trickster (Archetype); Arcane Trickster (Archetype) |
| proficiencies worded in entries | `src/aurora/fivetools.ts`, `textProficiencies` | 25 | 0 | 5e.tools `skillProficiencies` and its kin (not compared: the reader runs before the side data is in) | Tools of the Trade (Archetype Feature); Bonus Proficiencies (Archetype Feature); Bonus Proficiencies (Archetype Feature); Bonus Proficiency (Archetype Feature) |
| spells a feature lets the character cast | `src/aurora/fivetools.ts`, `castableSpells` | 71 | 0 | 5e.tools `additionalSpells` | Restorative Reagents (Archetype Feature); Chemical Mastery (Archetype Feature); Tinker's Magic (Class Feature); Restorative Reagents (Archetype Feature) |
| skill and expertise choices worded in a feature | `src/aurora/fivetools.ts`, `applyTextSkillChoices`, `applyTextExpertiseOnChoices` | 7 | 9 | Foundry side data | Blessings of Knowledge (Archetype Feature); Blessings of Knowledge (Archetype Feature); Knightly Envoy (Archetype Feature); Genie's Splendor (Archetype Feature) |
| starting equipment | `src/aurora/startingEquipment.ts`, `equipmentText`, `parseItems` | 0 | 201 | 5e.tools `startingEquipment` (already the source; the text is the converter's own) |  |

## Where the data and the text disagree

Every reader takes the data first and the text only where the data is silent. Where both speak and say
different things, the data stays and the element is listed here for a person to judge. The gate holds the
count at 0: a new one fails the run until it is judged (fixed at its cause, or the count raised with a reason).

| Reader | Element | The text says | The data says |
| --- | --- | --- | --- |
