import { act, renderHook, waitFor } from "@testing-library/react"
import { useSearch } from "@/hooks/useSearch"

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
const ok = { ok: true, json: async () => index }

describe("useSearch", () => {
  it("does not download the index until search is used", async () => {
    const fetchMock = jest.fn().mockResolvedValue(ok)
    global.fetch = fetchMock
    const { result } = renderHook(() => useSearch())
    expect(fetchMock).not.toHaveBeenCalled()

    await act(async () => {
      result.current.loadIndex()
      result.current.loadIndex()
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("answers a query typed before the index has arrived", async () => {
    let respond = (_: unknown) => {}
    global.fetch = jest.fn(() => new Promise((r) => (respond = r))) as any
    const { result } = renderHook(() => useSearch())

    act(() => result.current.setQuery("resume"))
    await act(() => new Promise((r) => setTimeout(r, 150)))
    expect(result.current.isLoading).toBe(true)

    await act(async () => respond(ok))
    await waitFor(() => expect(result.current.results).toHaveLength(1))
    expect(result.current.isLoading).toBe(false)
  })

  it("retries after a failed download", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {})
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValue(ok)
    const { result } = renderHook(() => useSearch())

    await act(async () => result.current.loadIndex())
    act(() => result.current.setQuery("resume"))
    await waitFor(() => expect(result.current.results).toHaveLength(1))
  })
})
