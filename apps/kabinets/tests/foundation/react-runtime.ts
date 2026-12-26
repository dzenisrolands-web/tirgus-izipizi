import { createRequire } from "node:module";

// Adapt only this SSR test worker, not the application or browser runtime.
const requireRuntime = createRequire(__filename);
Object.assign(requireRuntime("playwright/jsx-runtime"), requireRuntime("react/jsx-runtime"));
