"use client";

import {
  BadgeCheck,
  HeartPulse,
  Hospital,
  Info,
  Landmark,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";

/**
 * Statutory benefits notification marquee (PF/ESIC awareness — carried over
 * from v3.11.0). An amber/emerald info strip that continuously scrolls the
 * key EPF / EPS / EDLI / ESIC / Gratuity / Professional Tax facts employees
 * most often miss. Pure CSS animation (translateX keyframes declared in a
 * <style> tag below) with duplicated content for a seamless loop; the track
 * pauses on hover so a fact can be read fully. Fully responsive — no fixed
 * widths, the container clips overflow so nothing leaks onto the page.
 */

interface StatutoryNotice {
  icon: LucideIcon;
  iconClass: string;
  label: string;
  text: string;
}

const NOTICES: StatutoryNotice[] = [
  {
    icon: ShieldCheck,
    iconClass: "text-emerald-600",
    label: "EPF:",
    text: "12% of your basic wages is contributed monthly — your own EPF also earns declared interest (currently 8.25% p.a.) credited annually.",
  },
  {
    icon: Landmark,
    iconClass: "text-emerald-600",
    label: "EPS:",
    text: "8.33% of your PF wages goes to your pension — a monthly pension after 10 years of service.",
  },
  {
    icon: HeartPulse,
    iconClass: "text-rose-600",
    label: "EDLI:",
    text: "₹7 lakh life insurance cover for your family, fully paid by the employer.",
  },
  {
    icon: Hospital,
    iconClass: "text-amber-600",
    label: "ESIC:",
    text: "Full medical care for you and your family at ESIC hospitals; sickness, maternity and disability cash benefits.",
  },
  {
    icon: BadgeCheck,
    iconClass: "text-emerald-600",
    label: "Gratuity:",
    text: "15 days' pay per completed year — payable after 5 years of continuous service.",
  },
  {
    icon: Info,
    iconClass: "text-amber-600",
    label: "Professional Tax:",
    text: "₹200/month (₹300 in February) in Karnataka & Maharashtra — state slabs vary.",
  },
];

export default function StatutoryNoticeMarquee() {
  return (
    <div
      className="statutory-marquee relative w-full overflow-hidden border-y border-amber-200 bg-gradient-to-r from-amber-50 via-emerald-50/70 to-amber-50"
      aria-label="Statutory benefits information"
      role="note"
    >
      <style>{`
        @keyframes statutory-marquee-scroll {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        .statutory-marquee-track {
          display: flex;
          align-items: center;
          width: max-content;
          animation: statutory-marquee-scroll 55s linear infinite;
        }
        .statutory-marquee:hover .statutory-marquee-track {
          animation-play-state: paused;
        }
        @media (prefers-reduced-motion: reduce) {
          .statutory-marquee-track {
            animation: none;
          }
        }
      `}</style>

      <div className="statutory-marquee-track py-2">
        {/* First copy + exact duplicate: translateX(-50%) lands the second
            copy where the first started, giving a seamless loop. */}
        {[0, 1].map((copy) => (
          <div key={copy} className="flex items-center" aria-hidden={copy === 1}>
            {NOTICES.map((notice) => {
              const Icon = notice.icon;
              return (
                <span
                  key={`${copy}-${notice.label}`}
                  className="mr-10 flex items-center gap-2 whitespace-nowrap px-2 text-xs sm:text-sm text-slate-700"
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4 ${notice.iconClass}`} />
                  <span>
                    <span className="font-bold text-slate-900">{notice.label}</span>{" "}
                    {notice.text}
                  </span>
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
