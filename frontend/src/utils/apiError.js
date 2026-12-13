// The first error text of a server answer, for example {"name": ["..."]} or {"error": "..."}.
export function apiErrorText(error, fallback) {
  const data = error?.response?.data;
  if (!data || typeof data === "string") return fallback;
  if (data.error) return data.error;
  const first = Object.values(data)[0];
  if (Array.isArray(first) && first.length) return String(first[0]);
  if (typeof first === "string") return first;
  return fallback;
}
