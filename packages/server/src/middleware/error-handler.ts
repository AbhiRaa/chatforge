import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { HTTP_STATUS } from '@chatforge/core';

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(HTTP_STATUS.BAD_REQUEST).json({
      error: 'Validation error',
      details: err.flatten(),
    });
    return;
  }

  const status =
    'statusCode' in err ? (err.statusCode as number) : HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err instanceof Error ? err.message : 'Internal server error';

  res.status(status).json({ error: message });
};
