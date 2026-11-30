// Unknown fields are rejected with 400 rather than silently stripped.
export const VALIDATION_PIPE_OPTIONS = {
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
} as const;
