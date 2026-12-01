/** Erreur renvoyée telle quelle au site appelant, avec son code HTTP. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}
