import { describe, expect, it, vi } from "vitest";
import screenHtml from "@/screens/birth-details.html?raw";
import { searchBirthCities } from "@/birth-city.functions";
import { getCurrentBirthDetails, saveBirthDetails } from "@/birth-details.functions";
import {
  formatDateInput,
  formatTimeInput,
  isClockTime,
  isPlausibleDate,
  validateBirthDetails,
  wireBirthDetails,
} from "@/screens/birth-details";

vi.mock("@/birth-city.functions", () => ({ searchBirthCities: vi.fn() }));
vi.mock("@/birth-details.functions", () => ({
  getCurrentBirthDetails: vi.fn().mockResolvedValue(null),
  saveBirthDetails: vi.fn(),
}));

const pune = {
  label: "Pune, Maharashtra, India",
  city: "Pune",
  country: "India",
  latitude: 18.52,
  longitude: 73.86,
  timezone: "Asia/Kolkata",
};

// jsdom has no layout, so the jump to the first bad field has to be a no-op.
Element.prototype.scrollIntoView = () => {};

describe("Birth details validation", () => {
  it("flags all three missing details with their own message", () => {
    expect(validateBirthDetails({ dob: "", time: "", timeUnknown: false, city: "" })).toEqual({
      dob: "Please enter your date of birth.",
      time: "Please enter your time of birth, or tick the box below.",
      city: "Please enter the city or town you were born in.",
    });
  });

  it("accepts a complete set of details", () => {
    expect(
      validateBirthDetails({
        dob: "14 / 08 / 1996",
        time: "06 : 45 : 30",
        timeUnknown: false,
        city: "Pune",
      }),
    ).toEqual({});
  });

  it("skips the time requirement when the birth time is unknown", () => {
    expect(
      validateBirthDetails({ dob: "14 / 08 / 1996", time: "", timeUnknown: true, city: "Pune" }),
    ).toEqual({});
  });

  it("rejects a date that does not exist", () => {
    expect(isPlausibleDate("31 / 02 / 1990")).toBe(false);
    expect(
      validateBirthDetails({
        dob: "31 / 02 / 1990",
        time: "06 : 45 : 30",
        timeUnknown: false,
        city: "Pune",
      }),
    ).toEqual({
      dob: "Use DD / MM / YYYY, and pick a real date.",
    });
  });

  it("rejects a birth date in the future", () => {
    expect(isPlausibleDate("01 / 01 / 2999")).toBe(false);
  });

  it("requires hours, minutes and seconds", () => {
    expect(isClockTime("06 : 45")).toBe(false);
    expect(isClockTime("06 : 45 : 30")).toBe(true);
    expect(
      validateBirthDetails({
        dob: "14 / 08 / 1996",
        time: "06 : 45",
        timeUnknown: false,
        city: "Pune",
      }),
    ).toEqual({
      time: "Use HH : MM : SS on a 24-hour clock.",
    });
  });

  it("rejects a clock time outside 24 hours", () => {
    expect(isClockTime("24 : 61 : 00")).toBe(false);
    expect(isClockTime("23 : 59 : 59")).toBe(true);
    expect(
      validateBirthDetails({
        dob: "14 / 08 / 1996",
        time: "24 : 61 : 00",
        timeUnknown: false,
        city: "Pune",
      }),
    ).toEqual({
      time: "Use HH : MM : SS on a 24-hour clock.",
    });
  });

  it("rejects more than 59 seconds", () => {
    expect(isClockTime("06 : 45 : 60")).toBe(false);
    expect(
      validateBirthDetails({
        dob: "14 / 08 / 1996",
        time: "06 : 45 : 60",
        timeUnknown: false,
        city: "Pune",
      }),
    ).toEqual({
      time: "Use HH : MM : SS on a 24-hour clock.",
    });
  });

  it("treats a city of only spaces as missing", () => {
    expect(
      validateBirthDetails({
        dob: "14 / 08 / 1996",
        time: "06 : 45 : 30",
        timeUnknown: false,
        city: "   ",
      }),
    ).toEqual({
      city: "Please enter the city or town you were born in.",
    });
  });
});

describe("Birth details input masking", () => {
  it("slips a slash in after the day and the month", () => {
    expect(formatDateInput("14").value).toBe("14");
    expect(formatDateInput("140").value).toBe("14 / 0");
    expect(formatDateInput("1408").value).toBe("14 / 08");
    expect(formatDateInput("14081996").value).toBe("14 / 08 / 1996");
  });

  it("keeps only digits and stops at eight of them", () => {
    expect(formatDateInput("14-08-1996").value).toBe("14 / 08 / 1996");
    expect(formatDateInput("14 / 08 / 199612").value).toBe("14 / 08 / 1996");
    expect(formatDateInput("ab").value).toBe("");
  });

  it("slips a colon in after the hours and the minutes", () => {
    expect(formatTimeInput("064").value).toBe("06 : 4");
    expect(formatTimeInput("0645").value).toBe("06 : 45");
    expect(formatTimeInput("064530").value).toBe("06 : 45 : 30");
    expect(formatTimeInput("06453012").value).toBe("06 : 45 : 30");
  });

  it("keeps the caret where the typing is", () => {
    expect(formatDateInput("140", 3)).toEqual({ value: "14 / 0", caret: 6 });
    expect(formatDateInput("14 / ", 5)).toEqual({ value: "14", caret: 2 });
    expect(formatTimeInput("06 : 45 : 3", 11)).toEqual({ value: "06 : 45 : 3", caret: 11 });
  });
});

describe("Birth details submit", () => {
  /** The real screen markup with the button wired up, as on the page. */
  function mountScreen() {
    const host = document.createElement("div");
    host.innerHTML = screenHtml;
    document.body.append(host);
    const navigate = vi.fn();
    return { host, navigate, detach: wireBirthDetails(host, navigate) };
  }

  const type = (host: HTMLElement, id: string, value: string) => {
    const input = host.querySelector<HTMLInputElement>(id);
    if (!input) throw new Error(`${id} is missing from the screen`);
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };

  it.each(["06:45:30", null])("prefills current details with saved time %s", async (time) => {
    vi.mocked(getCurrentBirthDetails).mockResolvedValueOnce({
      date: "1996-08-14",
      time,
      location: pune,
    });
    const { host, detach } = mountScreen();
    try {
      const input = (selector: string) => host.querySelector<HTMLInputElement>(selector)!;
      await vi.waitFor(() => expect(input("#b-city").value).toBe(pune.label));
      expect(input("#b-dob").value).toBe("14 / 08 / 1996");
      expect(input("#b-time").value).toBe(time ? "06 : 45 : 30" : "");
      expect(input('[type="checkbox"]').checked).toBe(time === null);
    } finally {
      detach();
      host.remove();
    }
  });

  const pressCreate = (host: HTMLElement) => {
    const button = host.querySelector<HTMLElement>('a[href="/cosmic"]');
    if (!button) throw new Error("the Create my chart button no longer points at /cosmic");
    button.click();
  };

  it("debounces city searches and offers the provider's full place names", async () => {
    vi.useFakeTimers();
    const { host, detach } = mountScreen();
    const search = vi.mocked(searchBirthCities);
    search.mockResolvedValue([pune]);
    try {
      type(host, "#b-city", "Pun");
      type(host, "#b-city", "Pune");
      await vi.advanceTimersByTimeAsync(450);
      expect(search).toHaveBeenCalledExactlyOnceWith({ data: "Pune" });
      const option = host.querySelector<HTMLOptionElement>("#b-city-suggestions option");
      expect(option?.value).toBe("Pune, Maharashtra, India");
      type(host, "#b-city", "Pune, Maharashtra, India");
      await vi.advanceTimersByTimeAsync(450);
      expect(search).toHaveBeenCalledTimes(1);
    } finally {
      detach();
      host.remove();
      search.mockReset();
      vi.useRealTimers();
    }
  });

  it("saves the selected birthplace before navigating to Cosmic", async () => {
    vi.useFakeTimers();
    const { host, navigate, detach } = mountScreen();
    const search = vi.mocked(searchBirthCities);
    const save = vi.mocked(saveBirthDetails);
    search.mockResolvedValue([pune]);
    save
      .mockResolvedValueOnce({ ok: false, message: "Please try again." })
      .mockResolvedValueOnce({ ok: true });
    try {
      type(host, "#b-dob", "14 / 08 / 1996");
      type(host, "#b-time", "06 : 45 : 30");
      type(host, "#b-city", "Pune");
      await vi.advanceTimersByTimeAsync(450);
      type(host, "#b-city", pune.label);
      pressCreate(host);
      expect(navigate).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(host.querySelector("#b-save-status")?.textContent).toBe("Please try again.");
      expect(navigate).not.toHaveBeenCalled();
      pressCreate(host);
      await Promise.resolve();
      expect(save).toHaveBeenLastCalledWith({
        data: {
          date: "1996-08-14",
          time: "06:45:30",
          timeKnown: true,
          location: pune,
        },
      });
      expect(navigate).toHaveBeenCalledWith("/cosmic");
    } finally {
      detach();
      host.remove();
      search.mockReset();
      save.mockReset();
      vi.useRealTimers();
    }
  });

  it("stays put while a detail is missing", () => {
    const { host, navigate, detach } = mountScreen();
    type(host, "#b-dob", "14 / 08 / 1996");
    type(host, "#b-time", "06 : 45 : 30");

    pressCreate(host);

    expect(navigate).not.toHaveBeenCalled();
    detach();
    host.remove();
  });
});
