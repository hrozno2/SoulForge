# The character file

Chris, 2026-11-29: a save file is universal. Soul Forge reads and understands it in every version, old files
included, and from now on anything else can read it too. This is a promise, kept by tests (src/aurora/saveFormat.test.ts).

## What a file holds

One JSON file, three parts:

1. **The character as saved.** `version: 2`, the fields of `Character` (src/aurora/character.ts): ids and picks.
2. **`kept`**: the rules content the character stands on (src/aurora/keptContent.ts). With it Soul Forge works the
   character out exactly as it was, whatever content is loaded, and can put that content back.
3. **`readable`**: the character in plain words (src/aurora/readable.ts): names, numbers, the text of every feature,
   spell and item, and every choice by name. For people and other programs; and a character can be built again from
   it alone (src/aurora/rebuildFromReadable.ts).

## The rules

- **Fields are only ever added.** A field is never renamed, removed or given another meaning. `version` stays 2
  unless a change cannot be made by adding; raising it is a last resort and needs a reader for every older number.
- **Unknown fields are kept.** A file from a newer Soul Forge is opened as far as this version understands it, says
  so, and what it does not know survives being saved again. It is never refused.
- **Every file a release wrote must open.** fixtures/saves holds such files. They are never edited or removed. When
  the file gains something, add a golden file (`SAVE_GOLDEN=<name> npx vitest run src/aurora/saveFormat.test.ts`).
- **Reading goes best first:** the loaded content; the files still on the computer; `kept`; the names of Aurora's
  elements that ship with the app (public/element-names.json); `readable`.

## What each way gives

| Way | Result |
| --- | --- |
| Loaded content, or `kept` | The character exactly as it was. |
| Names index (Aurora-built, nothing kept) | Class, species, background, levels, about nine picks in ten; a species' own ability increases are not known. |
| `readable` alone | On the same content: the same character. On other content: what it is, its levels, base scores, gear, notes, and the choices both contents name alike (about two in five from Aurora to 5e.tools). |
