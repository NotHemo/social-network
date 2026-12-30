// Date entry helpers shared by the register form and the event composer.
//
// Native <input type="date"> / <input type="datetime-local"> render in the
// browser's locale, so they show mm/dd/yyyy for most visitors and there is
// no attribute that changes it. These masks give a fixed format instead: the
// event composer uses dd/mm/yyyy hh:mm, and the register form takes its date
// of birth as YYYY-MM-DD, exactly what the API is sent.

// Pads any group the user finished with a separator, then repacks to digits,
// so "4/5/1998" and "04051998" both land on the same value.
function digitsFrom(raw: string, twoDigitGroups: number): string {
  const groups = raw.replace(/[^\d/: ]/g, "").split(/[/: ]/);
  return groups
    .map((g, i) =>
      i < groups.length - 1 && i < twoDigitGroups && g !== ""
        ? g.slice(0, 2).padStart(2, "0")
        : g,
    )
    .join("")
    .replace(/\D/g, "");
}

// Joins only the parts that exist, so the field fills in as it is typed.
function joinParts(parts: string[], separators: string[]): string {
  let out = "";
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) break;
    out += (i > 0 ? separators[i - 1] : "") + parts[i];
  }
  return out;
}

// Year first, so the groups the user finishes early are month and day: a
// typed "-" after a single digit pads it ("1998-4-" becomes "1998-04-").
export function maskYMD(raw: string): string {
  const groups = raw.replace(/[^\d-]/g, "").split("-");
  const digits = groups
    .map((g, i) => (i > 0 && i < groups.length - 1 && g !== "" ? g.slice(0, 2).padStart(2, "0") : g))
    .join("")
    .slice(0, 8);
  return joinParts([digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)], ["-", "-"]);
}

export function maskDMYTime(raw: string): string {
  const d = digitsFrom(raw, 2).slice(0, 12);
  return joinParts(
    [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8), d.slice(8, 10), d.slice(10, 12)],
    ["/", "/", " ", ":"],
  );
}

// Comparing the parsed parts back catches rollovers: JS turns 31/02 into
// 2 March rather than rejecting it.
function realDate(yyyy: number, mm: number, dd: number, hh = 0, mi = 0): Date | null {
  const d = new Date(yyyy, mm - 1, dd, hh, mi);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== yyyy ||
    d.getMonth() + 1 !== mm ||
    d.getDate() !== dd
  ) {
    return null;
  }
  return d;
}

// The local date for strict YYYY-MM-DD text, or null when the text is not in
// that exact shape or names a day the calendar does not have (2023-02-29).
export function dateFromYMD(text: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  return realDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

// null when the text is not a complete, real local date and time. Local, not
// UTC, matching what datetime-local produced before.
export function dateFromDMYTime(text: string): Date | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/.exec(text);
  if (!m) return null;
  const [hh, mi] = [Number(m[4]), Number(m[5])];
  if (hh > 23 || mi > 59) return null;
  return realDate(Number(m[3]), Number(m[2]), Number(m[1]), hh, mi);
}
