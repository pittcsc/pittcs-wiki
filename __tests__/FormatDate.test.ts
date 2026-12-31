import { formatDate } from "@/utils/format-date"

describe("formatDate", () => {
  it("matches toLocaleDateString in en-US", () => {
    const dates = ["2024-02-29", "2023-11-28T19:56:49.000Z", "not a date"]
    for (let month = 1; month <= 12; month++)
      dates.push(`2025-${String(month).padStart(2, "0")}-01T03:30:00.000Z`)

    for (const date of dates)
      for (const month of ["long", "short"] as const)
        expect(formatDate(date, month)).toBe(
          new Date(date).toLocaleDateString("en-US", {
            year: "numeric",
            month,
            day: "numeric",
          })
        )
  })
})
