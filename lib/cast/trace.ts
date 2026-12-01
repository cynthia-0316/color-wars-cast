// Module 6, Step 4: send each commentator line to Langfuse, so you can see
// what the commentator costs. The app calls traceLine() on the server after
// every line, with its tokens, cost and timing in `line`, and sends (flushes)
// to Langfuse after it.
//
// In Langfuse words: one broadcast is one TRACE (with its own session id),
// and each commentator line is one GENERATION (one model call) inside it.
// The rules are in specs/module-6/spec.md, section 3.
import { propagateAttributes, startObservation } from "@langfuse/tracing";
import { isLangfuseConfigured, traceParent } from "@/lib/ai/langfuse";
import type { TracedLine } from "@/lib/live/report";

export async function traceLine(line: TracedLine): Promise<void> {
  // No keys: send nothing.
  if (!isLangfuseConfigured()) return;

  try {
    // Every line of one broadcast gets the same trace.
    const parentSpanContext = await traceParent(line.broadcastId);

    propagateAttributes(
      { sessionId: line.broadcastId, traceName: "broadcast" },
      () => {
        const generation = startObservation(
          "commentary-line",
          {
            model: line.model,
            // What the commentator was told, and what it said.
            input: line.update,
            output: line.transcript,
            // First audio: Langfuse shows startTime -> this as the latency.
            ...(line.firstAudioAt
              ? { completionStartTime: new Date(line.firstAudioAt) }
              : {}),
            usageDetails: { ...line.tokens },
            costDetails: { ...line.cost },
            metadata: {
              gameId: line.gameId,
              line: line.line,
              energy: line.energy,
              persona: line.persona,
              voice: line.voice,
              latencyMs: line.latencyMs,
              audioSeconds: line.audioSeconds,
            },
          },
          {
            asType: "generation",
            startTime: new Date(line.sentAt),
            parentSpanContext,
          },
        );
        generation.end(new Date(line.endedAt));
      },
    );
  } catch (error) {
    // Tracing must never stop the commentator.
    console.warn(
      "[langfuse] could not trace the line:",
      error instanceof Error ? error.message : error,
    );
  }
}
