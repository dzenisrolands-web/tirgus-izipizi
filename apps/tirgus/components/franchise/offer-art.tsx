"use client";

import { useId } from "react";

export function FoodTable() {
  return (
    <div className="relative">
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[30px] bg-white" />
      <div role="img" aria-label="Uz galda: rupjmaize, medus, siers, piens, pīrāgi, olas, āboli un kūpināta zivs" className="relative mx-auto flex h-[calc(clamp(88px,11.3vw,142px)+14px)] max-w-[1264px] flex-wrap content-start items-end justify-around gap-x-1.5 gap-y-[60px] overflow-hidden px-6 pb-2.5">
        <svg aria-hidden="true" viewBox="0 0 120 104" fill="none" style={{ flex: "none", display: "block", width: "clamp(102px, 13.0vw, 164px)" }}><path d="M8 97C2 50 28 24 64 24c36 0 54 30 49 73z" fill="#6E4124"></path><path d="M14 66C18 40 38 28 64 28c22 0 37 11 44 30C92 44 78 40 62 41 42 42 26 50 14 66z" fill="#8F5B34"></path><path d="M34 40l10 14M54 33l8 15M76 34l4 13" stroke="#F0D9B5" strokeWidth="4" strokeLinecap="round"></path><path d="M56 98c-5-30 7-41 25-41s31 12 27 41z" fill="#4F2C17"></path><path d="M62 94c-3-23 6-32 19-32s23 9 21 32z" fill="#B27C4E"></path><path d="M73 74h.1M86 71h.1M93 82h.1M78 86h.1M69 84h.1" stroke="#6E4124" strokeWidth="4" strokeLinecap="round"></path></svg>
        <svg aria-hidden="true" viewBox="0 0 120 104" fill="none" style={{ flex: "none", display: "block", width: "clamp(76px, 9.7vw, 122px)" }}><rect x="24" y="28" width="72" height="70" rx="15" fill="#F2A31B"></rect><path d="M24 43c0-8 7-15 15-15h42c8 0 15 7 15 15v3H24z" fill="#FFD777"></path><rect x="29" y="12" width="62" height="18" rx="6" fill="#FFF7E8"></rect><path d="M29 22h62v3a5 5 0 0 1-5 5H34a5 5 0 0 1-5-5z" fill="#E6D3B1"></path><rect x="36" y="52" width="48" height="34" rx="7" fill="#FFFFFF"></rect><path d="M60 80c-12-8-14-13-11-18 3-4 8-4 11 1 3-5 8-5 11-1 3 5 1 10-11 18z" fill="#8A2BE2"></path></svg>
        <svg aria-hidden="true" viewBox="0 0 120 104" fill="none" style={{ flex: "none", display: "block", width: "clamp(93px, 11.9vw, 150px)" }}><path d="M8 54v24c0 12 23 20 52 20s52-8 52-20V54z" fill="#EDB935"></path><path d="M8 54v24c0 8 11 14 27 17V60z" fill="#D9A122"></path><ellipse cx="60" cy="54" rx="52" ry="21" fill="#FFE07A"></ellipse><path d="M60 54L98 40M60 54l-8 21M60 54L18 43" stroke="#EDB935" strokeWidth="3" strokeLinecap="round"></path><path d="M36 58l5 2M70 64l5-2M84 54l5 1M62 41l5 1M42 42l4-2M54 86l5 1M76 82l5-2M94 74l4-2M24 80l4 2" stroke="#7A4E1D" strokeWidth="3.4" strokeLinecap="round"></path></svg>
        <svg aria-hidden="true" viewBox="0 0 120 104" fill="none" style={{ flex: "none", display: "block", width: "clamp(77px, 9.8vw, 124px)" }}><path d="M44 14h32v16c0 10 15 15 15 32v28a8 8 0 0 1-8 8H37a8 8 0 0 1-8-8V62c0-17 15-22 15-32z" fill="#DCEBF2"></path><path d="M29 62c0-8 4-13 8-17h46c4 4 8 9 8 17v28a8 8 0 0 1-8 8H37a8 8 0 0 1-8-8z" fill="#FFFFFF" stroke="#C9DDE7" strokeWidth="2"></path><rect x="40" y="6" width="40" height="13" rx="5" fill="#2F6E8E"></rect><path d="M38 60v24" stroke="#DCEBF2" strokeWidth="6" strokeLinecap="round"></path></svg>
        <svg aria-hidden="true" viewBox="0 0 120 104" fill="none" style={{ flex: "none", display: "block", width: "clamp(97px, 12.4vw, 156px)" }}><path d="M32 62C36 38 58 30 78 38c16 6 24 18 22 34-18-12-46-16-68-10z" fill="#C97A25"></path><path d="M38 54c8-14 24-18 40-12 9 4 14 9 17 16-16-9-37-12-57-4z" fill="#F0B252"></path><path d="M4 98C2 70 22 54 42 58c18 3 28 18 26 40-16-10-46-12-64 0z" fill="#D88A2F"></path><path d="M10 82c4-14 17-21 31-18 11 2 18 9 21 19-14-8-36-10-52-1z" fill="#F7C368"></path><path d="M56 98c0-24 18-36 36-32 16 3 25 16 24 32-14-9-44-10-60 0z" fill="#D88A2F"></path><path d="M62 83c5-11 16-16 29-13 10 2 17 9 19 18-13-7-32-9-48-5z" fill="#F7C368"></path></svg>
        <svg aria-hidden="true" viewBox="0 0 120 104" fill="none" style={{ flex: "none", display: "block", width: "clamp(86px, 10.9vw, 138px)" }}><ellipse cx="36" cy="56" rx="19" ry="25" fill="#D99F72" transform="rotate(-12 36 56)"></ellipse><ellipse cx="84" cy="56" rx="19" ry="25" fill="#EBC3A0" transform="rotate(12 84 56)"></ellipse><ellipse cx="60" cy="48" rx="20" ry="27" fill="#FFF4E4"></ellipse><ellipse cx="53" cy="38" rx="5" ry="8" fill="#FFFFFF"></ellipse><path d="M8 62h104c-2 24-20 36-52 36S10 86 8 62z" fill="#2F6E8E"></path><path d="M11 74h98c-1 3-2 6-4 8H15c-2-2-3-5-4-8z" fill="#FFFFFF"></path><path d="M22 78h.1M34 78h.1M46 78h.1M58 78h.1M70 78h.1M82 78h.1M94 78h.1" stroke="#2F6E8E" strokeWidth="5" strokeLinecap="round"></path></svg>
        <svg aria-hidden="true" viewBox="0 0 120 104" fill="none" style={{ flex: "none", display: "block", width: "clamp(84px, 10.8vw, 136px)" }}><path d="M44 46c-12-6-32 0-32 24 0 18 14 30 28 27 14 3 28-9 28-27 0-24-14-30-24-24z" fill="#D9483B"></path><path d="M80 40c-14-7-34 1-34 28 0 21 15 33 32 30 17 3 32-10 32-30 0-27-17-35-30-28z" fill="#A9C94B"></path><path d="M58 62c1-10 7-15 14-15" stroke="#DDF08F" strokeWidth="6" strokeLinecap="round" fill="none"></path><path d="M79 42c0-9 2-16 8-22" stroke="#6E4124" strokeWidth="5" strokeLinecap="round" fill="none"></path><path d="M84 30c4-12 16-16 28-12-4 12-16 17-28 12z" fill="#4E8F3A"></path></svg>
        <svg aria-hidden="true" viewBox="0 0 120 104" fill="none" style={{ flex: "none", display: "block", width: "clamp(99px, 12.7vw, 160px)" }}><ellipse cx="60" cy="88" rx="56" ry="11" fill="#FFFFFF"></ellipse><ellipse cx="60" cy="86" rx="44" ry="7" fill="#DDE6E8"></ellipse><path d="M6 68c18-30 64-32 86-6l22-18c-4 14-4 28 0 42L92 74C70 96 24 94 6 68z" fill="#C07C2C"></path><path d="M12 64c18-22 56-24 76-2-26-8-50-8-76 2z" fill="#E5AE57"></path><path d="M36 52c7 10 7 22 0 32" stroke="#7F4C17" strokeWidth="3.5" fill="none" strokeLinecap="round"></path><circle cx="23" cy="65" r="4" fill="#2B1A0C"></circle><path d="M50 62c4 5 4 9 0 14M62 61c4 5 4 10 0 15M74 62c3 4 3 8 0 12" stroke="#9A601F" strokeWidth="3" fill="none" strokeLinecap="round"></path></svg>
      </div>
    </div>
  );
}

export function FolkPattern() {
  const patternId = `franchise-folk-${useId()}`;
  return (
    <div aria-hidden="true" className="bg-white pb-[18px] pt-2.5">
      <svg aria-hidden="true" focusable="false" width="100%" height="44" className="block">
        <defs>
          <pattern id={patternId} width="48" height="44" patternUnits="userSpaceOnUse">
            <path d="M0 0h4v4h-4zM4 0h4v4h-4zM24 0h4v4h-4zM44 0h4v4h-4zM0 4h4v4h-4zM20 4h4v4h-4zM28 4h4v4h-4zM16 8h4v4h-4zM24 8h4v4h-4zM32 8h4v4h-4zM12 12h4v4h-4zM20 12h4v4h-4zM28 12h4v4h-4zM36 12h4v4h-4zM8 16h4v4h-4zM16 16h4v4h-4zM24 16h4v4h-4zM32 16h4v4h-4zM40 16h4v4h-4zM4 20h4v4h-4zM12 20h4v4h-4zM20 20h4v4h-4zM24 20h4v4h-4zM28 20h4v4h-4zM36 20h4v4h-4zM44 20h4v4h-4zM8 24h4v4h-4zM16 24h4v4h-4zM24 24h4v4h-4zM32 24h4v4h-4zM40 24h4v4h-4zM12 28h4v4h-4zM20 28h4v4h-4zM28 28h4v4h-4zM36 28h4v4h-4zM16 32h4v4h-4zM24 32h4v4h-4zM32 32h4v4h-4zM0 36h4v4h-4zM20 36h4v4h-4zM28 36h4v4h-4zM0 40h4v4h-4zM4 40h4v4h-4zM24 40h4v4h-4zM44 40h4v4h-4z" fill="#8A2BE2"></path>
          </pattern>
        </defs>
        <rect width="100%" height="44" fill={`url(#${patternId})`} />
      </svg>
    </div>
  );
}
