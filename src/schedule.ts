// When Wednesday-only content is allowed. Pure functions without imports, so they can be tested without Reddit
// (see test/schedule.test.ts).

// Is it Wednesday ANYWHERE on Earth at this time?
export function isWednesdaySomewhere(date: Date): boolean {
    const utcDay = date.getUTCDay();   // 0 = Sun, 1 = Mon, 2 = Tue, 3 = Wed, 4 = Thu, 5 = Fri, 6 = Sat
    const utcHours = date.getUTCHours();

    if (utcDay === 3) return true; // It is Wednesday in UTC
    if (utcDay === 2 && utcHours >= 10) return true; // Wednesday has started in UTC+14 (e.g., Kiribati)
    if (utcDay === 4 && utcHours < 12) return true; // Wednesday has not yet ended in UTC-12 (e.g., Baker Island)

    return false;
}

// Wednesday-only content is fine if the post was created on a Wednesday, even if the content was added by a later edit.
// It's also fine if it is Wednesday right now.
export function isWednesdayContentAllowed(createdAt: Date, now: Date): boolean {
    return isWednesdaySomewhere(createdAt) || isWednesdaySomewhere(now);
}
