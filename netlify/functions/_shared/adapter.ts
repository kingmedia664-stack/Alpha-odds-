import http from 'node:http';
import { Socket } from 'node:net';
import { app } from '../../../server-api.ts';

export interface NetlifyEvent {
  httpMethod: string;
  path?: string;
  rawUrl?: string;
  rawQuery?: string;
  headers?: Record<string, string | undefined>;
  multiValueHeaders?: Record<string, string[] | undefined>;
  queryStringParameters?: Record<string, string | undefined> | null;
  multiValueQueryStringParameters?: Record<string, string[] | undefined> | null;
  body?: string | null;
  isBase64Encoded?: boolean;
}

export interface NetlifyResponse {
  statusCode: number;
  headers: Record<string, string>;
  multiValueHeaders?: Record<string, string[]>;
  body: string;
  isBase64Encoded?: boolean;
}

export interface NetlifyRouteOptions {
  method: 'GET' | 'POST';
  /** Resolves the exact Express path (without query string) for this function. */
  resolvePath: (event: NetlifyEvent) => { path?: string; error?: string; statusCode?: number };
  /** Query keys consumed to build path params (excluded from forwarded query string). */
  omitQueryKeys?: string[];
}

function jsonError(statusCode: number, message: string): NetlifyResponse {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
    body: JSON.stringify({ error: message }),
  };
}

function buildQueryString(
  event: NetlifyEvent,
  omitKeys: Set<string>,
): string {
  const params = new URLSearchParams();
  if (event.multiValueQueryStringParameters) {
    for (const [k, values] of Object.entries(event.multiValueQueryStringParameters)) {
      if (omitKeys.has(k) || !Array.isArray(values)) continue;
      for (const v of values) {
        if (typeof v === 'string') params.append(k, v);
      }
    }
  } else if (event.queryStringParameters) {
    for (const [k, v] of Object.entries(event.queryStringParameters)) {
      if (omitKeys.has(k) || typeof v !== 'string') continue;
      params.append(k, v);
    }
  } else if (event.rawQuery) {
    const raw = new URLSearchParams(event.rawQuery);
    raw.forEach((v, k) => {
      if (!omitKeys.has(k)) params.append(k, v);
    });
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

function readHeader(
  event: NetlifyEvent,
  name: string,
): string | undefined {
  const target = name.toLowerCase();
  if (!event.headers) return undefined;
  for (const [k, v] of Object.entries(event.headers)) {
    if (k.toLowerCase() === target && typeof v === 'string') return v;
  }
  return undefined;
}

export function extractQueryParam(
  event: NetlifyEvent,
  key: string,
): string {
  const fromMulti = event.multiValueQueryStringParameters?.[key];
  if (Array.isArray(fromMulti) && fromMulti.length > 0 && typeof fromMulti[0] === 'string') {
    return fromMulti[0].trim();
  }
  const fromSingle = event.queryStringParameters?.[key];
  if (typeof fromSingle === 'string') return fromSingle.trim();
  if (event.rawQuery) {
    const val = new URLSearchParams(event.rawQuery).get(key);
    if (typeof val === 'string') return val.trim();
  }
  return '';
}

function dispatchToExpress(
  method: string,
  targetUrl: string,
  event: NetlifyEvent,
): Promise<NetlifyResponse> {
  return new Promise((resolve) => {
    const bodyBuffer =
      typeof event.body === 'string' && event.body.length > 0
        ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8')
        : Buffer.alloc(0);

    const socket = new Socket();
    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = targetUrl;
    req.httpVersion = '1.1';
    req.httpVersionMajor = 1;
    req.httpVersionMinor = 1;

    const normalizedHeaders: http.IncomingHttpHeaders = {};
    if (event.headers) {
      for (const [k, v] of Object.entries(event.headers)) {
        if (typeof v === 'string') {
          normalizedHeaders[k.toLowerCase()] = v;
        }
      }
    }
    if (event.multiValueHeaders) {
      for (const [k, values] of Object.entries(event.multiValueHeaders)) {
        if (!Array.isArray(values) || values.length === 0) continue;
        const lower = k.toLowerCase();
        if (normalizedHeaders[lower] === undefined) {
          normalizedHeaders[lower] = values.length === 1 ? values[0] : values.join(', ');
        }
      }
    }
    if (bodyBuffer.length > 0) {
      normalizedHeaders['content-length'] = String(bodyBuffer.length);
      // Avoid gzip/deflate decoding mismatches since Netlify already passes decoded body text
      delete normalizedHeaders['content-encoding'];
    } else {
      delete normalizedHeaders['content-length'];
    }
    req.headers = normalizedHeaders;

    // Make remoteAddress available for Express trust proxy / rate limiting
    const forwardedFor = readHeader(event, 'x-forwarded-for');
    if (forwardedFor) {
      Object.defineProperty(socket, 'remoteAddress', {
        value: forwardedFor.split(',')[0].trim(),
        configurable: true,
      });
    }

    const res = new http.ServerResponse(req);
    const chunks: Buffer[] = [];
    let settled = false;

    const finish = (response: NetlifyResponse) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(response);
    };

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: unknown, encoding?: unknown, cb?: unknown) => {
      if (chunk !== undefined && chunk !== null) {
        if (Buffer.isBuffer(chunk)) {
          chunks.push(chunk);
        } else {
          const enc = typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8';
          chunks.push(Buffer.from(String(chunk), enc));
        }
      }
      if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();
      return true;
    }) as typeof origWrite;

    res.end = ((chunk?: unknown, encoding?: unknown, cb?: unknown) => {
      if (chunk !== undefined && chunk !== null) {
        if (Buffer.isBuffer(chunk)) {
          chunks.push(chunk);
        } else {
          const enc = typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8';
          chunks.push(Buffer.from(String(chunk), enc));
        }
      }
      res.headersSent || res.writeHead(res.statusCode);
      const rawHeaders = res.getHeaders();
      const singleHeaders: Record<string, string> = {};
      const multiHeaders: Record<string, string[]> = {};
      for (const [key, val] of Object.entries(rawHeaders)) {
        if (val === undefined) continue;
        if (Array.isArray(val)) {
          multiHeaders[key] = val.map(String);
        } else {
          singleHeaders[key] = String(val);
        }
      }
      const outBuf = Buffer.concat(chunks);
      const contentType = singleHeaders['content-type'] || '';
      const isBinary =
        contentType.startsWith('image/') ||
        contentType.startsWith('audio/') ||
        contentType.startsWith('video/') ||
        contentType === 'application/octet-stream';

      if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();

      const result: NetlifyResponse = {
        statusCode: res.statusCode || 200,
        headers: singleHeaders,
        body: outBuf.toString(isBinary ? 'base64' : 'utf8'),
        isBase64Encoded: isBinary,
      };
      if (Object.keys(multiHeaders).length > 0) {
        result.multiValueHeaders = multiHeaders;
      }
      finish(result);
      return res;
    }) as typeof origEnd;

    res.on('error', (err) => {
      console.error('[NetlifyAdapter] Response stream error:', err);
      finish(jsonError(500, err instanceof Error ? err.message : String(err)));
    });

    try {
      app(req, res);
      // Push request body after Express attaches stream listeners
      process.nextTick(() => {
        if (bodyBuffer.length > 0) {
          req.push(bodyBuffer);
        }
        req.push(null);
      });
    } catch (err) {
      console.error('[NetlifyAdapter] Dispatch error:', err);
      finish(jsonError(500, err instanceof Error ? err.message : String(err)));
    }
  });
}

export function createNetlifyHandler(options: NetlifyRouteOptions) {
  const omitKeys = new Set(options.omitQueryKeys || []);
  return async (event: NetlifyEvent): Promise<NetlifyResponse> => {
    const method = (event.httpMethod || 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      return {
        statusCode: 204,
        headers: {
          'Access-Control-Allow-Methods': `${options.method}, OPTIONS`,
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Alpha-Pass',
        },
        body: '',
      };
    }
    if (method !== options.method) {
      return jsonError(
        405,
        `Method ${method} not allowed for this endpoint. Expected ${options.method}.`,
      );
    }

    try {
      const resolved = options.resolvePath(event);
      if (resolved.error || !resolved.path) {
        return jsonError(
          resolved.statusCode || 400,
          resolved.error || 'Invalid request path.',
        );
      }
      const query = buildQueryString(event, omitKeys);
      const targetUrl = `${resolved.path}${query}`;
      return await dispatchToExpress(method, targetUrl, event);
    } catch (err) {
      console.error('[NetlifyHandler] Unhandled error:', err);
      const msg = err instanceof Error && err.message ? err.message : String(err);
      return jsonError(500, msg || 'Unexpected Netlify function error.');
    }
  };
}

export function fixedRouteHandler(method: 'GET' | 'POST', apiPath: string) {
  return createNetlifyHandler({
    method,
    resolvePath: () => ({ path: apiPath }),
  });
}
