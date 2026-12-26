"use client";

import Link from "next/link";

export default function ErrorBoundary({ reset }: { reset: () => void }) {
  return <section className="entry" role="alert">
    <h1>Skatu neizdevās ielādēt</h1>
    <p>Neviena finanšu darbība nav veikta. Mēģini vēlreiz vai atgriezies sākumā.</p>
    <button type="button" className="button button-green" onClick={reset}>Mēģināt vēlreiz</button>{" "}
    <Link href="/">Kabineta sākums</Link>
  </section>;
}
