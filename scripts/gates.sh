#!/usr/bin/env bash
# The gates run before every commit that touches the engine or the interface (docs/CODE-GUIDE.md, section 7):
# the edition gate, Soul Forge against Aurora, the timeline and determinism checks, FastCharacter, parity, the unit
# tests, the type check and the end-to-end tests. Needs the test cache (~/.soulforge-test, or SOULFORGE_RULES).
# Prints "GATES fail=0" when everything passed; the exit code says the same.
cd "$(dirname "$0")/.." || exit 1
export SOULFORGE_RULES="${SOULFORGE_RULES:-$HOME/.soulforge-test}"
fail=0
t() {
  local name=$1 tier=$2; shift 2
  echo "== $name"
  RULES_TIER=$tier npx vitest run "$@" 2>&1 | grep -E "Tests |FAIL|AssertionError|^\s+[-+] " | cut -c1-220 | head -30
  [ "${PIPESTATUS[0]}" -eq 0 ] || fail=1
}
t editions editions src/engine/editions.test.ts
t aurora aurora src/engine/aurora.test.ts
t diff diff src/engine/timeline.diff.test.ts src/engine/determinism.test.ts
t fastchar fastchar src/aurora/fastchar.test.ts
t parity parity src/engine/parity.test.ts
t effect parity-effect src/engine/parityEffect.test.ts
t each parity-each src/engine/parityEach.test.ts
t rolls rolls src/ui/rollInfo.sweep.test.ts
# Three kinds of fault the full check found and these gates had let through (2026-12-08 and 2026-12-11): the move's
# cases and the prerequisites on the full content (cache-only suites the plain unit run skips), the sweep of every
# 5e.tools element, and the imported characters' snapshots on both release content sets.
t move-cases unit src/engine/moveCases.test.ts src/aurora/featPrerequisites.test.ts src/engine/auditNoticed.test.ts src/aurora/earlierClassFeats.test.ts
RULES_CONTENT=5etools t sweep sweep src/engine/coverage.test.ts
RULES_NOPDF=1 RULES_CONTENT=srd t imports-srd rules src/aurora/rules.suite.test.ts -t "imported characters"
RULES_NOPDF=1 RULES_CONTENT=5etools t imports-5etools rules src/aurora/rules.suite.test.ts -t "imported characters"
# The same suite's own characters on Aurora's content, which the test app loads beside 5e.tools: the edition rule left
# Rune Shaper and Strixhaven Initiate without a single spell there, and only the full check saw it (2026-12-25).
RULES_NOPDF=1 RULES_CONTENT=aurora t rules-aurora rules src/aurora/rules.suite.test.ts -t "level 20 in every class|levelling up five|every element on its own"
# With every sheet filled and read back: a new check of the sheets passed on two sets and failed on this one (2026-12-26).
RULES_CONTENT=aurora t sheets-aurora rules src/aurora/rules.suite.test.ts -t "known builds"
sed -n 3p "$SOULFORGE_RULES/engine/parity.md" 2>/dev/null
sed -n 3p "$SOULFORGE_RULES/engine/parity-effect.md" 2>/dev/null
# The plain unit run, as CI has it: without the test cache, so the content suites skip (the tiers above ran them).
# An empty home folder too: a test that fell back to ~/.soulforge-test passed here and failed on GitHub (2026-12-25).
nohome=$(mktemp -d)
echo "== unit"; env -u SOULFORGE_RULES HOME="$nohome" npx vitest run 2>&1 | grep -E "Tests |FAIL" | head -5; [ "${PIPESTATUS[0]}" -eq 0 ] || fail=1
echo "== tsc"; npx tsc --noEmit -p . 2>&1 | grep error | head -5; [ "${PIPESTATUS[0]}" -eq 0 ] || fail=1
# What CI checks before it runs a single test: lint and formatting. They were not here, and a push that passed
# these gates failed CI on formatting alone (2026-12-04).
echo "== lint"; npm run -s lint 2>&1 | grep -E "^Found|error" | head -5; [ "${PIPESTATUS[0]}" -eq 0 ] || fail=1
echo "== format"; npm run -s format:check 2>&1 | grep -E "warn" | head -8; [ "${PIPESTATUS[0]}" -eq 0 ] || fail=1
if [ -z "$GATES_NO_E2E" ]; then echo "== e2e"; npx playwright test 2>&1 | tail -3; [ "${PIPESTATUS[0]}" -eq 0 ] || fail=1; fi
echo "GATES fail=$fail"
exit $fail
