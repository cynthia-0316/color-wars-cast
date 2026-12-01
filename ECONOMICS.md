# Color Wars Cast: economics

All numbers below were read from my own Langfuse project through its Public API (the `commentary-line` generations) and then checked against the server logs. Cost, latency, audio seconds and input tokens matched on every line. The costs are **estimates, not Google invoices**: the app prices each token with the list prices in `lib/ai/pricing.ts`, and Langfuse records that same estimate.

## 1. What one viewer costs

Where the numbers come from: Langfuse project `color-wars-cast`, session (broadcast) ids `997b907f-14a3-490c-8f95-fb00c47304cf` (Puck) and `302c2530-8963-400b-ae3a-436e83d6cbbe` (Charon).
Game: `r01-s01` (red `Bot 4` vs blue `Bot 1`). Voice: `Puck` (the voice I chose for production; Charon is compared in section 2). Persona: `NOVA`.

| Number                                   | Value (Puck)                   | Where I found it                                                                                 |
| ---------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------ |
| Lines in the broadcast                   | 19                             | Langfuse: generations in the trace (the pre-game show, 16 play lines, the final and the wrap-up) |
| Cost per line (average)                  | $0.010122                      | Langfuse: trace cost / lines = $0.192319 / 19                                                    |
| Cost per game (one 2.5-minute broadcast) | $0.192319                      | Langfuse: the sum of the trace's `costDetails.total`                                             |
| Latency (update to first audio, average) | 978 ms (range 781 to 1,938 ms) | Langfuse: the generations' latency (`startTime` to `completionStartTime`)                        |
| Audio seconds per game                   | 150.0 s                        | Langfuse metadata `audioSeconds`                                                                 |
| Cost per viewer-hour                     | $4.57                          | Cost per game x (60 / game minutes) = $0.192319 x (60 / 2.52)                                    |

The game minutes are 151.4 seconds (2.52 minutes): from the first generation's start to the last generation's end in Langfuse. A viewer-hour here means one viewer watching games back to back, each as its own live session.

Which part costs the most: **input audio**. Of the $0.192319, input audio is about $0.1166 (60.6%), output audio $0.0464 (24.1%), input text $0.0217 (11.3%) and output text (thinking) $0.0077 (4.0%). Langfuse stores only input ($0.138304) and output ($0.054015) cost, so I split these four parts myself by multiplying the token counts (input audio 38,868; output audio 3,863; input text 28,933; thinking 1,702) by the prices in `lib/ai/pricing.ts`.

Why input audio is so big: the commentator hears its own earlier audio again as input on every line, so the context grows all game. Input tokens rise from 997 on line 1 to 6,483 on line 19, and the cost of a line rises from $0.0061 to $0.0158 (about 2.6 times). The last lines of a game cost much more than the first.

## 2. Two voices or two personas

I compared: Puck and Charon, with the same persona (NOVA), on the same game (`r01-s01`).

|                               | Option A: Puck                                                                      | Option B: Charon                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Cost per game                 | $0.192319                                                                           | $0.204218                                                                   |
| Cost per line                 | $0.010122                                                                           | $0.010211                                                                   |
| Audio seconds per game        | 150.0                                                                               | 153.2                                                                       |
| Latency (average)             | 978 ms                                                                              | 1,004 ms                                                                    |
| Which sounded better, and why | Better for NOVA: its energetic, expressive delivery fits her dramatic esports style | Better for informative commentary, but less suited to NOVA's dramatic style |

Which is cheaper? Puck, by $0.0119 per game (5.8%). Most of that is because the Charon broadcast had 20 lines and the Puck one 19: per line the two differ by only $0.000089 (0.9%), and the latency gap of 26 ms is well inside the line-to-line spread (700 to 2,000 ms). On cost and speed the two voices are effectively the same.

Which is better, and is the better one worth its cost? For this product I prefer Puck. Its energetic, expressive delivery fits NOVA's dramatic esports broadcasting style, while Charon is more suitable for informative commentary. This matches how `lib/live/config.ts` labels them ("upbeat" for Puck, "informative" for Charon). Puck is also the cheaper of the two, so the better fit costs nothing extra: it is worth its cost, and it is my production voice. This comparison has **only one completed run per voice**, so even the small cost gap could be run-to-run noise, and the costs are estimates, not invoices.

## 3. My price

Model: **per viewer, freemium, paid per game.** Basic replays (the board with no AI audio) are free. Premium AI commentary costs $0.49 per broadcast (one game).

|                                       | Value                                                 |
| ------------------------------------- | ----------------------------------------------------- |
| Price                                 | $0.49 per broadcast (one game with NOVA's commentary) |
| Cost to serve that unit               | $0.192319 (Puck, Langfuse)                            |
| Gross margin = (price - cost) / price | 60.8%                                                 |

How I worked out the cost of one unit: one premium broadcast is one live session for one game, and its cost is the trace total from Langfuse, $0.192319. So the margin is ($0.49 - $0.192319) / $0.49 = 60.8%. (With Charon it would be ($0.49 - $0.204218) / $0.49 = 58.3%.) For comparison, a viewer who bought games back to back for an hour would pay about 23.8 x $0.49 = $11.65 against a cost of about $4.57. This margin is before payment fees, and I have not measured the hosting cost of the free replays; they use no AI model, so their model cost is zero.

Why a customer would pay this price: it is cheap enough to try on a single match, and the free replay lets a viewer see the board before deciding whether commentary helps. I have not tested this with real customers.

Pricing-page copy:

> Watch the battle for free. Unlock NOVA's dramatic AI commentary and tactical insights for just $0.49 per match.

Target audience: esports fans, strategy gamers and AI enthusiasts.

## 4. One residual risk

**The real cost per broadcast could be higher than $0.192, and my margin would shrink.** Two things could cause it:

1. **Context keeps growing.** Each line re-reads everything said so far, so late lines cost about 2.6 to 2.9 times the first line. My numbers come from games of about 2.5 minutes with 19 to 20 lines. A longer game, a slower pace or more lines per game would cost more than my average suggests. If the cost per game were 20% higher ($0.2308), the margin would fall to 52.9%.
2. **Some input tokens may not be priced.** In the Puck run, 4,833 of the 72,634 input tokens (about 7%) were not tagged as text or audio, and the app's cost does not charge for them (Charon: 5,284 of 77,860). At the app's own rates that could understate a game by $0.004 (if they are text) to $0.015 (if they are audio). Even in that worst case the cost would be about $0.207 and the margin about 57.8%. I have not checked this against a real Google invoice.

What I would do about it:

- **Monitor.** Check the average cost per line and cost per trace in Langfuse every week, and compare a week of Google's real invoice with the Langfuse total. If the gap is more than a few percent, fix the price table.
- **Set cost limits.** Cap the lines per broadcast and stop the commentary (the board keeps playing) if one session's cost passes a fixed limit, for example $0.30. Add a daily limit per viewer and a budget alert on the Google project.
- **Revisit the price** if the monitored cost per game stays above about $0.30, because the margin would then be below 40%.
