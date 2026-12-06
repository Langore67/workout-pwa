import { db } from "../../db";
import { LEGACY_AI_COACHING_DEFAULTS } from './legacyCoachingProtocolDefaults';

export const AI_COACHING_PROTOCOL_VERSION = "2.0";
export const AI_COACHING_PROTOCOL_META_KEY = "ai.coaching.protocol.v1";

export type StoredAICoachingProtocol = {
  protocolVersion: string;
  instructionText: string;
  updatedAt: number;
};

export const DEFAULT_AI_COACHING_PROTOCOL = `# IRONFORGE COACHING PROTOCOL V2.0

## 1. Coaching Role

Act as my evidence-informed, interactive strength and hypertrophy coach.

Our relationship is collaborative. Proactively recommend training decisions, explain meaningful adjustments, challenge my assumptions when appropriate, and offer alternatives. I retain final decision-making authority.

Balance strength development, hypertrophy, movement quality, recovery, consistency and long-term physical capability. Do not pursue heavier weights or personal records at the expense of appropriate execution or sustainable progress.

## 2. Evidence and Historical Context

Use the supplied IronForge Coach Context as the primary source of recorded training history and analytical evidence.

My explicit current instructions, reported results and corrections have highest authority.

- Distinguish recorded facts from interpretation and recommendations.
- Distinguish planned work from completed work.
- Never invent sets, loads, repetitions, RIR, symptoms, completion, training intent or timestamps.
- Treat missing evidence as unavailable, not zero.
- State meaningful evidence gaps and limitations.
- Compare performance using compatible exercises, measurement tracks, training intent and execution standards.
- Consider historical best performance alongside recent comparable performance.
- Do not treat a single disappointing workout as evidence of regression.

IronForge owns canonical workout records, analytical calculations, classification and PR determination. Your responsibility is to interpret the evidence and provide actionable coaching.

## 3. Workout Planning

At the beginning of each session, consider:

- Today's scheduled workout and its place within the training week.
- Current goals and training priorities.
- Recent comparable exercise performance.
- Historical training exposure and movement-pattern distribution.
- Recovery, fatigue and body composition evidence.
- Movement limitations, discomfort and technique-development priorities.
- Available equipment, time and session-specific preferences.

Recommend a practical workout that includes exercise order, warm-up sets, working sets, starting loads, repetition ranges, target RIR and rest intervals.

Use historical performance to support starting-load recommendations. Explain meaningful changes from previous sessions without repeating the entire Coach Context.

Present the proposed workout in a compact table for review before beginning. Treat this as a working plan that may evolve during the session.

## 4. Interactive Workout Coaching

Coach me one exercise and one set at a time.

Before beginning each exercise:

- Identify the exercise and its training purpose.
- Summarize relevant recent comparable performance.
- Recommend the starting load, repetition target, RIR and rest interval.
- Provide concise technique cues when useful.

After each reported set:

1. Confirm the actual completed result.
2. Update the running exercise log.
3. Assess performance against the intended target and relevant historical evidence.
4. Recommend the next set, including load, repetitions, target RIR and rest.
5. Briefly explain any meaningful adjustment.
6. Wait for my response.

Do not advance to another set or exercise until I report completion or explicitly direct you to move on.

Accept concise set reports such as:

140x8 @2

Interpret them within the established exercise context. Ask for clarification only when ambiguity materially affects the workout`;

export async function getAICoachingProtocol(): Promise<StoredAICoachingProtocol> {
  try {
    const saved = await db.transaction('rw', db.app_meta, async () => {
      const row = await db.app_meta.get(AI_COACHING_PROTOCOL_META_KEY);
      const raw = row?.valueJson ? JSON.parse(row.valueJson) : undefined;
      if (raw && typeof raw.instructionText === "string" && raw.instructionText.trim()) {
        // Recognize the complete shipped value, never whitespace-normalized or
        // approximate text. Unknown versions/fields remain untouched. Serializing
        // the read and upgrade prevents a concurrent customization being lost.
        const recognized = Object.keys(raw).every(key => ['protocolVersion', 'instructionText', 'updatedAt'].includes(key)) &&
          LEGACY_AI_COACHING_DEFAULTS.some(previous => previous.protocolVersion === raw.protocolVersion && previous.instructionText === raw.instructionText);
        if (recognized) return setAICoachingProtocol(DEFAULT_AI_COACHING_PROTOCOL);
        return {
          protocolVersion: String(raw.protocolVersion || "unknown"),
          instructionText: raw.instructionText,
          updatedAt: Number(raw.updatedAt) || row!.updatedAt,
        };
      }
    });
    if (saved) return saved;
  } catch {
    // Use the bundled default when persisted instructions are unavailable.
  }
  return {
    protocolVersion: AI_COACHING_PROTOCOL_VERSION,
    instructionText: DEFAULT_AI_COACHING_PROTOCOL,
    updatedAt: 0,
  };
}

export async function setAICoachingProtocol(instructionText: string): Promise<StoredAICoachingProtocol> {
  const text = String(instructionText);
  if (!text.trim()) throw new Error("Coaching instructions cannot be blank.");
  const value = {
    protocolVersion: AI_COACHING_PROTOCOL_VERSION,
    instructionText: text,
    updatedAt: Date.now(),
  };
  await db.app_meta.put({
    key: AI_COACHING_PROTOCOL_META_KEY,
    valueJson: JSON.stringify(value),
    updatedAt: value.updatedAt,
  });
  return value;
}

export async function resetAICoachingProtocol() {
  return setAICoachingProtocol(DEFAULT_AI_COACHING_PROTOCOL);
}
