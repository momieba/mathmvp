/** Where "Jetzt üben" goes: `direkt` keeps the practice page from sending a first-timer back to the lesson. */
export const practiceDirectPath = (slug: string) => `/app/ueben/${slug}?direkt=1`
