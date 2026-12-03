/** Existing Paste Workout unit conversions, shared without changing V1 behavior. */
export function durationToSeconds(valueRaw: string, unitRaw: string): number | undefined {
  const value = Number(valueRaw);
  if (!Number.isFinite(value)) return undefined;

  const unit = unitRaw.toLowerCase();

  if (["s", "sec", "secs", "second", "seconds"].includes(unit)) {
    return Math.round(value);
  }

  if (["min", "mins", "minute", "minutes"].includes(unit)) {
    return Math.round(value * 60);
  }

  if (["hr", "hrs", "hour", "hours"].includes(unit)) {
    return Math.round(value * 3600);
  }

  return undefined;
}

export function clockDurationToSeconds(valueRaw: string): number | undefined {
  const parts = String(valueRaw ?? "")
    .trim()
    .split(":")
    .map((part) => Number(part));
  if (parts.length !== 2 && parts.length !== 3) return undefined;
  if (parts.some((part) => !Number.isFinite(part))) return undefined;

  const [hours, minutes, seconds] = parts.length === 3 ? parts : [0, parts[0], parts[1]];
  if (minutes < 0 || seconds < 0 || minutes > 59 || seconds > 59) return undefined;
  if (hours < 0) return undefined;
  return Math.round(hours * 3600 + minutes * 60 + seconds);
}

export function durationTokenToSeconds(valueRaw: string): number | undefined {
  const text = String(valueRaw ?? "").trim();
  if (!text) return undefined;

  if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(text)) {
    return clockDurationToSeconds(text);
  }

  const match = text.match(/^(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|min|mins|minute|minutes|hr|hrs|hour|hours)$/i);
  if (!match) return undefined;
  return durationToSeconds(match[1], match[2]);
}

export function distanceToMeters(valueRaw: string, unitRaw: string): number | undefined {
  const value = Number(valueRaw);
  if (!Number.isFinite(value) || value <= 0) return undefined;

  const unit = unitRaw.toLowerCase();
  if (["mi", "mile", "miles"].includes(unit)) return value * 1609.344;
  if (["km", "kilometer", "kilometers"].includes(unit)) return value * 1000;
  if (["m", "meter", "meters"].includes(unit)) return value;
  return undefined;
}
