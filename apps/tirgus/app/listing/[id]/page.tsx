import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { Star, CheckCircle, ArrowLeft } from "lucide-react";
import { sellerHomeLockers } from "@/lib/mock-data";
import { fetchListingById, fetchListingBySlug, fetchDbSellerProfile } from "@/lib/db-listings";
import { formatPrice, getStorageType, storageConfig } from "@/lib/utils";
import { ListingCard } from "@/components/listing-card";
import { DeliveryChoice } from "@/components/delivery-choice";
import { DeliveryAverage } from "@/components/delivery-average";
import { ReviewsSectionDb } from "@/components/reviews-section-db";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { VariantSelector } from "@/components/variant-selector";
import { ShareButton } from "@/components/share-button";
import { ProductPhoto } from "./product-photo";
import { PRODUCT_IMAGE_PLACEHOLDER } from "@/lib/product-image";

function productUrl(listing: { id: string; slug?: string }): string {
  return `/listing/${encodeURIComponent(listing.slug || listing.id)}`;
}

export const dynamicParams = true;
export const revalidate = 60;

export async function generateStaticParams() {
  return [];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveListing(idOrSlug: string) {
  // UUID → fetch by ID, then redirect to slug URL
  if (UUID_RE.test(idOrSlug)) {
    const l = await fetchListingById(idOrSlug);
    return { listing: l, isUuid: true };
  }
  // Slug → fetch by slug
  const l = await fetchListingBySlug(idOrSlug);
  return { listing: l, isUuid: false };
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { listing } = await resolveListing(id);
  if (!listing) return {};
  const canonicalUrl = productUrl(listing);
  const shareImage = listing.image === PRODUCT_IMAGE_PLACEHOLDER ? "/opengraph-image" : listing.image;
  const title = `${listing.title} — ${listing.seller.farmName}`;
  const description = listing.description
    ? `${listing.description.slice(0, 140)}…`
    : `${listing.title} no ${listing.seller.farmName}. ${formatPrice(listing.price)} / ${listing.unit}. Saņem izipizi pārtikas pakomātā.`;
  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title,
      description,
      url: `https://tirgus.izipizi.lv${canonicalUrl}`,
      images: [{ url: shareImage, alt: listing.title }],
      type: "website",
      siteName: "tirgus.izipizi.lv",
    },
    twitter: { card: "summary_large_image", title, description, images: [{ url: shareImage, alt: listing.title }] },
  };
}

export default async function ListingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { listing, isUuid } = await resolveListing(id);
  if (!listing) notFound();
  // An active DB row is not expired merely because it was created months ago.
  if (isUuid && listing.slug) permanentRedirect(productUrl(listing));

  const storage = storageConfig[getStorageType(listing)];
  const isHomeLocker = (sellerHomeLockers[listing.sellerId] ?? []).includes(listing.lockerId);
  const expressAvailable = listing.express_delivery ?? listing.seller.location === "Rīga";
  const sellerProfile = await fetchDbSellerProfile(listing.sellerId);
  const otherListings = (sellerProfile?.listings ?? []).filter((l) => l.id !== listing.id).slice(0, 3);

  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: listing.title,
    description: listing.description,
    image: listing.image,
    category: listing.category,
    offers: {
      "@type": "Offer",
      price: listing.price,
      priceCurrency: "EUR",
      availability: listing.quantity > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      url: `https://tirgus.izipizi.lv${productUrl(listing)}`,
      seller: {
        "@type": "Organization",
        name: listing.seller.farmName,
        url: `https://tirgus.izipizi.lv/seller/${encodeURIComponent(listing.sellerId)}`,
      },
      shippingDetails: { "@type": "OfferShippingDetails", shippingRate: { "@type": "MonetaryAmount", value: 3, currency: "EUR" }, shippingDestination: { "@type": "DefinedRegion", addressCountry: "LV" }, deliveryTime: { "@type": "ShippingDeliveryTime", handlingTime: { "@type": "QuantitativeValue", minValue: 0, maxValue: 1, unitCode: "DAY" }, transitTime: { "@type": "QuantitativeValue", minValue: 1, maxValue: 3, unitCode: "DAY" } } },
    },
    brand: {
      "@type": "Brand",
      name: listing.seller.farmName,
      logo: listing.seller.avatar,
    },
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Sākums", item: "https://tirgus.izipizi.lv" },
      { "@type": "ListItem", position: 2, name: "Katalogs", item: "https://tirgus.izipizi.lv/catalog" },
      { "@type": "ListItem", position: 3, name: listing.category, item: `https://tirgus.izipizi.lv/catalog?category=${encodeURIComponent(listing.category)}` },
      { "@type": "ListItem", position: 4, name: listing.title, item: `https://tirgus.izipizi.lv${productUrl(listing)}` },
    ],
  };

  return (
    <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd).replace(/</g, "\\u003c") }} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, "\\u003c") }} />
    <div className="product-page mx-auto max-w-7xl px-4 pt-4 md:pt-8 sm:px-6 lg:px-8">
      <Link href="/catalog" className="mb-3 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 md:mb-6">
        <ArrowLeft size={16} /> Atpakaļ uz katalogu
      </Link>

      <div className="grid gap-4 md:gap-6 lg:gap-10 lg:grid-cols-2">
        <div className="product-photo-frame relative w-full overflow-hidden rounded-2xl bg-gray-100">
          <ProductPhoto src={listing.image} title={listing.title} />
          <span className="absolute left-3 top-3 rounded-full bg-white/90 px-3 py-1 text-sm font-medium text-gray-700 backdrop-blur-sm">
            {listing.category}
          </span>
        </div>

        <div className="flex flex-col gap-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <h1 className="text-xl font-extrabold text-gray-900 sm:text-2xl">{listing.title}</h1>
              <ShareButton
                title={listing.title}
                sellerName={listing.seller.farmName}
                price={listing.price}
                unit={listing.unit}
              />
            </div>
            {!listing.variants?.length && (
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-gray-900 sm:text-3xl">{formatPrice(listing.price)}</span>
                <span className="text-sm text-gray-400 sm:text-base">/ {listing.unit}</span>
              </div>
            )}
          </div>

          {listing.variants && listing.variants.length > 0 ? (
          <VariantSelector
              stickyMobile
              listingId={listing.id}
              title={listing.title}
              image={listing.image}
              sellerName={listing.seller.farmName}
              sellerId={listing.sellerId}
              storageType={getStorageType(listing)}
              variants={listing.variants}
              express_delivery={listing.express_delivery ?? false}
            />
          ) : (
          <AddToCartButton
              stickyMobile
              id={listing.id}
              title={listing.title}
              price={listing.price}
              unit={listing.unit}
              image={listing.image}
              sellerName={listing.seller.farmName}
              sellerId={listing.sellerId}
              storageType={getStorageType(listing)}
              express_delivery={listing.express_delivery ?? false}
            />
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className={`flex items-center gap-2 rounded-xl px-4 py-3 ${storage.cls}`}>
              <div>
                <p className="text-sm font-semibold">{storage.label}</p>
                <p className="text-xs opacity-70">Uzglabāšana</p>
              </div>
            </div>
          </div>

          <div>
            <p className="text-sm font-semibold text-gray-700">Apraksts</p>
            <p className="mt-1.5 text-sm leading-relaxed text-gray-600">{listing.description}</p>
          </div>

          <div className="flex items-center gap-2 text-sm text-gray-600">
            <span className="font-medium">Pieejams:</span>
            <span>{listing.quantity} {listing.unit}</span>
          </div>

          <DeliveryChoice locker={listing.locker} price={listing.price} isHomeLocker={isHomeLocker} expressAvailable={expressAvailable} courierAvailable={listing.courier_delivery ?? true} />
          <DeliveryAverage average={listing.deliveryAverage} />

          <div className="rounded-xl border border-gray-100 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Pārdevējs</p>
            <Link href={`/seller/${encodeURIComponent(listing.sellerId)}`} className="mt-3 flex items-center gap-3 hover:opacity-80">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={listing.seller.avatar} alt={listing.seller.name} className="h-10 w-10 rounded-full object-cover" />
              <div className="flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-semibold text-gray-900">{listing.seller.farmName}</p>
                  {listing.seller.verified && <CheckCircle size={13} className="text-brand-600" />}
                </div>
                <div className="flex items-center gap-1 text-xs text-gray-500">
                  {!listing.seller.reviewsAvailable ? (
                    <span>Atsauksmes pašlaik nav pieejamas</span>
                  ) : listing.seller.reviewCount > 0 ? (
                    <>
                      <Star size={11} fill="currentColor" className="text-amber-400" />
                      <span>{listing.seller.rating.toFixed(1)}</span>
                      <span className="text-gray-300">·</span>
                      <span>{listing.seller.reviewCount} atsauksmes</span>
                    </>
                  ) : (
                    <span>Vēl nav atsauksmju</span>
                  )}
                </div>
              </div>
              <span className="text-xs text-brand-600">Skatīt →</span>
            </Link>
          </div>
        </div>
      </div>

      <section className="mt-14"><ReviewsSectionDb listingId={listing.id} /></section>

      {otherListings.length > 0 && (
        <section className="mt-16">
          <h2 className="text-lg font-bold text-gray-900">Vairāk no {listing.seller.farmName}</h2>
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {otherListings.map((l) => <ListingCard key={l.id} listing={l} />)}
          </div>
        </section>
      )}
    </div>
    </>
  );
}
