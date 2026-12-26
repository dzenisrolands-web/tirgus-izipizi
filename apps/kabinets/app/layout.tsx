import type { Metadata } from "next";
import { Poppins } from "next/font/google";
import { cabinetFoundationPreviewEnabled } from "../lib/cabinet-preview";
import "./globals.css";

const cabinetFont = Poppins({ subsets: ["latin", "latin-ext"], weight: ["300", "400", "600", "700"], display: "swap", variable: "--font-cabinet" });

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { default: "Partneru kabinets | IziPizi", template: "%s | IziPizi partneriem" },
  description: "IziPizi partneru kabineta piekļuves informācija.",
  robots: { index: false, follow: false, nocache: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const preview = cabinetFoundationPreviewEnabled();
  return <html lang="lv" className={cabinetFont.variable}><body>
    {preview ? children : <>
    <header className="cabinet-header">
      <a className="wordmark" href="https://www.izipizi.lv" aria-label="IziPizi sākumlapa">izi<span>pizi</span></a>
      <span>Partneru kabinets</span>
      <a href="https://www.izipizi.lv/partneriem">Par sadarbību ↗</a>
    </header>
    <main>{children}</main>
    <footer className="cabinet-footer"><span>SIA IziPizi</span>
      <a href="mailto:rolands.dzenis@izipizi.lv">Sazināties par partnerību</a>
      <a href="https://tirgus.izipizi.lv">Ražotāju tirgus ↗</a>
    </footer></>}
  </body></html>;
}
