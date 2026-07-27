import { cn } from "@/lib/utils";

/** Real flag images from flagcdn.com (no emoji) */
const FLAG_SRC: Record<"en" | "km", { src: string; alt: string }> = {
  en: {
    src: "https://flagcdn.com/w40/gb.png",
    alt: "English",
  },
  km: {
    src: "https://flagcdn.com/w40/kh.png",
    alt: "Khmer",
  },
};

export function LanguageFlag({
  code,
  className = "h-3 w-4",
}: {
  code: "en" | "km";
  className?: string;
}) {
  const flag = FLAG_SRC[code] || FLAG_SRC.en;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={flag.src}
      alt={flag.alt}
      width={20}
      height={15}
      className={cn("object-cover", className)}
      loading="lazy"
      decoding="async"
    />
  );
}
