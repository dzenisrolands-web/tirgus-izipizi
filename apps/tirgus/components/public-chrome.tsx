"use client";
import { usePathname } from "next/navigation";

/** Private tracking uses full-document exit links so its strict CSP cannot
 * accidentally carry into a public catalog reached through SPA navigation. */
export function PublicChrome({ children }: { children: React.ReactNode }) {
  return /^(?:\/pasutijums(?:\/|$)|\/fransize\/kabinets(?:\/|$)|\/admin\/fransize(?:\/|$))/.test(usePathname()) ? null : <>{children}</>;
}
