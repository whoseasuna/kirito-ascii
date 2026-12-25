import type { Metadata, Viewport } from "next";
import { Doto, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

const doto = Doto({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-doto",
  display: "swap",
});

export const metadata: Metadata = {
  title: "KiritoASCII by @Whosekirito — Image & Video to ASCII Art",
  description:
    "KiritoASCII by @Whosekirito — turn any image or video into ASCII art in your browser, style it live, then share it with a single link anyone can open. No video export or download needed.",
  icons: {
    icon: "/logo.png",
    shortcut: "/logo.png",
    apple: "/logo.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0b0b0c",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${ibmPlexSans.variable} ${ibmPlexMono.variable} ${doto.variable}`}>
      <body className="font-sans antialiased bg-[#0b0b0c] text-[#ececef] selection:bg-[#d48f38]/30 selection:text-[#ececef]">
        {children}
      </body>
    </html>
  );
}
