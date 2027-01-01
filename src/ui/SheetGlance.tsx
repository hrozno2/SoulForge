/**
 * A character's sheet to read, not to edit (Chris 2026-11-28): for a character built on content this app no longer
 * loads. The content it was built on is read for this view only (src/ui/readingContent.ts: the files still on this
 * computer, else the content kept with the character), so its numbers, features, spells and gear do not go dark before it is updated.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { missingContent } from "../aurora/cardFacts";
import { buildSheet, FEATURE_GROUPS, stripHtml, type SheetData } from "../aurora/sheet";
import type { ARegistry } from "../aurora/registry";
import { readingFor } from "./readingContent";

const SIGNED = (n: number) => (n >= 0 ? `+${n}` : String(n));

type State = { kind: "reading" } | { kind: "failed"; why: string } | { kind: "ready"; sheet: SheetData; reg: ARegistry; what: string };

/** The sheet of `ch` on `reg`, or why there is none. */
export function glanceOf(ch: Character, reg: ARegistry | undefined): State {
  if (!reg) return { kind: "failed", why: "The content this character was built on is not on this computer any more." };
  const missing = missingContent(ch, reg);
  if (missing.length) return { kind: "failed", why: `What can be read on this computer does not hold ${missing.join(" or ")}.` };
  try {
    const r = resolve(ch, reg);
    const name = (id?: string) => (id ? reg.get(id)?.name : "") ?? "";
    const what = [name(ch.race), ch.classes.map((k) => `${name(k.classId)} ${k.level}`).join(" / "), name(ch.background)]
      .filter(Boolean)
      .join(" · ");
    return { kind: "ready", sheet: buildSheet(r), reg, what };
  } catch (e) {
    return { kind: "failed", why: (e as Error)?.message || String(e) };
  }
}

export function SheetGlance({ id, ch, reg: loaded, onClose }: { id: string; ch: Character; reg: ARegistry; onClose: () => void }) {
  const [state, setState] = useState<State>({ kind: "reading" });
  useEffect(() => {
    let live = true;
    void readingFor([{ id, data: ch }], loaded).then((reg) => live && setState(glanceOf(ch, reg)));
    return () => {
      live = false;
    };
  }, [id, ch, loaded]);
  const s = state.kind === "ready" ? state.sheet : undefined;
  const reg = state.kind === "ready" ? state.reg : undefined;
  const gear = ch.inventory.map((i) => {
    const n = i.label || i.custom?.name || (i.id ? reg?.get(i.id)?.name : "") || "Item";
    return i.qty > 1 ? `${n} ×${i.qty}` : n;
  });
  return createPortal(
    <div className="modal-back" onClick={onClose}>
      <div className="modal-page themed sheet-glance" role="dialog" aria-label="Sheet, read only" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2>{ch.name || "Unnamed character"}</h2>
        {state.kind === "reading" && <p role="status">Reading the content the character was built on...</p>}
        {state.kind === "failed" && (
          <p role="alert" className="warn">
            The sheet cannot be shown: {state.why}
          </p>
        )}
        {s && state.kind === "ready" && (
          <>
            <p className="muted">{state.what}. Read only: as it was built, on content that is not loaded now.</p>
            <p className="glance-main">
              <span>
                <small>Level</small> <b>{s.level}</b>
              </span>
              <span>
                <small>Hit points</small> <b>{s.hp}</b>
              </span>
              <span>
                <small>Armor class</small> <b>{s.ac.value}</b>
              </span>
              <span>
                <small>Speed</small> <b>{s.speed}</b>
              </span>
              <span>
                <small>Initiative</small>{" "}
                <b>
                  {SIGNED(s.initiative)}
                  {s.initiativeDice && `+${s.initiativeDice}`}
                </b>
              </span>
              <span>
                <small>Proficiency</small> <b>{SIGNED(s.proficiency)}</b>
              </span>
              <span>
                <small>Passive Perception</small> <b>{s.passivePerception}</b>
              </span>
            </p>
            <table className="glance-abilities">
              <thead>
                <tr>
                  <th />
                  {s.abilities.map((a) => (
                    <th key={a.id}>{a.id.slice(0, 3).toUpperCase()}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th>Score</th>
                  {s.abilities.map((a) => (
                    <td key={a.id}>
                      {a.score} ({SIGNED(a.mod)})
                    </td>
                  ))}
                </tr>
                <tr>
                  <th>Save</th>
                  {s.abilities.map((a) => (
                    <td key={a.id}>
                      {SIGNED(a.save)}
                      {a.saveProficient ? " ●" : ""}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
            <h3>Skills</h3>
            <p className="glance-list">
              {s.skills.map((k) => (
                <span key={k.name} className={k.level === "none" ? "" : "trained"}>
                  {k.name} {SIGNED(k.bonus)}
                  {k.level === "expertise" ? " ●●" : k.level === "proficient" ? " ●" : ""}
                </span>
              ))}
            </p>
            {s.attacks.length > 0 && (
              <>
                <h3>Attacks</h3>
                <ul>
                  {s.attacks.map((a, i) => (
                    <li key={i}>
                      <b>{a.name}</b> {SIGNED(a.bonus)}, {a.damage} {a.damageType}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {s.casting.map((c) => (
              <section key={c.name}>
                <h3>
                  Spells: {c.name} (DC {c.dc}, attack {SIGNED(c.attack)})
                </h3>
                {c.slots.length > 0 && (
                  <p className="muted">Slots: {c.slots.map((x) => `level ${x.level}${x.pact ? " (pact)" : ""}: ${x.total}`).join(", ")}</p>
                )}
                <p className="glance-list">
                  {[...c.cantripsKnown, ...c.spells, ...c.granted].map((p, i) => (
                    <span key={i}>{reg?.get(p.id)?.name ?? p.id}</span>
                  ))}
                </p>
              </section>
            ))}
            {FEATURE_GROUPS.map((g) => {
              const fs = s.features.filter((f) => g.types.includes(f.type));
              return fs.length ? (
                <section key={g.name}>
                  <h3>{g.name}</h3>
                  {fs.map((f) => (
                    <details key={f.id}>
                      <summary>{f.name}</summary>
                      <p>{stripHtml(f.text)}</p>
                    </details>
                  ))}
                </section>
              ) : null;
            })}
            <h3>Proficiencies</h3>
            <p className="muted">{[...s.proficiencies.armor, ...s.proficiencies.weapons, ...s.proficiencies.tools].join(", ") || "None"}</p>
            <p className="muted">Languages: {s.proficiencies.languages.join(", ") || "none"}</p>
            {gear.length > 0 && (
              <>
                <h3>Gear</h3>
                <p className="glance-list">
                  {gear.map((g, i) => (
                    <span key={i}>{g}</span>
                  ))}
                </p>
              </>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
