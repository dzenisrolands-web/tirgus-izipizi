import type { NextConfig } from "next";
import { storefrontSecurityHeaders } from "./lib/security-headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "**.izipizi.lv" },
      { protocol: "https", hostname: "**.supabase.co" },
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: storefrontSecurityHeaders(),
      },
      ...["/fransize/login/:path*", "/fransize/registreties/:path*", "/fransize/kabinets/:path*", "/admin/fransize/:path*"].map(source => ({
        source, headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      })),
      {
        source: "/pasutijums/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Content-Security-Policy", value: [
            "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data:", "font-src 'self'", "object-src 'none'", "base-uri 'self'",
            "frame-ancestors 'none'", "form-action 'self'",
            `connect-src 'self' ${process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : "https://*.supabase.co"}`,
          ].join("; ") },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Apvienots /piegade aizvieto atsevišķās sadaļas
      { source: "/lockers", destination: "/piegade", permanent: true },
      { source: "/eksprespiegade", destination: "/piegade", permanent: true },
      // Vecās URL struktūras (vienskaitlis) atbalsts
      { source: "/razotajs/:id", destination: "/seller/:id", permanent: true },
    ];
  },
};

export default nextConfig;
