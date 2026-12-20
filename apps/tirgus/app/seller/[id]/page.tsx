import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import {
  CheckCircle, MapPin, Package, Star,
  Calendar, Award, Quote,
} from "lucide-react";
import { fetchDbSellerProfile } from "@/lib/db-listings";
import { SellerProducts } from "@/components/seller-products";
import { FollowSellerButton } from "@/components/follow-seller-button";
import { normalizeUrl } from "@/lib/utils";
import { DeliveryAverage } from "@/components/delivery-average";

export const dynamicParams = true;
export const revalidate = 60;

export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const profile = await fetchDbSellerProfile(id);
  if (!profile) return { robots: { index: false, follow: false } };
  const { seller, meta } = profile;
  const title = `${seller.name}`;
  const description = meta?.shortDesc ?? `${seller.name} produkti IziPizi tirgū.`;
  const ogImage = meta?.cover || seller.avatar || "/opengraph-image";
  return {
    title,
    description,
    keywords: meta?.keywords?.join(", "),
    alternates: { canonical: `/seller/${id}` },
    openGraph: {
      title,
      description,
      url: `https://tirgus.izipizi.lv/seller/${id}`,
      images: [{ url: ogImage, width: 1200, height: 630, alt: seller.name }],
      type: "profile",
      siteName: "tirgus.izipizi.lv",
    },
    twitter: { card: "summary_large_image", title, description, images: [ogImage] },
  };
}

export default async function SellerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await fetchDbSellerProfile(id);
  if (!profile) notFound();
  const { seller, meta, listings: sellerListings } = profile;

  const categories = Array.from(new Set(sellerListings.map((l) => l.category))).sort();

  const jsonLd = {
    "@context": "https://schema.org", "@type": "FoodEstablishment",
    name: seller.name, description: meta?.shortDesc,
    image: meta?.cover || seller.avatar, url: meta?.website ?? `https://tirgus.izipizi.lv/seller/${id}`,
    address: { "@type": "PostalAddress", addressLocality: seller.location, addressCountry: "LV" },
    aggregateRating: seller.reviewsAvailable && seller.reviewCount > 0
      ? { "@type": "AggregateRating", ratingValue: seller.rating, reviewCount: seller.reviewCount, bestRating: 5, worstRating: 1 }
      : undefined,
    sameAs: [meta?.facebook, meta?.instagram, meta?.website].filter(Boolean),
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Sākums", item: "https://tirgus.izipizi.lv" },
      { "@type": "ListItem", position: 2, name: "Ražotāji", item: "https://tirgus.izipizi.lv/razotaji" },
      { "@type": "ListItem", position: 3, name: seller.name, item: `https://tirgus.izipizi.lv/seller/${id}` },
    ],
  };

  // Gallery removed — product images are shown in product cards below

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, "\\u003c") }} />
      <article>
        <div className="relative h-64 w-full sm:h-80 overflow-hidden"
          style={{ background: "linear-gradient(135deg, #192635 0%, #2d1f45 100%)" }}>
          {meta?.cover && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={meta.cover} alt="" className="absolute inset-0 h-full w-full object-cover" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 px-4 pb-5 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-6xl flex items-end gap-4">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full border-2 border-white bg-white shadow-xl sm:h-24 sm:w-24">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={seller.avatar} alt={seller.name} className="h-full w-full object-contain p-1.5" />
              </div>
              <div className="pb-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-extrabold text-white sm:text-3xl drop-shadow-md">{seller.name}</h1>
                  {seller.verified && (
                    <span className="flex items-center gap-1 rounded-full bg-white/20 backdrop-blur-sm px-2.5 py-0.5 text-xs font-semibold text-white border border-white/30">
                      <CheckCircle size={12} /> Verificēts
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/80">
                  <span className="flex items-center gap-1"><MapPin size={13} /> {seller.location}</span>
                  <span className="flex items-center gap-1"><Package size={13} /> {sellerListings.length} produkti</span>
                  {!seller.reviewsAvailable ? (
                    <span>Atsauksmes pašlaik nav pieejamas</span>
                  ) : seller.reviewCount > 0 ? (
                    <span className="flex items-center gap-1">
                      <Star size={13} fill="currentColor" className="text-amber-400" />
                      {seller.rating.toFixed(1)} ({seller.reviewCount} atsauksmes)
                    </span>
                  ) : <span>Vēl nav atsauksmju</span>}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-6 pt-4">
            {/* Sociālie tīkli + mājas lapa */}
            <div className="flex flex-wrap items-center gap-2">
              {meta?.website && (
                <a href={normalizeUrl(meta.website)} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition">
                  🌐 Mājas lapa
                </a>
              )}
              {meta?.facebook && (
                <a href={normalizeUrl(meta.facebook)} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition">
                  Facebook
                </a>
              )}
              {meta?.instagram && (
                <a href={normalizeUrl(meta.instagram)} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition">
                  Instagram
                </a>
              )}
              {meta?.tiktok && (
                <a href={normalizeUrl(meta.tiktok)} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition">
                  <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.28 6.28 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.14 8.14 0 0 0 4.77 1.52V6.75a4.85 4.85 0 0 1-1-.06z"/></svg>
                  TikTok
                </a>
              )}
              {meta?.youtubeChannel && (
                <a href={normalizeUrl(meta.youtubeChannel)} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition">
                  YouTube
                </a>
              )}
            </div>
            <FollowSellerButton sellerId={id} sellerName={seller.name} />
          </div>

          <div className="grid gap-10 lg:grid-cols-5">
            <div className="space-y-8 lg:col-span-2">
              <DeliveryAverage average={seller.deliveryAverage} />
              {meta?.quote && (
                <div className="relative rounded-2xl bg-[#192635] px-6 py-5 text-white overflow-hidden">
                  <div className="absolute -top-2 -left-1 opacity-20"><Quote size={64} /></div>
                  <p className="relative text-base font-medium leading-relaxed text-white/90 italic">&ldquo;{meta.quote.text}&rdquo;</p>
                  <p className="mt-3 text-sm font-semibold" style={{ background: "linear-gradient(90deg,#53F3A4,#AD47FF)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>— {meta.quote.author}</p>
                </div>
              )}
              {meta?.description && (
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-widest text-gray-400">Par ražotāju</h2>
                  <p className="mt-3 text-sm leading-7 text-gray-600">{meta.description}</p>
                </div>
              )}
              {meta?.facts && meta.facts.length > 0 && (
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-widest text-gray-400">Fakti</h2>
                  <dl className="mt-3 space-y-2">
                    {meta.facts.map((f) => (
                      <div key={f.label} className="flex gap-3 rounded-xl bg-gray-50 px-3 py-2.5 text-sm">
                        <dt className="w-28 shrink-0 font-semibold text-gray-500">{f.label}</dt>
                        <dd className="text-gray-800">{f.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
              {meta?.milestones && meta.milestones.length > 0 && (
                <div>
                  <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-gray-400"><Award size={13} /> Sasniegumi & Fakti</h2>
                  <ul className="mt-3 space-y-3">
                    {meta.milestones.map((m, i) => (
                      <li key={i} className="flex gap-3 text-sm text-gray-600">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-[#192635]" style={{ background: "linear-gradient(135deg,#53F3A4,#AD47FF)" }}>{i + 1}</span>
                        <span className="leading-relaxed">{m}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {meta?.events && meta.events.length > 0 && (
                <div>
                  <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-gray-400"><Calendar size={13} /> Notikumi & Aktivitātes</h2>
                  <div className="mt-3 space-y-3">
                    {meta.events.map((ev, i) => (
                      <div key={i} className="rounded-2xl border border-brand-100 bg-brand-50/50 p-4">
                        <p className="text-sm font-bold text-brand-800">{ev.title}</p>
                        <p className="mt-1 text-xs leading-relaxed text-gray-600">{ev.desc}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <h2 className="text-xs font-bold uppercase tracking-widest text-gray-400">Produktu kategorijas</h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  {categories.map((cat) => (
                    <Link key={cat} href={`/catalog?seller=${id}&category=${encodeURIComponent(cat)}`}
                      className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600 transition hover:bg-brand-100 hover:text-brand-700">{cat}</Link>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-8 lg:col-span-3">
              {meta?.youtubeVideoId && (
                <div>
                  <h2 className="mb-3 text-xs font-bold uppercase tracking-widest text-gray-400">Video</h2>
                  <div className="overflow-hidden rounded-2xl shadow-md">
                    <div className="relative aspect-video w-full">
                      <iframe src={`https://www.youtube.com/embed/${meta.youtubeVideoId}?rel=0&modestbranding=1`}
                        title={`${seller.name} video`} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen className="absolute inset-0 h-full w-full" />
                    </div>
                  </div>
                </div>
              )}
              {/* Galerija izņemta — produktu bildes redzamas kartītēs zemāk */}
              <SellerProducts listings={sellerListings} categories={categories} />
            </div>
          </div>
        </div>
      </article>
    </>
  );
}
