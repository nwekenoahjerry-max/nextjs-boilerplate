import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date("2026-12-02T00:00:00.000Z");

  return [
    { url: "https://clerkme.com.ng/", lastModified, changeFrequency: "weekly", priority: 1 },
    { url: "https://clerkme.com.ng/privacy-policy.html", lastModified, changeFrequency: "monthly", priority: 0.6 },
    { url: "https://clerkme.com.ng/terms-of-service.html", lastModified, changeFrequency: "monthly", priority: 0.5 },
  ];
}
