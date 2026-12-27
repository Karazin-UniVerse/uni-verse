/** Whether a failed request from `api.request` ended with the given HTTP status. */
export function hasHttpStatus(failure: unknown, status: number): boolean {
  if (!(failure instanceof Error)) {
    return false;
  }

  return (
    failure.message.includes(`(HTTP ${status})`) ||
    new RegExp(String.raw`\bHTTP error ${status}(?::|\s|$)`).test(failure.message)
  );
}
