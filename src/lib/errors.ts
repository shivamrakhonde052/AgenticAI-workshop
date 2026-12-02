export class FriendlyError extends Error {
  public readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = "FriendlyError";
    this.statusCode = statusCode;
  }
}

export function mapHttpStatusToFriendlyMessage(
  status: number,
  service: "TinyFish" | "Gemini" = "TinyFish"
): string {
  if (status === 401 || status === 403) {
    return "Your API key looks wrong";
  }
  if (status === 402) {
    return "Daily free limit reached";
  }
  if (status === 429) {
    return "Too many requests, wait a minute";
  }
  if (service === "TinyFish") {
    return `TinyFish returned an unexpected error (${status}). Please try again.`;
  }
  return `AI service returned an unexpected error (${status}). Please try again.`;
}

export function toFriendlyError(err: unknown): string {
  if (err instanceof FriendlyError) {
    return err.message;
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    if (msg.includes("401") || msg.includes("api key") || msg.includes("unauthorized") || msg.includes("api_key_invalid")) {
      return "Your API key looks wrong";
    }
    if (msg.includes("402") || msg.includes("payment") || msg.includes("quota") && msg.includes("free")) {
      return "Daily free limit reached";
    }
    if (msg.includes("429") || msg.includes("rate limit") || msg.includes("too many requests") || msg.includes("resource_exhausted")) {
      return "Too many requests, wait a minute";
    }
    if (
      msg.includes("fetch failed") ||
      msg.includes("network") ||
      msg.includes("enotfound") ||
      msg.includes("econnrefused") ||
      msg.includes("etimedout") ||
      msg.includes("timeout") ||
      msg.includes("abort")
    ) {
      return "Network timeout while reaching external AI/search services. Please try again.";
    }
  }
  return "Something went wrong while scanning opportunities. Please try again.";
}
