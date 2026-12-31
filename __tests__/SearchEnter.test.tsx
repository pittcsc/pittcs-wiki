import { act, fireEvent, render, screen } from "@testing-library/react"
import Search from "@/components/Search/Search"

const push = jest.fn()
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))

const index = {
  buildTime: "",
  results: [
    {
      id: "guide-career/resume",
      type: "guide",
      title: "Resume",
      description: "",
      href: "/guides/career/resume",
    },
  ],
}

let respond: (response: unknown) => void

/** Type a query and press Enter while the index is still downloading. */
const searchEarly = async () => {
  global.fetch = jest.fn(() => new Promise((r) => (respond = r))) as any
  render(<Search />)
  const input = screen.getByLabelText(/^Search courses/)
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: "resume" } })
  fireEvent.keyDown(input, { key: "Enter" })
  await act(() => new Promise((r) => setTimeout(r, 150)))
  expect(push).not.toHaveBeenCalled()
  return input
}
const indexArrives = () =>
  act(async () => respond({ ok: true, json: async () => index }))

beforeEach(() => push.mockClear())

it("opens the first result once it arrives if Enter was pressed early", async () => {
  await searchEarly()
  await indexArrives()
  expect(push).toHaveBeenCalledTimes(1)
  expect(push).toHaveBeenCalledWith("/guides/career/resume")
})

it("drops an early Enter if search was closed before results arrived", async () => {
  const input = await searchEarly()
  fireEvent.keyDown(input, { key: "Escape" })
  await indexArrives()
  expect(push).not.toHaveBeenCalled()
})
