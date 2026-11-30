"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * v3.8: official Google Play / App Store download badges (bundled in
 * /public/badges). The badge LINKS come from the super-admin CMS
 * (config.app.playStoreUrl / appStoreUrl) — a badge is hidden while its link
 * is empty so we never render a dead button.
 */
export default function StoreBadges({
  playUrl,
  appStoreUrl,
  className,
  height = 44,
}: {
  playUrl?: string;
  appStoreUrl?: string;
  className?: string;
  /** Badge height in px (width follows the official aspect ratio). */
  height?: number;
}) {
  if (!playUrl && !appStoreUrl) return null;

  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      {playUrl ? (
        <a
          href={playUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Get it on Google Play"
          className="transition-transform hover:scale-[1.03] active:scale-[0.98]"
        >
          <Image
            src="/badges/google-play.png"
            alt="Get it on Google Play"
            width={166}
            height={64}
            style={{ height, width: "auto" }}
            className="rounded-md"
          />
        </a>
      ) : null}
      {appStoreUrl ? (
        <a
          href={appStoreUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Download on the App Store"
          className="transition-transform hover:scale-[1.03] active:scale-[0.98]"
        >
          <Image
            src="/badges/app-store.svg"
            alt="Download on the App Store"
            width={140}
            height={47}
            style={{ height, width: "auto" }}
          />
        </a>
      ) : null}
    </div>
  );
}
