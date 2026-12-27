import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "google-health-mcp",
  description: "Personal read-only MCP server for Google Health (Fitbit) sleep and step data.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
