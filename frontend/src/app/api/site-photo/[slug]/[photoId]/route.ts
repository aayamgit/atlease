import type { NextRequest } from 'next/server';
import { API_URL } from '@/lib/bff';

/** A hostel photo on a business's website. Public, so browsers and the CDN may keep it for an hour. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string; photoId: string }> }) {
  const { slug, photoId } = await params;
  if (!/^[a-z0-9-]{1,40}$/.test(slug) || !/^[a-f0-9]{24}$/.test(photoId)) return new Response('Photo not found', { status: 404 });
  const res = await fetch(`${API_URL}/v1/public/sites/${slug}/photos/${photoId}`, { cache: 'no-store' }).catch(() => null);
  const type = res?.headers.get('content-type') ?? '';
  if (!res?.ok || !/^image\/(jpeg|png|webp|avif|gif)$/i.test(type)) return new Response('Photo not found', { status: 404 });
  return new Response(res.body, {
    headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=3600, s-maxage=3600', 'X-Content-Type-Options': 'nosniff' },
  });
}
