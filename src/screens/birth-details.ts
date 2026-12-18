import { searchBirthCities } from "../birth-city.functions";
import { getCurrentBirthDetails, saveBirthDetails } from "../birth-details.functions";
import type { BirthLocation } from "../birth-location";

export type BirthDetailsValues = {
  dob: string;
  time: string;
  timeUnknown: boolean;
  city: string;
};

export type BirthDetailsField = "dob" | "time" | "city";

export type BirthDetailsErrors = Partial<Record<BirthDetailsField, string>>;

const DATE_PATTERN = /^(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})$/;
const TIME_PATTERN = /^(\d{1,2})\s*:\s*(\d{2})\s*:\s*(\d{2})$/;

/** DD / MM / YYYY, a real calendar date, not in the future, not before 1900. */
export function isPlausibleDate(value: string) {
  const match = DATE_PATTERN.exec(value.trim());
  if (!match) return false;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1900 || year > new Date().getFullYear()) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return false;
  return date.getTime() <= Date.now();
}

/** HH : MM : SS on a 24-hour clock. */
export function isClockTime(value: string) {
  const match = TIME_PATTERN.exec(value.trim());
  if (!match) return false;
  return Number(match[1]) <= 23 && Number(match[2]) <= 59 && Number(match[3]) <= 59;
}

export function validateBirthDetails(values: BirthDetailsValues): BirthDetailsErrors {
  const errors: BirthDetailsErrors = {};

  const dob = values.dob.trim();
  if (!dob) errors.dob = "Please enter your date of birth.";
  else if (!isPlausibleDate(dob)) errors.dob = "Use DD / MM / YYYY, and pick a real date.";

  if (!values.timeUnknown) {
    const time = values.time.trim();
    if (!time) errors.time = "Please enter your time of birth, or tick the box below.";
    else if (!isClockTime(time)) errors.time = "Use HH : MM : SS on a 24-hour clock.";
  }

  if (!values.city.trim()) errors.city = "Please enter the city or town you were born in.";

  return errors;
}

export type FormattedInput = { value: string; caret: number };

/** Where each separator lands: day/month/year and hour/minute/second. */
const DATE_SIZES = [2, 2, 4];
const TIME_SIZES = [2, 2, 2];
const DATE_SEP = " / ";
const TIME_SEP = " : ";

/** Caret index sitting just after the nth digit of the formatted text. */
function caretAfterDigits(formatted: string, digitCount: number) {
  if (digitCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i += 1) {
    const ch = formatted[i];
    if (!ch || !/\d/.test(ch)) continue;
    seen += 1;
    if (seen === digitCount) return i + 1;
  }
  return formatted.length;
}

/**
 * Keeps only digits, cuts them off at the field's length, and re-inserts the
 * separators. `caret` is the caret in the text as typed; it is carried over so
 * editing in the middle does not jump to the end.
 */
function groupDigits(
  raw: string,
  sizes: number[],
  sep: string,
  caret: number | null,
): FormattedInput {
  const max = sizes.reduce((total, size) => total + size, 0);
  const digits = raw.replace(/\D/g, "").slice(0, max);

  const parts: string[] = [];
  let taken = 0;
  for (const size of sizes) {
    if (taken >= digits.length) break;
    parts.push(digits.slice(taken, taken + size));
    taken += size;
  }
  const value = parts.join(sep);
  if (caret === null) return { value, caret: value.length };

  const typed = raw.slice(0, Math.max(0, Math.min(caret, raw.length))).replace(/\D/g, "").length;
  return { value, caret: caretAfterDigits(value, Math.min(typed, digits.length)) };
}

/** Turns whatever was typed into "DD / MM / YYYY". */
export function formatDateInput(raw: string, caret: number | null = null) {
  return groupDigits(raw, DATE_SIZES, DATE_SEP, caret);
}

/** Turns whatever was typed into "HH : MM : SS". */
export function formatTimeInput(raw: string, caret: number | null = null) {
  return groupDigits(raw, TIME_SIZES, TIME_SEP, caret);
}

const ERROR_IDS: Record<BirthDetailsField, string> = {
  dob: "b-dob-error",
  time: "b-time-error",
  city: "b-city-error",
};

const FIELDS = Object.keys(ERROR_IDS) as BirthDetailsField[];

const INPUT_IDS: Record<BirthDetailsField, string> = {
  dob: "#b-dob",
  time: "#b-time",
  city: "#b-city",
};

const SUBMIT_SELECTOR = 'a[href="/cosmic"]';

/** Retypes a field into its grouped shape as the user goes. */
function applyMask(
  input: HTMLInputElement,
  format: (raw: string, caret: number | null) => FormattedInput,
) {
  const caret = typeof input.selectionStart === "number" ? input.selectionStart : null;
  const next = format(input.value, caret);
  if (next.value !== input.value) input.value = next.value;
  if (caret !== null) input.setSelectionRange(next.caret, next.caret);
}

/**
 * Wires inline validation and typing masks onto the birth-details markup.
 * Every listener sits on the screen's own container rather than on the fields,
 * so the behaviour survives the markup being re-rendered underneath it.
 */
export function wireBirthDetails(root: HTMLElement, navigate: (path: string) => void) {
  const field = (name: BirthDetailsField) => root.querySelector<HTMLInputElement>(INPUT_IDS[name]);
  const unknownTime = () => root.querySelector<HTMLInputElement>('input[type="checkbox"]');
  const edited = new Set<string>();
  let cityTimer: ReturnType<typeof setTimeout> | undefined;
  let citySearch = 0;
  let locations: BirthLocation[] = [];
  let selectedLocation: BirthLocation | undefined;
  let saving = false;
  let mounted = true;

  const showCitySuggestions = (matches: BirthLocation[], message = "") => {
    locations = matches;
    const list = root.querySelector("#b-city-suggestions");
    list?.replaceChildren(
      ...matches.map(({ label }) => {
        const option = document.createElement("option");
        option.value = label;
        return option;
      }),
    );
    const status = root.querySelector<HTMLElement>("#b-city-status");
    if (status) {
      status.textContent = message;
      status.hidden = !message;
    }
  };

  const updateCitySuggestions = (input: HTMLInputElement) => {
    clearTimeout(cityTimer);
    const search = ++citySearch;
    const query = input.value.trim();
    if (selectedLocation?.label !== query) {
      selectedLocation = locations.find((location) => location.label === query);
    }
    showCitySuggestions([]);
    if (selectedLocation || query.length < 3 || query.length > 100) return;

    cityTimer = setTimeout(async () => {
      showCitySuggestions([], "Searching for cities…");
      try {
        const matches = await searchBirthCities({ data: query });
        if (search === citySearch && field("city") === input) {
          showCitySuggestions(matches, matches.length ? "" : "No matching places found.");
        }
      } catch {
        if (search === citySearch && field("city") === input) {
          showCitySuggestions([], "City suggestions are unavailable. Please try again.");
        }
      }
    }, 450);
  };

  const read = (): BirthDetailsValues => ({
    dob: field("dob")?.value ?? "",
    time: field("time")?.value ?? "",
    timeUnknown: unknownTime()?.checked ?? false,
    city: field("city")?.value ?? "",
  });

  const paint = (errors: BirthDetailsErrors) => {
    for (const name of FIELDS) {
      const box = root.querySelector<HTMLElement>(`#${ERROR_IDS[name]}`);
      const message = errors[name];
      if (box) {
        box.textContent = message ?? "";
        box.hidden = !message;
      }
      field(name)?.setAttribute("aria-invalid", message ? "true" : "false");
    }
  };

  const onInput = (event: Event) => {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      edited.add(input.id);
      if (input.id === "b-dob") applyMask(input, formatDateInput);
      else if (input.id === "b-time") applyMask(input, formatTimeInput);
      else if (input.id === "b-city") updateCitySuggestions(input);
    }
    paint({});
  };

  const onChange = (event: Event) => {
    const input = event.target;
    if (input instanceof HTMLInputElement && input.type === "checkbox") {
      edited.add("b-time");
      paint({});
    }
  };

  const onClick = async (event: MouseEvent) => {
    const target = event.target;
    const submit = target instanceof Element ? target.closest(SUBMIT_SELECTOR) : null;
    if (!submit) return;
    event.preventDefault();
    // Stop the click before the screen-wide link interceptor can navigate.
    event.stopPropagation();

    if (saving) return;
    const values = read();
    const location =
      selectedLocation ?? locations.find(({ label }) => label === values.city.trim());
    const errors = validateBirthDetails(values);
    if (!errors.city && location?.label !== values.city.trim()) {
      errors.city = "Choose your birthplace from the city suggestions.";
    }
    paint(errors);
    if (!Object.keys(errors).length && location) {
      const date = values.dob
        .split("/")
        .map((part) => part.trim().padStart(2, "0"))
        .reverse()
        .join("-");
      const time = values.timeUnknown
        ? null
        : values.time
            .split(":")
            .map((part) => part.trim().padStart(2, "0"))
            .join(":");
      const status = root.querySelector<HTMLElement>("#b-save-status");
      saving = true;
      submit.setAttribute("aria-disabled", "true");
      if (status) {
        status.hidden = false;
        status.textContent = "Saving your birth details…";
      }
      try {
        const result = await saveBirthDetails({
          data: { date, time, timeKnown: !values.timeUnknown, location },
        });
        if (!mounted) return;
        if (result.ok) {
          if (status) status.hidden = true;
          navigate("/cosmic");
        } else if (status) {
          status.textContent = result.message;
        }
      } catch {
        if (mounted && status) {
          status.textContent =
            "Birth details could not be saved. Check that you’re signed in and try again.";
        }
      } finally {
        saving = false;
        submit.removeAttribute("aria-disabled");
      }
      return;
    }
    const firstBad = FIELDS.find((name) => errors[name]);
    const bad = firstBad ? field(firstBad) : null;
    bad?.scrollIntoView({ block: "center", behavior: "smooth" });
    bad?.focus({ preventScroll: true });
  };

  root.addEventListener("input", onInput);
  root.addEventListener("change", onChange);
  root.addEventListener("click", onClick);

  async function prefill() {
    const saved = await getCurrentBirthDetails();
    if (!mounted || saving || !saved) return;
    const dob = field("dob");
    const time = field("time");
    const city = field("city");
    const unknown = unknownTime();
    if (dob && !dob.value && !edited.has(dob.id))
      dob.value = saved.date.split("-").reverse().join(DATE_SEP);
    if (time && unknown && !time.value && !edited.has(time.id)) {
      time.value = saved.time ? formatTimeInput(saved.time).value : "";
      unknown.checked = saved.time === null;
    }
    if (city && !city.value && !edited.has(city.id)) {
      selectedLocation = saved.location;
      city.value = saved.location.label;
    }
  }
  void prefill().catch(() => {
    // The form remains available for manual entry if saved details cannot be loaded.
  });

  return () => {
    mounted = false;
    clearTimeout(cityTimer);
    citySearch++;
    root.removeEventListener("input", onInput);
    root.removeEventListener("change", onChange);
    root.removeEventListener("click", onClick);
  };
}
