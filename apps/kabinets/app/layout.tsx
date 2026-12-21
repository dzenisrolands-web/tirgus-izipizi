import type { Metadata } from "next";
import "./globals.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { default: "Partneru kabinets | IziPizi", template: "%s | IziPizi partneriem" },
  description: "IziPizi partneru kabineta piekļuves informācija.",
  robots: { index: false, follow: false, nocache: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="lv"><body>
    <header className="cabinet-header">
      <a className="wordmark" href="https://www.izipizi.lv" aria-label="IziPizi sākumlapa">izi<span>pizi</span></a>
      <span>Partneru kabinets</span>
      <a href="https://www.izipizi.lv/partneriem">Par sadarbību ↗</a>
    </header>
    <main>{children}</main>
    <footer className="cabinet-footer"><span>SIA IziPizi</span>
      <a href="mailto:rolands.dzenis@izipizi.lv">Sazināties par partnerību</a>
      <a href="https://tirgus.izipizi.lv">Ražotāju tirgus ↗</a>
    </footer>
  </body></html>;
}
