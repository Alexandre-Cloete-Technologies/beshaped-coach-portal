"use client";

import { useMemo } from "react";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import { daysBetween } from "@/lib/clientActivity";

/** Date, time, number and duration formats for the client page, in the portal's language (en-ZA / af-ZA). */
export function useClientFormats() {
  const { locale } = useLocale();
  const copy = useMessages().clientDetail;

  return useMemo(() => {
    // en-GB writes 24-hour times and day-first dates, which is what coaches in Namibia / South Africa expect.
    // Dates read "2 Nov 2026" (en-GB; en-ZA pads the day to "02"). Numbers match the nutrition pages: 1,234.5 in
    // English and 1 234,5 in Afrikaans.
    const tag = locale === "af" ? "af-ZA" : "en-GB";
    const numberTag = locale === "af" ? "af-ZA" : "en-US";
    const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(tag, options);
    const short = fmt({ day: "numeric", month: "short", year: "numeric" });
    const shortNoYear = fmt({ day: "numeric", month: "short" });
    const long = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const monthYear = fmt({ month: "long", year: "numeric" });
    const weekdayShort = fmt({ weekday: "short" });
    const monthShort = fmt({ month: "short" });
    const time = fmt({ hour: "2-digit", minute: "2-digit", hour12: false });
    const number1 = new Intl.NumberFormat(numberTag, { maximumFractionDigits: 1 });
    const number0 = new Intl.NumberFormat(numberTag, { maximumFractionDigits: 0 });

    return {
      tag,
      /** 9 Dec 2026; the year is left out for dates this year. */
      date: (d: Date) => (d.getFullYear() === new Date().getFullYear() ? shortNoYear : short).format(d),
      dateWithYear: (d: Date) => short.format(d),
      dateLong: (d: Date) => long.format(d),
      monthYear: (d: Date) => monthYear.format(d),
      weekday: (d: Date) => weekdayShort.format(d),
      month: (d: Date) => monthShort.format(d),
      time: (d: Date) => time.format(d),
      /** "7 – 13 Dec 2026" */
      range: (from: Date, to: Date) => {
        if (from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear()) {
          return `${from.getDate()} – ${short.format(to)}`;
        }
        return `${shortNoYear.format(from)} – ${short.format(to)}`;
      },
      /** Today, Yesterday, 3 days ago, or a date after two weeks. */
      relative: (d: Date, now: Date = new Date()) => {
        const days = daysBetween(d, now);
        if (days <= 0) return copy.today;
        if (days === 1) return copy.yesterday;
        if (days <= 14) return copy.daysAgo(days);
        return (d.getFullYear() === now.getFullYear() ? shortNoYear : short).format(d);
      },
      number: (n: number) => number1.format(n),
      integer: (n: number) => number0.format(n),
      weight: (n: number, unit = "kg") => `${number1.format(n)} ${unit}`,
      /** 1h 5m, 45m */
      duration: (seconds: number) => {
        const minutes = Math.max(1, Math.round(seconds / 60));
        const h = Math.floor(minutes / 60);
        const m = minutes % 60;
        if (h && m) return `${h}h ${m}m`;
        return h ? `${h}h` : `${m}m`;
      },
    };
  }, [locale, copy]);
}

export type ClientFormats = ReturnType<typeof useClientFormats>;

/** A weight change with its sign ("+0.5 kg", "−1 kg"); no change reads "0 kg". */
export function signedWeight(f: ClientFormats, n: number, unit = "kg"): string {
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${sign}${f.weight(Math.abs(n), unit)}`;
}
