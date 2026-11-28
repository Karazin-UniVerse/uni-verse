import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  PayloadTooLargeException,
  RequestTimeoutException,
} from '@nestjs/common';
import { MoodleClientService } from '../moodle-client/moodle.client.service';
import type { MoodleUploadedFile } from '../../types/FileUpload';

export interface MoodleDownloadedFile {
  buffer: Buffer;
  contentType: string;
  filename: string;
}

const DOWNLOAD_TIMEOUT_MS = 15000;
const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
const ALLOWED_PLUGINFILE_PREFIXES = [
  '/webservice/pluginfile.php/',
  '/pluginfile.php/',
];

function extractSafeFilename(pathname: string): string {
  const rawSegment = pathname.slice(pathname.lastIndexOf('/') + 1);

  if (!rawSegment) {
    return 'attachment';
  }

  const decoded = decodeURIComponent(rawSegment);
  const sanitized = decoded.replace(/[\\/\r\n"\0]/g, '_').trim();

  return sanitized || 'attachment';
}

function trimTrailingSlashes(pathname: string): string {
  let end = pathname.length;

  while (end > 0 && pathname[end - 1] === '/') {
    end -= 1;
  }

  return pathname.slice(0, end);
}

function stripBasePath(pathname: string, basePath: string): string | null {
  if (!basePath) {
    return pathname;
  }

  return pathname.startsWith(`${basePath}/`)
    ? pathname.slice(basePath.length)
    : null;
}

function isMoodleJsonError(contentType: string, buffer: Buffer): string | null {
  if (!contentType.includes('application/json')) {
    return null;
  }

  try {
    const parsed = JSON.parse(buffer.toString('utf8')) as unknown;

    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }

    const record = parsed as Record<string, unknown>;

    if (
      typeof record.exception === 'string' &&
      record.exception.length > 0 &&
      typeof record.errorcode === 'string' &&
      record.errorcode.length > 0 &&
      typeof record.message === 'string' &&
      record.message.length > 0
    ) {
      return record.message;
    }
  } catch {
    // Non-JSON payload labeled as JSON: treat as binary download
  }

  return null;
}

async function readStreamWithinLimit(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  const readNextChunk = async (): Promise<Buffer> => {
    const { done, value } = await reader.read();

    if (done) {
      return Buffer.concat(chunks, totalBytes);
    }

    totalBytes += value.byteLength;

    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new PayloadTooLargeException(
        'Downloaded file exceeds maximum allowed size',
      );
    }

    chunks.push(Buffer.from(value));

    return readNextChunk();
  };

  return readNextChunk();
}

async function readBoundedResponseBuffer(
  response: Response,
  maxBytes: number,
): Promise<Buffer> {
  const contentLength = Number(response.headers.get('content-length'));

  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new PayloadTooLargeException(
      'Downloaded file exceeds maximum allowed size',
    );
  }

  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer());

    if (buffer.byteLength > maxBytes) {
      throw new PayloadTooLargeException(
        'Downloaded file exceeds maximum allowed size',
      );
    }

    return buffer;
  }

  return readStreamWithinLimit(response.body.getReader(), maxBytes);
}

@Injectable()
export class MoodleFilesService {
  constructor(private readonly moodleClient: MoodleClientService) {}

  private resolveDownloadTarget(
    rawUrl: string,
    moodleToken: string,
  ): { path: string; filename: string } {
    const moodleUrl = new URL(this.moodleClient.getBaseUrl());
    const basePath = trimTrailingSlashes(moodleUrl.pathname);

    let parsed: URL;

    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new BadRequestException('Invalid file URL');
    }

    if (
      parsed.protocol !== 'https:' ||
      parsed.origin !== moodleUrl.origin ||
      parsed.username !== '' ||
      parsed.password !== ''
    ) {
      throw new BadRequestException('File URL origin is not allowed');
    }

    const relativePathname = stripBasePath(parsed.pathname, basePath);

    if (relativePathname === null) {
      throw new BadRequestException('File URL path is not allowed');
    }

    let decodedRelativePathname: string;

    try {
      decodedRelativePathname = decodeURIComponent(relativePathname);
    } catch {
      throw new BadRequestException('Invalid file URL');
    }

    const hasTraversalSegment = decodedRelativePathname
      .split(/[\\/]/)
      .includes('..');
    const isAllowedPath =
      !hasTraversalSegment &&
      ALLOWED_PLUGINFILE_PREFIXES.some(
        (prefix) =>
          relativePathname.startsWith(prefix) &&
          decodedRelativePathname.startsWith(prefix),
      );

    if (!isAllowedPath) {
      throw new BadRequestException('File URL path is not allowed');
    }

    const searchParams = new URLSearchParams(parsed.search);

    searchParams.delete('token');
    searchParams.delete('wstoken');
    searchParams.set('token', moodleToken);

    const targetPathname = relativePathname.startsWith('/pluginfile.php/')
      ? `/webservice${relativePathname}`
      : relativePathname;

    return {
      path: `${targetPathname}?${searchParams.toString()}`,
      filename: extractSafeFilename(targetPathname),
    };
  }

  async downloadFile(
    moodleToken: string,
    fileUrl: string,
  ): Promise<MoodleDownloadedFile> {
    if (!moodleToken) {
      throw new BadRequestException('Token is not provided');
    }

    const { path, filename } = this.resolveDownloadTarget(fileUrl, moodleToken);

    try {
      const response = await this.moodleClient.fetch(path, {
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });

      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new InternalServerErrorException('Download failed');
      }

      const buffer = await readBoundedResponseBuffer(
        response,
        MAX_DOWNLOAD_BYTES,
      );
      const contentType =
        response.headers.get('content-type') || 'application/octet-stream';
      const moodleError = isMoodleJsonError(contentType, buffer);

      if (moodleError !== null) {
        throw new BadRequestException(moodleError);
      }

      return { buffer, contentType, filename };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new RequestTimeoutException('Moodle file download timeout');
      }

      throw new InternalServerErrorException('Download failed');
    }
  }

  async uploadFile(
    moodleToken: string,
    filename: string,
    filebase64: string,
  ): Promise<MoodleUploadedFile[]> {
    if (!moodleToken) {
      throw new BadRequestException('Token is not provided');
    }

    const base64Data = filebase64.includes(',')
      ? filebase64.split(',')[1]
      : filebase64;
    const buffer = Buffer.from(base64Data, 'base64');
    const blob = new Blob([buffer]);

    const formData = new FormData();

    formData.append('token', moodleToken);
    formData.append('file_1', blob, filename);

    const response = await this.moodleClient.fetch('/webservice/upload.php', {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      throw new InternalServerErrorException(
        `Upload failed: ${response.statusText}`,
      );
    }

    const data = (await response.json()) as
      MoodleUploadedFile[] | { exception: string; message: string };

    if (!Array.isArray(data) && 'exception' in data) {
      throw new BadRequestException(data.message);
    }

    return data;
  }
}
