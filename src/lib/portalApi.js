const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

export const portalApiConfigured = Boolean(API_BASE_URL);

export async function portalRequest(path, session, options = {}) {
  if (!API_BASE_URL) {
    throw new Error("The Triggrr API URL is not configured yet.");
  }
  if (!session?.access_token) {
    throw new Error("Your session has expired. Please sign in again.");
  }

  const response = await fetch(new URL(path, API_BASE_URL), {
    ...options,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
      ...(options.headers || {}),
    },
  });

  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const message =
      typeof payload === "object" && payload
        ? payload.detail || payload.message
        : payload;
    throw new Error(message || "The request could not be completed.");
  }

  return payload;
}
