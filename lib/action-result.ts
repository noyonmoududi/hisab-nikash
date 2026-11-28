// Return type of every Server Action (architecture.md, API surface). Actions never throw
// to the client: validation, ownership and unexpected failures all come back as `ok: false`.

export type ActionResult<T = void> =
  { ok: true; data: T } | { ok: false; message: string; fieldErrors?: Record<string, string[]> };

export const NOT_FOUND = { ok: false, message: "Not found" } as const;

export const UNEXPECTED_ERROR_MESSAGE = "Something went wrong. Please try again.";
