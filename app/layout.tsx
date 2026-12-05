import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./appearance.css";
import "./returning-welcome.css";
import { ThemeProvider } from "../components/theme-provider";

export const metadata: Metadata = {
  metadataBase: new URL("https://clerkme.com.ng"),
  title: "ClerkMe | Medical Study, Clinical Skills & Live Learning",
  description: "One connected workspace for medical students: organise lecture materials, create detailed study guides, practise SBA questions and flashcards, build clinical skills with clerking, OSCE, Viva and simulation, learn together in live rooms, and explore Clinical Pharmacy.",
  applicationName: "ClerkMe",
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "en_NG",
    url: "https://clerkme.com.ng/",
    siteName: "ClerkMe",
    title: "ClerkMe | Medical Study, Clinical Skills & Live Learning",
    description: "Turn lecture materials into structured revision, practise clinical skills, learn with classmates and lecturers, and explore a dedicated Clinical Pharmacy workspace with ClerkMe.",
  },
  twitter: {
    card: "summary",
    title: "ClerkMe | Medical Study, Clinical Skills & Live Learning",
    description: "Medical study guides, SBA practice, flashcards, clinical clerking, OSCE, Viva, simulation, live teaching and Clinical Pharmacy in one learning workspace.",
  },
  manifest: "/manifest.webmanifest",
  icons: {
    // Use PNGs for browser and installed-app icons; keep the SVG as the in-app brand mark.
    icon: [
      { url: "/favicon.png", type: "image/png", sizes: "192x192" },
      { url: "/clerkme-icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/apple-touch-icon.png", type: "image/png", sizes: "180x180" }],
  },
  keywords: ["medical students", "medical study platform", "clinical clerking", "medical exam preparation", "SBA question bank", "flashcards", "OSCE", "Viva", "clinical simulation", "virtual lecture hall", "study room", "clinical pharmacy", "Nigeria", "Africa"],
};

export const viewport: Viewport = {
  themeColor: "#102D5A",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "(function(){try{var t=localStorage.getItem('clerkme-theme')||'light';var d=t==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;document.documentElement.dataset.theme=d;document.documentElement.style.colorScheme=d;}catch(e){}})();" }}/>
        <link rel="preconnect" href="https://fonts.googleapis.com"/>
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous"/>
        <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&family=Manrope:wght@500;600;700;800&display=swap" rel="stylesheet"/>
      </head>
      <body><ThemeProvider>{children}</ThemeProvider></body>
    </html>
  );
}
