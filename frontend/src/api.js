export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1'
).replace(/\/+$/, '');

let accessToken = null;
let refreshPromise = null;

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function setAccessToken(token) {
  accessToken = token || null;
}

async function readResponse(response) {
  if (response.status === 204) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function throwResponseError(response, result) {
  throw new ApiError(
    result?.error?.message || 'The request could not be completed.',
    response.status,
    result?.error?.code,
  );
}

export function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      const result = await readResponse(response);
      if (!response.ok || !result?.access_token) {
        setAccessToken(null);
        return false;
      }
      setAccessToken(result.access_token);
      return true;
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function apiRequest(
  path,
  { auth = true, retry = true, headers: requestHeaders, ...options } = {},
) {
  const makeRequest = () => {
    const headers = new Headers(requestHeaders);
    if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (auth && accessToken) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
    return fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      credentials: 'include',
    });
  };

  let response = await makeRequest();
  if (response.status === 401 && auth && retry) {
    if (await refreshAccessToken()) response = await makeRequest();
    else setAccessToken(null);
  }

  const result = await readResponse(response);
  if (!response.ok) throwResponseError(response, result);
  return result;
}

const EXTENSION_MIME_TYPES = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export function resolveUploadContentType(file) {
  if (file?.type) return file.type;
  const name = String(file?.name || '').toLowerCase();
  const dotIndex = name.lastIndexOf('.');
  if (dotIndex < 0) return '';
  return EXTENSION_MIME_TYPES[name.slice(dotIndex)] || '';
}

export async function uploadPrivateDocument(
  file,
  {
    maxBytes = 25 * 1024 * 1024,
    tooLargeMessage = 'File must be 25 MB or smaller.',
    uploadFailedMessage = 'The file could not be uploaded.',
    verificationFailedMessage = 'The file could not be verified.',
  } = {},
) {
  if (file.size > maxBytes) {
    throw new Error(tooLargeMessage);
  }
  const contentType = resolveUploadContentType(file);
  const result = await apiRequest('/uploads', {
    method: 'POST',
    body: JSON.stringify({
      filename: file.name,
      content_type: contentType,
      byte_size: file.size,
    }),
  });
  const uploaded = await fetch(result.upload_url, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: file,
  });
  if (!uploaded.ok) throw new Error(uploadFailedMessage);
  const completed = await apiRequest(
    `/uploads/${encodeURIComponent(result.upload.id)}/complete`,
    { method: 'POST' },
  );
  if (completed.upload?.scan_status !== 'clean') {
    throw new Error(verificationFailedMessage);
  }
  return result.upload.id;
}
