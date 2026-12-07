/**
 * A limit that counts per creature is not a counter on the sheet: "You can cast hold monster at will ... You must
 * finish a long rest before you can use this invocation on the same creature again" (Chains of Carceri). It read one
 * cast per long rest, so after the first target Play said the spell was spent.
 */
import { describe, expect, it } from "vitest";
import { homedir } from "node:os";
import { loadContentSet } from "../engine/testContent";
import { recoveryFromText } from "./textMechanics";

const TEXT =
  "You can cast hold monster at will—targeting a celestial, fiend, or elemental—without expending a spell slot or material components. You must finish a long rest before you can use this invocation on the same creature again.";

describe("a use limited per creature", () => {
  it("names no rest that brings uses back", () => {
    expect(recoveryFromText(TEXT)).toBeUndefined();
  });
  it("Chains of Carceri casts Hold Monster at will, with no count", () => {
    const reg = loadContentSet(`${homedir()}/.soulforge-test`, "5etools");
    const el = reg.ofType("Optional Feature").find((e) => e.name === "Chains of Carceri")!;
    const grant = el.rules.find((r) => r.kind === "grant" && r.type === "Spell") as { uses?: string };
    expect(grant).toBeTruthy();
    expect(grant.uses).toBeUndefined();
    expect(el.sheet?.usage).toBeUndefined();
    expect(el.rules.some((r) => r.kind === "stat" && /:uses$/.test(r.name))).toBe(false);
  });
});
