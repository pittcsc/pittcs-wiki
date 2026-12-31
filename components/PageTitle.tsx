"use client"

import { useEffect } from "react"
import { SetDocumentTitle } from "@/utils/set-document-title"

/** Sets the tab title from a server component, without shipping page data. */
const PageTitle = ({ title }: { title: string }) => {
  useEffect(() => {
    SetDocumentTitle(title)
  }, [title])

  return null
}

export default PageTitle
