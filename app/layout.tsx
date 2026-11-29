import type { Metadata } from "next"
import { Inter } from "next/font/google"
import "./globals.css"
import Header from "@/components/Header"
import Footer from "@/components/Footer"
import { ThemeProvider } from "@/context/ThemeContext"
import DarkModeWelcomePopup from "@/components/DarkModeWelcomePopup"

const inter = Inter({ subsets: ["latin"] })

// Render every route dynamically so the HTML document is served with
// `Cache-Control: no-store` (Next.js emits this for dynamic routes). This
// prevents HTTP caches from reusing old HTML. Legacy Gatsby service worker
// caches are retired separately by public/sw.js; HTTP headers cannot evict
// those caches. Hashed assets under /_next/static keep their long-lived cache.
export const dynamic = "force-dynamic"

const siteDescription =
  "The Pitt Computer Science Club's student-written wiki covering CS courses, degree requirements, career guides, and Zero to Offer."

export const metadata: Metadata = {
  metadataBase: new URL("https://pittcs.wiki"),
  title: "Home | Pitt CS Wiki",
  description: siteDescription,
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://pittcs.wiki",
    siteName: "Pitt CS Wiki",
    title: "Pitt CS Wiki",
    description: siteDescription,
    images: ["/images/logo.png"],
  },
  twitter: {
    card: "summary",
    title: "Pitt CS Wiki",
    description: siteDescription,
    images: ["/images/logo.png"],
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  const theme = localStorage.getItem('theme') || 'dark';
                  if (theme === 'dark') {
                    document.documentElement.classList.add('dark');
                  } else {
                    document.documentElement.classList.remove('dark');
                  }
                } catch (e) {
                  console.error('Failed to initialize theme:', e);
                }
              })();
            `,
          }}
        />
      </head>
      <body className={inter.className}>
        <ThemeProvider>
          <Header />
          <DarkModeWelcomePopup />
          <div className="lg:w-[80vw] mx-auto container px-2">{children}</div>
          <Footer />
        </ThemeProvider>
      </body>
    </html>
  )
}
