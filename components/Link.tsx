"use client"

import NextLink from "next/link"
import { useState, type ComponentProps } from "react"

/**
 * next/link that prefetches on intent (hover, focus or touch) instead of for
 * every link in the viewport.
 *
 * Every page here is rendered on demand, so each viewport prefetch costs a
 * server render yet only returns the router tree; the click still has to fetch
 * the page. Waiting for intent makes one request, for the page itself.
 */
export default function Link({
  onMouseEnter,
  onTouchStart,
  onFocus,
  ...props
}: ComponentProps<typeof NextLink>) {
  const [hasIntent, setHasIntent] = useState(false)

  return (
    <NextLink
      {...props}
      prefetch={hasIntent}
      onMouseEnter={(e) => {
        setHasIntent(true)
        onMouseEnter?.(e)
      }}
      onTouchStart={(e) => {
        setHasIntent(true)
        onTouchStart?.(e)
      }}
      onFocus={(e) => {
        setHasIntent(true)
        onFocus?.(e)
      }}
    />
  )
}
