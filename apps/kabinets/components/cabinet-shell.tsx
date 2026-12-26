import type { ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { ADMIN_NAVIGATION, PARTNER_NAVIGATION, type CabinetRole } from "../lib/cabinet-contract";
import { CABINET_FOUNDATION_BLOCKER, CABINET_FOUNDATION_NOTICE } from "../lib/cabinet-preview";
import styles from "./cabinet-shell.module.css";

export function CabinetShell({ role, activeHref, title, children }: {
  role: CabinetRole; activeHref: string; title: string; children: ReactNode;
}) {
  const navigation = role === "admin" ? ADMIN_NAVIGATION : PARTNER_NAVIGATION;
  return <div className={styles.shell} data-cabinet-foundation-mode="fixture">
    <a href="#cabinet-content" className={styles.skip}>Pāriet uz saturu</a>
    <aside className={styles.sidebar}>
      <Link href="/" className={styles.brand} aria-label="IziPizi kabineta parauga sākumlapa">
        <Image src="/partner/logo-white.png" alt="IziPizi" width={60} height={70} className={styles.logo} />
        <span>Partneru kabinets<small>Pamata struktūras paraugs</small></span>
      </Link>
      <nav aria-label={role === "admin" ? "Admina parauga navigācija" : "Partnera parauga navigācija"} className={styles.navigation}>
        {navigation.map(item => <Link key={item.href} href={item.href}
          aria-current={activeHref === item.href ? "page" : undefined}>{item.label}</Link>)}
      </nav>
      <p className={styles.sideNote}>Šeit nav īstas lietotāja sesijas vai produkcijas datu.</p>
      <a className={styles.publicLink} href="https://tirgus.izipizi.lv/fransize">Par franšīzes piedāvājumu ↗</a>
    </aside>
    <div className={styles.workspace}>
      <div className={styles.notice} role="note" aria-label="Demonstrācijas režīms">{CABINET_FOUNDATION_NOTICE}</div>
      <header className={styles.heading}>
        <div><p className={styles.eyebrow}>{role === "admin" ? "Admina skata demonstrācija" : "Partnera skata demonstrācija"}</p><h1>{title}</h1></div>
        <nav className={styles.switcher} aria-label="Parauga skatījuma izvēle">
          <Link href="/" aria-current={role === "partner" ? "page" : undefined}>Partnera skats</Link>
          <Link href="/admin" aria-current={role === "admin" ? "page" : undefined}>Admina skats</Link>
        </nav>
      </header>
      <main id="cabinet-content" tabIndex={-1} className={styles.content}>{children}</main>
      <footer className={styles.footer}>
        <p>{CABINET_FOUNDATION_BLOCKER}</p>
        <p>Izvēlnes saites darbojas; datu saglabāšanas un finanšu darbības ir atspējotas.</p>
      </footer>
    </div>
  </div>;
}
