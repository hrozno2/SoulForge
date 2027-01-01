import { ownerTitle } from "../aurora/titles";
import { contentFilters } from "../aurora/tableUses";
import { addJournalNote, hasJournalNote } from "../aurora/journal";
import { GuideCoach } from "./GuideCoach";
import { readCurrentCopy, withLibraryPortrait, writeCopyWithoutPortrait, writeCurrentCopy } from "./currentCopy";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SaveQueue } from "./saveQueue";
import { TabGuard, browserChannel } from "./tabGuard";
import { CURRENT_CHARACTER_KEY, ErrorBoundary } from "./ErrorBoundary";
import { logSystemOnce } from "../system";
import { logEvent, timed } from "../logbook";
import { withGrantedItems } from "../aurora/grantedItems";
import { checkDue } from "../aurora/olderBuild";
import { ConfirmHost } from "./Confirm";
import { BugReport } from "./BugReport";
import { t } from "../i18n";
import { openChoices } from "./openChoices";
import { buildSheet } from "../aurora/sheet";
import { TAB_ICONS } from "./icons";
import { applyMoveDecision, newCharacter, openCharacter, uid, type Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { randomCharacter } from "../aurora/randomCharacter";
import { saveCharacterRecord } from "../aurora/storage";
import type { AElement } from "../aurora/types";
import { useContent } from "./useContent";
import { BuildBoard } from "./BuildBoard";
import { StartTab, missingContent } from "./StartTab";
import { LaunchIntro, launchReady } from "./LaunchIntro";
import { outdatedFiveTools } from "../aurora/content";
import { DetailPanel } from "./DetailPanel";
import { RestUndoProvider } from "./RestUndo";
import { UpdateBanner } from "./UpdateBanner";
import { DicePanel, setRollContext } from "./Dice";
import { characterRules } from "../aurora/edition";
import { LearnBody, UiProvider } from "./Learn";
import { allLayouts, FloatingProvider, restoreLayouts, type FloatWindow } from "./Floating";
import { BookIndex } from "../aurora/books";
import type { ARegistry } from "../aurora/registry";
import { ThemePicker } from "./Theme";
import { HelpButton } from "./Help";
import { AppMenu, GroupNav } from "./TopBar";
import { SettingsDialog, getSettings, updateSettings, useScaleShortcuts, useSettings } from "./Settings";
import { runAutoBackup } from "../aurora/backup";
import { appDataDisk } from "../diskBackup";
import { useUpdater } from "../updater";
import { importForeignCharacter, type ForeignImport } from "../aurora/foreign";
import { ImportNotes, ImportReport, importReportText } from "./ImportReport";
import { MoveDialog } from "./MoveDialog";
import { SheetGlance } from "./SheetGlance";
import { cardFacts } from "../aurora/cardFacts";
import { idbFileCache, keptStore, trashCharacter } from "../aurora/storage";
import { keptAsSource, keptContentOf, withDamageNote, keptMatters, lacking, withGone, type KeptContent } from "../aurora/keptContent";
import { updatedRecord } from "./moveAll";
import { moveOffered, standsOnUnreadAurora } from "../aurora/auroraLeft";
import { holdsAurora } from "../aurora/sourceFamily";
import { APP_VERSION, OlderBuildNotice, ruleProblems } from "./RulesCheck";
import { loadTestContent, makeTestBatch, moveCharactersToFiveTools, testExport } from "./TestTools";
import { listCharacters } from "../aurora/storage";
import { Tutorial, tutorialWanted } from "./Tutorial";
import { CompendiumSearch } from "./CompendiumSearch";

// The tabs that are not needed at start-up load on first use, which keeps the first screen quick.
// Magic and Equipment are part of the build board, so they load with it rather than on their own (issue #2).
const ManageTab = lazy(() => import("./ManageTab").then((m) => ({ default: m.ManageTab })));
const DetailsDialog = lazy(() => import("./ManageTab").then((m) => ({ default: m.DetailsDialog })));
const SheetTab = lazy(() => import("./SheetTab").then((m) => ({ default: m.SheetTab })));
const PlayTab = lazy(() => import("./PlayTab").then((m) => ({ default: m.PlayTab })));
const LevelUp = lazy(() => import("./LevelUp").then((m) => ({ default: m.LevelUp })));
const ContentTab = lazy(() => import("./ContentTab").then((m) => ({ default: m.ContentTab })));

type Tab = "start" | "build" | "manage" | "play" | "sheet" | "content";
const TABS: [Tab, string][] = [
  ["start", "Home"],
  ["build", "Build"],
  ["manage", "Manage"],
  ["play", "Play"],
  ["sheet", "Export"],
  ["content", "Content"],
];
const CUR_KEY = CURRENT_CHARACTER_KEY;

function loadCurrent(): { id: string; ch: Character; fromLibrary?: boolean; portraitFromLibrary?: boolean } {
  try {
    const p = readCurrentCopy(localStorage.getItem(CUR_KEY));
    if (p) {
      if (p.ch?.version === 2) return { id: p.id, ch: openCharacter(p.ch, "the character that was open").character };
      // Kept without its portrait: the newer copy, and the library's portrait joins it below.
      if (p.chNoPortrait?.version === 2)
        return { id: p.id, ch: openCharacter(p.chNoPortrait, "the character that was open").character, portraitFromLibrary: true };
      // Only the id was kept (the character was too big for this storage): it is loaded from the library below.
      if (p.id) return { id: p.id, ch: newCharacter(), fromLibrary: true };
    }
  } catch {
    /* start fresh */
  }
  return { id: uid(), ch: newCharacter() };
}

/** A place a moved character's pick left open (the pick has no version in the current content), with what can take it. */
function OpenPlace({ what, choice, options, take }: { what: string; choice: string; options: AElement[]; take: (id: string) => void }) {
  const [pick, setPick] = useState("");
  return (
    <div className="notice-toast noprint move-decision" role="status" aria-label="A place left open">
      <span>
        {what} has no version in the current rules content, so its place ({choice}) is open. Nothing was chosen for you: pick what takes its
        place here, or later on the board.
      </span>
      <select aria-label={`In place of ${what}`} value={pick} onChange={(e) => setPick(e.target.value)}>
        <option value="">Choose…</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      <button className="primary" disabled={!pick} onClick={() => take(pick)}>
        Take it
      </button>
    </div>
  );
}

export function App() {
  const [tab, setTab] = useState<Tab>("start");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(tutorialWanted);
  // The guided first character (the tutorial offers it), beside the Build board.
  const [guide, setGuide] = useState(false);
  // The tutorial waits for the launch intro to finish.
  const [introOver, setIntroOver] = useState(false);
  const endIntro = useCallback(() => setIntroOver(true), []);
  const [tutorialStep, setTutorialStep] = useState(0);
  const [tutorialMin, setTutorialMin] = useState(false);
  const [levelUpOpen, setLevelUpOpen] = useState(false);
  useEffect(() => {
    const on = () => setLevelUpOpen(true);
    window.addEventListener("cf-levelup", on);
    return () => window.removeEventListener("cf-levelup", on);
  }, []);
  useScaleShortcuts();
  // One backup a day, a little after start-up so it never slows the first screen.
  useEffect(() => {
    const t = window.setTimeout(
      () =>
        void (async () => {
          // The disk copy (src/diskBackup.ts) is the one that outlives the app's own storage, so each step is in the log.
          const disk = await appDataDisk().catch((e) => {
            logEvent("backup", `no backup folder: ${(e as Error)?.message ?? e}`);
            return null;
          });
          try {
            const made = await runAutoBackup(getSettings().autoBackup, disk, (e) =>
              logEvent("backup", `the backup file could not be written: ${(e as Error)?.message ?? e}`),
            );
            logEvent(
              "backup",
              `checked: ${made ? `made ${made}` : "today's is there or nothing to save"}${disk ? ", with files on disk" : ""}`,
            );
          } catch (e) {
            logEvent("backup", `the daily backup failed: ${(e as Error)?.message ?? e}`);
          }
        })(),
      8000,
    );
    return () => window.clearTimeout(t);
  }, []);
  // Ask the browser to keep the app's storage (characters, content) when the disk runs low; the answer goes in the log.
  useEffect(() => {
    void navigator.storage?.persist?.().then(
      (kept) => logEvent("storage", kept ? "kept when space runs low" : "may be cleared when space runs low"),
      () => undefined,
    );
  }, []);
  const initial = useMemo(loadCurrent, []);
  const [id, setId] = useState(initial.id);
  const [character, setCharacter] = useState<Character>(initial.ch);
  // The character as last saved or opened, so only an edit is saved (and dated).
  const queue = useMemo(() => new SaveQueue(saveCharacterRecord), []);
  const saveState = useSyncExternalStore(queue.subscribe, queue.getState);
  // Another window opened the same character later: this one stops saving it (S8, src/ui/tabGuard.ts).
  const guard = useMemo(() => new TabGuard(() => browserChannel()), []);
  const heldElsewhere = useSyncExternalStore(guard.subscribe, guard.getHeld);
  useEffect(() => () => guard.close(), [guard]);
  useEffect(() => guard.claim(id), [guard, id]);
  // What is waiting is written when the window is hidden or left, not only when its wait is over.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden") void queue.flush();
    };
    const leave = () => void queue.flush();
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", leave);
    };
  }, [queue]);
  useEffect(() => {
    if (saveState === "failed") logEvent("save", `could not save the character: ${queue.error}`);
  }, [saveState, queue]);
  // Home re-reads the library when a save lands, so a new character is there at once (it waited for a timer).
  useEffect(() => {
    if (saveState === "saved") window.dispatchEvent(new Event("cf-saved"));
  }, [saveState]);
  // The character that was open at the last quit may need the library: for all of it (only its id was kept) or for
  // its portrait (kept without one). Until the library has answered, nothing is saved over either copy; when it cannot
  // be read ("unread") that is said where "Saved" stands, with Try again, and never passed off as saved.
  const needsLibrary = !!initial.fromLibrary || !!initial.portraitFromLibrary;
  const [resume, setResume] = useState<"loading" | "unread" | "ready">(needsLibrary ? "loading" : "ready");
  // Another character was opened meanwhile: the library's answer about the first one is no longer for the open one.
  const resumeOver = useRef(!needsLibrary);
  const resumeOverByOpen = useRef(false);
  const readLibrary = useCallback(() => {
    setResume("loading");
    void listCharacters()
      .then((all) => {
        if (resumeOver.current) return;
        resumeOver.current = true;
        const rec = all.find((c) => c.id === initial.id);
        // The copy that was open is the newer one; only its portrait, left out for size, comes from the library.
        if (initial.portraitFromLibrary) {
          if (rec) setCharacter((c) => withLibraryPortrait(c, rec.data));
        } else if (rec) {
          const { character: ch, repaired } = openCharacter(rec.data, "the library");
          if (!repaired.length) queue.markStored(initial.id, ch);
          else setReportOpen("repair");
          setCharacter(ch);
        }
        setResume("ready");
      })
      .catch((e) => {
        // Nothing is written then, neither over the library's copy nor as a whole copy of the open one: a character
        // with no portrait, or the empty one standing in for a character still in the library, must not replace it.
        if (resumeOver.current) return;
        logEvent("save", `the library could not be read for the open character: ${(e as Error)?.message ?? e}`);
        setResume("unread");
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (needsLibrary) readLibrary();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The whole copy was kept at the last quit: when the library holds the very same character, starting the app is no
  // edit (every start saved it again, and its card read "Edited just now"). A library that cannot be read, or holds
  // something else, changes nothing: the open copy is saved as before.
  useEffect(() => {
    if (needsLibrary) return;
    const mine = character;
    void listCharacters()
      .then((all) => {
        const rec = all.find((c) => c.id === initial.id);
        if (!rec || resumeOverByOpen.current) return;
        if (JSON.stringify(openCharacter(rec.data, "").character) === JSON.stringify(mine)) queue.markStored(initial.id, mine);
      })
      .catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [detail, setDetail] = useState<AElement | null>(null);
  const content = useContent();
  // Launched on another tab than Home: the pack opens when the content is ready (the home screen signals otherwise).
  useEffect(() => {
    if (tab !== "start" && content.ready) launchReady();
  }, [tab, content.ready]);
  // The machine, in the log once per start (C5.7), after the first paint (also the NVIDIA switch's "it drew" signal).
  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => void logSystemOnce()));
  }, []);
  // 5e.tools content imported by an older importer lacks files this version reads: ask for a fresh import, once per
  // launch, until it is done.
  const [reimportLater, setReimportLater] = useState(false);
  const outdated = useMemo(() => outdatedFiveTools(content.sources), [content.sources]);
  const updater = useUpdater();

  // Working out the character; logged only when slow (A2.11), with what the character is made of.
  // What the character names and the loaded content no longer has (homebrew that was deleted, a book that was
  // removed), or has only as the free rules' cut of the book it was built on: read from the content kept with it, so
  // the thing keeps its name, its numbers and all its parts (never unrecoverable).
  const goneIds = useMemo(() => (content.ready ? keptMatters(character, content.reg) : ""), [character, content.reg, content.ready]);
  const [keptRead, setKeptRead] = useState<{ id: string; gone: string; reg: typeof content.reg; kept?: KeptContent }>();
  useEffect(() => {
    let live = true;
    const reg = content.reg;
    if (goneIds)
      void keptStore.read(id).then(({ kept, damage, told }) => {
        if (!live) return;
        setKeptRead({ id, gone: goneIds, reg, kept });
        // What cannot be read of it is named to the player once, in the repair report: some of what the character
        // stands on may have no text or numbers until its book is loaded again. Not again once they dismissed it.
        if (damage)
          setCharacter((c) => {
            const report = withDamageNote(c.repairReport, damage, told);
            return report === c.repairReport ? c : { ...c, repairReport: report };
          });
      });
    return () => {
      live = false;
    };
  }, [id, goneIds, content.reg]);
  /** Kept content was asked for and is not read yet: nothing is kept afresh until it is, or it would be forgotten. */
  const keptPending = !!goneIds && (keptRead?.id !== id || keptRead.gone !== goneIds || keptRead.reg !== content.reg);
  const charReg = useMemo(
    () => (goneIds && keptRead?.id === id ? withGone(content.reg, character, keptRead.kept) : content.reg),
    [goneIds, keptRead, id, content.reg], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const r = useMemo(
    () =>
      timed(
        "engine",
        "resolve",
        () => resolve(character, charReg),
        50,
        () =>
          `${character.classes.map((c) => `${content.reg.get(c.classId)?.name ?? c.classId} ${c.level}`).join("/")}, ${Object.keys(character.selections).length} picks`,
      ),
    [character, charReg], // eslint-disable-line react-hooks/exhaustive-deps
  );
  /** Built on Aurora's content, which this app no longer loads (D7): it needs moving to 5e.tools. */
  const cutOff = content.ready && lacking(character, content.reg).length > 0;
  const onAuroraFiles = cutOff && standsOnUnreadAurora(character, content.reg, holdsAurora(content.sources));
  // The content it stands on was kept with it at an earlier save (src/aurora/keptContent.ts): it can be read and moved.
  const [hasKept, setHasKept] = useState(false);
  useEffect(() => {
    let live = true;
    setHasKept(false);
    if (cutOff) void keptStore.get(id).then((k) => live && setHasKept(!!k));
    return () => {
      live = false;
    };
  }, [id, cutOff]);
  // Failing both, it may still be known by name (the names of Aurora's elements ship with the app): enough to rebuild it.
  const [hasNames, setHasNames] = useState(false);
  useEffect(() => {
    let live = true;
    setHasNames(false);
    if (cutOff && !onAuroraFiles)
      void import("./readingContent")
        .then((m) => m.namesFor([{ id, data: character }], content.reg))
        .then((reg) => live && setHasNames(!!reg));
    return () => {
      live = false;
    };
  }, [id, cutOff, onAuroraFiles]); // eslint-disable-line react-hooks/exhaustive-deps
  const onAurora = onAuroraFiles || (cutOff && (hasKept || hasNames));
  // Every character keeps the content it stands on, a moment after each change, while that content is loaded: so it
  // can be read and moved whatever is removed later (Chris 2026-11-29: no character is ever unrecoverable).
  useEffect(() => {
    if (!content.ready || resume !== "ready" || heldElsewhere || cutOff || keptPending) return;
    if (!character.race && !character.classes.length && !character.background) return;
    const before = goneIds ? keptRead?.kept : undefined;
    const t = setTimeout(() => void keptStore.put(id, keptContentOf(r, APP_VERSION, before)).catch(() => undefined), 1500);
    return () => clearTimeout(t);
  }, [r, id, content.ready, resume, heldElsewhere, cutOff, keptPending]); // eslint-disable-line react-hooks/exhaustive-deps
  // Content the character's rules point at but nothing loaded has (the engine's warnings), when that changes (A2.11).
  const warned = useRef("");
  useEffect(() => {
    const sig = r.warnings.join(" | ");
    if (sig === warned.current) return;
    warned.current = sig;
    if (sig) logEvent("engine", `${r.warnings.length} references to missing content: ${r.warnings.slice(0, 8).join(" | ")}`);
  }, [r]);
  // Items a feature gives go into the inventory once (src/aurora/grantedItems.ts).
  useEffect(() => {
    const next = withGrantedItems(character, r);
    if (next !== character) setCharacter(next);
  }, [character, r]);
  useEffect(
    () =>
      setRollContext({
        conditions: character.play.conditions,
        exhaustion: character.play.exhaustion ?? 0,
        // The first class's rules decide what exhaustion and Grappled do (2014 or 2024), as they do the long rest.
        rules: characterRules(r.reg.get(character.classes[0]?.classId ?? "")),
      }),
    [character.play.conditions, character.play.exhaustion, character.classes, r.reg],
  );

  // Autosave the open character, and keep a copy in the library.
  useEffect(() => {
    if (heldElsewhere) return;
    if (resume !== "ready") {
      // Edits made meanwhile are kept on this computer, still as the copy without its portrait that it was.
      if (initial.portraitFromLibrary) writeCopyWithoutPortrait(id, character, (text) => localStorage.setItem(CUR_KEY, text));
      return;
    }
    // The fullest copy this storage takes: whole, or without a large portrait (the library has it), or the id.
    writeCurrentCopy(id, character, (text) => localStorage.setItem(CUR_KEY, text));
    // Only a real change is saved (src/ui/saveQueue.ts): opening a character, or the content loading under it, is no
    // edit. Not before the content is read: the library card's line names the species and classes from it.
    if (!content.ready) return;
    const empty = !character.name && !character.race && !character.classes.length && !character.background;
    if (empty) return;
    const classes = character.classes.map((c) => `${content.reg.get(c.classId)?.name ?? "?"} ${c.level}`).join(" / ");
    const race = character.race ? content.reg.get(character.race)?.name : "";
    // The card's numbers go with the save, so the card still shows them when this content is no longer loaded.
    const card = cardFacts(character, content.reg, r) ?? undefined;
    queue.schedule(id, character, { name: character.name, summary: [race, classes].filter(Boolean).join(" "), card });
  }, [character, id, content.reg, content.ready, queue, heldElsewhere, resume]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = useCallback((fn: (c: Character) => Character) => setCharacter((c) => fn(c)), []);
  // Opened from the library: what is stored is the same, so nothing is saved (or re-dated) until it is edited.
  // A damaged character (from the library or a file) opens with its repair report, which Build can show again; a repaired
  // one is saved as repaired, so it is not marked as what the library holds.
  const open = (nid: string, ch: Character, stored = false, file = "") => {
    const { character: n, repaired } = openCharacter(ch, file || (stored ? "the library" : ""), (x) => content.reg.get(x)?.name);
    void queue.flush();
    // Whatever the library still owed the character open before this one, it is not for this one.
    resumeOver.current = true;
    resumeOverByOpen.current = true;
    setResume("ready");
    if (stored && !repaired.length) queue.markStored(nid, n);
    setId(nid);
    setCharacter(n);
    setTab("build");
    if (repaired.length) setReportOpen("repair");
  };
  /** The guided first character: a new character on the board, the tutorial put away, the guide beside it. */
  const startGuide = () => {
    setTutorialOpen(false);
    setTutorialMin(false);
    open(uid(), { ...newCharacter(), checkedWith: APP_VERSION });
    setGuide(true);
  };
  const random = (level: number) => {
    const p = getSettings();
    open(uid(), {
      ...randomCharacter(content.reg, level, contentFilters(p)),
      checkedWith: APP_VERSION,
    });
  };
  const [testMsg, setTestMsg] = useState("");
  const [report, setReport] = useState<{ name: string; res: ForeignImport; rules: string[] } | null>(null);
  // A short notice after an import report closes or the report is added to the notes: where to find it.
  const [notesHint, setNotesHint] = useState<"" | "report" | "added">("");
  const [reportOpen, setReportOpen] = useState<false | "import" | "repair">(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [glanceOpen, setGlanceOpen] = useState(false);
  useEffect(() => {
    if (!notesHint) return;
    const t = window.setTimeout(() => setNotesHint(""), 9000);
    return () => window.clearTimeout(t);
  }, [notesHint]);
  // The character details dialog (C2): from the board, Play, the character badge or "Open notes".
  const [detailsOpen, setDetailsOpen] = useState<{ notes?: boolean } | null>(null);
  useEffect(() => {
    const open = (e: Event) => setDetailsOpen({ notes: !!(e as CustomEvent<{ notes?: boolean }>).detail?.notes });
    window.addEventListener("cf-details", open);
    return () => window.removeEventListener("cf-details", open);
  }, []);
  // Report a bug, from the menu or from Settings.
  const [bugOpen, setBugOpen] = useState(false);
  useEffect(() => {
    const open = () => setBugOpen(true);
    window.addEventListener("cf-report-bug", open);
    return () => window.removeEventListener("cf-report-bug", open);
  }, []);
  const openNotes = () => {
    setNotesHint("");
    setDetailsOpen({ notes: true });
  };
  const importForeign = async (file: File): Promise<string> => {
    try {
      const res = importForeignCharacter(JSON.parse(await file.text()), content.reg);
      // The report stays with the character (Import notes, beside Level up), to read again or add to the notes.
      const rules = ruleProblems(resolve(res.character, content.reg));
      const text = importReportText(res, file.name, new Date(), rules);
      // The import report lists what does not line up; the older-build notice would repeat it.
      res.character = { ...res.character, importReport: text, checkedWith: APP_VERSION };
      open(uid(), res.character);
      setReport({ name: res.character.name, res, rules });
      return `Imported ${res.character.name || "the character"}.`;
    } catch (e) {
      return `Could not import: ${(e as Error).message}`;
    }
  };

  const settings = useSettings();
  // Board only (Chris 2026-11-23): Build is the board, which holds spells and equipment too; there is no tabs layout
  // and no Magic or Equipment tab.
  // The board's badge counts what its status panel lists (C7.21).
  const boardOpen = useMemo(() => {
    try {
      return openChoices(r, buildSheet(r));
    } catch (e) {
      // The badge must not take the whole app down with a sheet that cannot be built.
      logEvent("build", `open choices failed: ${(e as Error).message}`);
      return [];
    }
  }, [r]);
  const tip = (where: string, list: string[]) =>
    `Still to choose on the ${where} tab:\n${list.slice(0, 12).join("\n")}${list.length > 12 ? `\n...and ${list.length - 12} more` : ""}`;
  // The build board has no description panel: its lists open descriptions with Learn more.
  // Manage has no right-hand lore panel (C2): its rows carry an "i" that opens the full description.
  const showDetail = tab !== "start" && tab !== "sheet" && tab !== "play" && tab !== "manage" && tab !== "build";

  return (
    <FloatingProvider characterId={id} render={(w) => <FloatingContent w={w} reg={content.reg} />}>
      <UiProvider reg={content.reg}>
        <LaunchIntro onDone={endIntro} />
        <div className="app">
          <header className="topbar">
            <strong className="brand">
              <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="28" height="28" />
              Soul Forge
            </strong>
            <GroupNav
              current={tab}
              onPick={setTab}
              groups={(() => {
                const defs = TABS.map(([key, label]) => ({
                  key,
                  label: t(label),
                  icon: (() => {
                    const I = TAB_ICONS[key];
                    return I ? <I size={15} /> : undefined;
                  })(),
                  badge: key === "build" ? boardOpen.length : undefined,
                  badgeTitle:
                    key === "build" && boardOpen.length
                      ? tip(
                          "Build",
                          boardOpen.map((o) => o.text),
                        )
                      : undefined,
                }));
                const pick = (...keys: Tab[]) => keys.map((k) => defs.find((d) => d.key === k)!).filter(Boolean);
                return [
                  { key: "home", label: t("Home"), items: pick("start") },
                  { key: "build", label: t("Build"), items: pick("build") },
                  { key: "manage", label: t("Manage"), items: pick("manage") },
                  { key: "content", label: t("Content"), items: pick("content") },
                  { key: "play", label: t("Play"), items: pick("play") },
                  { key: "export", label: t("Export"), items: pick("sheet") },
                ];
              })()}
            />
            <CompendiumSearch />
            <button className="who-badge" title="Character details" onClick={() => setDetailsOpen({})}>
              {character.portrait ? (
                <img src={character.portrait} alt="" />
              ) : (
                <span className="ph">{(character.name || "?").charAt(0)}</span>
              )}
              <span className="who-text">
                <b>{character.name || "Unnamed"}</b>
                <small>
                  {[
                    r.totalLevel ? `Level ${r.totalLevel}` : "no class yet",
                    character.race ? content.reg.get(character.race)?.name : "",
                    character.classes[0] ? content.reg.get(character.classes[0].classId)?.name : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                </small>
              </span>
            </button>
            {content.busy && <span className="muted busy">{content.status || "Working..."}</span>}
            <HelpButton tab={tab} />
            <AppMenu>
              <label className="menu-row">
                Theme <ThemePicker />
              </label>
              <button className="menu-item" onClick={() => setSettingsOpen(true)}>
                Settings...
              </button>
              <button
                className="menu-item"
                onClick={() => {
                  setTutorialStep(0);
                  setTutorialMin(false);
                  setTutorialOpen(true);
                }}
              >
                Show the tutorial
              </button>
              <button
                className="menu-item"
                title="Pick a class, a species and a background from a short list that says what each one is, on a new character"
                onClick={() => {
                  startGuide();
                }}
              >
                Guide me through a first character
              </button>
              <button className="menu-item" onClick={() => updater.check(true)}>
                Check for updates
              </button>
              <button className="menu-item" onClick={() => setBugOpen(true)}>
                Report a bug...
              </button>
              {__TEST_FLAVOR__ && settings.hideTestTools && (
                <button className="menu-item" onClick={() => updateSettings({ hideTestTools: false })}>
                  Show test controls
                </button>
              )}
            </AppMenu>
          </header>
          {__TEST_FLAVOR__ && !settings.hideTestTools && (
            <div className="test-bar noprint">
              <b>Test build</b>
              <small title="If this is older than the build you expect, quit the app (Cmd+Q) and open it again.">
                {import.meta.env.VITE_TEST_BUILD}
              </small>
              <button
                onClick={async () => {
                  if (!content.ready) {
                    setTestMsg("Load rules content first (Home, Go to content).");
                    return;
                  }
                  setTestMsg("Making 10 random characters...");
                  const made = await makeTestBatch(content.reg);
                  if (made[0]) open(made[0].id, made[0].ch);
                  setTab("start");
                  setTestMsg(`Made ${made.length} test characters. They are on Home.`);
                }}
              >
                Make 10 random characters
              </button>
              <button onClick={async () => setTestMsg(await testExport(content.reg, setTestMsg))}>Export test characters</button>
              {import.meta.env.DEV && (
                <button
                  onClick={async () => {
                    setTestMsg("Loading the test content...");
                    const msg = await loadTestContent(setTestMsg);
                    await content.reload();
                    setTestMsg(msg);
                  }}
                  title="Dev server only: the test cache's Aurora and 5e.tools content"
                >
                  Load test content
                </button>
              )}
              <button
                onClick={async () => {
                  const on = !settings.fiveToolsOnly;
                  updateSettings({ fiveToolsOnly: on });
                  setTestMsg(on ? "Reading the content without Aurora..." : "Reading the content with Aurora...");
                  await content.reload();
                  setTestMsg(
                    on
                      ? "5e.tools only: Aurora's content is not loaded, as in the release to come. Its characters may show missing content until moved."
                      : "Aurora's content is loaded again.",
                  );
                }}
                title="Load without Aurora's content, as the release app will"
              >
                Content: {settings.fiveToolsOnly ? "5e.tools only" : "with Aurora"}
              </button>
              <button
                onClick={async () => {
                  if (!content.ready) {
                    setTestMsg("Load rules content first.");
                    return;
                  }
                  setTestMsg("Moving characters to 5e.tools...");
                  setTestMsg(await moveCharactersToFiveTools(content.reg, setTestMsg));
                }}
                title="Every saved character as a new 5e.tools copy, with a report of what changed; the originals are untouched"
              >
                Move characters to 5e.tools
              </button>
              <button
                onClick={() => {
                  updateSettings({ hideTestTools: true });
                  setTestMsg("Test controls hidden. Bring them back in the menu or in Settings.");
                }}
                title="Hide this bar so the app looks like the released one"
              >
                Hide test controls
              </button>
            </div>
          )}
          {testMsg && (
            <div className="test-toast" role="status" onClick={() => setTestMsg("")}>
              {testMsg} <small>(click to close)</small>
            </div>
          )}
          {report && (
            <ImportReport
              name={report.name}
              res={report.res}
              rules={report.rules}
              onClose={() => {
                setReport(null);
                setNotesHint("report");
              }}
              onBuild={() => setTab("build")}
            />
          )}
          {notesHint && (
            <div className="notice-toast noprint" role="status">
              {notesHint === "report" ? (
                <>
                  <span>
                    The import report and its to-do list stay with the character: <b>Import notes</b>, next to Level up on Build. From there
                    you can add it to the character's journal.
                  </span>
                  <button
                    className="primary"
                    onClick={() => {
                      setNotesHint("");
                      setTab("build");
                      setReportOpen("import");
                    }}
                  >
                    Show import notes
                  </button>
                </>
              ) : (
                <>
                  <span>Added to the character's journal. Find it in the character's details and in Play, Notes.</span>
                  <button className="primary" onClick={openNotes}>
                    Open journal
                  </button>
                </>
              )}
              <button className="notice-x" aria-label="Close" onClick={() => setNotesHint("")}>
                ×
              </button>
            </div>
          )}
          {/* Not on Home: its own notice counts every such character, and each card says so (Chris 2026-11-28). */}
          {onAurora && !moveOpen && tab !== "start" && (
            <section
              className="older-build"
              role="status"
              aria-label={onAuroraFiles ? "Built on Aurora content" : "Built on content that is not loaded"}
            >
              <p>
                <b>
                  {character.name || "This character"} was built on {onAuroraFiles ? "Aurora content," : "content that is not loaded now,"}
                </b>{" "}
                {onAuroraFiles
                  ? "which this version of Soul Forge no longer reads. "
                  : hasKept
                    ? "but what it stands on was kept with it. "
                    : "and nothing of that content is on this computer. Soul Forge still knows what each of its parts is called, and can rebuild it from that. "}
                Nothing is lost. Moving it rebuilds it on {onAuroraFiles ? "5e.tools' content" : "the content that is loaded"} and shows you
                first what would change.
              </p>
              <div className="row">
                <button className="primary" onClick={() => setMoveOpen(true)}>
                  Move to 5e.tools
                </button>
                <button onClick={() => setGlanceOpen(true)}>See its sheet</button>
                {hasKept && (
                  <button
                    title="Loads the content that was kept with this character as a source of its own (listed on the Content tab), so the character opens and edits as it was built"
                    onClick={async () => {
                      const kept = await keptStore.get(id);
                      if (!kept) return;
                      const back = keptAsSource(id, character.name, kept);
                      await idbFileCache.put(back.file, back.text, back.source.url);
                      await content.addLocal(back.source);
                    }}
                  >
                    Put its content back
                  </button>
                )}
              </div>
            </section>
          )}
          {moveOpen && (
            <MoveDialog
              id={id}
              ch={character}
              reg={content.reg}
              onClose={() => setMoveOpen(false)}
              onCopy={async (moved, replace) => {
                // A new character whose import notes say what moved. The original is not touched: it stays beside it,
                // or (replace) goes to Recently deleted, and the new one takes over its card layout.
                const from = id;
                const nid = uid();
                const next = { ...moved, movedFrom: from, checkedWith: APP_VERSION };
                // Saved here with the time its original was last edited (Chris 2026-11-29: an update is no edit, so the
                // library keeps its order), then opened as what the library holds: only a real edit dates it anew.
                const original = (await listCharacters().catch(() => [])).find((x) => x.id === from);
                await queue.flush();
                await saveCharacterRecord(
                  updatedRecord(
                    nid,
                    next,
                    original ?? { id: from, name: next.name, summary: "", updated: Date.now(), data: character },
                    cardFacts(next, content.reg) ?? undefined,
                  ),
                );
                open(nid, next, true);
                if (replace) {
                  restoreLayouts({ [nid]: allLayouts()[from] });
                  await trashCharacter(from);
                }
                window.dispatchEvent(new Event("cf-saved"));
                setMoveOpen(false);
                setReportOpen("import");
              }}
            />
          )}
          {glanceOpen && <SheetGlance id={id} ch={character} reg={content.reg} onClose={() => setGlanceOpen(false)} />}
          {reportOpen === "import" && character.importReport && (
            <ImportNotes
              text={character.importReport}
              added={hasJournalNote(character, character.importReport) || character.notes.includes(character.importReport)}
              onAdd={() => {
                // The Journal is the one home for notes (Chris 2026-11-23): an entry of its own, not the notes field.
                set((c) => addJournalNote(c, "Import notes", c.importReport ?? "", new Date().toISOString().slice(0, 10)));
                setReportOpen(false);
                setNotesHint("added");
              }}
              onClose={() => setReportOpen(false)}
            />
          )}
          {reportOpen === "repair" && character.repairReport && (
            <ImportNotes
              title="Repair report"
              lead="This character's file was damaged. This is what could not be read, what was done about it, and where to put it right. You can open this again from Build (Repair report)."
              text={character.repairReport}
              added={hasJournalNote(character, character.repairReport) || character.notes.includes(character.repairReport)}
              onAdd={() => {
                set((c) => addJournalNote(c, "Repair report", c.repairReport ?? "", new Date().toISOString().slice(0, 10)));
                setReportOpen(false);
                setNotesHint("added");
              }}
              onClose={() => setReportOpen(false)}
              onDismiss={() => {
                void keptStore.dismissed(id, character.repairReport ?? "").catch(() => undefined);
                set((c) => {
                  const { repairReport: _gone, ...rest } = c;
                  return rest as Character;
                });
                setReportOpen(false);
              }}
            />
          )}
          {tutorialOpen && introOver && (
            <Tutorial
              step={tutorialStep}
              setStep={setTutorialStep}
              minimized={tutorialMin}
              setMinimized={setTutorialMin}
              onClose={() => {
                setTutorialOpen(false);
                setTutorialMin(false);
              }}
              onGo={(t) => setTab(t as Tab)}
              content={content}
              onImportForeign={importForeign}
              onGuide={startGuide}
            />
          )}
          {guide && introOver && <GuideCoach r={r} set={set} onGo={(t) => setTab(t as Tab)} onClose={() => setGuide(false)} />}
          {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
          {levelUpOpen && (
            <Suspense fallback={null}>
              <LevelUp r={r} ch={character} set={set} onDetail={setDetail} onClose={() => setLevelUpOpen(false)} />
            </Suspense>
          )}
          {/* Not for a character on Aurora's content: what no longer lines up there is the content itself, which the
              notice above says. Not on Home, where no character is being worked on. */}
          {checkDue(character, APP_VERSION) && resume === "ready" && !onAurora && tab !== "start" && (
            <OlderBuildNotice key={id} r={r} set={set} onShow={() => setTab("build")} />
          )}
          {detailsOpen && (
            <Suspense fallback={null}>
              <DetailsDialog r={r} ch={character} set={set} notes={detailsOpen.notes} onClose={() => setDetailsOpen(null)} />
            </Suspense>
          )}
          {heldElsewhere && (
            <div className="notice-toast noprint held-elsewhere" role="status">
              <span>
                This character is open in another window, so changes made here are not saved. Use it here to carry on in this window with
                the character as the other window last saved it.
              </span>
              <button
                className="primary"
                onClick={() =>
                  void listCharacters().then((all) => {
                    const rec = all.find((c) => c.id === id);
                    if (rec) open(id, rec.data, true);
                    guard.claim(id);
                  })
                }
              >
                Use it here
              </button>
            </div>
          )}
          {/* The open character's species, background or class is not in the loaded content: its sheet cannot be right. */}
          {content.ready && tab !== "start" && tab !== "content" && missingContent(character, content.reg).length > 0 && (
            <div className="notice-toast noprint missing-content" role="status">
              <span>
                This character needs content that is not loaded ({missingContent(character, content.reg).join(", ")}), so its numbers and
                choices are incomplete. Nothing is lost: add the content it was made with and it is whole again.
              </span>
              <button className="primary" onClick={() => setTab("content")}>
                Go to Content
              </button>
            </div>
          )}
          {content.ready &&
            tab === "build" &&
            (character.moveDecisions ?? []).map((d) => {
              const decide = (id: string) => set((c) => applyMoveDecision(c, d, id));
              // One thing more than the rules give (a language kept from the old content): the player says which goes.
              if (d.kind === "drop") {
                const options = (d.options ?? []).map((id) => content.reg.get(id)).filter((e): e is AElement => !!e);
                if (!options.length) return null;
                return (
                  <div key={`drop|${d.key}`} className="notice-toast noprint move-decision" role="status" aria-label="One too many">
                    <span>
                      Moved to the current rules content, this character has one {d.what} more than the rules give:{" "}
                      {options.map((e) => e.name).join(", ")}. Which one goes? Your call.
                    </span>
                    {options.map((e) => (
                      <button key={e.id} onClick={() => decide(e.id)}>
                        Drop {e.name}
                      </button>
                    ))}
                  </div>
                );
              }
              // A pick with no version in the current content left its place open: the choice's own options to pick from.
              if (d.kind === "open") {
                const slot = r.slots.find((x) => x.key === d.key);
                if (!slot || slot.chosen.length >= slot.rule.number) return null;
                const options = slot.options
                  .filter((o) => !slot.blocked.has(o.id) && !slot.chosen.includes(o.id))
                  .sort((a, b) => a.name.localeCompare(b.name));
                return (
                  <OpenPlace
                    key={`open|${d.key}|${d.what}`}
                    what={d.what}
                    choice={ownerTitle(slot.rule.name, slot.owner)}
                    options={options}
                    take={decide}
                  />
                );
              }
              const older = content.reg.get(d.older),
                newer = content.reg.get(d.newer);
              if (!older || !newer) return null;
              if (d.kind === "repeat")
                return (
                  <div key={`${d.key}|${d.older}`} className="notice-toast noprint move-decision" role="status">
                    <span>
                      This character has {older.name} twice, which its old content allowed. The rules let you take something else in that
                      place; {newer.name} is a suggestion. Your call.
                    </span>
                    <button onClick={() => decide(d.older)}>Keep it as built</button>
                    <button
                      className="primary"
                      onClick={() => decide(d.newer)}
                      title="Follows the current rules; recommended for newer players"
                    >
                      Take {newer.name} instead (recommended)
                    </button>
                  </div>
                );
              return (
                <div key={`${d.key}|${d.older}`} className="notice-toast noprint move-decision" role="status">
                  <span>
                    When this character moved to the current rules content, its {older.name} ({older.source}) was kept as you built it. The
                    newer rules use their own version ({newer.source}), with different features and spells. Your call.
                  </span>
                  <button onClick={() => decide(d.older)}>Keep it as built</button>
                  <button
                    className="primary"
                    onClick={() => decide(d.newer)}
                    title="Follows the current rules; recommended for newer players"
                  >
                    Use the {newer.source} version (recommended for newer players)
                  </button>
                </div>
              );
            })}
          <UpdateBanner
            found={updater.found}
            status={updater.status}
            busy={updater.busy}
            install={updater.install}
            dismiss={updater.dismiss}
          />
          <main className={[showDetail ? "with-detail" : "", tab === "build" ? "wide" : ""].filter(Boolean).join(" ")}>
            <div className="pane">
              {["build", "manage"].includes(tab) && (
                <div className="actionbar" role="toolbar" aria-label="Character actions">
                  {resume === "unread" ? (
                    <span
                      className="saved failed"
                      role="alert"
                      title={
                        initial.portraitFromLibrary
                          ? "Your saved characters could not be read, so this character is not in your library yet and nothing is written over the copy there. Your changes are kept on this computer and saved once the library can be read. To be safe, use Export, Export character."
                          : "Your saved characters could not be read, so the character that was open could not be opened. Nothing is written over it."
                      }
                    >
                      Not saved <button onClick={readLibrary}>Try again</button>
                    </span>
                  ) : saveState === "failed" ? (
                    <span
                      className="saved failed"
                      role="alert"
                      title={`The last change is not in your library yet: ${queue.error}. It is kept and tried again with the next change. To be safe, use Export, Export character.`}
                    >
                      Not saved <button onClick={() => void queue.flush()}>Try again</button>
                    </span>
                  ) : (
                    <span className="saved" title="Characters save as you work">
                      {saveState === "saved" ? "✓ Saved" : "Saving..."}
                    </span>
                  )}
                  <button onClick={() => window.dispatchEvent(new Event("cf-levelup"))} disabled={!character.classes.length}>
                    Level up
                  </button>
                  <button onClick={() => setTab("play")}>Play</button>
                  <button onClick={() => setTab("sheet")}>Export</button>
                  {content.ready && moveOffered(character, content.reg, holdsAurora(content.sources)) && (
                    <button
                      onClick={() => setMoveOpen(true)}
                      title="See what moving this character to 5e.tools' content would change, then make a 5e.tools copy; this one stays as it is"
                    >
                      Move to 5e.tools
                    </button>
                  )}
                  {character.importReport && (
                    <button onClick={() => setReportOpen("import")} title="The report of the import that made this character">
                      Import notes
                    </button>
                  )}
                  {character.repairReport && (
                    <button
                      className="warn-btn"
                      onClick={() => setReportOpen("repair")}
                      title="What was damaged in this character's file, and where to put it right"
                    >
                      Repair report
                    </button>
                  )}
                </div>
              )}
              <RestUndoProvider id={id} ch={character} set={set} held={!!heldElsewhere} onRest={() => setNotesHint("")}>
                <ErrorBoundary key={`${tab}:${id}`} scope={TABS.find(([k]) => k === tab)?.[1] ?? "This screen"}>
                  <Suspense fallback={<p className="muted">Loading...</p>}>
                    {tab === "start" && (
                      <StartTab
                        currentId={id}
                        onOpen={open}
                        onReplaced={(nid, ch) => {
                          open(nid, ch, true);
                          setTab("start");
                        }}
                        onNew={() => open(uid(), { ...newCharacter(), checkedWith: APP_VERSION })}
                        onRandom={random}
                        contentReady={content.ready}
                        sourceCount={content.sources.length}
                        goContent={() => setTab("content")}
                        onImportForeign={importForeign}
                        reg={content.reg}
                      />
                    )}
                    {tab === "build" && <BuildBoard r={r} ch={character} set={set} />}
                    {tab === "manage" && <ManageTab r={r} ch={character} set={set} onDetail={setDetail} />}
                    {tab === "play" && <PlayTab r={r} ch={character} set={set} />}
                    {tab === "sheet" && <SheetTab r={r} ch={character} set={set} />}
                    {tab === "content" && <ContentTab content={content} onDetail={setDetail} r={r} set={set} />}
                  </Suspense>
                </ErrorBoundary>
              </RestUndoProvider>
            </div>
            {showDetail && <DetailPanel el={detail} />}
          </main>
          <DicePanel />
          <ConfirmHost />
          {bugOpen && <BugReport r={r} sources={content.sources} onClose={() => setBugOpen(false)} />}
          {introOver && !reimportLater && outdated.length > 0 && !(tutorialOpen && !tutorialMin) && (
            <div className="modal-back" role="dialog" aria-label="Import 5e.tools again" onClick={() => setReimportLater(true)}>
              <div className="modal-page themed reimport" onClick={(e) => e.stopPropagation()}>
                <h2>Import your 5e.tools content again</h2>
                <p>
                  This version of Soul Forge reads more from 5e.tools than your import has: magic item variants (+1 weapons, Flame Tongue
                  and the rest), lore, beasts for Wild Shape, and the mechanics data Plutonium uses (limited uses, attacks, saving throws).
                </p>
                <p>
                  Import <b>{outdated.map((s) => s.name).join(", ")}</b> again on the Content tab to get them. Your characters stay as they
                  are.
                </p>
                <div className="row">
                  <button
                    className="primary"
                    onClick={() => {
                      setReimportLater(true);
                      setTab("content");
                    }}
                  >
                    Go to Content
                  </button>
                  <button onClick={() => setReimportLater(true)}>Later</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </UiProvider>
    </FloatingProvider>
  );
}

/** What a floating window shows (C4): a compendium entry's full text; the board's cards come with step 2. */
function FloatingContent({ w, reg }: { w: FloatWindow; reg: ARegistry }) {
  const books = useMemo(() => new BookIndex(reg), [reg]);
  const el = w.kind === "entry" ? reg.get(w.ref) : undefined;
  if (!el) return <p className="muted">This is not in the loaded content any more.</p>;
  return <LearnBody el={el} books={books} />;
}
