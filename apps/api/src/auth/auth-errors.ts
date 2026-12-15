import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from "@nestjs/common";

export function validationError(): never {
  throw new BadRequestException({
    code: "VALIDATION_ERROR",
    details: null,
    message: "Validation error",
  });
}

export function invalidCredentials(): never {
  throw new UnauthorizedException({
    code: "INVALID_CREDENTIALS",
    details: null,
    message: "Invalid credentials",
  });
}

export function tooManyLoginAttempts(): never {
  throw new HttpException(
    {
      code: "TOO_MANY_LOGIN_ATTEMPTS",
      details: null,
      message: "Too many login attempts",
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

export function unauthenticated(): never {
  throw new UnauthorizedException({
    code: "UNAUTHENTICATED",
    details: null,
    message: "Unauthenticated",
  });
}

export function forbidden(): never {
  throw new ForbiddenException({
    code: "FORBIDDEN",
    details: null,
    message: "Forbidden",
  });
}

export function csrfInvalid(): never {
  throw new ForbiddenException({
    code: "CSRF_INVALID",
    details: null,
    message: "CSRF invalid",
  });
}

export function notFound(): never {
  throw new NotFoundException({
    code: "NOT_FOUND",
    details: null,
    message: "Resource not found",
  });
}

export function conflict(message = "Conflict"): never {
  throw new ConflictException({
    code: "CONFLICT",
    details: null,
    message,
  });
}

/** Wrong confirmation password: recoverable, never ends the session. */
export function reauthFailed(): never {
  throw new UnprocessableEntityException({
    code: "REAUTH_FAILED",
    details: null,
    message: "Password confirmation failed",
  });
}

/** The account changed since the client read it; reload and retry. */
export function staffStale(): never {
  throw new ConflictException({
    code: "STAFF_STALE",
    details: null,
    message: "Staff account changed; reload and retry",
  });
}
