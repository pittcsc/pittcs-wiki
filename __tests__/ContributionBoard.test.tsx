import { render, screen } from "@testing-library/react"
import ContributionBoard from "@/app/guides/skills/csc-dev-lab/first-contributions/ContributionBoard"

jest.mock("@/data/first-contribution-nominations.json", () => [
  {
    repository: "pittcs-wiki",
    number: 901,
    title: "Nomination with unavailable status",
    expectedResult: "Working documentation",
    setup: "Read the contribution guide.",
    contact: "example",
    nominationUrl: "https://github.com/pittcsc/pittcs-wiki/issues/901",
  },
  {
    repository: "pittcs-wiki",
    number: 902,
    title: "Nomination with closed issue",
    expectedResult: "Updated instructions",
    setup: "Read the project README.",
    contact: "example",
    nominationUrl: "https://github.com/pittcsc/pittcs-wiki/issues/902",
  },
])

test("keeps confirmed nominations when a GitHub status check fails", async () => {
  const originalFetch = global.fetch
  global.fetch = jest.fn(async (url: string) => ({
    ok: !url.endsWith("/901"),
    json: async () => ({
      state: url.endsWith("/902") ? "closed" : "open",
      assignees: [],
    }),
  }))

  try {
    render(<ContributionBoard />)

    expect(
      await screen.findByText("Pitt CS Wiki · #901 · GitHub status unavailable")
    ).toBeInTheDocument()
    expect(screen.getByText("Nomination with unavailable status")).toBeVisible()
    expect(
      screen.queryByText("Nomination with closed issue")
    ).not.toBeInTheDocument()
  } finally {
    global.fetch = originalFetch
  }
})
