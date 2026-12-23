import Image from 'next/image';
import { useState } from 'react';

export function Photo({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return (
    <button onClick={() => setFailed(false)} className="aspect-[4/3] w-full rounded-lg bg-slate-100 text-sm">
      Photo unavailable. Retry
    </button>
  );
  return (
    <a href={src} target="_blank" rel="noopener noreferrer">
      <Image unoptimized src={src} alt={alt} width={400} height={300} onError={() => setFailed(true)}
        className="aspect-[4/3] w-full rounded-lg bg-slate-100 object-cover" />
    </a>
  );
}
