// SHOWCASE ADDITION (see SNAPSHOT.md). In production, Next.js provides the `server-only` guard
// that the Groq adapters and API guards import. This declares it for type checking; Vitest
// aliases it to Next's empty module, as in production.
declare module "server-only";
