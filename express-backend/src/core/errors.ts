export class AppError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly statusCode: number = 500,
    readonly details?: unknown,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 'VALIDATION_ERROR', 400, details);
  }
}
export class NotFoundError extends AppError {
  constructor(message: string) {
    super(message, 'NOT_FOUND', 404);
  }
}
export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, 'CONFLICT', 409);
  }
}
export class UnauthorizedError extends AppError {
  constructor(message = 'Invalid credentials') {
    super(message, 'UNAUTHORIZED', 401);
  }
}
export class ConfigError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 'CONFIG_ERROR', 500, details);
  }
}
export class DependencyError extends AppError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, 'DEPENDENCY_ERROR', 500, undefined, options);
  }
}
export class InfrastructureError extends AppError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, 'INFRASTRUCTURE_ERROR', 503, undefined, options);
  }
}
export class WorkerError extends AppError {
  constructor(
    message: string,
    code = 'WORKER_ERROR',
    statusCode = 500,
    options?: { cause?: unknown },
  ) {
    super(message, code, statusCode, undefined, options);
  }
}
export class WorkerTimeoutError extends WorkerError {
  constructor(workerName: string, timeoutMs: number) {
    super(`Worker "${workerName}" timed out after ${timeoutMs}ms`, 'WORKER_TIMEOUT', 504);
  }
}

export const isAppError = (e: unknown): e is AppError => e instanceof AppError;

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
