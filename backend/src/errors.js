export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

// Turn database errors into safe answers for the app
export function fromDatabase(error) {
  if (error instanceof HttpError) return error
  switch (error?.code) {
    case 'P0001': return new HttpError(400, error.message)
    case '42501': return new HttpError(403, 'You are not allowed to do that')
    case '23505': return new HttpError(409, 'This record already exists')
    case '22P02': case '22007': case '22003': case '23502': case '23503': case '23514': case '22023': case '42883': case '42703':
      return new HttpError(400, 'Some of the details sent are not valid')
    default: return null
  }
}