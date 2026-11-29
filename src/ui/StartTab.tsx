import { useEffect, useMemo, useRef, useState } from "react";
import { exportLibrary, importLibrary, isBackup } from "./library";
import {
  listCharacters,
  listTrash,
  purgeTrashed,
  restoreTrashed,
  trashCharacter,
  TRASH_DAYS,
  type CharacterRecord,
  type TrashedRecord,
} from "../aurora/storage";
import { sanitizeCharacter, uid, type Character } from "../aurora/character";
import { downloadText, pickFiles } from "../store";
import { Hint } from "./Help";
import { t } from "../i18n";
import { PartyView } from "./PartyView";
import { askConfirm } from "./Confirm";
import type { ARegistry } from "../aurora/registry";
import { cardFacts, keptCardFacts, missingContent } from "../aurora/cardFacts";
import { standsOnUnreadAurora } from "../aurora/auroraLeft";
import { auroraOnDisk, fiveToolsRegistry, readingRegistry } from "./readingContent";
import { moveAll, moveAllMessage, notYetMoved, updatedRecord } from "./moveAll";
import { ClassIcon, hasClassIcon } from "./classIcons";
import { hueOf } from "./PickCards";
import { dropCardsIfWaiting, launchReady } from "./LaunchIntro";
import { updateSettings, useSettings } from "./Settings";

function ago(ms: number): string {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

/** What the last Home had to say when it was replaced by a new one (the open character changed under it). */
let messageForNextHome = "";

export function StartTab({
  currentId,
  onOpen,
  onReplaced,
  onNew,
  onRandom,
  contentReady,
  sourceCount,
  goContent,
  onImportForeign,
  reg,
}: {
  reg?: ARegistry;
  currentId: string;
  /** `stored`: the character is the library's own (not a new copy), so opening it is no edit. */
  onOpen: (id: string, ch: Character, stored?: boolean, file?: string) => void;
  /** The character open in the app was replaced by its updated version: the app goes on with that one, on Home. */
  onReplaced?: (id: string, ch: Character) => void;
  onNew: () => void;
  onRandom: (level: number) => void;
  contentReady: boolean;
  sourceCount: number;
  goContent: () => void;
  onImportForeign: (file: File) => Promise<string>;
}) {
  const [list, setList] = useState<CharacterRecord[]>([]);
  const compact = !!useSettings().homeCompact;
  const [listed, setListed] = useState(false);
  // The launch intro's cards drop in here when the list arrives after the pack has burst.
  useEffect(() => {
    if (list.length && contentReady) requestAnimationFrame(dropCardsIfWaiting);
  }, [list.length, contentReady]);
  // The launch pack opens once the cards are drawn with everything on them: the saved list and the rules content
  // (their classes, colours and numbers). Two frames, so they are painted before it bursts.
  useEffect(() => {
    if (listed && contentReady) requestAnimationFrame(() => requestAnimationFrame(launchReady));
  }, [listed, contentReady]);
  const [msg, setMsg] = useState(() => {
    const kept = messageForNextHome;
    messageForNextHome = "";
    return kept;
  });
  const [askLevel, setAskLevel] = useState(false);
  const [level, setLevel] = useState(1);
  const fileRef = useRef<HTMLInputElement>(null);
  const foreignRef = useRef<HTMLInputElement>(null);
  // A library that cannot be read is said so, never shown as empty (the audit's S3); the last list read stays.
  const [libraryError, setLibraryError] = useState("");
  // "Recently deleted" (E3.4): a deleted character stays restorable for TRASH_DAYS.
  const [trash, setTrash] = useState<TrashedRecord[]>([]);
  const [trashOpen, setTrashOpen] = useState(false);
  const refreshTrash = () => listTrash().then(setTrash, () => setTrash([]));
  const refresh = () => {
    void refreshTrash();
    return listCharacters().then(
      (l) => {
        setList(l);
        setListed(true);
        setLibraryError("");
      },
      (e) => {
        setListed(true);
        setLibraryError((e as Error)?.message || String(e));
      },
    );
  };
  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 4000);
    window.addEventListener("cf-saved", refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener("cf-saved", refresh);
    };
  }, []);

  // Characters built on Aurora's content, which this app no longer loads (D7), need updating. While Aurora's files are
  // still on this computer they are read once, in the background, so these cards keep their numbers.
  const [onDisk, setOnDisk] = useState(false);
  const [readReg, setReadReg] = useState<ARegistry>();
  const [moving, setMoving] = useState("");
  const anyMissing = !!reg && contentReady && list.some((r) => missingContent(r.data, reg).length > 0);
  useEffect(() => {
    if (anyMissing) void auroraOnDisk().then(setOnDisk);
  }, [anyMissing]);
  const outdated = useMemo(() => (reg && onDisk ? list.filter((r) => standsOnUnreadAurora(r.data, reg, true)) : []), [list, reg, onDisk]);
  useEffect(() => {
    if (!outdated.length || readReg) return;
    let live = true;
    // After the cards are drawn: reading every file takes a moment.
    const t = setTimeout(() => void readingRegistry().then((r) => live && r && setReadReg(r)), 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [outdated.length, readReg]);

  // A character saved before the card's facts were kept gets them now, once, so that its card is whole the next time
  // the app starts, before the rules content is read. Only the facts are written: nothing else of the record changes.
  const backfilled = useRef(new Set<string>());
  useEffect(() => {
    if (!reg || !contentReady) return;
    const todo = list.filter((r) => !r.card && !backfilled.current.has(r.id));
    if (!todo.length) return;
    for (const r of todo) backfilled.current.add(r.id);
    void (async () => {
      const { setCardFacts } = await import("../aurora/storage");
      for (const r of todo) {
        const card = cardFacts(r.data, reg) ?? (readReg ? cardFacts(r.data, readReg) : null);
        if (card) await setCardFacts(r.id, card).catch(() => undefined);
        // Read from Aurora's files later, if they are: tried again when those are in.
        else if (!readReg) backfilled.current.delete(r.id);
      }
    })();
  }, [list, reg, readReg, contentReady]);

  /** Updates every outdated character to 5e.tools. `replace`: the old ones go to Recently deleted; else both stay. */
  const updateAll = async (replace: boolean) => {
    if (moving || !reg) return;
    const n = outdated.length;
    if (
      !(await askConfirm({
        title: `Update ${n} ${n === 1 ? "character" : "characters"} to 5e.tools?`,
        message: replace
          ? `Each is rebuilt on 5e.tools' content under its own name. The versions from before go to "Recently deleted" at the bottom of this page, where you can restore them for ${TRASH_DAYS} days.`
          : "Each is rebuilt on 5e.tools' content under its own name, as a new character. The versions from before stay in the library, unchanged.",
        confirmLabel: replace ? "Update all" : "Update, keep both",
      }))
    )
      return;
    setMoving("Reading the content the characters were built on...");
    try {
      const both = await readingRegistry();
      if (!both) throw new Error("the content the characters were built on is not on this computer any more");
      // What the updated characters are built on: 5e.tools' content without Aurora's. With no 5e.tools files added,
      // that is what the app has loaded (the free rules it comes with): these characters are only listed where the
      // loaded content holds nothing of Aurora's.
      const five = await fiveToolsRegistry().catch(() => reg);
      const { moveAndCompare, moveNote } = await import("../engine/migrateReport");
      const { ensureRulesRef, rulesRef } = await import("../aurora/rulesRefStore");
      await ensureRulesRef().catch(() => undefined);
      const { saveCharacterRecord } = await import("../aurora/storage");
      const { allLayouts, restoreLayouts } = await import("./Floating");
      const { APP_VERSION } = await import("./RulesCheck");
      let reopen: { id: string; ch: Character } | undefined;
      const res = await moveAll(outdated, list, {
        onStep: setMoving,
        move: (ch) => {
          // Not readable on the files here: updating would rebuild it from nothing, so it is left as it is.
          const lacking = missingContent(ch, both);
          if (lacking.length) throw new Error(`the Aurora files on this computer do not hold ${lacking.join(" or ")}`);
          const r = moveAndCompare(ch, both, five, rulesRef() ?? []);
          return { ...r.migration.ch, importReport: moveNote({ ...r, name: ch.name }), checkedWith: APP_VERSION };
        },
        save: async (copy, from) => {
          const nid = uid();
          await saveCharacterRecord(updatedRecord(nid, copy, from, cardFacts(copy, five) ?? undefined));
          if (!replace) return;
          restoreLayouts({ [nid]: allLayouts()[from.id] });
          await trashCharacter(from.id);
          if (from.id === currentId) reopen = { id: nid, ch: copy };
        },
      });
      // Replacing: an old one that already had an updated copy has nothing left to give, and goes too.
      if (replace) for (const r of outdated) if (!notYetMoved([r], list).length) await trashCharacter(r.id);
      await refresh();
      // The character open in the app was replaced: the app goes on with its new version.
      // Home is drawn anew for the new character, so what happened is handed to that Home.
      if (reopen && onReplaced) {
        messageForNextHome = moveAllMessage(res, replace);
        onReplaced(reopen.id, reopen.ch);
      }
      setMsg(moveAllMessage(res, replace));
    } catch (e) {
      setMsg(`The characters could not be updated: ${((e as Error)?.message || String(e)).replace(/\.$/, "")}.`);
    } finally {
      setMoving("");
    }
  };

  const importJson = async (f: File | undefined) => {
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      // A whole library (from "Export library" or a Settings backup) restores next to the characters here.
      if (isBackup(parsed)) {
        setMsg(await importLibrary(parsed));
        void refresh();
        return;
      }
      const raw = parsed as Character;
      if (raw.version !== 2)
        throw new Error(
          "This is not a Soul Forge character or library file. Foundry and Roll20 exports go through the Import button next to it.",
        );
      // A damaged or hand-edited file opens with the damaged parts at their defaults, and says which (the audit's S6).
      // The repair report opens with the character and stays on Build ("Repair report") to read again.
      const { repaired } = sanitizeCharacter(raw);
      onOpen(uid(), raw, false, f.name);
      setMsg(
        repaired.length
          ? `Opened. Parts of the file could not be read: ${repaired.join(", ")}. The repair report on Build says what, and where to put it right.`
          : "",
      );
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <div>
      {contentReady && sourceCount === 0 && (
        <section className="card callout">
          <h2>The free rules are ready</h2>
          <p>
            Soul Forge comes with the free SRD rules for both editions, so you can build a character right away. To use your other books,
            add them on the Content tab.
          </p>
          <button onClick={goContent}>Go to Content</button>
        </section>
      )}
      <section className="card">
        <h2>{t("Characters")}</h2>
        <Hint id="home-1">Characters save on this computer as you work. Export gives you a file to back up or share.</Hint>
        <div className="row">
          <button className="primary" onClick={onNew}>
            {t("New character")}
          </button>
          <button onClick={() => setAskLevel((v) => !v)} aria-expanded={askLevel}>
            {t("Random character")}
          </button>
          <button
            title="A character file, or a whole library file"
            onClick={async () => {
              const f = await pickFiles(["json"]);
              if (f === null) fileRef.current?.click();
              else if (f[0]) void importJson(f[0]);
            }}
          >
            Open file (.json)
          </button>
          <button
            title="Every character in one file, to keep or to carry to another device; open it here with Open file"
            onClick={async () => setMsg(await exportLibrary())}
          >
            Export library
          </button>
          <button
            onClick={async () => {
              const f = await pickFiles(["json"]);
              if (f === null) foreignRef.current?.click();
              else if (f[0]) setMsg(await onImportForeign(f[0]));
            }}
          >
            Import Foundry / Roll20 / Plutonium
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            hidden
            onChange={(e) => {
              void importJson(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <input
            ref={foreignRef}
            type="file"
            accept=".json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) setMsg(await onImportForeign(f));
            }}
          />
        </div>
        {askLevel && (
          <div className="row random-level">
            <label>
              Character level{" "}
              <input
                type="number"
                min={1}
                max={20}
                value={level}
                onChange={(e) => setLevel(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
              />
            </label>
            <button
              className="primary"
              onClick={() => {
                setAskLevel(false);
                onRandom(level);
              }}
            >
              Create
            </button>
          </div>
        )}
        {msg && <p className="notice">{msg}</p>}
        {outdated.length > 0 && (
          <section className="older-build needs-updating" role="status" aria-label="Characters that need updating">
            <p>
              <b>
                {outdated.length} {outdated.length === 1 ? "character needs" : "characters need"} updating.
              </b>{" "}
              Built on Aurora content, which Soul Forge no longer reads. Updating rebuilds {outdated.length === 1 ? "it" : "each"} on
              5e.tools under the same name.
            </p>
            {moving ? (
              <p role="status">{moving}</p>
            ) : (
              <div className="row">
                <button className="primary" onClick={() => void updateAll(true)} title="The versions from before go to Recently deleted">
                  Update all
                </button>
                <button onClick={() => void updateAll(false)} title="The versions from before stay in the library beside the new ones">
                  Update all, keep the old ones too
                </button>
              </div>
            )}
          </section>
        )}
        {list.length > 0 && (
          <div className="row char-cards-view">
            <button
              className={compact ? "pill" : "pill active"}
              aria-pressed={!compact}
              onClick={() => updateSettings({ homeCompact: false })}
            >
              Cards
            </button>
            <button
              className={compact ? "pill active" : "pill"}
              aria-pressed={compact}
              onClick={() => updateSettings({ homeCompact: true })}
            >
              Compact
            </button>
          </div>
        )}
        {/* Compact: one short line per character, for small screens (Chris 2026-10-29); also on its own below 560 px. */}
        <div className={`char-cards ${compact ? "compact" : ""}`}>
          {/* Every saved character shows as soon as the library is read (Chris 2026-11-29: after an update the list was
              empty while the rules content was read again). Until the content is in, a card shows what was kept with
              its last save (src/aurora/cardFacts.ts) and cannot be opened yet; what it shows then does not change. */}
          {!listed && !libraryError && <p className="muted">Loading your characters...</p>}
          {listed &&
            list.map((c) => (
              <CharCard
                key={c.id}
                rec={c}
                reg={contentReady ? reg : undefined}
                waiting={!contentReady}
                readReg={readReg}
                outdated={outdated.includes(c)}
                current={c.id === currentId}
                onOpen={() => onOpen(c.id, c.data, true)}
                onDuplicate={() => onOpen(uid(), { ...c.data, name: `${c.data.name || "Character"} (copy)` })}
                onExport={() => downloadText(`${c.name || "character"}.json`, JSON.stringify(c.data, null, 2))}
                onDelete={async () => {
                  if (
                    await askConfirm({
                      title: `Delete ${c.name || "this character"}?`,
                      message: `The character goes to "Recently deleted" at the bottom of this page, where you can restore it for ${TRASH_DAYS} days.`,
                      confirmLabel: "Delete character",
                    })
                  ) {
                    await trashCharacter(c.id);
                    void refresh();
                  }
                }}
              />
            ))}
          {libraryError && (
            <p className="library-error" role="alert">
              Your saved characters could not be read ({libraryError}). This is a problem reading the app's storage, not an empty library;
              nothing is saved over it. <button onClick={() => void refresh()}>Try again</button>
            </p>
          )}
          {listed && !list.length && !libraryError && <p className="muted">No saved characters yet. Your work saves automatically.</p>}
        </div>
        {trash.length > 0 && (
          <div className="trash">
            <button className="linkish" aria-expanded={trashOpen} onClick={() => setTrashOpen(!trashOpen)}>
              Recently deleted ({trash.length})
            </button>
            {trashOpen && (
              <ul className="trash-list">
                {trash.map((t) => {
                  const left = Math.max(1, TRASH_DAYS - Math.floor((Date.now() - t.deleted) / 86400000));
                  return (
                    <li key={t.rec.id}>
                      <span>
                        <b>{t.rec.name || "Unnamed"}</b>{" "}
                        <span className="muted">
                          {t.rec.summary}, kept {left} more day{left === 1 ? "" : "s"}
                        </span>
                      </span>
                      <button
                        onClick={async () => {
                          await restoreTrashed(t.rec.id);
                          void refresh();
                        }}
                      >
                        Restore
                      </button>
                      <button
                        onClick={async () => {
                          if (
                            await askConfirm({
                              title: `Delete ${t.rec.name || "this character"} for good?`,
                              message: "It cannot be restored after this. Export it first if you might want it back.",
                              confirmLabel: "Delete for good",
                            })
                          ) {
                            await purgeTrashed(t.rec.id);
                            void refreshTrash();
                          }
                        }}
                      >
                        Delete for good
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>
      {reg && list.length > 1 && <PartyView list={list} reg={reg} onOpen={(c) => onOpen(c.id, c.data, true)} />}
    </div>
  );
}

const SIGNED = (n: number) => (n >= 0 ? `+${n}` : String(n));

/** A saved character as a card: class emblem, portrait, name, what it is, and its main numbers. Click to open. */
export { missingContent };

function CharCard({
  rec,
  reg,
  readReg,
  outdated,
  waiting,
  current,
  onOpen,
  onDuplicate,
  onExport,
  onDelete,
}: {
  rec: CharacterRecord;
  reg?: ARegistry;
  /** Everything on this computer, Aurora's content included: read for the numbers of a character built on it. */
  readReg?: ARegistry;
  /** Built on Aurora's content, which the app no longer loads: it needs updating to 5e.tools. */
  outdated?: boolean;
  /** The rules content is still being read: the card shows what was kept with its last save and cannot be opened yet. */
  waiting?: boolean;
  current: boolean;
  onOpen: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const ch = rec.data;
  // The numbers need the rules content. A character whose content is not loaded is read on the content it was
  // built on where that is still on this computer (Aurora's), else shown as it was last saved with its content
  // (Chris 2026-11-28: no card goes dark); with neither, the card shows the saved summary only.
  const info = useMemo(() => {
    const facts = (reg ? (cardFacts(ch, reg) ?? (readReg ? cardFacts(ch, readReg) : null)) : null) ?? keptCardFacts(rec.card);
    if (!facts) return null;
    // Current hit points as the Play tab keeps them (unset: full).
    return { ...facts, hpNow: Math.max(0, Math.min(facts.hp, ch.play.hp ?? facts.hp)) };
  }, [ch, reg, readReg, rec.card]);
  const missing = reg ? missingContent(ch, reg) : [];
  const cls = info?.firstClass ?? "";
  const hue = cls ? hueOf(cls) : 40;
  return (
    <div className={`char-card ${current ? "current" : ""}`} data-level={ch.classes.reduce((n, k) => n + (k.level || 0), 0)}>
      <button
        className="char-card-body pick-card is-class"
        data-glyph=""
        style={{ ["--hue" as string]: hue }}
        onClick={onOpen}
        disabled={waiting}
        aria-busy={waiting || undefined}
        title={waiting ? "The rules content is still being read" : undefined}
        aria-label={`Open ${rec.name || "this character"}`}
      >
        {cls && hasClassIcon(cls) && <ClassIcon name={cls} size={220} className="pick-watermark" />}
        <span className="ribbon">{cls && hasClassIcon(cls) ? <ClassIcon name={cls} size={30} /> : (rec.name || "?").charAt(0)}</span>
        {ch.portrait && <img className="char-card-portrait" src={ch.portrait} alt="" />}
        <span className="char-card-text">
          {current && <small className="char-card-current">Open now</small>}
          <b className="char-card-name">{rec.name || "Unnamed character"}</b>
          <span className="char-card-what">
            {info
              ? [info.level ? `Level ${info.level}` : "", info.species, info.classes].filter(Boolean).join(" · ") || "Nothing chosen yet"
              : rec.summary || "empty"}
          </span>
          {info?.background && <span className="char-card-bg">{info.background}</span>}
          {outdated ? (
            <span
              className="char-card-missing"
              title="Built on Aurora content, which this version of Soul Forge no longer reads. Open it to update it to 5e.tools, or use Update all above."
            >
              Needs updating
            </span>
          ) : missing.length > 0 ? (
            <span
              className="char-card-missing"
              title={`Not in the loaded content: ${missing.join(", ")}. Add the content it was made with on the Content tab.`}
            >
              {info ? "Shown as last saved: its content is not loaded" : "Needs content that is not loaded"}
            </span>
          ) : null}
          {info && info.level > 0 && (
            <span className="char-card-stats">
              {/* First row: hit points as a bar, armor class on a shield, walking speed (C1.0b). */}
              <span className="cc-row">
                <span className="cc-hp" title={`Hit points ${info.hpNow} of ${info.hp}`}>
                  <span className={`cc-hp-bar ${info.hp && info.hpNow / info.hp < 0.25 ? "low" : ""}`}>
                    <i style={{ width: `${info.hp ? Math.round((info.hpNow / info.hp) * 100) : 0}%` }} />
                  </span>
                  <b>
                    <em className="cc-hp-label">HP </em>
                    {info.hpNow}
                    <small> / {info.hp}</small>
                  </b>
                </span>
                <span className="cc-ac" title="Armor class">
                  <svg viewBox="0 0 24 28" aria-hidden="true">
                    <path d="M12 1 2 5v8c0 6.5 4.3 11.6 10 14 5.7-2.4 10-7.5 10-14V5z" />
                  </svg>
                  <b>{info.ac}</b>
                </span>
                <span className="cc-speed" title="Walking speed">
                  <small>Speed</small>
                  <b>{info.speed}</b>
                </span>
              </span>
              {/* Second row: all six ability scores in the sheet's order (Chris 2026-10-29: they fit, no "+"). */}
              <span className="cc-row cc-abilities">
                {info.abilities.map((a) => (
                  <span key={a.id} className="cc-ab">
                    <small>{a.id.slice(0, 3).toUpperCase()}</small>
                    <b>{a.score}</b>
                    <em>{SIGNED(a.mod)}</em>
                  </span>
                ))}
              </span>
            </span>
          )}
          <small className="char-card-when">Edited {ago(rec.updated)}</small>
        </span>
      </button>
      <div className="char-card-tools">
        <button
          className="board-ico"
          title="Duplicate"
          aria-label={`Duplicate ${rec.name || "this character"}`}
          onClick={onDuplicate}
          disabled={waiting}
        >
          ⧉
        </button>
        <button
          className="board-ico"
          title="Export as a file"
          aria-label={`Export ${rec.name || "this character"}`}
          onClick={onExport}
          disabled={waiting}
        >
          ⤓
        </button>
        <button
          className="board-ico"
          title="Delete"
          aria-label={`Delete ${rec.name || "this character"}`}
          onClick={onDelete}
          disabled={waiting}
        >
          ×
        </button>
      </div>
    </div>
  );
}
