import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ file: string }> };

export async function GET(request: Request, context: Context) {
  const { file } = await context.params;
  if (!/^Silicon-Studio-1\.141\.[34]-(arm64\.dmg|Setup-x64\.exe)(\.sha256)?$/.test(file)) {
    return new Response(null, { status: 404 });
  }
  const filename = path.join(
    process.env.STUDIO_DIST || path.resolve(process.cwd(), '../dist'),
    file
  );
  const info = await stat(filename).catch(() => undefined);
  if (!info?.isFile()) {
    const tag = file.startsWith('Silicon-Studio-1.141.3-') ? 'v1' : 'v1.141.4';
    const base = process.env.STUDIO_RELEASE_URL;
    return Response.redirect(
      base
        ? new URL(file, base.replace(/\/?$/, '/'))
        : `https://github.com/RJohnPaul/SiliconStudio/releases/download/${tag}/${file}`,
      307
    );
  }
  const range = request.headers.get('range');
  const match = range?.match(/^bytes=(\d+)-(\d*)$/);
  const start = Number(match?.[1] || 0);
  const end = Math.min(Number(match?.[2] || info.size - 1), info.size - 1);
  if ((range && !match) || start > end) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${info.size}` },
    });
  }
  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Content-Type': file.endsWith('.sha256') ? 'text/plain' : 'application/octet-stream',
    'Content-Length': String(end - start + 1),
    'Content-Disposition': `attachment; filename="${file}"`,
    'Cache-Control': 'no-cache',
  });
  if (match) headers.set('Content-Range', `bytes ${start}-${end}/${info.size}`);
  const stream =
    request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(filename, { start, end }));
  return new Response(stream as ReadableStream | null, { status: match ? 206 : 200, headers });
}

export const HEAD = GET;
