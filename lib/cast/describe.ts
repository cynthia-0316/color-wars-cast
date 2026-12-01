// Module 6, Step 2: what the live commentator is told. Each time it finishes
// a line, the app sums up what happened since (lib/cast/events.ts) and sends
// your text to the commentator, who answers it out loud.
//
// How this file works, in plain English:
//  - Every update starts with the energy tag, then a few short sentences.
//  - Each sentence is a "piece". Some pieces are REQUIRED (the names, the
//    swing amount, the score when it is due). Others are nice extras.
//  - If the update would run past 60 words, only extras are dropped, never
//    the required pieces.
//  - Openings come in two groups, A and B. Even lines use group A and odd
//    lines use group B, and the two groups never start with the same words.
//    So two lines in a row always start differently, whatever happened.
//  - It uses only `update` and `state` (what has happened so far), so it
//    cannot spoil the result. Only "final" and "postgame" say who won.
import {
  ENERGY_TAGS,
  TREND_TURNS,
  type LiveState,
  type LiveUpdate,
} from "@/lib/cast/events";
import type { Side } from "@/lib/cast/types";

const MAX_WORDS = 60;

type Piece = { text: string; required?: boolean };

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
const nameOf = (state: LiveState, side: Side) =>
  side === "red" ? state.red : state.blue;
const otherSide = (side: Side): Side => (side === "red" ? "blue" : "red");
const squares = (n: number) => `${n} square${n === 1 ? "" : "s"}`;
const times = (n: number) => (n === 1 ? "once" : `${n} times`);

/** Group A on even lines, group B on odd lines; rotate inside the group. */
function rotate<T>(line: number, groupA: T[], groupB: T[]): T {
  const group = line % 2 === 0 ? groupA : groupB;
  return group[Math.floor(Math.abs(line) / 2) % group.length];
}

/** Who is ahead by how much, in plain words. */
function gapWords(state: LiveState, gap: number) {
  if (gap === 0) return "level";
  return `${gap > 0 ? state.red : state.blue} ahead by ${Math.abs(gap)}`;
}

function scorePiece(update: LiveUpdate, state: LiveState): Piece {
  const { red, blue } = state.score;
  return {
    required: true,
    text: rotate(
      update.line,
      [
        `Score: ${state.red} ${red}, ${state.blue} ${blue}.`,
        `The count is ${state.red} ${red}, ${state.blue} ${blue}.`,
      ],
      [
        `It stands ${state.red} ${red}, ${state.blue} ${blue}.`,
        `${state.red} ${red} to ${state.blue} ${blue} on the board.`,
      ],
    ),
  };
}

/** The tag, then the pieces. Extras are kept only while they fit in 60 words. */
function assemble(update: LiveUpdate, state: LiveState, pieces: Piece[]) {
  const tag = ENERGY_TAGS[update.energy];
  let total =
    words(tag) +
    pieces.filter((p) => p.required).reduce((n, p) => n + words(p.text), 0);
  const kept = pieces.map((p) => {
    if (p.required) return true;
    if (total + words(p.text) > MAX_WORDS) return false;
    total += words(p.text);
    return true;
  });
  let text = pieces
    .filter((_, i) => kept[i])
    .map((p) => p.text)
    .join(" ");
  // Safety net: both players are always named.
  if (!text.includes(state.red) || !text.includes(state.blue))
    text += ` ${state.red} against ${state.blue}.`;
  return `${tag} ${text}`;
}

/** Before turn 0: who plays, their records and what is at stake. */
function pregamePieces(update: LiveUpdate, state: LiveState): Piece[] {
  const { red: rs, blue: bs } = state.stakes;
  const R = state.red;
  const B = state.blue;
  const record = (s: NonNullable<typeof rs>) => `${s.w}-${s.d}-${s.l}`;
  const short = (name: string, s: typeof rs, side: string) =>
    s
      ? `Seed ${s.rank} ${name} (${record(s)}, ${s.points} points) takes ${side}.`
      : `${name} takes ${side}.`;
  const long = (name: string, s: typeof rs) =>
    s ? `seed ${s.rank} ${name}, ${record(s)} with ${s.points} points` : name;

  const pieces: Piece[] = [
    {
      required: true,
      text: rotate(
        update.line,
        [`${short(R, rs, "red")} ${short(B, bs, "blue")}`],
        [`On the red side, ${long(R, rs)}. On the blue side, ${long(B, bs)}.`],
      ),
    },
  ];
  if (rs && bs) {
    const [hi, lo] = rs.rank <= bs.rank ? [rs, bs] : [bs, rs];
    const hiName = rs.rank <= bs.rank ? R : B;
    const loName = rs.rank <= bs.rank ? B : R;
    const gap = Math.abs(rs.points - bs.points);
    pieces.push({
      text:
        hi.rank === lo.rank
          ? `They share rank ${hi.rank} in the standings.`
          : gap > 0
            ? `${hiName} sits ${gap} point${gap === 1 ? "" : "s"} clear of ${loName} in the standings.`
            : `${hiName} and ${loName} are level on points.`,
    });
  }
  pieces.push({ text: `Up to ${state.lastTurn} turns are on the clock.` });
  return pieces;
}

/** What happened since the last update, best fact first. Null when nothing. */
function eventPieces(update: LiveUpdate, state: LiveState): Piece[] | null {
  const R = state.red;
  const B = state.blue;
  const { comeback, swing, leadChanges, flipped, bombs, gained } = update;
  const line = update.line;
  const gapNow = state.score.red - state.score.blue;
  const pieces: Piece[] = [];

  const flipBits: string[] = [];
  if (flipped > 0) flipBits.push(`${squares(flipped)} changed color`);
  if (bombs > 0)
    flipBits.push(`${bombs === 1 ? "a bomb" : `${bombs} bombs`} went off`);
  const flipText = flipBits.join(" and ");

  const gain = (name: string, n: number) =>
    n > 0
      ? `${name} gained ${squares(n)}`
      : n < 0
        ? `${name} lost ${squares(-n)}`
        : `${name} held still`;

  if (comeback) {
    const S = nameOf(state, comeback.side);
    const O = nameOf(state, otherSide(comeback.side));
    const b = comeback.behind;
    pieces.push({
      required: true,
      text: rotate(
        line,
        [
          `Look at that, ${S} was ${squares(b)} behind ${O} and now leads!`,
          `Here comes ${S}, down ${squares(b)} to ${O} and now out in front.`,
        ],
        [
          `Suddenly ${S} is in front of ${O}, after trailing by ${squares(b)}.`,
          `Just ${squares(b)} down earlier, ${S} now leads ${O}.`,
        ],
      ),
    });
    if (swing)
      pieces.push({
        required: true,
        text: `${nameOf(state, swing.side)} moved the gap ${squares(swing.amount)} in a few turns.`,
      });
  } else if (swing) {
    const S = nameOf(state, swing.side);
    const O = nameOf(state, otherSide(swing.side));
    const a = swing.amount;
    pieces.push({
      required: true,
      text: rotate(
        line,
        [
          `Look at ${S} go, ${squares(a)} off the gap against ${O} in a few turns.`,
          `Here goes ${S}, swinging the gap ${squares(a)} on ${O} in a few turns.`,
        ],
        [
          `Meanwhile ${S} claws ${squares(a)} out of the gap against ${O}.`,
          `Suddenly the gap moves ${squares(a)} toward ${S}, with ${O} giving ground.`,
        ],
      ),
    });
  } else if (leadChanges.length > 0) {
    const S = nameOf(state, leadChanges[leadChanges.length - 1].side);
    const O = nameOf(
      state,
      otherSide(leadChanges[leadChanges.length - 1].side),
    );
    const more =
      leadChanges.length > 1
        ? ` after the lead changed hands ${times(leadChanges.length)}`
        : "";
    pieces.push({
      required: true,
      text: rotate(
        line,
        [
          `Look who leads now, ${S} has moved past ${O}${more}.`,
          `Here it is, ${S} takes the lead from ${O}${more}.`,
        ],
        [
          `Meanwhile ${S} pulls in front of ${O}${more}.`,
          `Suddenly ${S} holds the lead over ${O}${more}.`,
        ],
      ),
    });
  } else if (flipText) {
    pieces.push({
      required: true,
      text: rotate(
        line,
        [
          `Watch the board, ${flipText} between ${R} and ${B}.`,
          `Here the board shifts, ${flipText} in the contest between ${R} and ${B}.`,
        ],
        [
          `Meanwhile ${flipText}, with ${R} and ${B} in the middle of it.`,
          `Suddenly ${flipText} in the fight between ${R} and ${B}.`,
        ],
      ),
    });
  } else if (gained.red !== 0 || gained.blue !== 0) {
    pieces.push({
      required: true,
      text: rotate(
        line,
        [
          `Look at the stretch, ${gain(R, gained.red)} and ${gain(B, gained.blue)}.`,
          `Here is the stretch, ${gain(B, gained.blue)} while ${gain(R, gained.red)}.`,
        ],
        [
          `Meanwhile ${gain(R, gained.red)}, and ${gain(B, gained.blue)}.`,
          `Just now ${gain(B, gained.blue)} while ${gain(R, gained.red)}.`,
        ],
      ),
    });
  } else {
    return null;
  }

  // Extras: only kept while the update fits in 60 words.
  const flipsAreTheMainFact = !comeback && !swing && leadChanges.length === 0;
  if (flipText && !flipsAreTheMainFact)
    pieces.push({ text: `Also, ${flipText}.` });
  if (leadChanges.length > 0 && (comeback || swing) && leadChanges.length > 1)
    pieces.push({
      text: `The lead changed hands ${times(leadChanges.length)} in this stretch.`,
    });
  if (update.gapThen !== gapNow)
    pieces.push({
      text: `The gap was ${gapWords(state, update.gapThen)}, now ${gapWords(state, gapNow)}.`,
    });
  return pieces;
}

/** Nothing new: a factual story from the running stats, no guesses. */
function quietPieces(update: LiveUpdate, state: LiveState): Piece[] {
  const R = state.red;
  const B = state.blue;
  const line = update.line;
  const gapNow = state.score.red - state.score.blue;
  const left = Math.max(0, state.lastTurn - state.turn);

  const stories: string[] = [];
  if (state.stalled)
    stories.push(
      `${nameOf(state, state.stalled.side)} has not added a square in ${state.stalled.turns} turns.`,
    );
  if (state.momentum.red !== 0 || state.momentum.blue !== 0)
    stories.push(
      `Over the last ${TREND_TURNS} turns, ${R} gained ${state.momentum.red} and ${B} gained ${state.momentum.blue}.`,
    );
  if (state.longestLead)
    stories.push(
      `${nameOf(state, state.longestLead.side)} has held the longest lead so far, ${state.longestLead.turns} turns.`,
    );
  if (state.biggestSwing)
    stories.push(
      `The biggest swing so far was ${squares(state.biggestSwing.amount)} for ${nameOf(state, state.biggestSwing.side)}, back at turn ${state.biggestSwing.turn}.`,
    );
  stories.push(
    state.leadChanges > 0
      ? `The lead has changed hands ${times(state.leadChanges)} so far.`
      : `The lead has not changed hands yet.`,
  );
  if (state.leader && gapNow !== 0)
    stories.push(
      `${nameOf(state, state.leader)} leads by ${Math.abs(gapNow)} squares.`,
    );
  stories.push(
    `${state.painted} percent of the open board is painted, with ${left} turns to go.`,
  );

  const story = stories[line % stories.length];
  return [
    {
      required: true,
      text: rotate(
        line,
        [
          `Quiet stretch between ${R} and ${B}.`,
          `Nothing big from ${R} or ${B} this time.`,
          `Breathing room for ${R} and ${B} here.`,
        ],
        [
          `Meanwhile, no big move from ${R} or ${B}.`,
          `Slow patch for ${R} and ${B}.`,
          `No fireworks from ${R} or ${B} just now.`,
        ],
      ),
    },
    { required: true, text: story },
    // Skip the extra when the story already says how many turns are left.
    ...(story.includes("turns to go")
      ? []
      : [{ text: `${left} turns to go.` }]),
  ];
}

/** The game just started: "the game is on", then what has happened so far. */
function startPieces(update: LiveUpdate, state: LiveState): Piece[] {
  const R = state.red;
  const B = state.blue;
  return [
    {
      required: true,
      text: rotate(
        update.line,
        [
          `The game is on, ${R} against ${B}.`,
          `Nothing is settled yet, ${R} against ${B}, and the game is on.`,
        ],
        [
          `And we are underway, ${R} against ${B}.`,
          `So the game is on between ${R} and ${B}.`,
        ],
      ),
    },
    ...(eventPieces(update, state) ?? [
      { text: `${Math.max(0, state.lastTurn - state.turn)} turns to go.` },
    ]),
  ];
}

/** Who won, from the official result. Only used by "final" and "postgame". */
function winnerSides(state: LiveState) {
  const winner = state.result?.winner;
  return winner === "red" || winner === "blue"
    ? { W: nameOf(state, winner), L: nameOf(state, otherSide(winner)) }
    : null;
}

function finalPieces(update: LiveUpdate, state: LiveState): Piece[] {
  const R = state.red;
  const B = state.blue;
  const w = winnerSides(state);
  const draw = state.result?.winner === "draw";
  const opener = w
    ? rotate(
        update.line,
        [
          `Game over! ${w.W} beats ${w.L}.`,
          `The game is over, and ${w.W} wins against ${w.L}.`,
        ],
        [
          `And that is it, ${w.W} wins and ${w.L} falls short.`,
          `So it is over, with ${w.W} beating ${w.L}.`,
        ],
      )
    : rotate(
        update.line,
        [
          `Game over, ${R} and ${B} ${draw ? "finish level" : "are done"}.`,
          `The game is over between ${R} and ${B}${draw ? ", level" : ""}.`,
        ],
        [
          `And that is it, ${R} and ${B} ${draw ? "finish level" : "are done"}.`,
          `So it is over for ${R} and ${B}${draw ? ", level" : ""}.`,
        ],
      );
  return [
    { required: true, text: opener },
    ...(eventPieces(update, state) ?? []),
  ];
}

function postgamePieces(update: LiveUpdate, state: LiveState): Piece[] {
  const R = state.red;
  const B = state.blue;
  const w = winnerSides(state);
  const opener = w
    ? rotate(
        update.line,
        [
          `Wrapping up, ${w.W} wins against ${w.L}.`,
          `Here is the result, ${w.W} beats ${w.L}.`,
        ],
        [
          `So that is the result, ${w.W} wins against ${w.L}.`,
          `That is the full picture, ${w.W} beats ${w.L}.`,
        ],
      )
    : rotate(
        update.line,
        [
          `Wrapping up, ${R} and ${B} are done.`,
          `Here is the result for ${R} and ${B}, it is over.`,
        ],
        [
          `So that is the game, ${R} against ${B}, over.`,
          `That is the full picture for ${R} and ${B}, it is over.`,
        ],
      );
  const how =
    state.leadChanges > 0
      ? `The lead changed hands ${times(state.leadChanges)}.`
      : state.biggestSwing
        ? `The biggest swing was ${squares(state.biggestSwing.amount)} for ${nameOf(state, state.biggestSwing.side)}.`
        : state.longestLead
          ? `${nameOf(state, state.longestLead.side)} held the longest lead, ${state.longestLead.turns} turns.`
          : `${state.painted} percent of the open board ended up painted.`;
  const pieces: Piece[] = [
    { required: true, text: opener },
    { required: true, text: how },
  ];
  if (state.leadChanges > 0 && state.biggestSwing)
    pieces.push({
      text: `The biggest swing was ${squares(state.biggestSwing.amount)} for ${nameOf(state, state.biggestSwing.side)}.`,
    });
  return pieces;
}

/**
 * One short update about `update`, in plain English, starting with its
 * energy tag. Uses only `update` and `state` (what has happened so far).
 */
export function describeUpdate(update: LiveUpdate, state: LiveState): string {
  let pieces: Piece[];
  switch (update.kind) {
    case "pregame":
      pieces = pregamePieces(update, state);
      break;
    case "start":
      pieces = startPieces(update, state);
      break;
    case "final":
      pieces = finalPieces(update, state);
      break;
    case "postgame":
      pieces = postgamePieces(update, state);
      break;
    default:
      pieces = eventPieces(update, state) ?? quietPieces(update, state);
  }
  // A swing is always told, whatever the kind of update.
  if (
    update.swing &&
    !pieces.some((p) => p.text.includes(String(update.swing!.amount)))
  )
    pieces.splice(1, 0, {
      required: true,
      text: `${nameOf(state, update.swing.side)} moved the gap ${squares(update.swing.amount)} in a few turns.`,
    });
  if (update.showScore) pieces.push(scorePiece(update, state));
  return assemble(update, state, pieces);
}
