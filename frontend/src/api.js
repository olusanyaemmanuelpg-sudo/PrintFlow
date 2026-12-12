export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1'
).replace(/\/+$/, '');

let accessToken = null;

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

export async function refreshAccessToken() {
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
