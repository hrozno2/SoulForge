# Where we left off

## 2027-01-01: v0.32.0 is released; the first small update is put together

v0.32.0 (c6988ea) is out on every platform. The update after it is on main, not released: **it waits for Chris's word.**

- **Chris's answers (2027-01-01):** an item's bonus for one alignment, species or faith counts when the character's own
  matches; the Rings of Elemental Command have a switch, off by default; a feature with two limits has two counters; a
  rest acts at once and offers Undo. All are built, with rows in docs/RULES-DECISIONS.md.
- **Also in it:** items' own attack lines, languages, initiative, death saves and proficiencies; the Hammer of
  Thunderbolts; one Channel Divinity counter for 2014, one per class for 2024; Rogue Expertise with thieves' tools;
  "Chosen: ..." in features; Eldritch Adept beside Warlock; a button for a feat held in both editions.
- **Some characters lose a number they should not have had:** a 2014 Talisman without the alignment and a Cleric or
  Paladin level, a Hammer of Thunderbolts without its belt or gauntlets, one class's focus on another class's spells.
- **Left, none urgent:**
  - The order of single levels (an Epic Boon with a late Fighter level); needs a saved order, so do it alone.
  - Choices stored as a "Spell Set" are not named as chosen; it matters most for the Genie's kind.
  - Rebuilding from plain words does not place the choices of a feat added by hand.
  - The worn suit by base Dexterity with two suits on. The 2014 hammer raises the Strength maximum for every bonus.
  - The death save bonus is in Play only, not on printed sheets.
  - Foreign files that mark thieves' tools as expertise do not pick that set.
  - Aurora's content only: named magic weapons have no attack line, magic shields draw a false "no armor" finding, the
    Living Gloves do not double, 2024 features lack "one on a Short Rest".
  - The de, es, fr and pt sentences of Undo and shared uses need a speaker's check.
- **Checked on 2027-01-01:** gates clean on 1f35727, and the tiers they skip (conserve, sources, srd-api, srd-bundle,
  mutations, ua, stateffect, move-props, text-rules, the rules suite on three content sets, seed 20270101).
- **Next to fix: the move from Aurora** (`RULES_TIER=migrate`, which neither the gates nor the full check runs). It gives
  the same counts on v0.32.0 and on this update, and is over the counts accepted on 2026-12-07:
  - 13 of 400 sheets change, each read and right: natural armor under weaker armor (8), spells the 2024 rules give (3),
    a playtest feat 5e.tools lacks (1), a 2014 Resilient whose increase and saving throw disagreed (1).
  - 8 of 400 get a rules finding from the move itself, not fixed: a prepared spell missing from the spellbook (4), one not
    on the class's list, a 2014 spell on a 2024 Warlock, a saving throw the Bard has already, an open dragonmark spell.
    Fix these, accept the counts, and put the tier in the full check.

## 2026-12-30: the review of the audit's fixes is done and its findings are fixed; the full check is clean; the release waits for Chris's word

The last planned review (agreed with Chris on 2026-12-26) read the audit's fixes against the books. What it found is fixed
in five groups, each checked by a second reader who found and fixed more: items, armor class and forms, spells and uses,
the rules checker, files (imports, exports, backups, printed sheets). The rulings are rows in docs/RULES-DECISIONS.md.

- **Done on 2026-12-30:** gates, push (ada68cd), CI green, Soul Forge Test built from it.
- **The full check is clean:** 2027-01-01 01:40 on 9c7baf4 (seed 1320188190), the code ada68cd has. CI green.
- **Next, in this order:** Chris's word, the release as v0.32.0 (`caffeinate -is node scripts/release.mjs minor`; the full
  coverage runs Mon to Thu, 9 to 17, other times the standard check), then the forum posts as drafts for Chris. No new
  rounds of checking before the release.
- Found while putting the groups together: the auto-fill counted an ability increase as had once, so late in a build
  Resilient went to a saving throw the character had (1 filled character in 100 with that feat).
- `~/.soulforge-test/rules-ref.json` was made again (the old one is beside it, `rules-ref.before-2026-12-30.json`): the
  2024 classes' own features are asked for now instead of being optional. Three import snapshots were accepted: Arris
  Godmorgon's Resilient is left open, since the file does not say its ability; Targon's Lance of Lethargy is placed.
- A saved 2014 Dragonborn shows one open choice, its dragon. That is right.
- **Known and left for small updates** (none makes a character illegal unsaid):
  - Attack lines: Ring of the Ram, Arcane Propulsion Arm, Claws of the Umber Hulk. Item proficiencies the player picks
    (Living Gloves). Hammer of Thunderbolts' Strength, Snicker-Snack. Initiative from Shield of the Silver Dragon,
    Scorpion Armor and the 2024 Sword of Kas. Dragon masks' immunity. Stormgirdle's upper states. Talismans of Pure Good
    and Ultimate Evil. A known +1 Shield plan has no text.
  - An item's bonus for one class's spells (Rod of the Pact Keeper, Moon Sickle) reaches every class of a multiclass
    (not tested). The worn suit is chosen by base Dexterity. Ring of Protection and a Paladin's aura are not in death
    saves. Tough or Alert from both editions adds twice, and is flagged.
  - One counter where a feature has two limits; Channel Divinity's counter shows on both a 2014 Cleric and a Paladin.
  - The class order holds no order of single levels: a Fighter 4 / Wizard 16 listed Fighter first cannot take an Epic
    Boon with the Fighter's 4th level.
  - 2014 Rogue: the Expertise option of one skill and thieves' tools carries no expertise for the tools in its rules, and
    its label is the data's.
  - The sheet's Favored Enemy and Natural Explorer do not say which was chosen.
  - Aurora's content only: a character with Eldritch Adept that adds Warlock is asked for the invocation again; the check
    names the earlier pick and clears it on a click. Carrying the pick over would be kinder.
  - Damaged kept content is named each time the character opens while its book is missing. A 2024 Roll20 sheet's state of
    play is named, not read (needs a real saved file). Features that go on to the end of Soul Forge's own sheet keep page
    one's narrow lines.
- **For Chris, none before the release:** a switch for the Rings of Elemental Command's "slay" benefits; items made for one
  alignment, species or worshiper (off for everyone now); more than one counter for a feature; whether a 2014 Paladin
  saved earlier gets the pick for Harness Divine Power, which is a choice now.

## 2026-12-25: the rules audit's 96 findings are fixed

An audit against the printed rules (2026-12-24, nine areas, each finding checked by a second reader) gave 96 real
faults the gates had not seen, since they compare the app with its own data. All are fixed, in eight groups: spells and
their editions, feature uses, combat numbers, legal choices, species, missing choices, imports/exports/sheets, recovery.

- The Nightly failures (issues 20 to 23) were the test's: the content fuzz changed the bundle its rounds share.
- Import format 5: 5e.tools content has to be imported again once, for its creatures.
- **What the audit noticed and left is fixed too** (`src/engine/auditNoticed.test.ts`, `importPlacement.test.ts`):
  speeds that hold only in one form or for one benefit no longer stand; Revenant Blade and Simic Carapace give their
  armor class (Revenant Blade also Finesse, in the rules check as well); the 2024 Agonizing Blast, Repelling Blast and
  Eldritch Spear ask which known cantrip and can be taken again for another; an option's level is a level of its class
  (Eldritch Adept, Initiate of High Sorcery, Squire of Solamnia); a magic weapon is trained, mastered and a monk weapon
  as the weapon it is, and a Staff is a Quarterstaff; Moonlight Step has its minimum of 1; a feat that states no
  ability casts with the character's own; a 2014 spell is no option of a 2024 choice where the 2024 one is loaded;
  2014 exhaustion level 4 halves the hit point maximum in play (not on the printed sheet, in exports or in the rules
  check); rests read an undated class as everything else does; a library card keeps its saved numbers when a book it
  needs is gone; the free rules have the creatures their spells and pacts name (37 for 2014, 13 for 2024).
- **The rest of that list, later the same day:** "your speed increases" reaches climbing, flying, swimming and burrowing
  speeds, and a speed equal to the walking speed is the whole of it; the sheet and the Foundry export have condition
  immunities; Metamagic Adept and Chef count what they give; Spell Subterfuge is used as often as the modifier of the
  ability it raised; Play's damage chips add Agonizing Blast's Charisma and Potent Spellcasting's Wisdom to the
  cantrips they reach (Elemental Affinity, Empowered Evocation and the like stay text: the player picks the roll).
- **The sweep reads an element's fields too**, not only its text: raw tags in creatures' senses, languages' speakers and
  rolled charges, "choose undefined ft." for speeds. The gates sweep 5e.tools only; the free sets are swept by the full
  check. The unit gate runs with an empty home folder, as GitHub has it (a test that found ~/.soulforge-test passed
  here and failed there).
- An imported file's Optional Feature is taken as often as the file lists it (Sefris had Agonizing Blast nine times).
- **The evening's full check (c01843c) failed on Aurora's content** and found three more, fixed: a 2014 spell a choice
  names by its id stays for a 2024 character (Rune Shaper and Strixhaven Initiate had none); hit point rolls follow the
  class level they were made for when a multiclass character changes its classes (`hpRolls.ts` `withClasses`: every
  change of the classes goes through it); an Armorer holds two infused items more (2014) or one replicated item more
  (2024), on the sheet and in the rules check. A character saved before with rolls on the wrong die keeps them; the
  rules check names one the die cannot give. The gates run those tests on Aurora's content now.
  Seen in the app itself, not in its tests: Play's Action list drew its own chips without Agonizing Blast's bonus. The
  bonus is a required field now, and `e2e/legal.spec.ts` checks both it and the rolls on the running app.
- **The night's full check (328f891) failed too, one character in 1,000 on the free rules**, fixed: an option with a
  version in both editions is had once (`editionPolicy.ts` `sameOption`; Archery as a 2014 option and as a 2024 feat
  gave +2 twice; invocations, maneuvers and metamagic the same way), in the picker, auto-fill and the rules check.
- **The reader of the SRD's PDF** (`srdPdf.ts`) joins words split at a line's end everywhere, not in plain paragraphs
  only, puts a space only where the PDF has one, and leaves shaded boxes out of the section before them (the Boon of
  Truesight ended in the Equipment chapter's "Selling Equipment"). public/srd is rebuilt: about 200 entries, words only.
  A test keeps split words out of the shipped files.
- **The next full check (d72e057, 2026-12-26) was clean, and one of its steps was ten times slower than usual.** Behind it
  were faults of the printed sheets, fixed (`src/sheets/everyFeature.test.ts`):
  - A long paragraph in a sheet's box took the PDF library up to 21 minutes to break into lines. Lines are broken
    before it draws (`forms.ts` `wrappedTextProvider`, for the DLDM sheet too): 2 to 4 seconds a sheet.
  - Chosen invocations, Metamagic, maneuvers and the like (Optional Features) were on the Sheet tab and the cards, but on no
    printed sheet and not in Play's Features list: both kept their own list of types. All read `FEATURE_GROUPS` now.
  - The fields a printed 2024 sheet is given were of one line, so its features boxes showed one cut-off line (since
    2026-10-27); the check boxes had a black square of their own.
  - Text a box has no room for continues on pages at the end (`continuation.ts` `appendTextPages`), as spells and attacks do;
    the box ends with "... continued at the end". Nothing is printed under 5.5 points any more.
  - A book's list of options ("Eldritch Invocation Options") is not listed as a feature (`sheet.ts` `isOptionList`).
    The DLDM sheet does the same for the features it left out ("+3 more features, see Soul Forge").
  - The rules check reads every feature back from all four sheets.
- **The full check after it (e182f50, 2026-12-26) failed on that new check, on Aurora's content only.** Partly the check
  (it read across two columns; it reads in drawing order too now), partly older faults, fixed (`src/pdf/nothingCut.test.ts`,
  `everyFeature.test.ts`): on Soul Forge's own sheet a name wider than its column ran past the edge with the first word of
  its text; cards cut long names and texts (they continue on another card, "PART 2"); a feature the DLDM sheet continues
  at the end printed another's text when that one's name begins its own ("Ability Score Improvement: Feat"). A gate now
  fills and reads all four sheets on Aurora's content.
- **The full check on those fixes (a45ff3c, 2026-12-26) was clean**, the first of the five in a row; the next two, on
  the same code with new seeds, were the second and third.
- **The fourth (2e57034) failed: levels gained in an earlier class of a multiclass character**, fixed
  (`src/aurora/earlierClassFeats.test.ts`). A numbered copy of what may be taken again no longer requires the copy before
  it, only what the first one asks (`registry.ts` `unchainCopies`): with the 2024 rules a Fighter 10 / Sorcerer 5 could
  not take the improvement of Fighter 12. Auto-fill skips the copies later levels hold (`nextCopy`). The count of clean
  runs starts again at 0.
- **The finish line, agreed with Chris on 2026-12-26:** the last review of the audit fixes on Monday 28 December, then one
  clean full check and a release on the 29th or 30th, on Chris's word; forum posts after it, on Chris's word. No new
  rounds of checking before the release. Five clean runs in a row are for dropping Aurora only and go on afterwards.
- **When GitHub has no Mac free** (the `desktop-selftest` job is cancelled after 15 minutes without a step):
  `scripts/app-selftest.sh` runs the same check on this Mac, with its own storage.
- **A regression of the same day's import work**: a Foundry file whose background is not in the content had its
  background's increases left open (Merric). The increases a file's background gave are now read and followed.

## 2026-12-07, evening: the engine and the rules checker first (Chris: "the perfect mistake-less engine", then feature complete, then post about it on forums)

Standing order from Chris, same evening: after every finished run say what remains for the app to be completely
working and feature complete; things he has answered only as one-line to-dos; keep going on everything outside those
to-dos without stopping. Forum posts come last and only on his word.

Done, each with a test that failed first:

- **Every spell's roll chips against the data** (`src/ui/rollInfo.sweep.test.ts`, `RULES_TIER=rolls`, in the gates and
  the full check). The chips are read from the spell's words; 5e.tools tags the same facts by hand (`{@damage}`,
  `savingThrow`, `spellAttack`, `scalingLevelDice`, `{@scaledamage}`). 969 spells; the first run had about 90
  differences. Fixed in the reader (`src/ui/rollInfo.ts`, wordings in `rollInfo.wording.test.ts`): "Force damage equal
  to 1d8 plus your spellcasting ability modifier" (Spiritual Weapon, Flame Blade, Magic Stone, Mordenkainen's Sword:
  no damage chip at all); a choice of types ("5d8 acid, cold, fire, lightning, or thunder damage"); two kinds of
  damage in one sentence; "1d8 extra damage" (Spirit Shroud); a base damage stated alone (Delayed Blast Fireball);
  a higher slot "for every two slot levels" (it added dice every level), "for each slot above the 2nd", "an additional
  1d6 ... for each slot level above", two rolls raised by different dice (Wall of Ice showed 7d6 for 6d6, Bigby's
  Hand), dice of another size (Chaos Bolt); saves the text only gives advantage or a penalty on shown as saves the
  spell asks (Haste, Slow, Beacon of Hope, 20 spells); Mind Sliver never scaling; 2024 Spare the Dying "scaled".
  21 differences are judged in the test's DECIDED list, each with its reason (mostly the data's own slips).
  Known, not built: Elemental Weapon's two set steps.
- **One count for one cast** (`src/aurora/spellUses.test.ts`, `poolUses.test.ts`): Magic Initiate's free cast was a
  counter on the feat that casting the spell never touched, and the spell had none (the converter dropped the uses of
  a spell chosen by a filter; the engine dropped them for every chosen spell). Now the spell's row holds it and the
  feature has no second counter (also Fey Touched, Telepathic, Aberrant Dragonmark, Svirfneblin Magic, Gift of the
  Depths, Chains of Carceri). The 2014 invocations that cast "once using a warlock spell slot" had been given a cast
  that cost no slot: the feature keeps the count and the spell needs a slot. SRD bundle rebuilt (12 elements changed).
- The standard array is first laid out for the character's class (a Wizard got 15 Strength); the 2014 Acolyte's "holy
  symbol (a gift...)" is the player's pick of a holy symbol again (it became an Amulet).

Later the same evening, the click-test walk went on (a random 2024 Halfling Lore Bard 7, levelled to 8 from Play,
conditions, exhaustion, notes, the sheet view, a Foundry and a Roll20 round trip). Found and fixed, each with a test:

- **A later feature that changes an earlier one's rest** (`src/aurora/recoveryChange.test.ts`): Font of Inspiration
  ("You now regain all your expended uses of Bardic Inspiration when you finish a Short or Long Rest") had a counter of
  its own, "1 of 1, short rest", and Bardic Inspiration still came back on a long rest only. `recoveryOfAnother` reads
  the feature named; `applyRecoveryChanges` gives the earlier feature a sheet line from that level with the short
  rest. Both editions' Bard, the 2024 Light Cleric's Improved Warding Flare. A change under a condition (the EFA
  Artificer's "if you have Attunement to at least one magic item") stays in the text only and gets no counter.
  Persistent Rage keeps its own once a long rest. SRD bundle rebuilt.
- **A chosen spell that is always prepared** (`poolUses.test.ts`): Magical Discoveries' two spells were never in Play
  (only "known", and a class that prepares shows what is prepared). 5e.tools files such choices under "prepared";
  the choice now carries `prepared` (`SelectRule.prepared`) and the pick counts as granted: on the line as always
  prepared, outside the number. Also the Arcana Domain's Arcane Mastery, the 2024 Ritual Caster and Pact of the Tome
  rituals, Aberrant Dragonmark (EFA), Boon of Siberys.
- **A 2024 character through Roll20 and back came out 2014** (`roll20Edition.test.ts`): every class feature a Bard 8
  has is a name both Bards have, and the tie went to the 2014 class (prepared spells became spells known, nothing
  prepared). Every trait on the sheet now breaks such a tie (`editionByTraits`: names only one edition has). And a
  prepared spell of the class's own list no longer fills an always-prepared choice on import.
- Small: "Needs Fighting Style or Fighting Style or Fighting Style" names a thing once; Play's spell row wrote "touch"
  beside "Self"; the sheet view listed a preparing class's spells twice ("Spellbook / known" and "Prepared").
- Also in this commit (walked earlier in the evening): a subrace's choices and casting line read "High Elf", not
  "High" (`src/aurora/titles.ts`); a multiclass's class line on the PDF sheets ("Cleric 3 / Fighter 1",
  `src/sheets/classLine.test.ts`); a character opened at start no longer reads "Edited just now"
  (`saveQueue.markStored`); one list of a spell card's facts for every card (`src/ui/spellFacts.ts`: components with
  the material, "or ritual").

Then, from the two lists of what remained:

- **Elemental Weapon's set steps** (`rollInfo.wording.test.ts`): 2d4 with a 5th or 6th level slot, 3d4 from 7th, in
  both editions' wording (`upcast.steps`). The sweep's judged line now says the data's tag is the one that differs.
- **A rest named for another reason is not a recovery** (`recoveryChange.test.ts`), from a sweep of every one-use
  counter whose text names no limit: the 2024 Elf's Trance read "1 of 1, long rest" in Play ("You can finish a Long
  Rest in 4 hours"), and so did Musician, Inspiring Leader, Fiendish Resilience, Knightly Envoy, Dread Allegiance,
  Arcane Firearm, Primal Companion and the other species' trances (15 features). Cartomancer keeps its once a long
  rest (one card made at a rest, spent when used). SRD bundle rebuilt.
- The rules check names a subrace's choice in full ("High Elf spell: 0 of 1", `titles.test.ts`).
- The free rules' options were tagged "Other: not an official book (third-party or homebrew)"; the SRD is official
  (`books.test.ts`).

- **Options keep their prerequisites on 5e.tools content** (`src/aurora/optionPrerequisites.test.ts`): an invocation
  or other optional feature read from 5e.tools had no requirements at all, so a Warlock 2 could take Lifedrinker or
  Ascendant Step, and Agonizing Blast without Eldritch Blast. `prerequisiteOf` now reads `pact`, `optionalfeature`
  and named `spell` prerequisites (`@option:`, `@spell:` tokens, resolved in `resolvePrerequisites`); the rules check
  names what is missing. SRD bundle rebuilt (21 and 23 options carry requirements). Left to the text: the 2024
  "a Warlock cantrip that deals damage".
- **The move to 5e.tools: 1 of 400 changed** (was 7). An option whose old name holds the new one whole ("Fist of
  Unbroken Air" is "Unbroken Air"); a grant from "Mark of Healing Halfling" counts as the original's "Mark of
  Healing"; Common on a 2024 character is explained. The one left is the UA Medic feat, which has no 5e.tools
  version. The count of rules findings rose 75 to 79: four old test characters hold invocations they were never
  allowed, now named and marked "already before the move" (`migrate-count.json` retaken).

- **The level-up dialog says when one more spell can be prepared** (`src/ui/levelUpNotes.ts`, test beside it):
  "Cleric: you can prepare 7 spells now (1 more than before). Mark the new one in your spell list."
- **Wild Shape is offered as a form only to a character who has it** (`formKindsFor` in `src/ui/hpModel.ts`,
  `hasWildShape` in `src/aurora/forms.ts`); Polymorph and True Polymorph stay for everyone, since another caster can
  cast them on you. A form already taken as Wild Shape keeps its kind.

- **Charges on a thing a feature makes** (`src/aurora/charges.test.ts`): the Artificer's Radiant Weapon, Mind
  Sharpener, Repulsion Shield and Armor of Magical Strength read "1/Dawn"; now 4 (or 6) charges, "Dawn (regains
  1d4)".
- **A limit per creature is no counter** (`src/aurora/perCreature.test.ts`): Chains of Carceri casts Hold Monster at
  will; the data's "daily 1" made it one cast a long rest (`dropPerCreatureCounts`, and the sentence is no recovery).
  SRD 5.1 bundle rebuilt.

- **"A Warlock cantrip that deals damage"** (2024 Agonizing Blast, Eldritch Spear; Repelling Blast "via an attack
  roll") is enforced: `@cantrip:<CLASS>[:ATTACK]` resolves to the class's cantrips whose text rolls damage (and a
  spell attack). A long list of alternatives reads "Needs A, B, C, D or one of 15 others" (`explain.test.ts`).
- **A long rest rolls the die for charges** ("4/Dawn (regains 1d4)", `rest.test.ts`): the roll comes back, the rest
  stay spent.

- **Every prerequisite kind in 5e.tools, swept** (`src/aurora/featPrerequisites.test.ts`, needs the cache): a feat of
  a category (Potent Dragonmark), no other feat of a category (one dragonmark only, never shutting out itself), the
  2019 "No other dragonmark" (the marked species), and "hex/curse" (Hex, Hexblade's Curse, Sign of Ill Omen). What
  must not be had reads "Needs to be without Mark of Storm". Left to the text, as they name no element: campaign,
  renown, the item an infusion goes into.

- **Play in a narrow window** (900 px, the smallest the app allows): the action table's head kept the rows' four
  columns for its six cells and wrapped onto two lines; the favorites box held 320 px empty above the sheet tabs in
  the one-column layout; "Sell · 15 gp" wrapped in the inventory. All three in `styles.css`, checked in the app.
- Off the list, found already done: the dead tabs-layout branches (no `buildLayout` left), the portraits store's
  second step (`putCharacter` writes the picture to its own store), the card windows (end-to-end tests). The atlas,
  re-run: the fields the converter does not read are Foundry's own (`activities`, `effects`, `migrationVersion`).

- The damaging-cantrip prerequisite reads the data's own tags (`damageInflict`, `spellAttack`, kept on the spell as
  `dealsDamage` and `spellAttack`), not the text: the text missed Magic Stone and the 2024 True Strike, and Booming
  Blade's attack. The test bar's buttons keep light text in every theme (Daylight; test build only).

- **2026-12-14/15, the three failed no-Aurora full checks (4, 8 and 11 December) worked through:**
  - `moveCases.test.ts` (5 failures): the move's report now explains Common and the Mark of Healing's two spells
    (2026-12-07), so they are no unexplained change; the cases now hold the report to explaining them.
  - The sweep's "Feat requirements not met 30, Same feat twice 1": the test's holder gave each feat the first feat
    its requirement names, also one it shuts out ("!(...)": one dragonmark only). Not a fault of the engine.
  - The imported Warlock 10 (targon-birym, free rules): two invocations and one spell open, where it was one and
    two. Right as it is now: its three SRD invocations are placed, two are not in the free rules, and Hold Monster
    is a spell known (before, an invocation it could not take at level 10 stood in for it). Snapshot accepted.
  - Why the gates let all three through: they skip the cache-only suites in the plain unit run and had no sweep and
    no import check. `scripts/gates.sh` now runs the move's cases, the prerequisites on the full content, the sweep
    on 5e.tools and the imported characters on both release sets (about six minutes more).
  - From 8 December, seen once (seed 1394059863): a Forest Gnome Ranger with the Arcane Artist feat has Minor
    Illusion from both, Intelligence DC 9 and Charisma DC 12. The sheets list a spell once and its row said "DC 9";
    it says "DC 9 or 12" now (`src/sheets/sameSpellTwoLines.test.ts`). The Feats box, where the other casting lines
    are written, was full and cut the feat's line off.

Looked at and left (the engine is right, the label is what reads oddly): on the free rules a 2014 character's
languages and skills are the 2024 SRD's entries, because these basics are one shared list; the chip shows the book
they come from. A 2014 character may take any language with the DM's leave (PHB p. 123), so offering all is legal.
For Chris, one line: should a 2024 character's free language picks be held to the Standard table (the 2024 rule),
with the rare ones locked unless a feature gives them?

Left as it is: a feature's text keeps the first level's die ("a d6") at later levels. It is the book's own text and
states the progression itself.

Checked and already done (off the list): the data-against-text gate (E2), Blindsight listed once, the fuzz on damaged
content and import files with its time limits.

## 2026-12-07: clicking around in Chris's place ("run a bunch of testing by opening it and clicking around"); not released

Walked in the browser build: Build (a 2014 High Elf Wizard to level 4, a 2024 Dwarf Cleric 3 / Fighter 1), the
backpack and shop, homebrew made, bought and deleted, Manage, Play (hit points, rests, slots, heal chips), Export.

Found and fixed, each with a test:

- **A thing the character holds lost its name when its content was removed (never unrecoverable).** A homebrew weapon
  was deleted while a character carried it: the inventory showed "ID_HB_WEAPON_…", weight and attack gone. The class,
  species and background were still loaded, so the character counted as whole, and the next save kept its content
  afresh without the weapon. Now a save carries on what the character still names and the content has lost
  (`keptContentOf(r, version, before)`), the open character reads such things from its kept content (`withGone`, in
  App and in the character file), and nothing is kept afresh while the kept content is still being read. Checked by
  hand: made "Keeper Blade", added it, deleted the homebrew, reopened: name, weight and kind stay. An item lost before
  this fix reads "Item of content that is not loaded (id)". The delete dialog says characters keep it.
- **A missing subclass was a red "to fix"** while its choice was still open (and set off the "no longer lines up"
  banner). An open pick is an open choice.
- **Healing chips left out what the text adds:** Cure Wounds rolled 2d8 with no spellcasting modifier, Second Wind
  1d10 with no Fighter level.
- **A spell from Magic Initiate read "No slots"** on a character with slots (`src/ui/lineSlots.ts`).
- **The 2014 improvement's "which abilities" row read "done" with nothing chosen** (its ways have no boxes to tick);
  a taken way now shows what it gives in the row's head (`waysDone`, `waySummary`).
- **"Add a companion by hand" listed saddles, barding, feed and stabling**, and a mount twice where the content also
  has the creature (`mountsToOffer`); the pill reads "Mounts and vehicles".
- "Sleight Of Hand": one `skillName` for every sheet and tab.
- Play's hit point bar before a method is chosen; the backpack's sticky head is solid behind its labels (the list
  scrolled through them); an empty list says why ("1 match is locked, which this list hides" with a button, or the
  remembered search with a button to clear it: an empty purse made the shop say only "Nothing matches").

Seen and left from this round:

- The free cast of Magic Initiate (a feature use, "1 of 1") is not tied to the spell's row.
- "Spellcasting: High" on the sheet and the choice names "High spell" / "High language": the rule's name is part of
  the saved key (`choiceKey`), so it needs a display title beside the name, not a rename.
- The app's own Ability Score Improvement entry shows the tag "SRD 5.2.1 (2024)" in a 2014 list (both bundles share
  the ID).
- Play in a narrow window (820 px): a gap between Favorites and the sheet tabs, and the action table's head wraps.
- The DICE button covering a Cast button was not reproduced at the page's foot (60 px of padding clears it); it does
  cover whatever is scrolled under it.
- For Chris to decide: a long or short rest acts at once, with no confirmation or undo; Manage's options
  (Customized Ability Score Increases…) can be ticked on a 2024 species where they do nothing; Sell gives full price;
  companions list each mount once per edition.
- Not walked yet: Menu, rules search, themes, Foundry/Roll20 import, library file export and import, random
  character, level up from Play, conditions, notes, the other sheets' PDF export.

## 2026-12-04, morning: the rest of the play-test walked (Chris: "can you walk through them yourself?", "cut it" for 0.31.1)

Walked in the browser build on the free rules: equipment, level up to 3 with a subclass, a multiclass (Cleric and
Fighter), the Export tab and the printed Soul Forge sheet (numbers checked: hit points, AC, saves, attacks, slots), and
a 2014 High Elf Wizard from species to level 4.

Found and fixed, each with a test that failed first:

- **A 2014 class on the free rules could take no score increase.** "Ability Score Improvement or feat" offered one feat
  and nothing else. The improvement is the app's own entry, in both bundles under one ID; the copy read last carried
  the 2024 label and a 2014 choice left it out (`src/engine/editionPolicy.ts`). 13 imported 2014 characters on the free
  rules now come in with their increases (snapshots accepted). Saved 2014 free-rules characters show the choice open.
- Rebuilding a character from its plain words placed only the first of several score increases (every 2014 class,
  on any content): the same copy was put in every place (`rebuildFromReadable.ts`).
- The free rules took the 2014 version of a class by default, their two books having no date (`books.ts`). **Behaviour
  change: on the free rules the default version is now 2024.**
- The same class from the other edition was offered as a multiclass; now locked, and the rules check names it.
- Acolyte's "parchment (10 sheets)" gave one sheet; stacking gear changed the saved state in place ("Start over" left
  an item behind); 2014 "set of common clothes" became a custom item.
- Sheet tab: "Prepared (4/6)" counted the always-prepared spells.
- Free rules text read from the PDF: "Aid , Bless , Cure Wound s"; tables in plain text ran together.
- The overnight no-Aurora check failed on the imported Dwarf riswynn (139 hit points, snapshot 122): the Dwarven
  Toughness fix is right, the Foundry file says 139; snapshot updated.

Released as **v0.31.1** (all builds published). Dependabot: 14 (checkout 7 in the nightly workflow; the others ran on
it already) merged. Left open: 15 (setup-node 4 to 7: CI is green, but the release workflow's Windows and macOS builds
run it only at a release), 16 (tauri-plugin-dialog, pulls a new file-dialog library: wants a hand test of open and
save on each system), 17 (@tauri-apps/api 2.13: desktop self-test fails), 7 (tauri-action 1.0: builds the release).

Seen and left (none blocks a character):

- Printed sheet: a multiclass reads "Cleric / Fighter" with no level per class, and "ClassLevel" adds the total level
  (touches many sheet fillers and their translations).
- Choice names "High language" / "High spell" use the bare subrace name (renaming may orphan saved picks: keys are
  owner and hash of the rule).
- 2014 Acolyte's "holy symbol (a gift...)" becomes an Amulet and is no pick.
- A 2014 character's languages show the 2024 book's label, and Common Sign Language is offered.
- The Sell button wraps in a narrow inventory; a character reads "Edited just now" after only being opened.
- The standard array puts 15 in Strength for a Wizard.
- Class picks from mixed editions pass the rules check; the prepare-spells count has no pill on the spells card.
- `~/.soulforge-test/imports/snapshots-srd-5.1` and `-5.2` are from 2026-11-10 and no check reads them.

## 2026-12-04, later: play-testing in Chris's place (a guided 2024 Dwarf Cleric on the free rules); not released

Found and fixed, each with a test:

- Dwarven Toughness had no rule in the bundled SRD (a Dwarf was 1 hit point short per level; 5e.tools' Foundry data
  gives the rule only on the Player's Handbook traits). textMechanics.ts hitPointsFromText reads "increases by 1, and
  by 1 every time you gain a level"; public/srd rebuilt (RULES_TIER=srd-bundle; one element changed per edition).
  Guard over every feature that raises the hit point maximum: skillCheck.test.ts.
- "Cantrips known: 0, the class table gives 3" was a red "to fix" for cantrips not picked yet: an open choice now.
- The guide's "click a card with a number on it" with only spells left and no number on the spells card: the spells
  space shows its count before a first spell is picked (BuildBoard.tsx; e2e/guide.spec.ts).
- The spell card's tabs showed the list through them when scrolled (styles.css).
- The gates now run lint and the format check (CI failed a push on formatting alone); CI can be started by hand.
  Not walked yet: equipment, level up, Export and the printed sheet, a 2014 character, a second class.
  Seen and left: the tutorial opens at every start until "never" (by design); Druidic is offered among a Dwarf's
  languages (the choice offers every language by an earlier decision).

## 2026-12-04: the nightly run's failures since 2026-11-29 (issues 13, 18, 19), found and fixed; not released

- Cause: content with a choice of 2.5 picks (the fuzz's "impossible number"). The engine keeps the first 2.5 picks
  (two), two is fewer than 2.5, so the choice was never done; the random character's auto-fill picked for it 600
  times at each level (a minute at level 20). Fixed twice: the door for content (elementShape.ts) reads a count of
  picks as a whole number not below zero; the auto-fill (autofill.ts) leaves a choice alone once a pick for it has
  not counted. The other failure was the test's own (damage on an element already damaged).
- Why it never failed here: three shuffles sorted with a random comparison, which asks the dice as often as the sort
  compares, and that differs between Node 22 (GitHub) and Node 26 (this Mac). One seed, different characters. Now one
  roll per item (randomCharacter.ts `shuffled`, autofill.ts prepared spells). EVERY fixed-seed character changed with
  this; the gates and a nightly-sized run are clean on the new ones.
- The new characters found one gap: the rebuild from plain words gave a Warlock's spell room to another choice's
  spell before the patron was chosen (rebuildFromReadable.ts: a pick goes to its own place first).
- To build a GitHub-only finding again: Docker was not running; a branch with diagnostics and
  `gh workflow run Nightly --ref <branch>` did it in six minutes.
- Dependabot: 14, 15, 16 look safe, 17 (@tauri-apps/api 2.13) fails the desktop self-test (the Rust half is not
  offered yet), 7 waits for a release of its own. None taken; Chris has not said.

## 2026-12-01: v0.31.0 released

Chris: "cut a release". v0.31.0 is tagged (24975f8), built on every platform first time and published as Latest; CI green on the release commit. It carries everything in the section below: the dependency updates and the save file's promise (docs/SAVE-FORMAT.md, plain words that a character is rebuilt from).

Open:

- Dependabot PR 7 (tauri-action 0.6 to 1.0, release.yml only) is still open on purpose. Take it alone, at a release that changes nothing else, so a failed publish has one cause.
- Play-testing in Chris's place.
- Importer work (Roll20 2024 sheet, multi-file import) waits for files from Chris.
- Homebrew stays parked.

## 2026-11-29, night: after v0.30.0, on main (released as v0.31.0 on 2026-12-01)

- Dependabot taken (Chris: accept, test, apply): npm 19 + cargo 6 together (Tauri's two halves must match), happy-dom
  21, actions/checkout 7, upload-artifact 7. Tested: desktop build + self-test, gates, full Aurora-free check (clean,
  seed 681053951), 74 browser tests. Two things the new versions needed: oxlint's `no-meaningless-void-operator` off
  (.oxlintrc.json), and `--bypass-lock` on both `vite preview` commands in playwright.config.ts (Vite 8.4 allows one
  preview per project; the tests run two). LEFT OPEN on purpose: PR 7, tauri-action 0.6 -> 1.0 (release.yml only; it
  can only be tested by a release; take it alone at the next one).
- NEVER run vitest, vite or playwright in a second worktree while gates run: node_modules is shared by symlink and
  Vite 8.4 keeps a lock there (a build waited 12 minutes on it, and the test server refused to start).
- The save file's promise (docs/SAVE-FORMAT.md, src/aurora/saveFormat.test.ts, fixtures/saves): every version reads
  it; newer-format files are opened, not refused; `readable` now names every choice and a character is built again
  from it (src/aurora/rebuildFromReadable.ts); a file with only plain words opens that way.

## 2026-11-29, evening: Chris: "widest most robust recovery", a system-neutral save file, fix what is open, cut a release

Built, on main, and RELEASED as v0.30.0 (2026-11-29, Latest; every build passed first time; CI green on d321428):

- The character file (every export): the character, `kept` (its content, keptContent.ts) and `readable` (itself in
  plain words, src/aurora/readable.ts). src/ui/characterFile.ts.
- The last way back: public/element-names.json (names, kinds and books of Aurora's 13,000 elements, no text; made
  with RULES_TIER=element-names) and the move's `namesOnly` mode (migrate.ts MoveOptions, migrateReport.ts
  moveByNames). 460 of 500 picks on the 15 fixture characters. Recovery order: files on the computer, kept content,
  names (src/ui/readingContent.ts readingFor / namesFor).
- The move's own gate keeps its sample by name (<cache>/engine/migrate-sample.json); snapshot retaken.
- "Put its content back" is allowed for every character (Chris: widest recovery).

Dependabot, explained to Chris, left alone for the release: six PRs. 8 (cargo) and 9 (npm) fail the desktop self-test
in 27 s each: most likely Tauri's JavaScript and Rust halves, which must be updated together, split over the two PRs.
To take them: one branch with both, then CI. 5, 6, 7 (GitHub actions), 10 (happy-dom 21) pass.

## 2026-11-29: after v0.29.0, not released yet (Chris decides on 0.29.1)

On main, pushed, gates green, Aurora-free check clean (6 in a row, seed 642558791):

- eb026b2: every saved character shows as soon as the library is read (cards no longer wait for the content;
  `setCardFacts` backfills old saves).
- 980d6fc: no character is ever unrecoverable. `src/aurora/keptContent.ts` (the elements a character uses, kept in the
  `meta` store under `kept:<id>`; `keptStore` in storage.ts), `readingFor` in src/ui/readingContent.ts (files on the
  computer, else kept content), "Put its content back" (source format "kept"), exports and backups carry it, an
  update that would leave the character unreadable is refused. The single update keeps the library's order.
- 24e2347: the rules check adds up ability scores and modifiers itself (R13 closed; weapon damage was checked already).

Chris's decisions 2026-11-29 (also in memory): never an unrecoverable character (critical); homebrew is left to users
(feature builder, importer), not supported officially; no code signing; importer files come later from him.

Open:

- Chris: is "Put its content back" fine for Aurora-built characters too (it loads that character's slice of Aurora-
  derived content in the release), or only for other content?
- Not built: recovery for a character cut off before 0.29.1 with its files gone and nothing kept. Would need a shipped
  index of Aurora ids and names (the atlas has them: ~/.soulforge-test/atlas/atlas.json, 22,000 elements) and
  pseudo-choices rebuilt from the selection keys (`OWNERID#hash`); ability increases could not be restored.
- The migrate tier's own gate drifts with the runs folder (unavailable 37 > 31).
- Play-testing by Claude in Chris's place: not started.
- Dependabot: three PRs wait (happy-dom 21; npm 19 and cargo 6 fail CI). Chris asked what they are; explained. Offer
  stands to look at the two failures after the usage reset (2026-12-01 01:00).
- Worktree ../charforge-work (branch recover, merged): remove when nothing more is to be built in it.

## 2026-11-28, night: v0.29.0 released

Published as Latest (23 assets), CI green on 37e0056. The Linux ARM job failed once on an asset upload ("Not Found" on
update-a-release-asset, a race in the upload); `gh run rerun <id> --failed` built it and ran publish, homebrew and arch.
If it happens again, rerun the failed job the same way.

In it: no card goes dark (kept card facts, Aurora files read for looking, "Needs updating", Update all with replace or
keep both, read-only sheet, no "(5e.tools)" names, order of most recent kept), one notice per message on Home, the new
guide (pick from the latest Player's Handbook, all options, pills), the `__proto__` fix (nightly finding, issue 11).

Also today: Aurora-free checks five clean in a row (D5's count reached). Nightly workflow: 29 minutes, sizes stay.
Gates green on the release state; the `fail=1` on 2935691 was the port collision (never run e2e in a second worktree
while gates or a release run: they share ports 4173 and 4174).

Open:

- Chris tries "Update all" on his own library in the released app (only tested on the 15 fixture characters and in e2e).
- The single "Update this character" puts the character on top of the list (an edit); Update all keeps the order.
- Three Dependabot PRs wait for Chris: happy-dom 21, npm minor-and-patch (19, CI fails), cargo minor-and-patch (6, CI fails).
- Rules check gaps: closed 2026-11-29 (weapon damage was checked already; ability scores are now added up by the check). The migrate tier's own gate drifts with the
  runs folder (unavailable 37 > 31).
- Usage: weekly Fable was 73% before the guide build; reset 2026-12-01 01:00.

## 2026-11-28, evening: stopped at the usage edge (weekly Fable 71%, rule is 70%; reset 2026-12-01 01:00)

Done since the afternoon pause:

- Second Aurora-free check today clean (seed 565668674, 750d717): four in a row, logged (7d08443).
- fc5d4ee, on main, NOT pushed: no card goes dark. `src/aurora/cardFacts.ts` (card facts kept with every saved
  record), `src/ui/readingContent.ts` (Aurora's files read for looking only), `src/ui/moveAll.ts` + Home's "Update
  all" (replace: the old one goes to Recently deleted; or keep both), "Needs updating" on cards, `SheetGlance.tsx`
  (read-only sheet from the "Built on Aurora content" notice), MoveDialog: "Update this character" / "Keep both", no
  "(5e.tools)" in names (also the test tool's mass move). Tests: cardFacts, moveAll, StartTab, moveCases ("every saved
  character updated at once", real content), e2e release.spec.

Running by themselves when this was written (results unread):

1. Third Aurora-free check of the day, spare worktree, on 2935691: log `noaurora-5.log` in the session scratchpad;
   summary under `~/.soulforge-test/runs/full-no-aurora-<date>/summary.md`. Add its row to docs/NO-AURORA-RUNS.md
   (clean would be 5 in a row: D5's count reached).
2. After it: full gates on fc5d4ee (log `gates-fc5d4ee.log`), then `scripts/test-app.sh`.
3. Nightly workflow, first run by hand: https://github.com/hrozno2/SoulForge/actions/runs/46181924989 (over 22 min
   when last looked; the limit is 90). Size it from this run.

Next, in order:

- Gates green on fc5d4ee: push main, check CI. The gates on 2935691 ended `fail=1` in e2e with 50 passed and
  topbar.spec.ts:7 named; a browser test run in another worktree overlapped it (shared preview ports 4173/4174), so
  it is most likely that collision. If topbar fails again on fc5d4ee it is real: look at it.
- Not verified by eye: the Home banner and the read-only sheet's look (only by e2e). Not verified at all: the update
  in the real release app with Chris's own library; the real-content test covers the 15 fixture characters.
- A character whose Aurora files were removed from the computer and that was never saved by this version has no kept
  numbers: its card stays "Needs content that is not loaded". Nothing can work them out.
- 2026-11-28 night: the new guide is built (src/aurora/guide.ts, src/ui/GuideCoach.tsx, guideMarks.ts is now the
  guide's scope; the drafts in docs/drafts are gone). Pick a class, species and background from the latest Player's
  Handbook (the free rules where it is not loaded), "Show all options" for every official book, pills to undo.
- Then the list below.

## 2026-11-28, after the release: Chris's list for the day

Chris: fix the save path, then "keep going with the plan until the app is fully ready"; his numbered answers:
portraits step two, the changing characters listed for his notes, card windows, rules tests until the engine works
out every item, feature and spell on its own, the audit's tooling, three Aurora-free checks today. Done so far, each
committed with gates green unless said:

- Portraits, step two (1a15fdc): a save writes the picture to the `portraits` store and the record without it.
- Imports from the computer are read whatever their size (cdc24c5); the 25-file rule is gone. Index links stay
  unread; the release still offers no import of Aurora's element files (D7).
- CI (19a50ca): third-party actions pinned to commits, `npm audit --omit=dev`, Dependabot monthly, the desktop
  self-test required. Nightly larger run: .github/workflows/nightly.yml (opens an issue on a failure).
- D6, the move (06d7079, 750d717): 15 saved characters still changed (not 22; none are Chris's own). Nine were
  faults, fixed, each named in src/engine/moveCases.test.ts with a copy in fixtures/move. Two are 5e.tools being
  right (Mark of Healing's spells). Four were Chris's call, and his answer is the rule from now on: the move asks,
  it never decides. Built as move decisions on the character (kinds "drop" and "open", shown on Build):
  one language too many, the player says which goes; a pick with no 5e.tools version leaves its place open with the
  choice's options to pick from. The migrate tier's own gate (RULES_TIER=migrate) fails on its count of
  "unavailable" (37, was 31): its sample moves with the runs folder, as the saved-sheets gate's did; not fixed yet.
- 5e.tools content, found through the move: the Armorer's armor model is a choice (namedOptionGroups in
  fivetools.ts); subclass features referenced inside a list were never made; Circle Forms' armor class held out of
  the form too.
- Card windows (C6.3): nothing to build; all six behaviours have end-to-end tests (floating.spec.ts, paths.spec.ts).
- Every borrowed mechanic, one by one: src/engine/parityEach.test.ts (RULES_TIER=parity-each, in the gates and the
  full check). The release reads no Aurora, so what a 5e.tools feature takes from its Aurora twin is missing there
  unless 5e.tools' own data or text gives it. 73 of 289 features gave another sheet; a dozen wordings were unread
  (an AC "calculated as", passive scores, darkvision "out to a range of", stated climbing and flying speeds, "you
  are proficient with", "he or she gains proficiency", hit points per class level). Now 0 differ; six kinds of
  difference are Aurora's own and named in the test. It only covers features that have an Aurora twin.

State at the pause (Chris, about 11:45: "keep model limit quotes in mind, lets pause soon"; the 5-hour limit was at
77%, the week at 42%):

- Aurora-free checks: today's first was clean on b90aaf6 (3 in a row). The second was started about 11:35 in
  ../charforge-board on 750d717 (log: the session's scratchpad, noaurora-4.log; the run folder under
  ~/.soulforge-test/runs/full-no-aurora-2026-11-28T10-3*). Read its result, add the row to docs/NO-AURORA-RUNS.md,
  then run the third. Chris asked for all three today.
- The commit with the text readers went in after a gates run whose only failure was the parity audit (three
  subclasses with a new darkvision: two false positives fixed in sensesFromText, the Shadow Sorcerer judged in
  parity.test.ts); after that fix I reran the parity, parity-each and srd-bundle tiers, types, lint, format and the
  unit tests, not the whole gates and not the end-to-end tests. Run `npm run gates` first thing.
- The nightly workflow has not run yet: its sizes are a guess (SRD_FRESH 300 inside a 300 s test limit). Start it
  once by hand (Actions, Nightly, Run workflow) and size it from that.
- The new guide is drafted but NOT in the source: docs/drafts/guide.ts.txt and GuideCoach.tsx.txt (kept in the repository so they are not lost if the
  scratchpad is cleared; the design is the paragraph below and is quick to write again). To put it in: replace
  src/aurora/guide.ts and src/ui/GuideCoach.tsx; in src/ui/guideMarks.ts replace the marks and the free-rules filter
  with one scope (a set of ids the coach sets: setGuideScope); take "Guide's pick" out of Browse.tsx and reword its
  count line; rewrite src/aurora/guide.test.ts and e2e/guide.spec.ts; reword the tutorial's offer (Tutorial.tsx
  147, App.tsx 476: no "questions" or "recommendations"); styles for .guide-options in src/ui/styles.css.

Still to do from that list: the guide as Chris wants it (no quiz; class, species and background picked from short
descriptions as D&D Beyond does; the latest Player's Handbook only, a button for all options and one back to fewer;
official Wizards sources only); the rules check's own gaps (weapon damage, ability scores recomputed); the Aurora-free
checks (the first of today's three started 10:00 on b90aaf6 in ../charforge-board).

## 2026-11-28: v0.28.0 released

Tag v0.28.0 on f47f7d4, cut on the fourth attempt (Saturday, standard rules tier, seed 556837234; 708 unit tests,
68 e2e, five rules groups passed). The first release that reads no Aurora content (D7), with portraits step one,
so portraits step two may go into the NEXT release. Chris released it on his own call with D5 at 2 of 5 clean
Aurora-free runs and D6's 22 changing characters open.

The save path flagged below, looked at the same day: with no portrait in the library the newer copy was saved anyway
(the content finishing its load re-ran the save), now by design. Two real faults beside it, fixed with tests in
e2e/saving.spec.ts: when the library could not be read at the start the app showed "Saved" while writing nothing all
session, and another character opened in that state was never saved. App.tsx `resume` ("loading", "unread",
"ready") replaces the `loading` ref; "unread" shows Not saved with Try again, edits are kept as the copy without its
portrait (currentCopy.ts writeCopyWithoutPortrait), `open()` ends the wait, and a late answer from the library is
not applied to a character opened meanwhile.

Chris's calls of 2026-11-28 (also in memory): homebrew parked, nothing removed; no file-count rule on imports;
no code signing; I test in his place; Foundry files are there (16 of 29 actors in the imports are Plutonium-made);
Roll20's 2024 sheet only if someone at his table uses it. The guide: no quiz, the player picks class, species and
background from short descriptions as D&D Beyond does, the latest Player's Handbook only with a button for all
options and one back to fewer, official Wizards sources only. Today's order: portraits step two, a list of the 22
changing characters for his notes, card windows, rules tests per element, the audit, three Aurora-free checks.

## 2026-11-25: v0.28.0 asked for ("cut a release"), the attempts that did not get out

Chris said "cut a release" on 2026-11-25, knowing D5 stands at 1 of 5 clean runs and D6 at 22 changing characters.
The bump is minor (0.27.0 to 0.28.0): the first release that reads no Aurora content (D7), with portraits step one.
README.md is rewritten for it (82db454).

The first attempt (`SOULFORGE_RULES=$HOME/.soulforge-test caffeinate -i node scripts/release.mjs minor`) did not
tag or push anything. Types, lint, format, unit tests, build and e2e passed; in the rules check (full tier, it
started 09:10) the first five groups passed and the coverage group ran into its 4-hour limit with 162 of 223
characters written, none with a finding. Cause: the lid was closed on battery at 09:14 and the Mac slept until
12:47 (`pmset -g log`). `caffeinate -i` does not hold a closed lid on battery. Nothing in the code was at fault.

Second attempt the same day (18:30, lid open, on power): the lid was closed and the power unplugged at 18:57, during
e2e; twenty tests timed out across the sleeps (one "took" 17 minutes) and the script stopped before the rules check.
Nothing tagged. Just before it, with the Mac awake, the release-project tests ran 72 of 72 (repeat 8), the portrait
test among them, so the afternoon's odd failure was the sleeping Mac.

To cut it: lid open (or on power with a display), then the same command. Mon to Thu 9 to 17 it runs the full tier,
about 55 minutes of coverage on top of the rest.

CI failed on the README commit (run 45569539802) for a reason of its own: release.spec.ts wrote the open character
into localStorage under the running app, and the app, which writes that copy on every re-render, wrote its own back
before the reload. Fixed in the tests (a1d5522): e2e/helpers.ts reloadWithCurrent puts the copy in as the reloaded
page starts; the five tests that seeded or edited the stored copy use it. Local e2e runs that afternoon were not
to be trusted (the Mac kept sleeping: browser launches timed out, one test "took" 17 minutes), so CI is the check
for that commit. Seen once in those runs and not explained: saving.spec.ts "a copy kept without its portrait" ended
with the name edited on screen and "Saved" shown while the library still had the older name. Look at it with the
Mac awake before calling it noise: if listCharacters fails or the library has no portrait, App.tsx never schedules
the save of the newer copy (withLibraryPortrait returns the same object, so nothing re-renders).

## 2026-11-23, night: decisions A to G built

All on main, each with tests; commits 9ab94de to the D7 commit. Nothing of it is released (v0.27.0 is the release).

- A. Board only: done, and the dead code is gone (the tabs branches in App.tsx and Tutorial.tsx, BuildTab's
  tabs-only components, the `buildLayout` setting, the Magic and Equipment tabs as places to go).
- B. Journal: import notes, move notes and repair reports go in as dated entries (src/aurora/journal.ts); the
  character's details show the same Journal as Play. The notes field itself stays as the Journal's "Notes" box:
  existing notes were NOT turned into entries (nothing to migrate, nothing lost).
- C. "What this table uses": src/aurora/tableUses.ts, src/ui/TableUses.tsx. On every list's count line; Settings
  shows the same rows. Left out on purpose: "Print the entire spellbook" (a print setting) and "5e.tools only" (a
  test-build switch).
- D. Rules check in one panel: src/aurora/rulesPanel.ts sorts into to fix, your call, accepted. A finding can be
  kept as a table ruling from the panel. The older-build notice is one line that opens the panel.
- F. Wording: src/ui/wording.test.ts keeps the list (species, space, choice, pick, option, what this table uses).
- G. D7: the release build reads no Aurora content (src/ui/flavor.ts: AURORA_IN_APP is the test build only).
  - Loading: useContent reads `withoutAurora(sources)`; Aurora links are not fetched. Nothing is deleted.
  - Whose content a source holds: src/aurora/sourceFamily.ts. This fixed a fault that is in v0.27.0: Aurora index
    links carry no format, and the move asked for `format !== "aurora"`, so it read them as 5e.tools content.
    MY CALL, for Chris to overrule: an import from this computer with more than 25 files counts as an elements
    repository (Aurora), a smaller one as somebody's homebrew, which the release still reads; the homebrew builder
    and content written by hand always count as homebrew.
  - Content tab (release): no index link, no element files, no raw XML; Aurora sources on the computer are listed
    apart, with Remove behind a confirmation.
  - A character on Aurora content: a notice and "Move to 5e.tools" (src/aurora/auroraLeft.ts); the move dialog
    reads Aurora's files itself, for the move only.
  - Tutorial (release): six steps, no Aurora step, and the welcome says the free rules are built in.
  - Tests: e2e runs as two projects (playwright.config.ts): "release" on the release build (flavor, guide, legal,
    saving, release.spec.ts) and "fixtures" on the test build (VITE_FLAVOR=test, port 4174, test bar hidden),
    because the fixture rules are Aurora-format files. firstrun.spec.ts still runs on the fixtures build.
  - NOT met, and Chris knows the criteria: D5 asks for five clean `--no-aurora` full checks (none run yet; the first
    is scheduled for 2026-11-24 01:30, docs/NO-AURORA-RUNS.md) and two weeks of his own testing with "5e.tools
    only"; D6 asks that the 400 saved characters move with no unexplained change (22 still change). Chris said "go
    with D7" on 2026-11-23, so it is built; whether to RELEASE it before those are met is his call.

With the release that carries D7: README.md still describes Aurora links and the element format as the app's
content (lines 5, 13, 32, 158 to 176); rewrite those then, not before, since they describe v0.27.0 truthfully.

Also done that night, after G:

- Hardening, item 2's rest: src/aurora/elementShape.ts is the door every element passes into the registry (sound
  ones untouched, wrong-shaped fields repaired, nameless things left out; all real content passes untouched).
  src/engine/contentFuzz.test.ts damages content (cycles, dangling grants, impossible numbers, wrong shapes);
  src/engine/importFuzz.test.ts damages Foundry and Roll20 files (4000 ran clean after the importer's choke points
  were made tolerant: `each` and `text` in foreign.ts). Each test asserts a time limit per round.
- The guide's rest (item 3): recommended cards carry "Guide's pick" in the lists (src/ui/guideMarks.ts); Menu has
  "Guide me through a first character". Still not built: hiding non-SRD content while the guide runs.
- Loose end: a sense two features give is listed once, at its longest range (src/aurora/senses.ts).

2026-11-24, morning:

- The first Aurora-free full check FAILED on time only: five unit tests stalled about 7 minutes behind the content
  suites (docs/NO-AURORA-RUNS.md). Fuzz limits now count processor time (fuzzKit.ts workMs), and the full check's
  unit step runs a failed test once more (--retry=1). Clean runs in a row: 0 of the 5 that D5 asks for.
- Audit E2, item 4: the readers already took data first; the missing part was the list of disagreements. It is in
  docs/audit/text-rules.md with a gate at 0 (RULES_TIER=text-rules, now a step of the full check). It found one
  real fault: "(minimum of +1)" was not read, so Elegant Courtier and the 2014 Otherworldly Glamour could give a
  penalty at low Wisdom. Fixed in checkBonusFromText.
- Audit E2 closed (afternoon): the 11 readers elsewhere are counted too, each by a per-element function the app
  itself asks (attunementFrom, featRepeatFrom, unarmoredOnlyCalc, weaponAbilityOf, castingAbilityInText,
  saysDarkvision; the converter's readers note themselves). Three faults came out of the count, each with a test in
  src/aurora/attunement.test.ts: (1) the engine, the equipment screen and the printed sheet each decided attunement
  their own way, and the screen missed the content's `attunement` setter, so a homebrew magic item marked "Requires
  attunement" was held back with no box to attune it: one reader now, and a test that no other file reads it;
  (2) on 5e.tools content the data decides: the Hammer of Thunderbolts' +1 was held back because its Giant's Bane
  property says "(Requires Attunement)"; (3) "no more than once per turn" made Ember of the Fire Giant (and Aurora's
  Rune Carver Adept) repeatable feats, and the 2024 Magic Initiate for one spell list counted as repeatable though
  the rule is "a different spell list each time".

- Portraits store, step one (item 5): database version 8, `portraits` by character id, READ when the record has no
  picture (src/aurora/storage.ts portraitStore; portraits.test.ts). Step two, moving the writing, belongs to the
  release AFTER the one that carries step one, never the same one.
- Casting lines (the Mending loose end, and what it uncovered), src/aurora/sheet.ts buildCasting:
  a spell a class's own feature gives goes on the class's line (Tinker's Magic's Mending; a Warlock's invocation
  spells no longer make a line each); a spell from a species, feat or background whose giver names another ability
  stays off the class's line even when it is on the class's list (a Tiefling Warlock's Chill Touch cast with
  Intelligence showed with the Warlock's DC); "Intelligence, Wisdom, or Charisma is your spellcasting ability" with
  no choice recorded no longer reads as the first or last of the three. 65 saved sheets changed, in their casting
  lines only, each read; the snapshot was accepted (old one: ~/.soulforge-test/engine/sheets.before-2026-11-24.json).

- Import snapshots after the casting-line fix: nine files changed on the four sets, in `numbers.dc` only (same-DC
  lines merged; Pedro on 5e.tools 11 to 12, a species spell whose ability choice the file does not record now takes
  the best of the three). Accepted; old ones kept as snapshots*.before-2026-11-24.
- E3.3: the import report lists what came across, folded away. What E3.3 still needs is files from Chris: a
  character saved by Roll20's own 2024 sheet, and an actor made by Plutonium (docs/BETTERR20.md, "Not verified").
- CI failed once on the E2 commit: the test helper's level prompt was lost while the page settled on a slow
  runner; e2e/helpers.ts randomCharacter now opens it again.

- The guide's last piece: while it runs, the lists of classes, species and backgrounds show the free 2024 rules
  only (guideMarks.ts guideScoped), and the count line says how many more wait.

- The second Aurora-free full check (7fdfd59, seed 214019780, in ../charforge-board) FAILED on two real faults in
  multiclass characters, both fixed with tests (docs/NO-AURORA-RUNS.md has the line; clean runs in a row: 0):
  - engine.ts multiclassCasterLevel: beside a caster the rules do not know (a homebrew Monk subclass), a known
    class's share stated by its subclass ("Eldritch Knight") was counted twice. Now told by the casting line's name
    and by the class the stating element sits under. Tests in multiclassSlots.test.ts.
  - textMechanics.ts applyTextUses: a count read from a feature's own table by class level now has a stat of the
    feature's own (its id), not one shared by name. A 2024 Soulknife 6 beside a Tasha's Psi Warrior had 8 dice
    for 6. Test in energyDice.test.ts.
  - Left as it is, on purpose: features that share a count by name through a formula or a plain number (36 names
    in the 5e.tools set; almost all are the 2014 and 2024 versions of one feature, which one character cannot hold
    together). Channel Divinity is shared between Cleric and Paladin on purpose (the multiclass rule gives one
    pool). Checked 2026-11-24 on 5e.tools: 2014 Cleric 6 / Paladin 3 shows 2, Cleric 2 / Paladin 3
    shows 1, 2024 Cleric 6 / Paladin 3 and Cleric 2 / Paladin 11 showed 3 (wrong: since 2027-01-01 each
    2024 class has its own pool, 3 and 2, 2 and 3).
  - Committed as 78a6491 (gates passed, Soul Forge Test rebuilt). The Aurora-free run on it came up clean the same day (seed 223951090): 1 clean run in a row of the 5 that D5 asks for.

- The saved-sheets gate (src/engine/timeline.diff.test.ts) picked its 400 characters by position in
  ~/.soulforge-test/runs, so every run that added files moved the sample onto snapshot entries nobody had compared
  since October. After the full check it showed 2 "changes", both old corrections. Now it compares the characters
  the snapshot holds (the same ones every time) and accepting keeps only what was compared. 67 stale entries were
  refreshed: 51 in the casting lines' DCs, 10 in initiative, the rest in scores past 20 and one AC. They are the same
  on 7fdfd59 and on the working tree (compared in ../charforge-board), so none comes from today's fixes; I did not
  read each of the 67 against the rules. The old snapshot is sheets.before-2026-11-24b.json (1266 entries; the new
  one holds 400). RULES_DIFF_SHOW=n prints more than 20 changes.

Next, in order: E3.3 waits for those files; E3.5 homebrew waits for Chris; the next Aurora-free run is Friday 01:30 (it runs in this folder: no source
edits while it runs; long checks can run in the worktree ../charforge-board). One top-bar e2e test failed
once in a gates run that took 19.7 minutes instead of 3 (a slow machine); it passes alone and in every rerun since.

## 2026-11-23, evening: Chris's standing order for this stretch

"Do all the stuff you can do without me, harden the engine so it can handle all edge cases and doesn't break on
anything, continue with plan." Usage: no limit today (the last day before the weekly reset); from tomorrow the 70%
rule applies again except on the last day before a reset.

Chris, later the same evening, on docs/PLAN-2026-11-23.md item 6: "basically everything in the plan is good to
build". Decided, to build after the hardening below:

- A. Board only: DONE 2026-11-23 and merged (the switch and the Settings row gone, `board` forced true, the six
  tabs-layout end-to-end tests ported to the board, the tests' default layout no longer tabs). LEFT, cleanup only:
  the dead tabs branches in App.tsx (every `board ?` / `!board`), Tutorial.tsx's tabs text, the tabs-only parts of
  BuildTab.tsx and the `buildLayout` setting itself; tsc and the linter will name what becomes unused.
- B. The Journal is the one home for notes: character notes, import notes and move notes become Journal entries
  (migrate on open, nothing lost); Make it legal already writes there.
- C. One "What this table uses" panel for the content switches (older editions, playtest, unusual, sci-fi, modern,
  all spells, 5e.tools only), reachable from every list's filter bar, with the count each switch hides.
- D. The rules check in one panel with three kinds: to fix, your call, accepted (Make it legal's shape); the
  older-build notice, the import report's findings and "earlier choices with no place" fold into it.
- E. Test controls hidden unless it is the test build: ALREADY SO (checked 2026-11-23: the bar and its settings switch
  exist only where `__TEST_FLAVOR__` is true, which only scripts/test-app.sh sets). Nothing to build; the proposal
  was mistaken.
- F. A wording pass: one word per thing (species not race in the interface; choice, pick, card, space each for one
  thing), in the interface text only, ids untouched.
- G. D7: the release app drops Aurora (the importer for Aurora's index, its files and settings; the test app keeps
  it). Chris: "go with D7 so we can get towards an Aurora free version soon". Before it: the Aurora-free full check
  clean (scheduled; first run tonight) and the move screen stays so existing characters can be moved.

Order of work (tick off here as done; each with a failing test first, gates, CI, test app rebuilt):

1. DONE in part: import check on the 5etools and srd sets read (every change an improvement or neutral: fewer open
   choices; the Artificer's Mending line). Accepting them with IMPORT_BASELINE=1 was started in the background
   (scratchpad baseline-2026-11-23.log; old snapshots kept as snapshots-<set>.before-2026-11-23): confirm it ended.
2. STARTED 2026-11-23 (src/engine/engineFuzz.test.ts, in the unit tests at 400 mutants; ENGINE_FUZZ=6000 clean):
   saved characters damaged at random open, resolve, check and export without a throw or a hang. It found and fixed
   three crashes at the door (an item's name or details not text, a starting-gear record not a list, journal entries
   not text). Still to add to it: damaged CONTENT (cycles, dangling references, wrong kinds), the importers on
   damaged foreign files, and a time limit per step. Original note: Engine hardening, new: a fuzz tier that never lets the engine throw. Saved characters damaged at random (fields
   missing or of the wrong type, ids that do not exist, levels 0 and 30, negative and huge scores, thousands of
   items, selections pointing at each other), and content with cycles and dangling references, each through
   normalizeCharacter, resolve, buildSheet, checkCharacter, the exports and the importers: no throw, no hang, a
   finding or a repair note instead. Existing pieces: parserFuzz.test.ts, sanitize.test.ts, cache.test.ts,
   determinism.test.ts, moveProperties.test.ts, checkMutations.test.ts. Fix every crash at its cause.
3. The guide's rest (docs/PLAN-2026-11-23.md 5b): marks on recommended options in the lists, a start button outside
   the tutorial, the tutorial's welcome text (it still says the app starts with no content; the SRD is built in).
4. Audit E2, the rest: data first, text as the fallback, a gate on disagreements (docs/audit/text-rules.md).
5. Audit E6 second half, step one: the portraits store, read only.
6. E3.3 importers; E3.5 homebrew; C6.3 card windows checked one by one.
7. Loose ends: Blindsight listed twice; Mending on its own casting line on mixed content; Aurora sweep rows.

## 2026-11-23, building (Chris: use what is left of the week; from now on no limit on the last day before the reset)

Done and pushed today, each with tests, gates green: the point-buy notice; filters through a restart; the shop as the
one place items come from (keeper, Buy or Add free, shelves; 5e.tools items carry their kind; SRD bundle rebuilt);
Make it legal (table rulings on the character, the journal entry). Soul Forge Test rebuilt after Make it legal.
Also done: the guided first character, first version (item 5b; what it lacks is listed there). Left of
docs/PLAN-2026-11-23.md: the rest of 5b and the simplification proposals in item 6 (for Chris to pick from). Nothing of today is released (v0.27.0 is the release).

## 2026-11-23, earlier: the requests as they came (usage 74% then)

Chris asked for: the point-buy unspent warning; his flagged characters made rules legal with the changes told and
the calls left to the player, notes kept with the character; the shop as the one place items come from, with a
shopkeeper, categories and a buy or add switch; filters that survive a restart, tested; an analysis of what else to
do and what to simplify. All of it is planned in docs/PLAN-2026-11-23.md. Linux: later. The Roll20 file he added is
the 2014-sheet character already in the test folder, not a 2024-sheet file.
Start at item 1 of that plan when the weekly usage has reset.

## 2026-11-23: stopped at the usage edge (weekly 73%, rule is 70%); what is left

Chris asked to continue the plan and for a report of what is left. Usage was past the stop rule, so nothing was built;
this is the full list. State: main at "A list's filters stay until the player clears them" (CI green, Soul Forge Test
rebuilt from it). v0.27.0 is the release; the filter fix is the only change after it.

Can be done without Chris, in plan order:

1. A patch release for the filter fix, if Chris wants it out (`caffeinate -i node scripts/release.mjs patch`).
2. Audit E2, the rest (docs/audit/text-rules.md has the list): reader by reader, 5e.tools' data first and the text as
   the fallback; a gate listing every element where data and text disagree (start with limited uses and their rest,
   35 elements where both speak, and a feature's save DC, 33); counts for the 11 readers outside textMechanics.ts.
3. Audit E6, second half, step one of two: add the `portraits` store (database version 8, only adding a store) and
   READ a portrait from it when the record has none; keep writing the record's field. The release after that one
   moves the writing. Never the other order: an older build must not open a character without its picture.
4. E3.3 importers: Roll20 rebuilt on BetterR20's scripts (source in ~/.soulforge-test/betterr20-src, analyse first);
   Foundry import of Plutonium-made actors (~/.soulforge-test/plutonium, analyse first); every import showing a
   list of what came across. The four Eleanor files already import as saved.
5. E3.5 homebrew as a first-class path on the Soul Forge additions machinery (the Guiding Hand spell would be the
   first, once Chris says homebrew it).
6. C6.3 card windows, never verified item by item: Done instead of x; double-click the title bar to shrink; a
   full-screen focus button; the title bar always reachable when dragged out; dragging onto the Bag of Holding;
   every "i" opening in a floating window. Check each in the browser, build what is missing.
7. Loose ends from this stretch:
   - mixed content only: an EFA Artificer's Mending shows on its own "Tinker's Magic" casting line (same spells, same
     DC); find which change did it and whether the Artificer line is the better place;
   - the sheet lists "Blindsight 30 ft" twice for a character with two sources of blindsight (Feral Senses and Blind
     Fighting): one line, the larger range;
   - the import snapshots for the 5etools and srd sets were not re-run after this stretch's content fixes (only the
     default and "both" sets were); run `-t "imported characters"` with RULES_CONTENT=5etools and =srd and read any
     change before accepting it;
   - Aurora-only sweep rows, not gated: the 2014 Custom Background's forced picks (12 rows), City Watch's
     Investigator variant with three skills, a few Plane Shift subraces;
   - the packaged app has not been seen converting in the worker: after a content update, the log's "content" line
     says "converted in a worker" or "on the main thread" (it falls back by itself);
   - what emptied /Applications/SoulForge.app on 18 November was not found (reinstalled from the cask as 0.27.0).
8. E5 step 2 (screens re-drawing): only if a profile shows a need. Measured on this Mac at 8 to 15 ms a change, under
   one frame, so nothing was memoized.
9. A0.1, standing: the Plutonium cross-check for every engine area, more characters built in both.

Waiting on Chris:

- D5: two weeks of testing Soul Forge Test with "5e.tools only" on. The five clean `full-check --no-aurora` runs
  are now scheduled (Chris 2026-11-23: every few days or when needed, at least weekly; the scheduled task
  "soulforge-no-aurora-check", results in docs/NO-AURORA-RUNS.md). Then D7: dropping Aurora from the release app.
- Guiding Hand: decided 2026-11-23 ("if it is real content on 5e.tools, do it; if not, leave it"). It is not: the
  local 5e.tools data and the upstream spell files hold no Guiding Hand. Left as text.
- The point-buy unspent warning: wanted or not.
- A real Roll20 2024-sheet file, to build that export.
- Linux numbers from the CachyOS machine (C5.4 window drawing, C5.6 lag, E3.2): whether it has NVIDIA, and a
  measurement there.
- Characters of his the rules check flags (Talaan Istodaewl, Indigo Bones, Waldrom Brahms, Drago: a 2024 species with
  a 2014 background and no increases; Carl Sneakers: two cantrips off the Bard list; Xarthian: more held than two
  hands hold). His to fix or keep.
- Whether filters should also survive a restart (they last while the app is open).

## 2026-11-21: filters stay (Chris)

A list's filters were wiped whenever a card was slotted, replaced or removed, because each list kept them in itself
and is drawn anew then. They are kept outside the list now (src/ui/keptFilters.ts), by the list's name, for as long as
the app runs; only the player clears them. Every list of the kind: the board's lists, each choice's own, prepared
spells, the shop, feat picks, the equipment search. Not kept across a restart. Unreleased (after v0.27.0).

## 2026-11-20, evening: v0.27.0 released

Published 2026-11-20 (all builds, Homebrew and Arch steps green). It carries W5 (training by source, energy dice,
species, starting equipment), W7 (the decisions table), audit E1, E3, E4, E2's list, E6's first half, the SRD fixes
(classes' fixed gear, the Acolyte's gear, background gold on 5e.tools) and the origin options filed as Soul Forge's own.

Two things from cutting it:

- The release's own test step runs the imports check, which the validation script used all session does not. It
  stopped the release once: an imported Foundry character now keeps its Elvish (Aurora's Witherbloom Student has its
  language choice). Snapshots accepted with IMPORT_BASELINE=1 for the default and "both" sets; the old ones are beside
  them (imports/snapshots.before-2026-11-20, snapshots-both.before-2026-11-20). In "both", an EFA Artificer's Mending
  now shows on its own "Tinker's Magic" line: same spells and DC, not looked into further.
- Run the release under `caffeinate -i`: a sleeping Mac timed out a test on the first attempt.

## 2026-11-19: W5 continued (Chris: "continue with plan in order")

Committed and pushed: "Ability increases by source", then "Training by source" (skills, tools, languages by count per
class, multiclass and background; reference extended with class counts and backgrounds). The second found four real
faults, all fixed with tests: 5e.tools Monk tools, choices of "Variant ..." elements never asked, Aurora's 2024 Rogue
multiclass skills, Aurora's Witherbloom Student language. The SRD bundle was rebuilt (Monk; Tasha's lists kept out).
Note for saved characters: a Knight, Spy, Gladiator or Guild Merchant now shows its gaming set, instrument or language
choice as open (it was never asked before).
The test folder's rules-ref.json was extended in place (backup: rules-ref.before-2026-11-19.json); the app refetches
its own copy when it lacks the new fields.

Also done and pushed: the Psi Warrior's and Soulknife's energy dice (count, rest, judged by the check).

2026-11-20: species by count done and pushed (reference: 257 species and subraces; four converter faults fixed).

Later on 2026-11-20: starting equipment judged (W5 done) and the W7 sweep written (docs/RULES-DECISIONS.md).
Three faults are in the released v0.26.3 too and want a patch release when Chris says: the bundled SRD 5.1 classes
without their fixed gear, the SRD 5.1 Acolyte without any gear, 2014 backgrounds on 5e.tools content without gold.

Decided by Chris 2026-11-20 ("fix both"): the three "Customizing Your Origin" options stay in the bundled SRD 5.1,
with the same ids and behaviour (no character loses its swap), filed under "Soul Forge additions" with a text of their
own that says they are not part of the SRD (srdBundle.ts, `OWN_OPTIONS`; the builder's guard allows exactly these three).

W7 is done (the four decisions without a test got one).

E2.4 so far: audit E3 (contributions carry their element's id), E2's list (docs/audit/text-rules.md), E4 (the rules
database rebuild runs in a worker). Also E6's first half (the quick-recovery copy without a too-big portrait) and E1 (saved picks upgraded once at the
door, the old reading removed). Left of E2.4: the rest of E2 (data first, reader by reader), E5 step 2 (profile
first), E6's second half (needs two releases).

Next: the rest of E2.4, the engine shape items of docs/AUDIT-2026-11-10.md. Order the
audit gives: E4 (content off the main thread), E5 steps 1 to 3, E6 (portrait out of the record), then E1 (saved picks
upgraded once at the door), E2 (one list of rules read from prose), E3 (contributions carry their element's id).

## 2026-11-18, morning: the night's run on Stage E (Chris asleep, "go with the plan all night")

Committed and pushed (CI green; Soul Forge Test rebuilt after the last commit). Nothing released: v0.26.3 is the release.
Detail per item in docs/STATUS.md (top section) and the Stage E table in docs/MASTER-PLAN.md.

Done: E1.2 (the move: 400 saved characters change 21, drop nothing, none with a finding the move brought), E1.3
(Move to 5e.tools screen), E3.1 (fix-it buttons), E3.4 (Recently deleted), E2.6 (W2: picks with no place, with
Clear them), E2.7 (W9: FastCharacter: all 160 differences explained, gated at zero; seven Soul Forge bugs it found fixed). Later
the same day: E1.4, E2.2 (pairwise tier) and E2.3 (concepts everywhere) done too. Started: E3.3 (Eleanor imports, Foundry actor
traits, senses and casting ability).

Next, in order:

1. E2.1 (increases by source, languages/tools/skills by count); E2.4 (engine shape and the timeline's speed).
   (E1.4 community builds, E2.2 pairwise and E2.3 concepts are done.)
2. E3.3: a real Roll20 2024-sheet file is still needed to build its export; Foundry import of Plutonium-made actors.
3. Waiting on Chris: Guiding Hand (homebrew or leave), the point-buy unspent warning, D5/D7.

How to check the whole state: the validation script the night used is `gates`, then RULES_TIER prose, stateffect
(5etools, srd), four big batches of 400, migrate (400 saved), move-props, mutations and sweep. Accepted counts live
in the test folder: engine/migrate-count.json, fastcharacter/count.json.

## 2026-11-12: repair report, rules faults from the move and FastCharacter, the engine plan

Chris asked for four things: a report of what is damaged in a damaged character, reopenable from Build; the
migration looked at as mission critical (nothing dropped, nothing changed, rules legal, both editions); random
characters in every combination and from fastcharacter.com checked against the rules; an end-to-end look at how the
engine makes each part of a character, and a plan for a fully legal, drop-free engine. That plan is
docs/ENGINE-LEGAL-PLAN.md (W1 to W9); work it in order together with AUDIT-2026-11-10.md.

Done, each with a test:

- Repair report: `sanitizeCharacter` says what exactly was wrong in each part and where to put it right;
  `openCharacter` keeps it on the character (`repairReport`); it opens with the character and from Build
  ("Repair report") until the player removes it. e2e/saving.spec.ts.
- Scores past 20: Primal Champion's +4 and every Epic Boon's +1 stopped at 20 on every content set (the stat book
  read the raised maximum under another name than the content writes). scoreMax.test.ts.
- A 2024 background with an older species: the background's increases count and the species' are ignored (2024
  PHB, chapter 2); the 5e.tools converter had the reverse. originMix.test.ts; new finding "Older species' increase
  counted with a 2024 background".
- The 2024 level-19 Epic Boon choice offers any feat (the rule's own words).
- Language choices offer every language (as Plutonium, since a DM may allow any); one element per language, its
  kind from the Player's Handbook; the auto-fill takes a Standard Language.
- Medium Armor Master's Dexterity cap of 3 on 5e.tools content (it changed nothing before).
- A 5e.tools weapon with an Aurora class counts the class's training (by concept).
- New finding "A pick its choice does not offer" (W1 of the engine plan).
- The move to 5e.tools (migrate.ts): increases carried one for one; a feat stays the very same feat; a pick is never
  matched to another concept; picks no choice offers are kept (in a choice of their kind or as a manual addition);
  prepared spells stay the player's. `MIGRATE_FRESH=<n>` measures on characters made new on Aurora's content
  (legal before the move), `MIGRATE_DETAIL=<i,j>` dumps their choices, `MIGRATE_ONLY=<name>` runs saved ones.
  On 60 fresh characters: 18 moved with no change at all before the last fixes; the open causes are listed in
  ENGINE-LEGAL-PLAN.md, section 4. The move stays test-only until D7.
- FastCharacter: 52 more fetched (one per class and subclass), 92 in all. Most differences are that site's own
  slips; the ones that were ours are the weapon training and the score maximum above. Importer gaps it showed are
  in the engine plan, W9.

Later the same day (Chris, in the test app): the default theme is Obsidian again; pick cards open larger; Settings
lies over floating cards and the bag; a card put in the Bag of Holding leaves its slot empty; "A pick its choice
does not offer" no longer marks a spellbook pick kept in an earlier place of the same choice.

Open from that session, not started:

- The PDF preview on Export slows the app (Chris). Not measured yet. Suspects: the sheet is filled on the main thread
  (pdf-lib, about a thousand fields for the DLDM sheet) on every change of what would print; `printed` in
  SheetExport.tsx builds the fill data and hashes it on every render. First measure, then: fill in a worker or only on
  demand ("Refresh preview"), and memo the hash on the character alone.
- Done 2026-11-13 (b5cb30b): "Print the entire spellbook" now gives every spellbook spell as a card on the DLDM
  and other fillable sheets too (they printed the whole book on the sheet but cards only for prepared spells). The
  card scope is a required option now. Not in a release yet: v0.26.0 was cut before it.
- e2e/paths.spec.ts "a caster who prepares picks today's spells on the spellbook" failed once in CI (568f73a,
  toHaveCount) and passed on the next run and locally. Watch it; if it fails again, check whether the larger pick
  cards (they open at up to 820 by 760 since fe3279c) cover what the test clicks.
- v0.26.0: the Apple Silicon build never got a GitHub runner (cancelled with no steps), so the release stayed a
  draft; the job was re-run 2026-11-13. Check it published (gh release view v0.26.0) and the Homebrew step ran.
- Musical instruments from the Sword Coast Adventurer's Guide (Birdpipes, Glaur, Thelarr, Zulkoon...) have no tool
  training on 5e.tools content: 14 open choices on 60 moved characters. Give every instrument item (type INS) its
  training element (fivetools.ts, where the standard tools are made).
- The move: section 4 of ENGINE-LEGAL-PLAN.md. State on 60 fresh characters: 33 with a changed sheet (spells 24).

Checks: 900 random characters (300 on each of 5e.tools, SRD, both; seed 20261113) clean; coverage of every
subclass on 5e.tools clean; gates run before the release.

## 2026-11-11: found by looking and by better checks (unreleased, on main after v0.25.0, 15 commits)

Work the plan in docs/AUDIT-2026-11-10.md (R11 to R19 were added this day). CI is green on dee3638 (tests, e2e, the
packaged app's self-test, which now also reads and writes the library and the backup folder).

Fixed, each with a test: a 2014 class's named weapons untrained on 5e.tools content (also in the SRD bundle v0.25.0
shipped); Monk weapons; pools (ki, sorcery points) counted as one use, and counts that grow with level; a feature's
and a cantrip's dice by level; expertise without proficiency; the SRD bundle dropping all side data (no Expertise
choice for Rogue and Bard); spells cast without a slot ("No slots" for a Tiefling's Hellish Rebuke); a class's own
casting line first; the landing animation before Apply; dice read as "ID4+2". The rules check now judges weapon
training, weapon damage, skill bonuses and saving throws itself. Exports repeat. 300 random SRD characters run in
every `npm test`.

For Chris: docs/THEMES-REVIEW-2026-11-11.md (six recommendations; Settings has "Calmer colours" to try), the second
pass in docs/UX-NOTES-2026-11-10.md, the migration gate against a grown corpus (audit R19), S8 (single instance: a
new dependency), signing. A patch release is worth cutting: the shipped SRD rules have the weapon training and
Expertise faults.

After a push, look at CI (`gh run list`): the runner is three times slower than this machine and failed a test's
default time limit while every local gate passed.

## 2026-11-10 evening: audit and first fixes (unreleased, on main after v0.25.0)

docs/AUDIT-2026-11-10.md is the code audit and the phased plan; work it in order, items are struck there as they are done. Done so far: phase 0 (`npm run gates`), data safety S1 to S7 (save queue, shown save failures, unreadable library, one database connection, backup files on disk, the character reader, error boundaries), rules R1 to R5 (pact slots apart, one long rest, hit dice by size, at least 1 hit point a level, statistic loops), the R6 guard test. Gates passed (500 of 500 parity, e2e 56). Not yet done: Soul Forge Test rebuilt on this commit and the backup file checked in the real app (three new appdata file permissions); S8, S9, phase 3 onwards.

## 2026-11-06: Stage D, the built-in rules (unreleased, on main)

D0, D2 and the SRD part of D3 are done; nothing is released. Chris decided the bundle may ship as long as it stays matched in content to the SRD's entries, following the SRD where we differ. src/aurora/srdPdf.ts reads the PDFs as structure, srdFollow.ts applies them, `RULES_TIER=srd-bundle` builds public/srd only if every check holds. docs/SRD-DIFF.md has the state and what is not checked. Pilot stays unmerged on local-llm-pilot.
D3 and D3b done but for Open5e; D4 parity at 500 of 500 sheets and 0 open differences: every remaining twin difference is judged in src/engine/parity.test.ts (closed this stretch: Custom Background, Storm Herald 89f330a, Rune Shaper 1bdc5f0, Simic Hybrid 05c0801, Beast Master d42ac3f; found on the way: Royal Envoy's doubled skill, Blessed Strikes on top of Divine Strike, 2014 Magical Secrets with no choice 0740229; a class's own always-prepared spells (2024 Paladin's Divine Smite, Ranger's Hunter's Mark) 6b8f911; Tasha's Customizing Your Origin for species increases 5bbe94f; 2014 Ranger's favored enemy and terrain 3a8ad00; a background's several feats as one choice ada2654; an increase picked twice counts twice (engine) f48e0e5; spells a class feature lets the character cast (Empty Body) 5ff4294). D6 started (0740229, improved through 3a8ad00): src/engine/migrate.ts moves a saved character to 5e.tools ids (picks by a ranked maximum matching, scores refilled, picks the 5e.tools rules rule out kept and marked), in Soul Forge Test (306a76e, 8910a81): test bar "Content: with Aurora / 5e.tools only" and "Move characters to 5e.tools" (new copies, originals untouched, report file, each copy's import notes say what moved; open choices filled by the auto-fill, the player's own picks kept and rules findings marked new or already before); 2026-11-10: v0.25.0 released (migration code in, Move button test-only until D7); walked through with Chris's library (docs/UX-NOTES-2026-11-10.md: bugs fixed, design points and redundancies for Chris's review); next: Chris reviews the notes, then the older-build notice and D5's remaining criteria; 400 saved test characters: 330 sheets still change (scores 136, spells 181, feats 144, languages 131; mostly rule differences or Aurora-only content, see migrate.md); RULES_TIER=migrate reports sheet changes over the saved test characters (<cache>/engine/migrate.md). Next: work the migrate report down (each change is a migration gap or a converter gap), then wire the migration into the test app's 5e.tools-only mode; D5: full check run 2026-11-09 (seed 1055059352): every step passed after 1a2d85b (its 5e.tools and SRD batches had found a shared-slot bug, subclass spells on the wrong class line, and a false "Same feat twice"); D5's exit criteria also need five clean --no-aurora full checks and two weeks of Chris testing; D7 only with Chris's go-ahead. Roll20: docs/BETTERR20.md; Chris will try exports and imports later. A full check is needed before any release: many changes since v0.24.1.

## 2026-11-05: C7.21 (unreleased, on main with the changes since v0.24.1)

One status panel on the left of the Build board replaces the count button, the rules bar above the board and the
"still to choose" list. While a list is open its choices fold to one line. Findings are not links yet (a finding names
no place). The panel and the top bar's Build badge read one list (src/ui/openChoices.ts); the badge used to leave out
background, hit points, prepared spells and starting gear.

D1 done: Soul Forge Test is `app.charforge.test` with its own storage, copied once from the shared store (the released
app's data is untouched, and the two no longer sync). `__TEST_FLAVOR__` (VITE_FLAVOR=test) drops the test bar from the
release bundle (e2e/flavor.spec.ts). The Aurora importer leaves the release flavour at D7, not D1, because 5e.tools still
borrows mechanics from it.

D4 started: characters with only 5e.tools had wrong sheets for 276 of 500 (AC, skills, Monk's unarmed strike, saves, speed,
trainings); now 67 differ, none in the numbers except one on Aurora's side. Also fixed: attunement slots added 3 to a stated
total (Thief 13 had 7), filter links read as raw searches in card text, species with no language list got one too many
before the 2024 rules, and "options" blocks: with a count they lost their choice when the options were only reachable through
it, with no count they forced a choice among features the character simply has. See D4 in docs/PLAN-5ETOOLS.md.

D2 generator built, nothing shipped: 5e.tools' SRD-flagged entries keep the book's wording (17 name non-SRD things). Waiting
for Chris: yes to the SRD PDF downloads (D0), and how the bundle's text is sourced (docs/PLAN-5ETOOLS.md, D2).

## 2026-10-29 afternoon: v0.24.1

Released after a full check (its first run caught the old-pick recovery dropping a class's run-time increases: the
options test now applies only where an element has two choices of one kind). In it: per-class prepare lists that fold,
Learned/Prepared tabs, the shop stall icon, compact Home cards with all six scores, new picks as card windows with
"Put it back", A/B starting gear in one box, mundane weapons only, the 2024 Monk's tool-or-instrument, a greyed-out
spellbook with nothing to choose, centred manual scores, and old position-keyed picks recovered (Chris's library:
size and languages). Screenshots in docs/screenshots (v024-*) and the README. Open: nothing reported.

## 2026-10-29: v0.24.0 (C7, C1.7)

v0.24.0 released after a full check and the release's own rules check (whose coverage pass found random characters
with a 2024 species and a 2014 background not taking the "2024 rules" package: randomCharacter now takes it). In it:
all of C7 (Chris's test of v0.23.0: spell pools only for a class's own spells, unbag in sight, real containers only,
one origin feat, optional choices audited (Variant Human's choices were turned down by default), the "i" in its line,
focus picks in starting gear, the source picker in card windows, a quicker sheet preview, the spellbook print setting
in export, HP "Configure", ability boxes without combination lists, upright scrolls, the starting gear icon, the ×
remove, the tutorial, the card windows' look, learned and prepared counted apart with a "Prepare spells" checker line,
at least one prepared spell, the multiclass spellcasting audit), the 5e.tools EK/AT school limits, and C1.7 (converted
content kept while the converter's code is the same; the launch screen says when it rebuilds).
Open: nothing reported. Usage was about 81% of the week at release (Chris's limit for the session: 90%).

## 2026-10-28 night: C6 fixes and v0.22.0 (Chris: fixes, engine and stability first; up to 80% weekly usage tonight)

Done: C6.1 resize no longer selects text, "i" opens floating entries; C6.2 ability boxes (+1 columns only, doubled =
+2), fixed choices go to "things you get"; C6.3 window frame (Done, double-click shrink, Focus with blur, partly off
screen with the bar kept, drop on the bag); C6.5 always-prepared marks with the source (grantSource) on cards and in
brackets on sheets; C6.7 themed spell scrolls with a token guard (themeTokens.test). Engine: spellChoicePools (one
spell list per class), selling one to one, settlePending/choosePending (open items picked in the gear box).
v0.22.0 released after a full check (first run caught an importer regression from the spell pools: fixed with a
one-step relocation in place(), import baseline rewritten for Zanna's improvement). After it, the rest of C6: the one
print setting (SpellScope), fold slide (Fold), sticky spellbook (no second scroll box in a window, e2e guard), window
flights and the leather bag, spell pages and gear flying in (flyInto). C6 is complete. v0.23.0 released 2026-10-29
03:00 after a full check (the first run reported Scholar's expertise for a Barbarian/Wizard with none of its skills:
the rules check now follows stillToChoose; only a choice with no options at all is reported).

Next engine item (found by the A0.1 cross-check of the spell pools, 2026-10-29): the 5e.tools 2014 Eldritch Knight and
Arcane Trickster offer spells of every school. 5e.tools states the school limit only in the feature text, and Plutonium
does not enforce it either (its known-spell picker reads only the counts); our Aurora copies do (abjuration/evocation,
enchantment/illusion, with the "any school" picks at 3, 8, 14, 20). Fix in the converter: read "must be from the X and
Y schools" plus the "any school" levels from the feature text, for every subclass written that way, with a guard test.

## 2026-10-28 morning: v0.20.0 and v0.21.0

v0.20.0 (08:54): everything up to the class-improvement feat list. v0.21.0: C4 floating cards and the Bag of Holding
(Chris's answers in docs/C4-DESIGN.md), C5.7 system specs and the NVIDIA fast-drawing switch (CachyOS, NVIDIA driver:
ask Chris to try it and send a bug report's system part), C5.8 library export on Home, and Plutonium cross-checks
(languages from a list, standard subrace by default, proficiencies from feature text, signed Foundry values). Both
releases after a full check with every gate passed. C1.7: keep watching the launch animation and fix what turns up.
Lesson: a git worktree with a symlinked node_modules commits the link unless .gitignore says "node_modules" (now so).

## Night of 2026-10-27 to 28 (Chris: "keep going with the plan into the night as far as you can get")

New standing rule: a Plutonium analysis is the first step of every feature (memory soulforge-plutonium-reference);
copy its behaviour and rules facts, never its code (UNLICENSED). Decisions: shop multiplier per character; Drakim keeps
Soul Forge's Orc (both builds are rules legal); older-build characters get a notice when something no longer lines up.

Done, each committed and pushed (last: see git log), Soul Forge Test rebuilt after each:

- A2.3 shop money (src/aurora/shop.ts) and C3 the shop on the backpack card; rarity prices and Plutonium's coin rule.
- A2.13 older-build notice (src/aurora/olderBuild.ts, `checkedWith`).
- C1.0 typing lag (src/ui/TextField.tsx), C1.0b character cards, C1.1 See options on narrow windows, C1.2 deselect
  never folds, C1.3 Kind switch for mixed proficiency choices, C1.4 personality switch on the list layout, C1.5
  spellbook and backpack switches, C1.6 cards drawn once content is in.
- C2 navigation clean-up, all seven steps. C5.1 tutorial and settings text, C5.2 checked, C5.3 form cards in Play.
- Full check (run on the evening's code): two gates failed and are fixed: old-key saves lost a +1 (upgradePlusTwo now
  reads "<id>|<index>" keys), and the edition gate missed the Origin Feat bridge (one predicate,
  `offeredAcrossEditions`). Both gates pass now.

Later the same night: C5.3's PDF form cards, C5.5 (every creation path tested; the browser run, docs/BROWSER-RUN.md;
it found repeated spells in the test content: rules check now flags a spell learned twice), C5.6 measured (8 to 15 ms,
left for Linux numbers), the C4 design pass (docs/C4-DESIGN.md).
Then A0.1 (Plutonium cross-checks): 2014 classes roll for starting gold; Magic Initiate's spell-list versions choose
their casting ability; a field sweep of the 5e.tools converter (docs/PLUTONIUM.md); features that spend another's uses
get a Use button in Play (Turn Undead spends Channel Divinity), and a sheet entry with uses but no text kept its uses.
FastCharacter import: cantrips named only in attack lines or species traits are read; a pick that repeats what the
character has from elsewhere is taken back and left open (the suite now fails on any). The machine was under heavy load
from macOS services around 04:00 (load average 37): suites that normally take a minute took ten.
Later: the rules check no longer reports a spell count short only by open picks twice; summoned companions follow
Plutonium's summon activities (5e.tools' Battle Smith gets a Steel Defender, the 2024 Beast Master chooses a beast).
Companion cards now show worked-out numbers (the Steel Defender's AC 15 and HP 2 + Int + 5 per level; formulas such as
"5 + five times your Ranger level" are read). The older-build notice groups stale picks by choice (checked on Chris's 17
saved characters: most have nothing, Waldrom's went from 29 lines to 4). Jev (TypeSafe's System One model): Chris said
skip it for now (2026-10-28).
**For the next release notes:** v0.19.0 shipped an A2.12 regression: 5e.tools subclasses lost the features their
header features refer to (e.g. the Battle Smith's Steel Defender and Battle Ready). Fixed in dc94305.
Lesson: chain test, build and commit with && (one commit, 15e5fc0, went in with a failing unit test; fixed in 045aff3).
Open, needing Chris: C4's four questions (docs/C4-DESIGN.md), C1.7 (launch animation details), C5.4 (Linux flicker
facts), UA2 (playtest article).
No release cut (none asked; releases only Mon to Thu, 9 to 17, with the full check).
An e2e run under heavy load (the preview loading all content) once took 13 minutes and failed a narrow-window test;
alone and rerun it passes. Avoid running e2e while the preview loads content.

## Overnight run, 2026-10-26 to 27 (Chris: "continue with the plan without usage restrictions ... keep going all night")

Done today: A1.1 to A1.8 (all of A1), the "Coming soon" lock for unsupported playtest content, the class proficiency
gate. Last commit at hand-off: f104bf0. Work through docs/MASTER-PLAN.md Stage A in order, from the first item not
struck through: A2.1, A2.2, (A2.3 needs Chris's decision: skip it, leave it open), A2.4 to A2.8, A3.1 to A3.3, then A4
(playtest support, docs/UA-UNSUPPORTED.md). Do not start Stage B or C, and do not cut a release.
Rules for each item:

- Fix the cause for the whole class of bug, and add a guard (a test or gate) so it cannot come back.
- After each item: unit tests (npx vitest run), the saved-sheet comparison
  (SOULFORGE_RULES=$HOME/.soulforge-test RULES_TIER=diff npx vitest run src/aurora/rules.suite.test.ts) with no
  unexplained change, scripts/test-app.sh, then commit with the trailer
  "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" and push.
- Strike the item in MASTER-PLAN.md with a "Done <date>:" note, and add a line to the log below.
- A question only Chris can answer: write it under "Questions for Chris" below and move to the next item.
- No AI-generated images; Plutonium code is read only; ask before downloads (do not download overnight).

### Do first tonight (Chris, 2026-10-26 22:20)

- **A1.9 Ability Score Improvement: +2 to one ability.** Chris: "ability score improvements should allow a +2 to one
  ability. currently i cant pick the same ability twice." The rule (PHB 2014 and 2024): increase one score by 2, or
  two scores by 1 each. Find every place an improvement is offered (class ASI features in Aurora's and 5e.tools'
  content, the 2024 Ability Score Improvement feat, the generated improvement options in registry.ts
  `improvementOptions`/`classAsiChoices`, feats with a +1 choice) and how the choice of two is built; a choice of
  two that cannot take the same ability twice is the cause. Fix it for all of them (either the same ability twice
  counts as +2, or a "+2 to one / +1 to two" option first), keep the 20 cap, and add a test that every improvement
  in the content can give +2 to one ability. Check the saved-sheet comparison afterwards.
- **A1.9, how to pick (Chris, with a Foundry screenshot):** use Foundry's check-box grid for every ability score
  increase: a row per ability the source allows, columns "+2" and "+1" (and "+1" twice where it gives +1/+1/+1), one
  box per column, and a different ability in each column. Example: "From Dexterity, Constitution, and Wisdom choose
  one ability to increase by 2 and one other ability to increase by 1." Build the engine side so one improvement is
  one choice with these slots (ability for +2, ability for +1), and the grid as the way to fill it, for species,
  backgrounds (2014 and 2024, and the 2024-rules option of A1.1), class improvements and feats. The grid is the one
  interface piece done tonight, because the fix is unusable without it.
- **A1.10 Names capitalised after an apostrophe (Chris, screenshot):** 5e.tools tool names show as "Tool Proficiency
  (Alchemist'S Supplies)", "Cook'S Utensils". The title-casing in the converter (src/aurora/fivetools.ts, `cap` or
  the name builder) starts a new word after the apostrophe. Fix it for every name it makes, and add a gate that no
  element name has a capital right after an apostrophe ("'S", "’S").
- **A2.9 Modern technology filter (Chris):** a global content filter, like the sci-fi one, for things that are not
  science fiction but modern technology (firearms such as pistols, revolvers, rifles and shotguns; the Dungeon
  Master's Guide's renaissance and modern items; modern vehicles). Engine: a "modern" tag set when the registry is
  built, from 5e.tools' item ages (as `scifi`) and shared with Aurora's items of the same name; keep "scifi" and
  "modern" apart. The switch in Settings goes with the sci-fi one (Stage C, or tonight if it is one line).
- **A2.10 Drakim, one character made in both tools (Chris, 2026-10-26 21:51).** Files in ~/.soulforge-test/drakim:
  soulforge.json (Soul Forge's save), foundry.json (made by hand in Foundry), soulforge-to-foundry.json (Soul Forge's
  Foundry export, for Chris to import into Foundry). Test: src/aurora/drakim.test.ts writes drakim/report.md. First run
  (22:40): the rules engine agrees on every number (scores, saves, skills, HP, AC, proficiency, speed). To fix: the
  Dragonborn language (Soul Forge has Orc, Foundry's actor names none, so the import leaves the choice open: check
  whether Foundry stores it elsewhere, system.traits.languages); and the export, against Foundry's own actor:
  species named with its ancestry ("Dragonborn (Blue)"), species traits and the Fighting Style choice as features
  ("Darkvision", "Damage Resistance", "Fighting Style: Interception"), subclass choices named as Foundry does
  ("Runes: Fire Rune"), class features Foundry lists that the export misses (Bonus Proficiencies, Giant's Might,
  Extra Attack, Tactical Shift), item types as dnd5e has them (consumable, container, tool, equipment instead of
  loot) and the packs unpacked as Foundry does, the Unarmed Strike weapon. Then make the test strict (expect the
  report empty, with a short accepted list for real differences) so it guards the exporter and importer.
- Also open: the comparison run of 21:00 failed "levelling up five characters" (A2.1/A2.2 code). Rerun it on the
  current code first; if it still fails, find the cause before A1.9.

### Overnight log

- 2026-10-26 20:40: hand-off from the evening session; next item A2.1.
- 2026-10-26 21:30: A2.1 and A2.2 done (one rule for ready spells, card scope option, guard src/pdf/spellScope.test.ts).
- 2026-10-26 21:30: A2.4 in progress. New guard src/aurora/foundryRoundTrip.test.ts (24 random characters exported to
  Foundry and imported back; nothing lost, nothing added). Done: exported items carry flags.soulforge.id and the
  importer uses it for class, subclass, species (with lineages), background and feats; species named with the lineage;
  dnd5e school keys (transmutation "trs"); spell preparation; class identifiers; class/species/background features
  with uses. Importer fix: a prepared spell on a whole-list class (cleric, druid, paladin) is no longer added by hand.
  Left (the test still fails on these 4): two Artificers get an extra prepared spell added by hand (Dragon's Breath,
  Catapult: check whether the artificer line counts as a whole-list caster and the spell's list tags), and a
  Sorcerer 7 swaps Color Spray for Detect Magic. Then the saved-sheet comparison, strike A2.4, commit.
- 2026-10-26 22:15: the 4 round-trip differences fixed: a spell is on a class list by name across books (Princes of the
  Apocalypse's Catapult lacks the Artificer tag); exported spells carry dnd5e's sourceItem (the feature that chose
  them) and are placed first; a feat's own choices travel with it (flags.soulforge.choices: Magic Initiate's list);
  flagged elements are placed exactly (`exactId`). Round trip: 0 lost, 0 added. Full checks were started at 22:15;
  if this line is the last, rerun them (unit tests, RULES_TIER=diff, fastchar, the content tests), then strike A2.4.

- 2026-10-26 22:45: the full checks of 22:15 showed six imported characters losing spells. Two causes, both fixed
  but not yet confirmed by the comparison: spells a file prepares beyond the limit are kept as added by hand again
  (they were cut), and the "on the class list by name" rule applies only to spells the file marks prepared (Roll20
  sheets mark none). Rerun `-t "imported characters"` first: the six must match the baseline.

- 2026-10-26 23:00: recheck result: four of the six imports match the baseline again; two still lose spells
  (fvtt-Actor-aria, fvtt-Actor-mr.-smith, both Foundry paladins or half-casters with prepared spells). Round trip
  still 0. Start tonight with these two: compare their matched lists before and after commit f104bf0.

- 2026-10-27 02:59-06:00: the scheduled run started late (02:59) and worked without committing: A1.10, A2.9, the
  "levelling up five characters" fix (autofill treats a pick that makes an earlier one a repeat as a dead end), part of
  A1.9. At 06:00 Chris asked to continue here; the run was stopped and the schedule paused, its work checked and kept.
- 2026-10-27 07:00: A1.9 done with the check-box grid; A2.4 round trip clean again (Mystic Arcanum and Book of
  Ancient Secrets spells, every pick of a class's, species' and background's choices carried by id, prepared count);
  the two imports (Aria, Mr. Smith) fixed (one rule for which classes prepare; a prepared spell that lands nowhere is
  kept by hand). All imported characters match the saved sheets.

- 2026-10-27 07:45: released v0.19.0 (standard rules check passed; before 9:00 so no full coverage). Next: A2.10 export.

### Questions for Chris

- A2.3: shop price multiplier per character or an app setting, and the selling price rule (half at 1.0?).
- Drakim: Foundry's actor knows Giant (and Common), Soul Forge's also Orc. Which is right? (A difference between the two builds.)

**The open work is in docs/MASTER-PLAN.md (2026-10-25):** Stage A engine, Stage B tests, Stage C interface, in that
order. It merges the list below, docs/PLAN-linux-testing-and-ui.md and the open audit phases. The notes below keep
the detail and the history.

The big picture: docs/PLAN-audit.md (the full audit of character creation, phases A-I; partly Slovak, the user now
prefers English). Older plan: docs/PLAN-windows.md (windows, filters, lore). Decisions on scope are at the end of
PLAN-audit.md.

## Next: the user's list of 2026-10-23 (after v0.18.0), in order

Stopped before starting: the weekly usage reached 69% (stop rule at 70%). Do these, rebuilding Soul Forge Test after
each batch (scripts/test-app.sh), then continue with the plan, then the full check and a release.

1. Prepared casters: import the whole spellbook (every spell the class can prepare) into the character sheet.
2. Export option on every sheet: limit spell cards to prepared spells.
3. Builder: "See options" opens the list and never closes it on a second click.
4. Optional features (the take/not-take box): unchecked by default.
5. Tutorial: make sure new users load all of 5e.tools and all of Aurora; Settings explains the global filters.
6. Foundry import and export: improve them with what Plutonium does (docs/PLUTONIUM.md).
7. Mixed multi-choices (skills, tools, languages... in one choice): a type filter in the list.
8. 2014-style personality traits, ideals, bonds and flaws: one checkbox on the background that turns all four
   off and stops them counting as open choices (they are gone in 2024).
9. 2014 backgrounds: offer the standard 2024 background options (ability increases, two skills, a tool, an origin
   feat, starting equipment). A 2014 background without ability increases gets an optional feature that gives
   them and satisfies the rules check. Seen: "Origin editions mixed: Orc (2024) gives no ability score increase
   and Outlander (2014) gives none either; take the 2024 version of the background".
10. Choices: deselecting never folds a choice; it folds only when every pick is made.
11. Backpack and spellbook on the build board: clicking the icon shows or hides the inventory or the prepare-spells
    picker, with a label under each ("Inventory", "Prepare spells"); no scrolling and searching to find them.
12. Inventory changes cost or refund gold like a shop; a price multiplier setting for the shop.
13. Backpack: the "Kept in" section offers keeping items in a staff or other equipment: check whether that is a bug
    (containers only).

Then the plan (my recommendation, given 2026-10-23): H (fix list: Telekinetic printed twice, launch-animation
details, FastCharacter's 91 open choices, 3 unread UA Artificer stats), G (Wild Shape cards with adjusted stats,
Polymorph and companions, Play transform), D (class by class), E and F alongside, I (reports).

## Releases: asking users to import 5e.tools again

When the 5e.tools importer starts fetching new files, raise FIVETOOLS_IMPORT_FORMAT (src/aurora/content.ts) and add a
line to its list. On launch, a full 5e.tools import of an older format gets a popup ("Import your 5e.tools content
again", Go to Content / Later). Format 2 (this release): magic variants, lore, bestiary beasts, Foundry files.

## Flagged for later (2026-10-22)

- Launch intro (src/ui/LaunchIntro.tsx): the user sees issues with the animation, details still to collect. Known so
  far: it lagged at the burst (fixed: CSS timing, content loads after the intro); the cards fly before the rules are
  loaded, so they show plain gold until their class colours arrive; with several characters the last card lands a
  little after 2 s.

## Next (2026-10-22, stopped at 81% of the 5-hour limit)

Plutonium analysis in docs/PLUTONIUM.md. In order:

1. (Species traits done; magic variants done: 3,730 items, all Foundry entries match.) Side data and lore matched by 5e.tools fields (name, source, class, level, subclass, species with base-species
   fallback) instead of guessed ids; magic variants apply to the items made from them.
2. A text pass for features without side data: uses from "a number of times equal to..." and attack/save/damage
   from {@damage}/{@dc}/{@hit} tags, replacing the name list in src/engine/effects.ts.
3. ~~Circle of the Moon's higher Wild Shape CR~~ done: Wild Shape's limits are statistics read by the filter.

## 2026-10-22 later: Plutonium's Foundry data, lore, wild shape, card choices

- Foundry mechanics (src/aurora/foundry.ts): the 5e.tools foundry-*.json files (what Plutonium reads) add passive
  effects, attack and save activities, limited uses ("@prof"/long rest as the usage line) and scale values
  (@scale.monk.die and the rest, as level formulas; classes keep them as `scales`). The importer fetches these files.
- Lore (src/aurora/lore.ts): 5e.tools fluff files become `lore`, shown under "Lore" in the detail and Learn views. The
  importer fetches fluff-*.json and the class/spell fluff indexes. The test cache has no fluff files yet (needs a
  download, ask first), so it is untested against real data.
- Wild Shape (src/engine/wildShape.ts): every beast (both providers) is tagged by CR and fly/swim; each Druid gets form
  choices per Known Forms step (2024 required, 2014 optional). The importer fetches the bestiary trimmed to beasts.
  Not done: Circle of the Moon's higher CR.
- Cards: choices keep their order and fold when done; optional and variant choices have a box to not take them
  (`Character.declined`, the slot becomes optional).
- The saved-sheet snapshot keys include the run folder (same file names in every run collided).

## 2026-10-22: editions, optional class features, choice-window checks (docs/ENGINE-PLAN.md)

- Audits: `RULES_TIER=editions` (gate), `RULES_TIER=aurora`, `RULES_TIER=diff`, `parity`, `fastchar`; the window
  check runs inside every rules-check character.
- The test app's window says TESTING (scripts/test-app.sh).
- Open: a nightly run (the plan's last exit test) is not scheduled.

## 2026-10-21: engine plan E1-E5 done except the items in docs/ENGINE-PLAN.md "Not done, by decision"

- Test app rebuilt at 0092c2e (rebuild again for the later commits: scripts/test-app.sh).
- Big runs: `RULES_BIG=n RULES_NOPDF=1` (1,000 in about 90 s). 1,000: 999 clean (checker fixed).
- Audits: `RULES_TIER=diff` (sheet snapshot + determinism), `parity`, `fastchar`; the lossless gate runs with the
  loader test.
- Import snapshots: accept the 4 reviewed changes with `IMPORT_BASELINE=1` on the next builds run.

## 2026-10-20 evening: engine E2 closed, E3 started (see docs/ENGINE-PLAN.md, Progress)

- Pushed: e495404, a7fda37, 50b8f38, 4cb1c55 (and the twin-key cache in the next commit).
- Rules check (standard, seed 7777): reference, elements, random, level 20 pass. Builds fails only on 4 import
  snapshot changes, all reviewed as fine: 2 imports now fill their infusions, 2 lose an empty casting line.
  Accept them with `IMPORT_BASELINE=1` on the next run.
- Audits to rerun after content changes: `RULES_TIER=parity`, `RULES_TIER=fastchar`, `RULES_TIER=diff`.
- Next: E3 (feature attacks, one calculator module), E4 (solvers with lookahead), E5 (choice-key migration,
  old resolver removed). The test app has not been rebuilt since 8d67b4a.

## Done today (all pushed to main)

- Atlas of the content: `RULES_TIER=atlas SOULFORGE_RULES=~/.soulforge-test npx vitest run src/aurora/atlas.test.ts`
  -> docs/atlas/summary.md and ~/.soulforge-test/atlas/atlas.json. Dead references 162 -> 0, duplicate ids 173 -> 0.
- 5e.tools conversion fixes: 2014 classes keep subclasses; optional features findable; spell-choice filters; category
  feat choices; feat variants; Auran/Terran -> Primordial; size choice; Common + 2 languages where none listed.
- Medium Armor Master Dex cap; 5e.tools spell attack bonus name.
- Card back on the build board: up to 860 x 900, 92% of the window height (checked in the preview).
- Kids' sheet in Slovak with wild shape cards for Xelinora, and Elisabeth (files were given to the user; the
  generators are in the session scratchpad, not the repo: slovak.py, make-sk.cjs, xelinora.html, style.css).

## Done after the first note

- Lineages from 5e.tools `_versions`: every one of the 17 species gets a required choice, Dragonborn colours
  expanded from the template, and the base species no longer keeps the traits a lineage replaces.
- Species, subraces and lineages get their damage resistances and immunities, and condition immunities.
- The atlas has a new "5e.tools fields the converter never reads" section in docs/atlas/summary.md. This is the
  systemic guard for the whole class of "converter silently drops data" bugs.

## Next: close the field gaps the atlas lists, rules first

- Backgrounds: toolProficiencies, startingEquipment.
- Feats: savingThrowProficiencies (Resilient), toolProficiencies, armorProficiencies,
  skillToolLanguageProficiencies, bonusSenses.
- Classes: itemMasteries / itemMasteriesProgression (2024 weapon mastery), featProgression (fighting-style feats),
  startingEquipment, primaryAbility.
- Species and subraces: toolProficiencies, armorProficiencies, blindsight, `overwrite` (a subrace replaces base
  traits).
- Base items: mastery and firearm data.
- Items: bonusSpellSaveDc, modifySpeed, grantsProficiency, grantsLanguage, charges, attachedSpells.
- Spells: the tags (damageInflict, conditionInflict, savingThrow, areaTags, spellAttack, abilityCheck, miscTags,
  affectsCreatureType) feed the 5e.tools-style filters; scalingLevelDice.

Every field either gets converted or is marked display-only in the atlas's IGNORED list, with the reason.

## Earlier in progress: species lineages from 5e.tools (`_versions`) (now done)

17 species in 5e.tools keep their lineage choice in `_versions`, which the converter ignores, so there is no
choice at all:

- XPHB Elf (Drow, High Elf, Wood Elf), XPHB Gnome, XPHB Goliath (6 giant ancestries), XPHB Tiefling (3 legacies),
  XPHB Dragonborn;
- FTD Dragonborn (Chromatic, Gem, Metallic), MPMM Aasimar, Kobold and Shifter, EFA Shifter, TCE Custom Lineage;
- PSK Aetherborn; LFL Elf, Faerie and Kithkin.

Plan: in convertRace (src/aurora/fivetools.ts), for each version:

1. Merge the version into the base: plain fields override; `_mod.entries` uses replaceArr, appendArr, insertArr and
   removeArr.
2. Convert the merged object.
3. Keep, as a "Sub Race" option of the base (`supports: 5et version of <race id>`, required), only the rules and
   traits that differ from the base.

Then re-run the species audit (a probe that resolves every species and lists its subrace and lineage choices with
option counts; the 2014 5e.tools Elf's subrace is marked optional and should probably be required).

## Next, in order

1. Finish the lineages, re-run the atlas and the unit tests, push.
2. 5e.tools filters in our lists (the user asked: the filter sources are in
   scratchpad/5etf/_.js, from github.com/5etools-mirror-3/5etools-src/js/filter-_.js).
   - Our facets: src/aurora/facets.ts.
   - 5e.tools filter headers per page:
     - Species: Size, Ability Scores, Base Species, Speed, Traits, Damage, Languages, Creature Type, Adult Age, Misc.
     - Backgrounds: Ability Scores, Prerequisite, Other Benefits, Feats, Misc.
     - Feats: Category, Ability Bonus, Level, Prerequisite, Benefits, Damage, Misc.
     - Spells: Classes (incl. optional/variant), Subclass, Level, Species, Background, Feat, Other Option, Components
       & Misc, Group, School, Subschool, Damage Type, Conditions Inflicted, Spell Attack, Saving Throw, Ability
       Check, Cast Time, Duration, Range, Area Style, Affects Creature Types.
     - Items: Type, Property, Category, Weight, Spellcasting Focus, Weapon Damage Type and Dice, Armor Class,
       Range, Poison Type, Mastery, Tier, Attached Spells, Rarity, Attunement, Bonus, Recharge, Base Item, Damage.
     - Classes: Primary Ability, Feature Level.
     - Optional features: Feature Type, Pact Boon, Patron, Spell, Feature, Level, Prerequisite.
     - Bestiary (for wild shapes): CR, Size, Speeds, ability scores, AC, HP, Type, Senses, Skills, Saves,
       Environment, damage and conditions.

     Build the same facets from our elements' data (rules, setters, supports).
3. Then continue PLAN-audit.md: phase A (unreachable elements via character-dependent choices; companion stats
   the app never reads: companion:ac and speeds), B (rules check), C (every option built), D-I.
4. Still open from before: the 2024 filter hides shared basics (PLAN-windows 9); double ability increases with mixed
   content (11); random characters never prepare spells.

To check a player's sheet with another AI: docs/PROMPT-sheet-check.md.
