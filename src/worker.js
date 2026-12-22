/**
 * Cloudflare Worker entry. All routing lives in api.js so Node tests can import it directly.
 * Static UI and shared modules are served by the Assets binding (./public); only /api/* runs first.
 */
import { handleRequest } from "./api.js";

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
