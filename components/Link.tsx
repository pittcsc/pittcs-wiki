import NextLink from "next/link"
import type { ComponentProps } from "react"

/**
 * next/link without prefetching.
 *
 * Every page here is rendered on demand, so by default each link in view costs
 * a server render yet only returns the router tree. Prefetching whole pages on
 * hover is no better: Next reuses them for five minutes, so a tab left open
 * across a deploy would show the old page.
 */
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink {...props} prefetch={false} />
}
