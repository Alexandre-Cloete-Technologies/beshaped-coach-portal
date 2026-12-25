"use client";

import { useEffect, useState } from "react";
import { getDownloadURL, ref } from "firebase/storage";
import { ImageOff } from "lucide-react";
import { storage } from "@/lib/firebase";

/** A saved photo, shown from its Storage path. With `link`, a click opens it full size in a new tab. */
export default function StoredPhoto({ path, alt, link = false }: { path: string; alt: string; link?: boolean }) {
  const [loaded, setLoaded] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    getDownloadURL(ref(storage, path))
      .catch((err) => {
        console.error("Couldn't load photo:", err);
        return null;
      })
      .then((url) => {
        if (!cancelled) setLoaded({ path, url });
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  if (loaded?.path !== path) return <div className="size-full animate-pulse bg-muted" />;
  if (!loaded.url) {
    return (
      <div role="img" aria-label={alt} className="flex size-full items-center justify-center bg-muted text-muted-foreground">
        <ImageOff className="size-4" />
      </div>
    );
  }
  // Private client photo behind a signed-in lookup: not one for next/image's optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  const image = <img src={loaded.url} alt={alt} loading="lazy" className="size-full object-cover" />;
  return link ? (
    <a href={loaded.url} target="_blank" rel="noreferrer" className="block size-full focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {image}
    </a>
  ) : (
    image
  );
}
