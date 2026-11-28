import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const id = request.headers["x-request-id"];
  const requestId = typeof id === "string" && /^[a-f0-9]{32}$/.test(id) ? id : null;
  // Keep compiled frame locations for diagnosis. Messages, URLs, request
  // bodies and arbitrary headers can contain private user data.
  const frames = error instanceof Error
    ? Array.from((error.stack ?? "").matchAll(/(?:^|[ (])((?:\/app\/|\.next\/)[\w./-]+:\d+:\d+)\)?$/gm), match => match[1]).slice(0, 8)
    : [];
  console.error(JSON.stringify({
    event: "frontend_request_error",
    requestId,
    routeType: context.routeType,
    errorType: error instanceof TypeError ? "TypeError" : error instanceof RangeError ? "RangeError" : "Error",
    frames,
  }));
};
