// On which days something is allowed ("Wednesday", "Friday to Sunday", "12-24 to 12-26", ...). Pure functions without
// imports, so they can be tested without Reddit (see test/schedule.test.ts).

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

// A calendar date somewhere on Earth
interface Day { weekday: number, year: number, month: number, day: number }
type DayMatcher = (day: Day) => boolean;

export interface Days {
    label: string;          // as written in the settings, for messages
    matchers: DayMatcher[]; // empty = never allowed
}

function parseWeekday(text: string): number | undefined {
    const name = text.trim().toLowerCase();
    if (name.length < 3) return undefined;
    const index = WEEKDAYS.findIndex(day => day === name || `${day}s` === name || day.slice(0, 3) === name);
    return index === -1 ? undefined : index;
}

// "12-24" (every year) or "2026-12-24", as a number that can be compared
function parseDate(text: string): { value: number, hasYear: boolean } | undefined {
    const match = /^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})$/.exec(text.trim());
    if (!match) return undefined;
    const [year, month, day] = [Number(match[1] ?? 2000), Number(match[2]), Number(match[3])]; // 2000 is a leap year
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
    return { value: (match[1] ? year * 10000 : 0) + month * 100 + day, hasYear: match[1] !== undefined };
}

function parseDayItem(item: string): DayMatcher | undefined {
    const weekday = parseWeekday(item);
    if (weekday !== undefined) return day => day.weekday === weekday;

    const dayOfMonth = /^(\d{1,2})(?:st|nd|rd|th)$/i.exec(item);
    if (dayOfMonth) {
        const wanted = Number(dayOfMonth[1]);
        return wanted >= 1 && wanted <= 31 ? day => day.day === wanted : undefined;
    }

    const [from, to, ...rest] = item.split(/\s+to\s+|\s*–\s*|\s+-\s+|(?<=[a-z])-(?=[a-z])/i);
    if (rest.length > 0) return undefined;
    if (to !== undefined) {
        const [first, last] = [parseWeekday(from), parseWeekday(to)];
        if (first !== undefined && last !== undefined) {
            return day => first <= last ? day.weekday >= first && day.weekday <= last : day.weekday >= first || day.weekday <= last;
        }
    }

    const start = parseDate(from);
    const end = to === undefined ? start : parseDate(to);
    if (!start || !end || start.hasYear !== end.hasYear) return undefined;
    if (start.hasYear && start.value > end.value) return undefined;
    return day => {
        const value = (start.hasYear ? day.year * 10000 : 0) + day.month * 100 + day.day;
        // Without a year, a range may go over New Year ("12-20 to 01-05")
        return start.value <= end.value ? value >= start.value && value <= end.value : value >= start.value || value <= end.value;
    };
}

// Reads a list of days. Returns undefined if nothing is set, and what couldn't be understood in `invalid`.
export function parseDays(text: string): { days: Days | undefined, invalid: string[] } {
    const items = text.split(/[,\n]|\s+and\s+/i).map(item => item.trim()).filter(item => item !== "");
    const matchers: DayMatcher[] = [];
    const invalid: string[] = [];
    let never = false;
    for (const item of items) {
        if (item.toLowerCase() === "never") {
            never = true;
            continue;
        }
        const matcher = parseDayItem(item);
        if (matcher) matchers.push(matcher);
        else invalid.push(item);
    }
    const isSet = matchers.length > 0 || (never && invalid.length === 0);
    return { days: isSet ? { label: text.trim().replace(/\s*\n\s*/g, ", "), matchers } : undefined, invalid };
}

export const ANYWHERE = "anywhere";

export function isTimeZone(timeZone: string): boolean {
    if (timeZone.trim().toLowerCase() === ANYWHERE) return true;
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: timeZone.trim() });
        return timeZone.trim() !== "";
    } catch {
        return false;
    }
}

function toDay(shifted: Date): Day {
    return { weekday: shifted.getUTCDay(), year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
}

// The date in the time zone. "anywhere" gives every date it currently is somewhere on Earth: from UTC+14 (e.g. Kiribati)
// to UTC-12 (e.g. Baker Island), and in between there can be a third one.
function datesAt(time: Date, timeZone: string): Day[] {
    if (timeZone.trim().toLowerCase() === ANYWHERE || !isTimeZone(timeZone)) {
        return [14, 0, -12].map(offset => toDay(new Date(time.getTime() + offset * 60 * 60 * 1000)));
    }
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: timeZone.trim(), year: "numeric", month: "numeric", day: "numeric" }).formatToParts(time);
    const part = (type: string) => Number(parts.find(p => p.type === type)?.value);
    return [toDay(new Date(Date.UTC(part("year"), part("month") - 1, part("day"))))];
}

export function isDayAllowed(days: Days, time: Date, timeZone: string): boolean {
    return datesAt(time, timeZone).some(day => days.matchers.some(matches => matches(day)));
}

// It's enough that the post was created on an allowed day, even if the content was added by a later edit.
// It's also fine if it is an allowed day right now.
export function isContentAllowed(days: Days, createdAt: Date, now: Date, timeZone: string): boolean {
    return isDayAllowed(days, createdAt, timeZone) || isDayAllowed(days, now, timeZone);
}
