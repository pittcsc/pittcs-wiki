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

// Not toLocaleDateString("en-US"), which gives the same text: its first call in a
// process loads the locale data, holding up the first page of a new server.
export function formatDate(
  dateString: string,
  month: "long" | "short" = "long"
): string {
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return "Invalid Date"
  const name = MONTHS[date.getMonth()]
  return `${month === "short" ? name.slice(0, 3) : name} ${date.getDate()}, ${date.getFullYear()}`
}
