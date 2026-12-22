"use client";

import Link from "next/link";
import { LoginForm } from "@/components/login-form";
import { FRANCHISE_CABINET, FRANCHISE_HOME, FRANCHISE_REGISTER } from "@/lib/franchise-contract";
import { Notice, PrivateLoading, useFranchiseSession } from "./shared";

export function FranchiseLogin() {
  const { session } = useFranchiseSession();
  if (session === undefined) return <PrivateLoading />;
  return <div className="bg-gradient-to-b from-brand-50 to-white px-4 py-12 sm:py-16">
    <div className="mx-auto max-w-md">
      <Link href={FRANCHISE_HOME} className="text-sm text-gray-500 hover:underline">← Par partnerību</Link>
      <div className="mt-6 rounded-3xl border border-gray-100 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-xs font-bold uppercase tracking-widest text-brand-700">IziPizi partneriem</p>
        <h1 className="mt-3 text-2xl font-extrabold text-gray-900">Prieks atkal satikties</h1>
        <p className="mt-3 text-sm leading-6 text-gray-500">Izmanto savu esošo tirgus kontu. Pircēja vai ražotāja loma paliks nemainīta.</p>
        {session ? <div className="mt-6 space-y-4"><Notice>Tu jau esi pieslēdzies. Nav jāveido jauns konts.</Notice><Link href={FRANCHISE_CABINET} className="btn-primary block text-center">Turpināt uz kabinetu</Link></div> : <LoginForm destination={FRANCHISE_CABINET} registerHref={FRANCHISE_REGISTER} registerLabel="Izveidot kontu partnerībai" />}
      </div>
    </div>
  </div>;
}
