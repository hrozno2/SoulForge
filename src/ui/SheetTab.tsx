import { companionBonuses } from "../aurora/companion";
import { APP_VERSION, ExportRulesNote } from "./RulesCheck";
import { useMemo, useState } from "react";
import { attunedItems, type Resolved } from "../aurora/engine";
import { buildSheet, headerInfo, type FeatureLine, type SheetData, FEATURE_GROUPS } from "../aurora/sheet";
import { countersOf, spentOf, usageText, withSpent, type UseCounter } from "../aurora/counters";
import { t } from "../i18n";
import { characterRules } from "../aurora/edition";
import { hitDicePools, hpAtTable, longRest, withHitDiceCount } from "../aurora/rest";
import { ABILITY_LABEL, ABILITY_SHORT, itemLabel, type Character } from "../aurora/character";
import { downloadText, saveFile } from "../store";
import { exportFoundry, exportNotes, exportRoll20 } from "../aurora/exportForeign";
import { DEFAULT_PDF_OPTIONS, buildPdf, cardCounts, type PdfOptions } from "../pdf/exportPdf";
import type { SetCharacter } from "./Slots";
import { CompanionCard, CONDITIONS } from "./ManageTab";
import { requestRoll, rollInitiative, type RollOptions } from "./Dice";
import { RestNotice, useTakeRest } from "./RestUndo";
import { isAvailable, usedAfterClick } from "./pips";
import { getSettings, useSettings } from "./Settings";
import { SpellScope, spellScopeOf } from "./SpellScope";
import { TranslateOptions, useTranslation } from "./TranslateOptions";
import { TemplateExport } from "./SheetExport";
import { skillName } from "../aurora/skillName";

const sign = (n: number) => (n >= 0 ? `+${n}` : String(n));
const rollBtn = (label: string, bonus: number, opts?: RollOptions) =>
  requestRoll(label, `1d20${bonus >= 0 ? "+" : ""}${bonus}`, undefined, opts);
const skillLabel = skillName;

function ExportPanel({ r, sheet }: { r: Resolved; sheet: SheetData }) {
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<PdfOptions>(() => ({ ...DEFAULT_PDF_OPTIONS, paper: getSettings().paper }));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const prepares = sheet.casting.some((c) => c.prepare);
  // One setting for sheets and cards alike (C6.5), also on the spellbook.
  const allSpells = useSettings().allSpells;
  const counts = cardCounts(r, sheet, spellScopeOf(prepares && allSpells));
  const tr = useTranslation();
  const toggle = (k: "sheet" | "spellCards" | "itemCards" | "featureCards") => setOpts((o) => ({ ...o, [k]: !o[k] }));
  const run = async () => {
    setBusy(true);
    setMsg("");
    try {
      const { loadFonts } = await import("../pdf/fonts");
      let failed = 0;
      const translate = tr.option(
        (d, t) => setMsg(`Translating ${d} of ${t}...`),
        (f) => (failed = f),
      );
      const bytes = await buildPdf(
        r,
        sheet,
        { ...opts, spellCardScope: spellScopeOf(prepares && allSpells), translate, allSpells: prepares && allSpells },
        await loadFonts(),
      );
      const base = (r.character.name || "character").replace(/[^\p{L}\p{N}]+/gu, "-");
      const ok = await saveFile(`${base}.pdf`, bytes, "application/pdf");
      setMsg(
        [ok ? "PDF saved." : "Cancelled.", failed ? `${failed} pieces of text could not be translated and stayed in English.` : ""]
          .join(" ")
          .trim(),
      );
    } catch (e) {
      setMsg(`Could not create the PDF: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="noprint">
      <button className="primary" onClick={() => setOpen(!open)}>
        Export PDF...
      </button>
      {open && (
        <div className="subcard">
          <TranslateOptions tr={tr} />
          <TemplateExport r={r} sheet={sheet} tr={tr} allSpells={prepares && allSpells} />
          <h3>Soul Forge style PDF</h3>
          <p className="muted">
            A sheet in Soul Forge's own layout, with optional cards and play tips. Use this if you have no official sheet loaded.
          </p>
          <label className="check">
            <input type="checkbox" checked={opts.sheet} onChange={() => toggle("sheet")} /> Character sheet
          </label>
          <label className="check">
            <input type="checkbox" checked={opts.spellCards} onChange={() => toggle("spellCards")} /> Spell cards{" "}
            <small>{counts.spells}</small>
          </label>
          <label className="check">
            <input type="checkbox" checked={opts.itemCards} onChange={() => toggle("itemCards")} /> Item cards <small>{counts.items}</small>
          </label>
          <label className="check">
            <input type="checkbox" checked={opts.featureCards} onChange={() => toggle("featureCards")} /> Feat and feature cards{" "}
            <small>{counts.features}</small>
          </label>
          {counts.forms > 0 && (
            <label className="check" title="Each Wild Shape form you picked and each companion, with its numbers worked out for you">
              <input
                type="checkbox"
                checked={opts.formCards !== false}
                onChange={() => setOpts((o) => ({ ...o, formCards: o.formCards === false }))}
              />{" "}
              Wild Shape form and companion cards <small>{counts.forms}</small>
            </label>
          )}
          <label className="check">
            <input type="checkbox" checked={!!opts.tips} onChange={() => setOpts((o) => ({ ...o, tips: !o.tips }))} /> Tips and tricks for
            play <small>1-2 pages</small>
          </label>
          <div className="row">
            <span className="muted">Paper</span>
            {(["a4", "letter"] as const).map((p) => (
              <button key={p} className={opts.paper === p ? "pill active" : "pill"} onClick={() => setOpts((o) => ({ ...o, paper: p }))}>
                {p === "a4" ? "A4" : "Letter"}
              </button>
            ))}
          </div>
          <p className="muted">Cards are 2.5 x 3.5 in (poker size), nine to a page, ready to cut.</p>
          <button
            className="primary"
            disabled={busy || !tr.ready || !(opts.sheet || opts.spellCards || opts.itemCards || opts.featureCards || opts.tips)}
            onClick={run}
          >
            {busy ? "Creating..." : "Create PDF"}
          </button>
          {msg && <p className="notice">{msg}</p>}
        </div>
      )}
    </div>
  );
}

function PlayBar({ ch, sheet, set, rules }: { ch: Character; sheet: SheetData; set: SetCharacter; rules: "2014" | "2024" }) {
  const { hp, max: hpMax } = hpAtTable(ch.play, sheet.hp, rules);
  const takeRest = useTakeRest(set);
  const setPlay = (patch: Partial<Character["play"]>) => set((c) => ({ ...c, play: { ...c.play, ...patch } }));
  return (
    <div className="playbar noprint">
      <div className="box">
        <small>Current HP</small>
        <span className="stepper">
          <button onClick={() => setPlay({ hp: Math.max(0, hp - 1) })}>−</button>
          <input
            aria-label="Current hit points"
            type="number"
            value={hp}
            onChange={(e) => setPlay({ hp: Math.max(0, Math.min(hpMax + ch.play.tempHp, Number(e.target.value) || 0)) })}
            style={{ width: 64 }}
          />
          <button onClick={() => setPlay({ hp: Math.min(hpMax, hp + 1) })}>+</button>
        </span>
        <button className="more" onClick={() => takeRest("long", (c) => longRest(c, sheet, rules))}>
          Long rest
        </button>
      </div>
      <div className="box">
        <small>Temp HP</small>
        <input
          aria-label="Temporary hit points"
          type="number"
          min={0}
          value={ch.play.tempHp}
          onChange={(e) => setPlay({ tempHp: Math.max(0, Number(e.target.value) || 0) })}
          style={{ width: 70 }}
        />
      </div>
      <div className="box">
        <small>Death saves</small>
        <span>
          ✓{" "}
          {[0, 1, 2].map((i) => (
            <input
              key={i}
              aria-label={`Death save success ${i + 1}`}
              type="checkbox"
              checked={i < ch.play.deathSaves.success}
              onChange={() => setPlay({ deathSaves: { ...ch.play.deathSaves, success: ch.play.deathSaves.success === i + 1 ? i : i + 1 } })}
            />
          ))}
        </span>
        <span>
          ✗{" "}
          {[0, 1, 2].map((i) => (
            <input
              key={i}
              aria-label={`Death save failure ${i + 1}`}
              type="checkbox"
              checked={i < ch.play.deathSaves.fail}
              onChange={() => setPlay({ deathSaves: { ...ch.play.deathSaves, fail: ch.play.deathSaves.fail === i + 1 ? i : i + 1 } })}
            />
          ))}
        </span>
      </div>
      <div className="box">
        <small>Hit dice used</small>
        <span className="stepper">
          <button onClick={() => setPlay(withHitDiceCount(ch.play, hitDicePools(sheet), ch.play.hitDiceUsed - 1))}>−</button>
          <span>
            {ch.play.hitDiceUsed} / {sheet.level}
          </span>
          <button onClick={() => setPlay(withHitDiceCount(ch.play, hitDicePools(sheet), ch.play.hitDiceUsed + 1))}>+</button>
        </span>
      </div>
      <div className="box">
        <small>Experience</small>
        <input
          aria-label="Experience points"
          type="number"
          min={0}
          value={ch.xp}
          onChange={(e) => set((c) => ({ ...c, xp: Math.max(0, Number(e.target.value) || 0) }))}
          style={{ width: 90 }}
        />
      </div>
    </div>
  );
}

/** Tick boxes for features with a limited number of uses, such as "2/Long Rest". */
function Uses({ f, ch, set }: { f: FeatureLine; ch: Character; set: SetCharacter }) {
  return (
    <>
      {countersOf(f).map((c) => (
        <Ticks key={c.key} c={c} ch={ch} set={set} />
      ))}
    </>
  );
}
function Ticks({ c: counter, ch, set }: { c: UseCounter; ch: Character; set: SetCharacter }) {
  const n = counter.max;
  if (n > 12) return null;
  const used = spentOf(ch.play, counter);
  const named = (state: string) => (counter.label ? `${counter.label}: ${state}` : state);
  return (
    <span className="uses noprint">
      {counter.label ? <small className="uses-label">{counter.label}</small> : null}
      {Array.from({ length: n }, (_, i) => (
        <button
          key={i}
          className={isAvailable(n, used, i) ? "pip small" : "pip spent small"}
          title={named(isAvailable(n, used, i) ? "Available" : "Used")}
          onClick={() => set((c) => ({ ...c, play: withSpent(c.play, counter, usedAfterClick(n, used, i)) }))}
        />
      ))}{" "}
    </span>
  );
}

export function SheetTab({ r, ch, set }: { r: Resolved; ch: Character; set: SetCharacter }) {
  const sheet = useMemo(() => buildSheet(r), [r]);
  const head = headerInfo(r);
  const rules = characterRules(r.reg.get(ch.classes[0]?.classId ?? ""));
  const { hp, max: hpMax } = hpAtTable(ch.play, sheet.hp, rules);
  const hd = sheet.hitDice.map((h) => `${h.count}d${h.die}`).join(" + ") || "-";
  const groups: [string, string[]][] = FEATURE_GROUPS.map((g) => [g.name, g.types]);
  const attuned = attunedItems(ch, r.reg).length;
  // Every spell the character can prepare, in any export: only a class that prepares from a list has more to give.
  const prepares = sheet.casting.some((c) => c.prepare);
  const foreign = { allSpells: useSettings().allSpells };
  // What the last export's program will not show (exportNotes), said when the file is made.
  const [notShown, setNotShown] = useState<{ format: string; list: string[] } | null>(null);

  return (
    <div className="sheet-wrap">
      <ExportRulesNote r={r} />
      <div className="row noprint">
        <ExportPanel r={r} sheet={sheet} />
        <button onClick={() => window.print()}>Quick print</button>
        <button
          title="One file that needs nothing else: the character, the rules content it stands on, and itself in plain words"
          onClick={async () => {
            const { characterFile } = await import("./characterFile");
            downloadText(`${ch.name || "character"}.json`, JSON.stringify(characterFile(ch, r.reg, undefined, APP_VERSION), null, 2));
          }}
        >
          Export character
        </button>
        <button
          title="A Foundry VTT dnd5e actor. Import it with Import Data on the actor sheet."
          onClick={() => {
            downloadText(`${ch.name || "character"}-foundry.json`, JSON.stringify(exportFoundry(r, foreign), null, 2));
            setNotShown({ format: "Foundry", list: exportNotes(r, "Foundry") });
          }}
        >
          Export for Foundry
        </button>
        <button
          title="A Roll20 D&D 5e sheet character file."
          onClick={() => {
            downloadText(`${ch.name || "character"}-roll20.json`, JSON.stringify(exportRoll20(r, foreign), null, 2));
            setNotShown({ format: "Roll20", list: exportNotes(r, "Roll20") });
          }}
        >
          Export for Roll20
        </button>
      </div>
      {prepares && (
        <div className="noprint">
          <SpellScope />
        </div>
      )}
      {notShown && notShown.list.length > 0 && (
        <div className="noprint" role="status">
          <p className="muted small-text">
            {notShown.format} has no place for these. They are in the file all the same, and Soul Forge reads them back:
          </p>
          <ul className="muted small-text">
            {notShown.list.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      <PlayBar rules={rules} ch={ch} sheet={sheet} set={set} />
      <RestNotice />
      <div className="sheet">
        <header className="sheet-head">
          {ch.portrait && <img className="portrait" src={ch.portrait} alt="Portrait" />}
          <h1>{ch.name || "Unnamed character"}</h1>
          <div className="meta">
            <div>
              <small>Species</small>
              {head.species}
            </div>
            <div>
              <small>Class</small>
              {head.classLine}
            </div>
            <div>
              <small>Subclass</small>
              {head.subclass}
            </div>
            <div>
              <small>Background</small>
              {head.background}
            </div>
            <div>
              <small>Size</small>
              {head.size || "-"}
            </div>
            {head.creatureType && (
              <div>
                <small>Type</small>
                {head.creatureType}
              </div>
            )}
            <div>
              <small>Alignment</small>
              {head.alignment}
            </div>
          </div>
        </header>

        <div className="combat">
          <div className="box">
            <small>Armor Class</small>
            <b>{sheet.ac.value}</b>
            <small>{sheet.ac.parts.join(" ")}</small>
          </div>
          <div className="box">
            <small>Initiative</small>
            <b className="roll" title="Roll" onClick={() => rollInitiative(sheet)}>
              {sign(sheet.initiative)}
              {sheet.initiativeDice && `+${sheet.initiativeDice}`}
            </b>
          </div>
          <div className="box">
            <small>Hit Points</small>
            <b>
              {hp}
              {ch.play.tempHp ? ` +${ch.play.tempHp}` : ""} / {hpMax}
            </b>
          </div>
          <div className="box">
            <small>Hit Dice</small>
            <b>{hd}</b>
          </div>
          <div className="box">
            <small>Proficiency</small>
            <b>{sign(sheet.proficiency)}</b>
          </div>
          <div className="box">
            <small>Speed</small>
            <b>{sheet.speed} ft</b>
            {sheet.otherSpeeds.length > 0 && <small>{sheet.otherSpeeds.map((s) => `${s.kind} ${s.value}`).join(", ")}</small>}
          </div>
          <div className="box">
            <small>Passive Perception</small>
            <b>{sheet.passivePerception}</b>
          </div>
          <button className="box inspiration" onClick={() => set((c) => ({ ...c, play: { ...c.play, inspiration: !c.play.inspiration } }))}>
            <small>Inspiration</small>
            <b>{ch.play.inspiration ? "☑" : "☐"}</b>
          </button>
        </div>
        {ch.play.conditions.length > 0 && <p className="warn">Conditions: {ch.play.conditions.join(", ")}</p>}

        <div className="ability-grid">
          {sheet.abilities.map((a) => (
            <div className="ability" key={a.id}>
              <div className="ability-head">
                <span>{ABILITY_LABEL[a.id]}</span>
                <b
                  className="roll"
                  title="Roll check"
                  onClick={() => rollBtn(`${ABILITY_LABEL[a.id]} check`, a.mod, { kind: "check", ability: a.id })}
                >
                  {sign(a.mod)}
                </b>
                <em>{a.score}</em>
              </div>
              <div className="line">
                <i className={a.saveProficient ? "dot on" : "dot"} />
                <span>Saving Throw</span>
                <b
                  className="roll"
                  title="Roll save"
                  onClick={() => rollBtn(`${ABILITY_LABEL[a.id]} save`, a.save, { kind: "save", ability: a.id })}
                >
                  {sign(a.save)}
                </b>
              </div>
              {sheet.skills
                .filter((s) => s.ability === a.id)
                .map((s) => (
                  <div className="line" key={s.name}>
                    <i className={s.level === "none" ? "dot" : s.level === "expertise" ? "dot on x2" : "dot on"} />
                    <span title={s.disadvantage ? `Disadvantage: ${s.disadvantage}` : undefined}>
                      {skillLabel(s.name)}
                      {s.disadvantage ? " (disadvantage)" : ""}
                    </span>
                    <b
                      className="roll"
                      title="Roll"
                      onClick={() =>
                        rollBtn(skillLabel(s.name), s.bonus, { kind: "check", ability: s.ability, disadvantage: s.disadvantage })
                      }
                    >
                      {sign(s.bonus)}
                    </b>
                  </div>
                ))}
            </div>
          ))}
        </div>

        <div className="cols">
          <section className="block">
            <h3>Training and proficiencies</h3>
            {(
              [
                ["Armor", sheet.proficiencies.armor],
                ["Weapons", sheet.proficiencies.weapons],
                ["Tools", sheet.proficiencies.tools],
                ["Languages", sheet.proficiencies.languages],
                ["Other", sheet.proficiencies.other],
                ["Senses", sheet.vision],
              ] as [string, string[]][]
            )
              .filter(([, v]) => v.length)
              .map(([k, v]) => (
                <p key={k}>
                  <b>{k}.</b> {v.map((x) => x.replace(/^(Armor|Weapon|Tool) Proficiency \((.*)\)$/, "$2")).join(", ")}
                </p>
              ))}
          </section>
          <section className="block">
            <h3>Attacks</h3>
            {sheet.attacks.length === 0 && <p className="muted">Equip a weapon in the backpack on Build to see attacks.</p>}
            {sheet.attacks.length > 0 && (
              <table className="attacks">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Atk</th>
                    <th>Damage</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {sheet.attacks.map((a, i) => (
                    <tr key={i}>
                      <td>{a.name}</td>
                      <td>
                        <span className="roll" title="Roll to hit" onClick={() => rollBtn(`${a.name} attack`, a.bonus, { kind: "attack" })}>
                          {sign(a.bonus)}
                        </span>
                      </td>
                      <td>
                        <span
                          className="roll"
                          title="Roll damage"
                          onClick={() => a.damage && requestRoll(`${a.name} damage`, a.damage.replace(/\s+/g, ""))}
                        >
                          {a.damage}
                        </span>{" "}
                        {a.damageType}
                      </td>
                      <td>{[a.properties, a.notes].filter(Boolean).join("; ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>

        {sheet.casting.map((c) => (
          <section className="block" key={c.name}>
            <h3>Spellcasting: {c.title ?? c.name}</h3>
            <p>
              Save DC <b>{c.dc}</b> · Spell attack <b>{sign(c.attack)}</b> ·{" "}
              {c.ability ? `${ABILITY_SHORT[c.ability as keyof typeof ABILITY_SHORT] ?? c.ability}` : ""}
            </p>
            {c.slots.length > 0 && <p>{c.slots.map((s) => `L${s.level}: ${s.total - s.used}/${s.total}`).join("   ")}</p>}
            {c.cantripsKnown.length > 0 && (
              <p>
                <b>Cantrips.</b>{" "}
                {c.cantripsKnown
                  .map((p) => r.reg.get(p.id)?.name)
                  .filter(Boolean)
                  .join(", ")}
              </p>
            )}
            {(() => {
              const nm = (list: { id: string }[]) => [...new Set(list.map((p) => r.reg.get(p.id)?.name).filter(Boolean))];
              // Spells a feature keeps prepared are on top of the number the class prepares: counted apart (a Life
              // Domain Cleric with nothing chosen read "4/6", as if two were left to choose; 2026-12-04).
              const always = nm(c.granted.filter((g) => !c.cantripsKnown.some((x) => x.id === g.id)));
              const picked = nm(c.spells.filter((s) => s.prepared)).filter((n) => !always.includes(n));
              const prepared = [...always, ...picked];
              const known = nm(c.spells);
              return (
                <>
                  {/* A class that prepares from its whole list knows only what it prepared: the same names twice. */}
                  {known.length > 0 && !(c.prepare && known.every((n) => picked.includes(n))) && (
                    <p>
                      <b>{c.prepare ? "Spellbook / known." : "Spells known."}</b> {known.join(", ")}
                    </p>
                  )}
                  {c.prepare && (
                    <p>
                      <b>
                        Prepared ({picked.length}/{c.prepareMax}
                        {always.length ? `, and ${always.length} always prepared` : ""}).
                      </b>{" "}
                      {prepared.join(", ") || <span className="muted">none chosen yet, pick them in the spellbook on Build</span>}
                    </p>
                  )}
                  {!c.prepare && c.granted.length > 0 && (
                    <p>
                      <b>Granted.</b> {nm(c.granted).join(", ")}
                    </p>
                  )}
                </>
              );
            })()}
          </section>
        ))}

        {groups.map(([title, types]) => {
          const list = sheet.features.filter((f) => types.includes(f.type));
          if (!list.length) return null;
          return (
            <section className="block" key={title}>
              <h3>{title}</h3>
              {list.map((f) => (
                <p key={f.id}>
                  <b>{f.name}.</b> {f.usage ? <em>({usageText(f)}) </em> : null}
                  {f.sharesUses ? (
                    <em>
                      ({t("Shares its uses with")} {f.sharesUses.name}){" "}
                    </em>
                  ) : null}
                  <Uses f={f} ch={ch} set={set} />
                  {f.text}
                </p>
              ))}
            </section>
          );
        })}

        <div className="cols">
          <section className="block">
            <h3>Equipment</h3>
            {ch.inventory.map((i) => {
              const el = i.id ? r.reg.get(i.id) : undefined;
              return (
                <p key={i.uid}>
                  {i.qty > 1 ? `${i.qty} × ` : ""}
                  {itemLabel(i, el?.name)}
                  {i.equipped ? " (equipped)" : ""}
                  {i.attuned ? " (attuned)" : ""}
                </p>
              );
            })}
            <p className="muted">
              {sheet.weight.carried} / {sheet.weight.capacity} lb · attuned {attuned}/{sheet.attunement.max}
            </p>
            <p>
              <b>Coins.</b> {(["pp", "gp", "ep", "sp", "cp"] as const).map((k) => `${ch.coins[k]} ${k.toUpperCase()}`).join(", ")}
            </p>
          </section>
          <section className="block">
            <h3>Details</h3>
            {(
              [
                ["Alignment", ch.info.alignment],
                ["Deity", ch.info.deity],
                ["Traits", ch.info.traits],
                ["Ideals", ch.info.ideals],
                ["Bonds", ch.info.bonds],
                ["Flaws", ch.info.flaws],
                [
                  "Appearance",
                  [ch.info.age, ch.info.height, ch.info.weight, ch.info.eyes, ch.info.hair, ch.info.skin].filter(Boolean).join(", "),
                ],
              ] as [string, string][]
            )
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <p key={k}>
                  <b>{k}.</b> {v}
                </p>
              ))}
            {sheet.lists.map((l) => (
              <p key={l.name}>
                <b>{l.name}.</b> {l.texts.join(" ")}
              </p>
            ))}
          </section>
        </div>

        {(r.active.some((a) => a.el.type === "Companion") || ch.companions.length > 0) && (
          <section className="block">
            <h3>Companions</h3>
            {companionBonuses(r.stats).length > 0 && <p className="muted">From your features: {companionBonuses(r.stats).join(", ")}</p>}
            {r.active
              .filter((a) => a.el.type === "Companion")
              .map((a) => (
                <CompanionCard key={a.el.id} el={a.el} />
              ))}
            {ch.companions.map((c) => {
              const el = r.reg.get(c.id);
              return el ? (
                <div key={c.uid}>
                  <b>{c.name}</b>
                  <CompanionCard el={el} />
                </div>
              ) : null;
            })}
          </section>
        )}
        {ch.info.backstory && (
          <section className="block">
            <h3>Backstory</h3>
            <p>{ch.info.backstory}</p>
          </section>
        )}
        {ch.notes && (
          <section className="block">
            <h3>Notes</h3>
            <p>{ch.notes}</p>
          </section>
        )}
        {r.warnings.length > 0 && (
          <section className="block noprint">
            <h3>Content warnings</h3>
            {r.warnings.slice(0, 10).map((w, i) => (
              <p key={i} className="muted">
                {w}
              </p>
            ))}
          </section>
        )}
      </div>
      <details className="noprint">
        <summary>Conditions reference</summary>
        <p className="muted">{CONDITIONS.join(", ")}. Toggle them on Play, Conditions.</p>
      </details>
    </div>
  );
}
