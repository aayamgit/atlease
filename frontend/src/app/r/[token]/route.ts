import type { NextRequest } from 'next/server';
import { API_URL } from '@/lib/bff';

/** /r/<token>: the receipt PDF from the link in a "payment received" message. No login. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return new Response('Receipt not found', { status: 404 });
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/public/receipts/${token}`, { cache: 'no-store' });
  } catch {
    return new Response('The receipt cannot be opened right now. Please try again.', { status: 502 });
  }
  if (!res.ok) {
    const message = res.status === 404 ? 'Receipt not found' : 'The receipt cannot be opened right now. Please try again.';
    return new Response(message, { status: res.status === 404 ? 404 : 502 });
  }
  return new Response(res.body, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': res.headers.get('content-disposition') ?? 'inline; filename="Receipt.pdf"',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
