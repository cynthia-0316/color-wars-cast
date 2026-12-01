// @vitest-environment node
// traceLine(): one commentator line -> one Langfuse generation. Langfuse is
// faked, so these need no keys and no network.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { traceLine } from "@/lib/cast/trace";
import type { TracedLine } from "@/lib/live/report";

type Call = {
  name: string;
  attributes: Record<string, unknown>;
  options: {
    asType?: string;
    startTime?: Date;
    parentSpanContext?: { traceId: string };
  };
  trace: Record<string, unknown>;
  endedAt?: Date;
};

const calls: Call[] = [];
let activeTrace: Record<string, unknown> = {};
let failOnStart = false;

vi.mock("@langfuse/tracing", () => ({
  createTraceId: async (seed: string) =>
    createHash("sha256").update(seed).digest("hex").slice(0, 32),
  propagateAttributes: <T>(
    attributes: Record<string, unknown>,
    fn: () => T,
  ) => {
    activeTrace = attributes;
    return fn();
  },
  startObservation: (
    name: string,
    attributes: Record<string, unknown>,
    options: Call["options"],
  ) => {
    if (failOnStart) throw new Error("Langfuse is down");
    const call: Call = { name, attributes, options, trace: activeTrace };
    calls.push(call);
    return { end: (endTime: Date) => void (call.endedAt = endTime) };
  },
}));

function line(overrides: Partial<TracedLine> = {}): TracedLine {
  return {
    broadcastId: "b-1",
    gameId: "g1",
    line: 2,
    kind: "play",
    energy: "HUGE",
    update: "[HUGE MOMENT, go wild] Ada and Bo.",
    transcript: "What a swing!",
    usage: {},
    sentAt: "2026-12-01T10:00:00.000Z",
    firstAudioAt: "2026-12-01T10:00:00.850Z",
    endedAt: "2026-12-01T10:00:06.000Z",
    latencyMs: 850,
    audioSeconds: 6,
    model: "gemini-3.8-live",
    voice: "Puck",
    persona: "NOVA",
    tokens: {
      input: 502,
      output: 190,
      total: 692,
      input_text: 302,
      input_audio: 200,
      output_text: 0,
      output_audio: 150,
      thoughts: 40,
    },
    cost: { input: 0.001, output: 0.002, total: 0.003 },
    ...overrides,
  };
}

const configure = () => {
  vi.stubEnv("LANGFUSE_PUBLIC_KEY", "pk-lf-test");
  vi.stubEnv("LANGFUSE_SECRET_KEY", "sk-lf-test");
};

beforeEach(() => {
  calls.length = 0;
  activeTrace = {};
  failOnStart = false;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("traceLine", () => {
  it("sends nothing when Langfuse has no keys", async () => {
    vi.stubEnv("LANGFUSE_PUBLIC_KEY", "");
    vi.stubEnv("LANGFUSE_SECRET_KEY", "");
    await traceLine(line());
    expect(calls).toHaveLength(0);
  });

  it("sends nothing when only one key is set", async () => {
    vi.stubEnv("LANGFUSE_PUBLIC_KEY", "pk-lf-test");
    vi.stubEnv("LANGFUSE_SECRET_KEY", "");
    await traceLine(line());
    expect(calls).toHaveLength(0);
  });

  it("makes one commentary-line generation with the model, text and times", async () => {
    configure();
    await traceLine(line());
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.name).toBe("commentary-line");
    expect(call.options.asType).toBe("generation");
    expect(call.attributes.model).toBe("gemini-3.8-live");
    expect(call.attributes.input).toBe("[HUGE MOMENT, go wild] Ada and Bo.");
    expect(call.attributes.output).toBe("What a swing!");
    expect(call.options.startTime).toEqual(
      new Date("2026-12-01T10:00:00.000Z"),
    );
    expect(call.endedAt).toEqual(new Date("2026-12-01T10:00:06.000Z"));
  });

  it("reports latency as the time from the update to the first audio", async () => {
    configure();
    await traceLine(line());
    const { attributes, options } = calls[0];
    const latency =
      (attributes.completionStartTime as Date).getTime() -
      options.startTime!.getTime();
    expect(latency).toBe(850);
    expect(attributes.metadata).toMatchObject({ latencyMs: 850 });
  });

  it("leaves out completionStartTime when no audio came", async () => {
    configure();
    await traceLine(line({ firstAudioAt: null, latencyMs: null }));
    expect(calls[0].attributes).not.toHaveProperty("completionStartTime");
    expect(calls[0].endedAt).toBeInstanceOf(Date);
  });

  it("passes the tokens and the cost in dollars as they are", async () => {
    configure();
    const traced = line();
    await traceLine(traced);
    expect(calls[0].attributes.usageDetails).toEqual(traced.tokens);
    expect(calls[0].attributes.costDetails).toEqual(traced.cost);
  });

  it("adds the metadata: game, line, energy, persona, voice and audio seconds", async () => {
    configure();
    await traceLine(line());
    expect(calls[0].attributes.metadata).toEqual({
      gameId: "g1",
      line: 2,
      energy: "HUGE",
      persona: "NOVA",
      voice: "Puck",
      latencyMs: 850,
      audioSeconds: 6,
    });
  });

  it("puts all lines of a broadcast in one trace, and a new broadcast in a new one", async () => {
    configure();
    await traceLine(line({ broadcastId: "b-1", line: 1 }));
    await traceLine(line({ broadcastId: "b-1", line: 2 }));
    await traceLine(line({ broadcastId: "b-2", line: 1 }));
    const ids = calls.map((c) => c.options.parentSpanContext?.traceId);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it("gives each broadcast its own session id and the trace name 'broadcast'", async () => {
    configure();
    await traceLine(line({ broadcastId: "b-1" }));
    await traceLine(line({ broadcastId: "b-2" }));
    expect(calls[0].trace).toEqual({
      sessionId: "b-1",
      traceName: "broadcast",
    });
    expect(calls[1].trace).toEqual({
      sessionId: "b-2",
      traceName: "broadcast",
    });
  });

  it("never throws when Langfuse fails, so the broadcast goes on", async () => {
    configure();
    failOnStart = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(traceLine(line())).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });
});
