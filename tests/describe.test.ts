// @vitest-environment node
// describeUpdate(): what the commentator is told. These sweep a whole real
// game (every kind of update) and check the rules of specs/module-6/spec.md.
import { describe, expect, it } from "vitest";
import { describeUpdate } from "@/lib/cast/describe";
import {
  ENERGY_TAGS,
  postgameUpdate,
  pregameUpdate,
  stateAt,
  summarizeSince,
  type LiveUpdate,
} from "@/lib/cast/events";
import { sampleGameData } from "@/lib/cast/game";
import type { Game } from "@/lib/cast/types";
import { fakeGame } from "./helpers/game";

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
const opening = (text: string) =>
  text
    .replace(/^\[[^\]]*\]\s*/, "")
    .split(/\s+/)
    .slice(0, 3)
    .join(" ");
const RESULT_WORDS = /\bwins?\b|\bwon\b|\bfinal\b|\bbeats?\b|\bbeating\b/i;
// A caster may not invent what a player wants, or call what comes next.
const GUESSES =
  /\b(wants?|hopes?|plans?|intends?|trying|will|going to|about to|should|probably|likely|expect\w*)\b/i;

/** Every update a viewer could get from one game, one line after another. */
function broadcast(game: Game, step: number, firstLine = 2) {
  const last = game.turns.length - 1;
  const out: { update: LiveUpdate; text: string; turn: number }[] = [];
  const add = (update: LiveUpdate, i: number) =>
    out.push({
      update,
      turn: i,
      text: describeUpdate(update, stateAt(game, i)),
    });
  add(pregameUpdate(game), 0);
  let from = 0;
  let line = firstLine;
  while (from < last) {
    const to = Math.min(last, from + step);
    add(summarizeSince(game, from, to, line++), to);
    from = to;
  }
  add(postgameUpdate(game, line), last);
  return out;
}

const withStakes = (game: Game): Game => ({
  ...game,
  stakes: {
    red: { rank: 2, points: 40, w: 13, d: 1, l: 1 },
    blue: { rank: 5, points: 31, w: 10, d: 1, l: 4 },
  },
  result: {
    winner: "blue",
    reason: "territory",
    territory: { red: 301, blue: 333 },
  },
});

describe("describeUpdate", () => {
  const game = withStakes(sampleGameData());

  for (const step of [10, 25, 60, 140]) {
    it(`follows the spec on every update when the commentator asks every ${step} turns`, () => {
      for (const { update, text, turn } of broadcast(game, step)) {
        const state = stateAt(game, turn);
        const label = `${update.kind} line ${update.line} (turn ${turn})`;
        expect(text.startsWith(`${ENERGY_TAGS[update.energy]} `), label).toBe(
          true,
        );
        expect(words(text), `${label}: at most 60 words`).toBeLessThanOrEqual(
          60,
        );
        expect(
          text.replace(/^\[[^\]]*\]/, ""),
          `${label}: no tags or JSON`,
        ).not.toMatch(/[{}[\]]/);
        expect(text, `${label}: names red`).toContain(game.red);
        expect(text, `${label}: names blue`).toContain(game.blue);
        if (update.showScore) {
          expect(text, label).toContain(String(state.score.red));
          expect(text, label).toContain(String(state.score.blue));
        }
        if (update.swing)
          expect(text, `${label}: the swing`).toContain(
            String(update.swing.amount),
          );
        expect(
          text.replace(/^\[[^\]]*\]/, ""),
          `${label}: no guesses`,
        ).not.toMatch(GUESSES);
        if (update.kind !== "final" && update.kind !== "postgame")
          expect(text, `${label}: no result before the end`).not.toMatch(
            RESULT_WORDS,
          );
      }
    });

    it(`never opens two lines in a row the same way (asking every ${step} turns)`, () => {
      const lines = broadcast(game, step);
      for (let i = 1; i < lines.length; i++)
        expect(
          opening(lines[i].text),
          `lines ${i} and ${i + 1}: "${lines[i - 1].text}" / "${lines[i].text}"`,
        ).not.toBe(opening(lines[i - 1].text));
    });
  }

  it("also varies the opening across different kinds of event, whichever line number it starts on", () => {
    for (const firstLine of [2, 3]) {
      const lines = broadcast(game, 7, firstLine);
      for (let i = 1; i < lines.length; i++)
        expect(opening(lines[i].text)).not.toBe(opening(lines[i - 1].text));
    }
  });

  it("gives both records in the pre-game, and works when a record is missing", () => {
    const text = describeUpdate(pregameUpdate(game), stateAt(game, 0));
    expect(text).toContain("13-1-1");
    expect(text).toContain("10-1-4");
    expect(text).toContain("40 points");
    expect(text).not.toMatch(RESULT_WORDS);
    const bare = { ...game, stakes: undefined };
    const plain = describeUpdate(pregameUpdate(bare), stateAt(bare, 0));
    expect(plain).toContain(game.red);
    expect(plain).toContain(game.blue);
  });

  it("names the winner only in the final and the wrap-up", () => {
    const lines = broadcast(game, 60);
    const final = lines.find((l) => l.update.kind === "final")!;
    const post = lines.find((l) => l.update.kind === "postgame")!;
    for (const l of [final, post]) {
      expect(l.text).toContain(game.blue);
      expect(l.text).toMatch(/\bwins?\b|\bover\b|\bbeats?\b|\bbeating\b/i);
    }
    expect(post.text, "the wrap-up adds one fact about how it went").toMatch(
      /lead changed hands|biggest swing|longest lead|painted/,
    );
  });

  it("calls a draw a draw, not a win", () => {
    const drawn = {
      ...game,
      result: { winner: "draw" as const, reason: null, territory: null },
    };
    const lines = broadcast(drawn, 60);
    const final = lines.find((l) => l.update.kind === "final")!.text;
    expect(final).toMatch(/level/);
    expect(final).not.toMatch(/\bwins?\b|\bbeats?\b|\bbeating\b/i);
  });

  it("makes a quiet stretch a factual story, never the same story on two lines", () => {
    const quiet = [] as string[];
    for (let line = 4; line < 12; line++) {
      const update = summarizeSince(game, 600, 900, line);
      if (update.energy !== "CALM") continue;
      quiet.push(describeUpdate(update, stateAt(game, 900)));
    }
    expect(quiet.length).toBeGreaterThan(3);
    for (let i = 1; i < quiet.length; i++)
      expect(quiet[i]).not.toBe(quiet[i - 1]);
    expect(quiet.join(" ")).toMatch(/\d/);
  });

  it("when it must shorten, drops extras but keeps the names, the swing and the score", () => {
    const scores: [number, number][] = [];
    for (let i = 0; i < 60; i++) scores.push([5 + i, 5]); // red pulls away
    for (let i = 0; i < 60; i++) scores.push([65, 5 + i * 2]); // blue storms back
    const long = {
      ...fakeGame(scores, { winner: "blue" }),
      red: "Captain Ada the Relentless One",
      blue: "Doctor Bo of the Northern Plains",
    };
    const update = summarizeSince(long, 59, 118, 3);
    expect(update.comeback).not.toBeNull();
    expect(update.swing).not.toBeNull();
    expect(update.showScore).toBe(true);
    const text = describeUpdate(update, stateAt(long, 118));
    expect(words(text)).toBeLessThanOrEqual(60);
    expect(text).toContain(long.red);
    expect(text).toContain(long.blue);
    expect(text).toContain(String(update.swing!.amount));
    expect(text).toContain(String(stateAt(long, 118).score.red));
    expect(text).toContain(String(stateAt(long, 118).score.blue));
  });
});
