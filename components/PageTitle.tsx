"use client"

import { useEffect } from "react"
import { SetDocumentTitle } from "@/utils/set-document-title"

// Its own client component, so a page can stay on the server and not ship its data.
const PageTitle = ({ title }: { title: string }) => {
  useEffect(() => {
    SetDocumentTitle(title)
  }, [title])

  return null
}

export default PageTitle
