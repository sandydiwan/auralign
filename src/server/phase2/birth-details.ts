import { AppError } from "./errors";

export type BirthDateTimeInput = {
  date: string;
  time: string | null;
  timeKnown: boolean;
  timezone: string;
  /** Required when the local wall time occurs twice at a DST transition. */
  disambiguation?: "earlier" | "later";
};

export type ValidatedBirthDateTime = {
  date: string;
  time: string;
  timeKnown: boolean;
  timezone: string;
  utcOffsetMinutes: number;
};

const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const timePattern = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

function wallTimeParts(date: string, time: string) {
  const dateMatch = datePattern.exec(date);
  const timeMatch = timePattern.exec(time);
  if (!dateMatch || !timeMatch)
    throw new AppError("validation_error", "Enter a valid birth date and time.");
  const [, yearText, monthText, dayText] = dateMatch;
  const [, hourText, minuteText, secondText = "0"] = timeMatch;
  const parts = [
    Number(yearText),
    Number(monthText),
    Number(dayText),
    Number(hourText),
    Number(minuteText),
    Number(secondText),
  ];
  const [year, month, day, hour, minute, second] = parts;
  const check = new Date(Date.UTC(year!, month! - 1, day!, hour!, minute!, second!));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month! - 1 ||
    check.getUTCDate() !== day ||
    hour! > 23 ||
    minute! > 59 ||
    second! > 59
  ) {
    throw new AppError("validation_error", "Enter a valid birth date and time.");
  }
  return { year: year!, month: month!, day: day!, hour: hour!, minute: minute!, second: second! };
}

function zonedParts(epochMs: number, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(epochMs);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(value["year"]),
    month: Number(value["month"]),
    day: Number(value["day"]),
    hour: Number(value["hour"]),
    minute: Number(value["minute"]),
    second: Number(value["second"]),
  };
}

export function validateBirthDateTime(input: BirthDateTimeInput): ValidatedBirthDateTime {
  let timezone: string;
  try {
    timezone = new Intl.DateTimeFormat("en", { timeZone: input.timezone }).resolvedOptions()
      .timeZone;
  } catch {
    throw new AppError("validation_error", "Choose a valid time zone.");
  }

  const dateTime = wallTimeParts(input.date, input.timeKnown ? (input.time ?? "") : "12:00:00");
  const date = `${String(dateTime.year).padStart(4, "0")}-${String(dateTime.month).padStart(2, "0")}-${String(dateTime.day).padStart(2, "0")}`;
  const time = `${String(dateTime.hour).padStart(2, "0")}:${String(dateTime.minute).padStart(2, "0")}:${String(dateTime.second).padStart(2, "0")}`;
  const nominalUtcMs = Date.UTC(
    dateTime.year,
    dateTime.month - 1,
    dateTime.day,
    dateTime.hour,
    dateTime.minute,
    dateTime.second,
  );
  const offsets = new Set<number>();
  for (let hours = -36; hours <= 36; hours += 3) {
    const parts = zonedParts(nominalUtcMs + hours * 3_600_000, timezone);
    offsets.add(
      (Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) -
        (nominalUtcMs + hours * 3_600_000)) /
        60_000,
    );
  }
  const candidates = [...offsets]
    .map((offset) => ({ offset, epoch: nominalUtcMs - offset * 60_000 }))
    .filter(({ epoch }) => {
      const p = zonedParts(epoch, timezone);
      return (
        p.year === dateTime.year &&
        p.month === dateTime.month &&
        p.day === dateTime.day &&
        p.hour === dateTime.hour &&
        p.minute === dateTime.minute &&
        p.second === dateTime.second
      );
    })
    .sort((a, b) => a.epoch - b.epoch);

  if (candidates.length === 0)
    throw new AppError(
      "validation_error",
      "That local birth time does not exist because of a clock change.",
    );
  if (candidates.length > 1 && !input.disambiguation) {
    throw new AppError(
      "validation_error",
      "That local birth time occurs twice. Choose the earlier or later occurrence.",
    );
  }
  const selected =
    candidates.length === 1 || input.disambiguation === "earlier"
      ? candidates[0]!
      : candidates[candidates.length - 1]!;
  return { date, time, timeKnown: input.timeKnown, timezone, utcOffsetMinutes: selected.offset };
}
