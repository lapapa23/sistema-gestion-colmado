export class AppError extends Error {
  readonly code: string;
  readonly userMessage: string;

  constructor(code: string, userMessage: string) {
    super(userMessage);
    this.name = 'AppError';
    this.code = code;
    this.userMessage = userMessage;
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super('VALIDATION', message);
    this.name = 'ValidationError';
  }
}

export class AuthError extends AppError {
  constructor(message: string, code = 'AUTH') {
    super(code, message);
    this.name = 'AuthError';
  }
}

export class PermissionError extends AppError {
  constructor(message = 'No tienes permiso para realizar esta acción.') {
    super('PERMISSION', message);
    this.name = 'PermissionError';
  }
}

export function toUserMessage(error: unknown): string {
  if (error instanceof AppError) return error.userMessage;
  if (error instanceof Error && error.message) return error.message;
  return 'Ocurrió un error inesperado. Intenta de nuevo.';
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
