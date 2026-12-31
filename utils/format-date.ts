const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]

/**
 * "January 5, 2025", or "Jan 5, 2025" with a short month. Same text as
 * toLocaleDateString("en-US"), whose first call in a process loads the locale
 * data and so held up the first page a new server instance rendered.
 */
export function formatDate(
  dateString: string,
  month: "long" | "short" = "long"
): string {
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return "Invalid Date"
  const name = MONTHS[date.getMonth()]
  return `${month === "short" ? name.slice(0, 3) : name} ${date.getDate()}, ${date.getFullYear()}`
}
