"use client"

import dynamic from "next/dynamic"
// Kept out of the lazy chunk so the graph never appears unstyled.
import "@xyflow/react/dist/style.css"

// The dynamic() call has to live in a client component: from a server
// component, Next.js still puts the whole graph in the page's first load.
const LazyPrereqGraph = dynamic(() => import("./PrereqGraph"), {
  ssr: false,
  loading: () => <p>Loading graph...</p>,
})

export default LazyPrereqGraph
