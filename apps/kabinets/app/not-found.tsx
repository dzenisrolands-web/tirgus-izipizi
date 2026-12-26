import Link from "next/link";

export default function NotFound() {
  return <section className="entry">
    <h1>Lapa nav pieejama</h1>
    <p>Šis skats nav atvērts vai parauga ieraksts nav atrasts.</p>
    <Link href="/">Atpakaļ uz kabineta sākumu</Link>
  </section>;
}
