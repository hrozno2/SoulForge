import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { skillName } from "./skillName";

describe("a skill's name", () => {
  it("is written as the books print it", () => {
    expect(skillName("sleight of hand")).toBe("Sleight of Hand");
    expect(skillName("animal handling")).toBe("Animal Handling");
    expect(skillName("arcana")).toBe("Arcana");
  });
  it("is capitalised in one place only", () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : [];
      });
    const own = files("src").filter(
      (p) =>
        !/skillName\.ts$|requirements\.ts$/.test(p) && /replace\(\/\\b\\w\/g, \(c\) => c\.toUpperCase\(\)\)/.test(readFileSync(p, "utf8")),
    );
    expect(own).toEqual([]);
  });
});
